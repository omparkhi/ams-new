import io
import os
import logging
from flask import request, jsonify, send_file
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Font, Alignment

from app.utils.db_utils import get_db_connection, normalize_attendance_mode, resolve_attendance_mode
from app.utils.attendance_utils import (
    get_ist_now,
    format_time_ist,
    TEMP_CHECKIN_IMAGES_DIR,
)
from .auth import token_required
from . import api_bp

logger = logging.getLogger(__name__)


def _is_master_admin(cursor, company_id, current_user):
    cursor.execute('SELECT "Role", "Account Type", "Branch Name", "Company Name", "Parent Company ID" FROM Companies WHERE "Company ID" = ?', (company_id,))
    row = cursor.fetchone()
    if not row:
        return False, None
    if current_user.get('parent_company_id') or row.get('Parent Company ID'):
        return False, row
    role = row.get('Role') or current_user.get('role')
    acc_type = row.get('Account Type') or current_user.get('account_type')
    is_master = (role == 'master_admin' or acc_type == 'multi_branch')
    return is_master, row


def _resolve_target_scope(cursor, current_user, requested_branch_id=''):
    """
    Returns (target_cids, branch_map, is_master, primary_write_cid).
    Ensures branch admins can only access their own department, while master admins
    can inspect all departments or a filtered child department.
    """
    company_id = current_user.get('company_id')
    is_master, caller_row = _is_master_admin(cursor, company_id, current_user)
    caller_name = (caller_row.get('Branch Name') or caller_row.get('Company Name') or 'Department') if caller_row else company_id

    if not is_master:
        return [company_id], {company_id: caller_name}, False, company_id

    cursor.execute(
        'SELECT "Company ID", "Branch Name", "Company Name", "Attendance Mode" FROM Companies WHERE "Parent Company ID" = ?',
        (company_id,)
    )
    children = cursor.fetchall()
    branch_map = {company_id: caller_name}
    child_ids = []
    for c in children:
        cid = c['Company ID']
        child_ids.append(cid)
        branch_map[cid] = c.get('Branch Name') or c.get('Company Name') or cid

    req_bid = (requested_branch_id or '').strip()
    if req_bid and req_bid.upper() != 'ALL':
        if req_bid == company_id or req_bid in child_ids:
            return [req_bid], branch_map, True, req_bid

    target_cids = child_ids if child_ids else [company_id]
    write_cid = child_ids[0] if len(child_ids) == 1 else company_id
    return target_cids, branch_map, True, write_cid


def _get_active_session_for_company(cursor, company_id):
    cursor.execute("""
        SELECT id, company_id, subject_id, subject_name, date, started_at, ended_at, is_active
        FROM LectureSessions
        WHERE company_id = ? AND is_active = 1
        ORDER BY id DESC
        LIMIT 1
    """, (company_id,))
    row = cursor.fetchone()
    if not row:
        return None
    d = dict(row)
    d['started_at_formatted'] = format_time_ist(d.get('started_at', ''), include_seconds=False)
    return d


def compute_classroom_summary(cursor, target_cids, branch_map):
    """
    Shared summary builder used by admin dashboard, roster matrix, Excel export, and student portal.
    """
    if not target_cids:
        return {
            'subjects': [],
            'students': [],
            'total_lectures': 0,
            'defaulter_count': 0,
            'avg_attendance_pct': 0.0,
        }

    placeholders = ', '.join(['?'] * len(target_cids))

    cursor.execute(
        f'SELECT "User Name", "Company ID" FROM Users WHERE "Company ID" IN ({placeholders}) ORDER BY "User Name" ASC',
        tuple(target_cids)
    )
    users_rows = cursor.fetchall()

    cursor.execute(
        f'SELECT id, company_id, name, code, faculty_name FROM Subjects WHERE company_id IN ({placeholders}) ORDER BY name ASC',
        tuple(target_cids)
    )
    subject_rows = cursor.fetchall()

    # Conducted sessions per (company_id, subject_name)
    cursor.execute(
        f'SELECT company_id, subject_name, COUNT(*) as cnt FROM LectureSessions WHERE company_id IN ({placeholders}) GROUP BY company_id, subject_name',
        tuple(target_cids)
    )
    conducted_by_comp_subj = {}
    conducted_by_subj = {}
    total_lectures = 0
    for r in cursor.fetchall():
        c = int(r['cnt'] or 0)
        conducted_by_comp_subj[(r['company_id'], r['subject_name'])] = c
        conducted_by_subj[r['subject_name']] = conducted_by_subj.get(r['subject_name'], 0) + c
        total_lectures += c

    # Today's present distinct students per subject_name
    today_dmy = get_ist_now().strftime('%d/%m/%Y')
    cursor.execute(
        f'SELECT subject_name, COUNT(DISTINCT user_name) as cnt FROM LectureAttendance WHERE company_id IN ({placeholders}) AND date = ? GROUP BY subject_name',
        tuple(target_cids + [today_dmy])
    )
    today_present_by_subj = {r['subject_name']: int(r['cnt'] or 0) for r in cursor.fetchall()}

    # Student attendance counts per (company_id, user_name, subject_name)
    cursor.execute(
        f'SELECT company_id, user_name, subject_name, COUNT(*) as cnt FROM LectureAttendance WHERE company_id IN ({placeholders}) GROUP BY company_id, user_name, subject_name',
        tuple(target_cids)
    )
    attended_map = {}
    for r in cursor.fetchall():
        attended_map[(r['company_id'], r['user_name'], r['subject_name'])] = int(r['cnt'] or 0)

    # Distinct subject names across selected scope
    subject_names = []
    seen_names = set()
    subjects_by_comp = {}
    subject_meta_map = {}
    for s in subject_rows:
        sname = s['name']
        subjects_by_comp.setdefault(s['company_id'], []).append(sname)
        if sname not in seen_names:
            seen_names.add(sname)
            subject_names.append(sname)
            subject_meta_map[sname] = dict(s)
    # Include any conducted subject names that might still exist in sessions
    for (_, sname) in conducted_by_comp_subj.keys():
        if sname not in seen_names:
            seen_names.add(sname)
            subject_names.append(sname)
            subjects_by_comp.setdefault(target_cids[0], []).append(sname)
            subject_meta_map[sname] = {'name': sname, 'code': '', 'faculty_name': ''}

    students_summary = []
    defaulter_count = 0
    pct_sum = 0.0
    pct_counted = 0

    for u in users_rows:
        uname = u['User Name']
        ucid = u['Company ID']
        # Collect subjects relevant to this student's department
        comp_subjs = subjects_by_comp.get(ucid, [])
        subj_breakdown = {}
        stu_attended = 0
        stu_total = 0

        for sname in subject_names:
            tot = conducted_by_comp_subj.get((ucid, sname), 0)
            att = attended_map.get((ucid, uname, sname), 0)
            if tot > 0 or sname in comp_subjs:
                pct = round((att / tot) * 100, 1) if tot > 0 else 0.0
                subj_breakdown[sname] = {
                    'attended': att,
                    'total': tot,
                    'percentage': pct,
                }
                stu_attended += att
                stu_total += tot

        overall_pct = round((stu_attended / stu_total) * 100, 1) if stu_total > 0 else 0.0
        below_75 = bool(stu_total > 0 and overall_pct < 75.0)
        if below_75:
            defaulter_count += 1
        if stu_total > 0:
            pct_sum += overall_pct
            pct_counted += 1

        students_summary.append({
            'name': uname,
            'company_id': ucid,
            'branch_name': branch_map.get(ucid, 'Department'),
            'subjects': subj_breakdown,
            'total_attended': stu_attended,
            'total_conducted': stu_total,
            'overall_pct': overall_pct,
            'below_75': below_75,
        })

    # Per-subject card summaries for quick dashboard & attendance filtering
    subject_cards = []
    for sname in subject_names:
        meta = subject_meta_map.get(sname, {})
        att_sum = 0
        tot_sum = 0
        sub_below_75 = 0
        sub_eligible = 0
        for st in students_summary:
            sb = st['subjects'].get(sname)
            if sb:
                att_sum += sb['attended']
                tot_sum += sb['total']
                if sb['total'] > 0:
                    if sb['percentage'] < 75.0:
                        sub_below_75 += 1
                    else:
                        sub_eligible += 1
        sub_avg = round((att_sum / tot_sum) * 100, 1) if tot_sum > 0 else 0.0
        subject_cards.append({
            'name': sname,
            'code': meta.get('code') or '',
            'faculty_name': meta.get('faculty_name') or '',
            'lectures_conducted': conducted_by_subj.get(sname, 0),
            'today_present': today_present_by_subj.get(sname, 0),
            'total_students': len(students_summary),
            'avg_pct': sub_avg,
            'eligible_count': sub_eligible,
            'below_75_count': sub_below_75,
        })

    avg_pct = round(pct_sum / pct_counted, 1) if pct_counted > 0 else 0.0
    return {
        'subjects': subject_names,
        'subject_details': [dict(s) for s in subject_rows],
        'subject_cards': subject_cards,
        'students': students_summary,
        'total_lectures': total_lectures,
        'defaulter_count': defaulter_count,
        'avg_attendance_pct': avg_pct,
    }


@api_bp.route('/classroom/subjects', methods=['GET'])
@token_required
def list_subjects(current_user):
    company_id = current_user.get('company_id')
    requested_branch = request.args.get('branch_id', '')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        target_cids, _, _, _ = _resolve_target_scope(cursor, current_user, requested_branch)
        placeholders = ', '.join(['?'] * len(target_cids))
        cursor.execute(
            f'SELECT id, company_id, name, code, faculty_name, created_at FROM Subjects WHERE company_id IN ({placeholders}) ORDER BY id ASC',
            tuple(target_cids)
        )
        rows = [dict(r) for r in cursor.fetchall()]
        return jsonify({'subjects': rows, 'total': len(rows)}), 200
    finally:
        conn.close()


@api_bp.route('/classroom/subjects', methods=['POST'])
@token_required
def create_subjects(current_user):
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403

    data = request.get_json(silent=True) or {}
    requested_branch = data.get('branch_id', '')

    # Support single subject object or batch array of subject names/objects
    raw_items = data.get('subjects')
    if raw_items is None:
        raw_items = [{
            'name': data.get('name', ''),
            'code': data.get('code', ''),
            'faculty_name': data.get('faculty_name', ''),
        }]

    cleaned = []
    for item in raw_items:
        if isinstance(item, str):
            nm = item.strip()
            if nm:
                cleaned.append((nm, '', ''))
        elif isinstance(item, dict):
            nm = (item.get('name') or '').strip()
            if nm:
                cleaned.append((
                    nm,
                    (item.get('code') or '').strip(),
                    (item.get('faculty_name') or '').strip()
                ))

    if not cleaned:
        return jsonify({'error': 'Subject name is required.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        _, _, _, write_cid = _resolve_target_scope(cursor, current_user, requested_branch)

        for nm, code, fac in cleaned:
            cursor.execute("""
                INSERT INTO Subjects (company_id, name, code, faculty_name)
                VALUES (?, ?, ?, ?)
                ON CONFLICT (company_id, name) DO UPDATE
                SET code = CASE WHEN EXCLUDED.code != '' THEN EXCLUDED.code ELSE Subjects.code END,
                    faculty_name = CASE WHEN EXCLUDED.faculty_name != '' THEN EXCLUDED.faculty_name ELSE Subjects.faculty_name END
            """, (write_cid, nm, code, fac))
        conn.commit()

        cursor.execute(
            'SELECT id, company_id, name, code, faculty_name FROM Subjects WHERE company_id = ? ORDER BY id ASC',
            (write_cid,)
        )
        all_subjs = [dict(r) for r in cursor.fetchall()]
        return jsonify({'success': True, 'subjects': all_subjs}), 201
    except Exception as e:
        conn.rollback()
        logger.error(f"Error saving subjects: {e}")
        return jsonify({'error': f'Failed to save subjects: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/classroom/subjects/<int:subject_id>', methods=['DELETE'])
@token_required
def remove_subject(current_user, subject_id):
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        target_cids, _, _, _ = _resolve_target_scope(cursor, current_user)
        placeholders = ', '.join(['?'] * len(target_cids))
        cursor.execute(
            f'DELETE FROM Subjects WHERE id = ? AND company_id IN ({placeholders})',
            tuple([subject_id] + target_cids)
        )
        conn.commit()
        if cursor.rowcount == 0:
            return jsonify({'error': 'Subject not found or unauthorized.'}), 404
        return jsonify({'success': True, 'message': 'Subject deleted.'}), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to delete subject: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/classroom/sessions/active', methods=['GET'])
@token_required
def get_active_lecture_session(current_user):
    requested_branch = request.args.get('branch_id', '')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        target_cids, branch_map, _, write_cid = _resolve_target_scope(cursor, current_user, requested_branch)
        today = get_ist_now().strftime('%d/%m/%Y')
        placeholders = ', '.join(['?'] * len(target_cids))

        active_session = _get_active_session_for_company(cursor, write_cid)
        if not active_session and len(target_cids) > 1:
            cursor.execute(
                f'SELECT id, company_id, subject_id, subject_name, date, started_at, ended_at, is_active FROM LectureSessions WHERE company_id IN ({placeholders}) AND is_active = 1 ORDER BY id DESC LIMIT 1',
                tuple(target_cids)
            )
            r = cursor.fetchone()
            if r:
                active_session = dict(r)
                active_session['started_at_formatted'] = format_time_ist(active_session.get('started_at', ''), include_seconds=False)

        cursor.execute(
            f'SELECT id, company_id, subject_id, subject_name, date, started_at, ended_at, is_active FROM LectureSessions WHERE company_id IN ({placeholders}) AND date = ? ORDER BY id DESC',
            tuple(target_cids + [today])
        )
        today_sessions = []
        for s in cursor.fetchall():
            sd = dict(s)
            sd['started_at_formatted'] = format_time_ist(sd.get('started_at', ''), include_seconds=False)
            sd['ended_at_formatted'] = format_time_ist(sd.get('ended_at', ''), include_seconds=False) if sd.get('ended_at') else ''
            sd['branch_name'] = branch_map.get(sd['company_id'], 'Department')
            today_sessions.append(sd)

        cursor.execute(
            f'SELECT id, company_id, name, code, faculty_name FROM Subjects WHERE company_id IN ({placeholders}) ORDER BY id ASC',
            tuple(target_cids)
        )
        subjects = [dict(r) for r in cursor.fetchall()]

        return jsonify({
            'active_session': active_session,
            'today_sessions': today_sessions,
            'subjects': subjects
        }), 200
    finally:
        conn.close()


@api_bp.route('/classroom/sessions/start', methods=['POST'])
@token_required
def start_lecture_session(current_user):
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Faculty or Admin access required.'}), 403

    data = request.get_json(silent=True) or {}
    subject_id = data.get('subject_id')
    subject_name = (data.get('subject_name') or '').strip()
    requested_branch = data.get('branch_id', '')

    if not subject_id and not subject_name:
        return jsonify({'error': 'Please select a subject before starting a lecture.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        _, _, _, write_cid = _resolve_target_scope(cursor, current_user, requested_branch)

        subj_row = None
        if subject_id:
            cursor.execute('SELECT id, company_id, name FROM Subjects WHERE id = ? AND company_id = ?', (int(subject_id), write_cid))
            subj_row = cursor.fetchone()
        if not subj_row and subject_name:
            cursor.execute('SELECT id, company_id, name FROM Subjects WHERE company_id = ? AND LOWER(name) = LOWER(?)', (write_cid, subject_name))
            subj_row = cursor.fetchone()
            if not subj_row:
                cursor.execute('INSERT INTO Subjects (company_id, name) VALUES (?, ?) RETURNING id, company_id, name', (write_cid, subject_name))
                subj_row = cursor.fetchone()

        if not subj_row:
            return jsonify({'error': 'Selected subject was not found for this department.'}), 404

        now = get_ist_now()
        today = now.strftime('%d/%m/%Y')
        time_str = now.strftime('%H:%M:%S')

        # Auto-close any active lecture session for this department
        cursor.execute(
            'UPDATE LectureSessions SET is_active = 0, ended_at = ? WHERE company_id = ? AND is_active = 1',
            (time_str, write_cid)
        )

        cursor.execute("""
            INSERT INTO LectureSessions (company_id, subject_id, subject_name, date, started_at, ended_at, is_active)
            VALUES (?, ?, ?, ?, ?, '', 1)
            RETURNING id, company_id, subject_id, subject_name, date, started_at, is_active
        """, (write_cid, subj_row['id'], subj_row['name'], today, time_str))
        new_sess = dict(cursor.fetchone())
        new_sess['started_at_formatted'] = format_time_ist(time_str, include_seconds=False)
        conn.commit()

        return jsonify({
            'success': True,
            'message': f"Lecture started for {subj_row['name']}.",
            'session': new_sess
        }), 201
    except Exception as e:
        conn.rollback()
        logger.error(f"Error starting lecture session: {e}")
        return jsonify({'error': f'Failed to start lecture: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/classroom/sessions/end', methods=['POST'])
@token_required
def end_lecture_session(current_user):
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Faculty or Admin access required.'}), 403

    data = request.get_json(silent=True) or {}
    requested_branch = data.get('branch_id', '')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        _, _, _, write_cid = _resolve_target_scope(cursor, current_user, requested_branch)
        time_str = get_ist_now().strftime('%H:%M:%S')
        cursor.execute(
            'UPDATE LectureSessions SET is_active = 0, ended_at = ? WHERE company_id = ? AND is_active = 1',
            (time_str, write_cid)
        )
        conn.commit()
        return jsonify({'success': True, 'message': 'Active lecture session ended.'}), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to end lecture: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/classroom/attendance/today', methods=['GET'])
@token_required
def get_classroom_today(current_user):
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403

    requested_branch = request.args.get('branch_id', '')
    session_filter = request.args.get('session_id', '')
    today = get_ist_now().strftime('%d/%m/%Y')

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        target_cids, branch_map, _, write_cid = _resolve_target_scope(cursor, current_user, requested_branch)
        placeholders = ', '.join(['?'] * len(target_cids))

        cursor.execute(
            f'SELECT COUNT(*) as cnt FROM Users WHERE "Company ID" IN ({placeholders})',
            tuple(target_cids)
        )
        total_students = int((cursor.fetchone() or {}).get('cnt') or 0)

        active_session = _get_active_session_for_company(cursor, write_cid)

        cursor.execute(
            f'SELECT id, company_id, subject_id, subject_name, date, started_at, ended_at, is_active FROM LectureSessions WHERE company_id IN ({placeholders}) AND date = ? ORDER BY id DESC',
            tuple(target_cids + [today])
        )
        today_sessions = []
        for s in cursor.fetchall():
            sd = dict(s)
            sd['started_at_formatted'] = format_time_ist(sd.get('started_at', ''), include_seconds=False)
            sd['ended_at_formatted'] = format_time_ist(sd.get('ended_at', ''), include_seconds=False) if sd.get('ended_at') else ''
            sd['branch_name'] = branch_map.get(sd['company_id'], 'Department')
            today_sessions.append(sd)

        query = f"""
            SELECT la.id, la.session_id, la.company_id, la.subject_id, la.subject_name,
                   la.user_name, la.date, la.marked_at, la.status,
                   la.location_status, la.punch_distance_meters
            FROM LectureAttendance la
            WHERE la.company_id IN ({placeholders}) AND la.date = ?
        """
        params = list(target_cids) + [today]
        if session_filter and str(session_filter).isdigit():
            query += ' AND la.session_id = ?'
            params.append(int(session_filter))
        query += ' ORDER BY la.id DESC'

        cursor.execute(query, tuple(params))
        records = []
        active_present = 0
        for row in cursor.fetchall():
            ucid = row['company_id']
            uname = row['user_name']
            if active_session and row['session_id'] == active_session['id']:
                active_present += 1

            profile_name = f"{ucid}_{uname}_profile.jpg"
            snapshot_name = f"{ucid}_{uname}_{today.replace('/', '-')}.jpg"
            has_snap = os.path.exists(os.path.join(TEMP_CHECKIN_IMAGES_DIR, snapshot_name))
            has_prof = os.path.exists(os.path.join(TEMP_CHECKIN_IMAGES_DIR, profile_name))
            chosen_img = snapshot_name if has_snap else (profile_name if has_prof else None)

            records.append({
                'id': row['id'],
                'session_id': row['session_id'],
                'name': uname,
                'company_id': ucid,
                'branch_name': branch_map.get(ucid, 'Department'),
                'subject_name': row['subject_name'],
                'date': row['date'],
                'marked_at': format_time_ist(row['marked_at'], include_seconds=False),
                'status': row['status'] or 'Present',
                'location_status': row['location_status'] or 'Verified',
                'punch_distance_meters': row['punch_distance_meters'],
                'snapshot_url': f"/api/attendance/snapshot/{chosen_img}" if chosen_img else None,
            })

        summary = compute_classroom_summary(cursor, target_cids, branch_map)
        return jsonify({
            'date': today,
            'active_session': active_session,
            'today_sessions': today_sessions,
            'records': records,
            'stats': {
                'total_students': total_students,
                'todays_lectures': len(today_sessions),
                'active_session_present': active_present,
                'avg_attendance_pct': summary['avg_attendance_pct'],
                'defaulter_count': summary['defaulter_count'],
            }
        }), 200
    finally:
        conn.close()


@api_bp.route('/classroom/attendance/summary', methods=['GET'])
@token_required
def get_classroom_summary(current_user):
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403

    requested_branch = request.args.get('branch_id', '')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        target_cids, branch_map, _, _ = _resolve_target_scope(cursor, current_user, requested_branch)
        summary = compute_classroom_summary(cursor, target_cids, branch_map)

        placeholders = ', '.join(['?'] * len(target_cids))
        cursor.execute(
            f'SELECT id, company_id, subject_name, date, started_at, ended_at, is_active FROM LectureSessions WHERE company_id IN ({placeholders}) ORDER BY id DESC LIMIT 40',
            tuple(target_cids)
        )
        recent_sessions = []
        for s in cursor.fetchall():
            sd = dict(s)
            sd['started_at_formatted'] = format_time_ist(sd.get('started_at', ''), include_seconds=False)
            sd['branch_name'] = branch_map.get(sd['company_id'], 'Department')
            recent_sessions.append(sd)

        summary['recent_sessions'] = recent_sessions
        return jsonify(summary), 200
    finally:
        conn.close()


@api_bp.route('/classroom/export-excel', methods=['GET'])
@token_required
def export_classroom_excel(current_user):
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403

    requested_branch = request.args.get('branch_id', '')
    company_name = current_user.get('company_name', 'College')

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        target_cids, branch_map, _, _ = _resolve_target_scope(cursor, current_user, requested_branch)
        summary = compute_classroom_summary(cursor, target_cids, branch_map)

        placeholders = ', '.join(['?'] * len(target_cids))
        cursor.execute(
            f'SELECT date, subject_name, user_name, marked_at, status, location_status, company_id FROM LectureAttendance WHERE company_id IN ({placeholders}) ORDER BY id DESC',
            tuple(target_cids)
        )
        lecture_logs = cursor.fetchall()
    finally:
        conn.close()

    wb = Workbook()
    ws = wb.active
    ws.title = 'Subject Attendance Matrix'

    header_fill = PatternFill(start_color='1E3A8A', end_color='1E3A8A', fill_type='solid')
    header_font = Font(name='Arial', size=11, bold=True, color='FFFFFF')
    green_fill = PatternFill(start_color='DCFCE7', end_color='DCFCE7', fill_type='solid')
    red_fill = PatternFill(start_color='FEE2E2', end_color='FEE2E2', fill_type='solid')

    subjects = summary['subjects']
    headers = ['Student Name', 'Department'] + subjects + ['Total Attended', 'Total Conducted', 'Overall %', '75% Eligibility']
    ws.append(headers)

    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal='center', vertical='center')

    for stu in summary['students']:
        row_vals = [stu['name'], stu['branch_name']]
        for sname in subjects:
            sb = stu['subjects'].get(sname)
            row_vals.append(f"{sb['attended']}/{sb['total']} ({sb['percentage']}%)" if sb else '-')
        status_label = 'No Lectures' if stu['total_conducted'] == 0 else ('Below 75% Alert' if stu['below_75'] else 'Eligible (>=75%)')
        row_vals.extend([stu['total_attended'], stu['total_conducted'], f"{stu['overall_pct']}%", status_label])
        ws.append(row_vals)

        last_row = ws.max_row
        elig_cell = ws.cell(row=last_row, column=len(headers))
        if stu['total_conducted'] > 0:
            elig_cell.fill = red_fill if stu['below_75'] else green_fill

    # Sheet 2: Detailed Lecture Scan Log
    ws_log = wb.create_sheet(title='Lecture Scan Log')
    log_headers = ['Date', 'Department', 'Subject', 'Student Name', 'Marked At', 'Status', 'Location']
    ws_log.append(log_headers)
    for col_idx in range(1, len(log_headers) + 1):
        cell = ws_log.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal='center', vertical='center')

    for lg in lecture_logs:
        ws_log.append([
            lg['date'],
            branch_map.get(lg['company_id'], 'Department'),
            lg['subject_name'],
            lg['user_name'],
            format_time_ist(lg['marked_at'], include_seconds=False),
            lg['status'],
            lg['location_status'],
        ])

    for sheet in (ws, ws_log):
        for col in sheet.columns:
            max_len = max((len(str(c.value or '')) for c in col), default=10)
            sheet.column_dimensions[col[0].column_letter].width = min(max(max_len + 4, 14), 34)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    today_tag = get_ist_now().strftime('%Y-%m-%d')
    return send_file(
        output,
        as_attachment=True,
        download_name=f"{company_name.replace(' ', '_')}_Classroom_Attendance_{today_tag}.xlsx",
        mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )
