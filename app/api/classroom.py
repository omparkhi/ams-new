import io
import os
import logging
import urllib.parse
from datetime import datetime, timedelta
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


def _resolve_lecture_scan_photo_url(ucid, uname, session_id=None, date_str=None, allow_date_fallback=True):
    """
    Return URL-encoded real-time scan snapshot for a specific lecture session.
    Strictly returns None when the student has not scanned via camera for that session/subject
    (never falls back to enrollment profile photo).
    """
    if session_id is not None:
        sess_snap = f"{ucid}_{uname}_sess_{session_id}.jpg"
        if os.path.exists(os.path.join(TEMP_CHECKIN_IMAGES_DIR, sess_snap)):
            return f"/api/attendance/snapshot/{urllib.parse.quote(sess_snap)}"

    if allow_date_fallback and date_str:
        date_slug = str(date_str).replace('/', '-')
        date_snap = f"{ucid}_{uname}_{date_slug}.jpg"
        if os.path.exists(os.path.join(TEMP_CHECKIN_IMAGES_DIR, date_snap)):
            return f"/api/attendance/snapshot/{urllib.parse.quote(date_snap)}"

    return None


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


def _resolve_target_scope(cursor, current_user, requested_branch_id='', requested_department_id=''):
    """
    Returns (target_cids, branch_map, is_master, primary_write_cid).
    Ensures class/branch admins can only access their own class, while master admins
    can inspect all classes, filter by department (dept:<id> or department_id), or filter by a single class.
    """
    company_id = current_user.get('company_id')
    is_master, caller_row = _is_master_admin(cursor, company_id, current_user)
    caller_name = (caller_row.get('Branch Name') or caller_row.get('Company Name') or 'Department') if caller_row else company_id

    if not is_master:
        return [company_id], {company_id: caller_name}, False, company_id

    cursor.execute(
        'SELECT "Company ID", "Branch Name", "Company Name", "Attendance Mode", "Department ID" FROM Companies WHERE "Parent Company ID" = ?',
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
    req_did = (str(requested_department_id or '') or (request.args.get('department_id', '') if request else '')).strip()
    if req_bid.lower().startswith('dept:') and not req_did:
        req_did = req_bid.split(':', 1)[1].strip()
        req_bid = ''

    if req_bid and req_bid.upper() != 'ALL':
        if req_bid == company_id or req_bid in child_ids:
            return [req_bid], branch_map, True, req_bid

    if req_did and req_did.lower() not in ('all', 'none', 'null'):
        try:
            did_int = int(req_did)
            dept_cids = [c['Company ID'] for c in children if c.get('Department ID') == did_int]
            if dept_cids:
                return dept_cids, branch_map, True, dept_cids[0]
            return ['__NO_MATCH__'], branch_map, True, company_id
        except ValueError:
            pass

    target_cids = child_ids if child_ids else [company_id]
    write_cid = child_ids[0] if len(child_ids) == 1 else company_id
    return target_cids, branch_map, True, write_cid


def _resolve_default_buffer_minutes(cursor, company_id):
    """Return configured Default Buffer Minutes (0 = unlimited, 0..60) for a classroom/college."""
    if not cursor or not company_id:
        return 0
    cursor.execute(
        'SELECT "Default Buffer Minutes", "Parent Company ID" FROM Companies WHERE "Company ID" = ?',
        (company_id,)
    )
    row = cursor.fetchone()
    if not row:
        return 0
    raw_buf = row.get('Default Buffer Minutes')
    if raw_buf is None and row.get('Parent Company ID'):
        cursor.execute(
            'SELECT "Default Buffer Minutes" FROM Companies WHERE "Company ID" = ?',
            (row.get('Parent Company ID'),)
        )
        prow = cursor.fetchone()
        if prow:
            raw_buf = prow.get('Default Buffer Minutes')
    try:
        return min(60, max(0, int(raw_buf or 0)))
    except (TypeError, ValueError):
        return 0


def _enrich_session_buffer(sess_dict):
    """Attach computed buffer_remaining_seconds and buffer_expired fields to a session dict."""
    if not sess_dict:
        return sess_dict
    buf_mins = int(sess_dict.get('buffer_minutes') or 0)
    exp_raw = (sess_dict.get('buffer_expires_at') or '').strip()
    sess_dict['buffer_minutes'] = buf_mins
    sess_dict['buffer_expires_at'] = exp_raw
    if buf_mins > 0 and exp_raw:
        try:
            now_ist = get_ist_now()
            exp_dt = datetime.fromisoformat(exp_raw)
            if exp_dt.tzinfo is None:
                exp_dt = now_ist.tzinfo.localize(exp_dt) if hasattr(now_ist.tzinfo, 'localize') else exp_dt.replace(tzinfo=now_ist.tzinfo)
            rem = int((exp_dt - now_ist).total_seconds())
            sess_dict['buffer_remaining_seconds'] = max(0, rem)
            sess_dict['buffer_expired'] = bool(rem <= 0)
            return sess_dict
        except Exception:
            pass
    sess_dict['buffer_remaining_seconds'] = None
    sess_dict['buffer_expired'] = False
    return sess_dict


def _get_active_session_for_company(cursor, company_id):
    cursor.execute("""
        SELECT id, company_id, subject_id, subject_name, date, started_at, ended_at, is_active,
               location_id, location_name, buffer_minutes, buffer_expires_at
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
    return _enrich_session_buffer(d)


def _get_scope_locations(cursor, company_id):
    """Fetch saved rooms/labs for company_id and any shared rooms on its Parent Company ID."""
    parent_id = None
    cursor.execute('SELECT "Parent Company ID" FROM Companies WHERE "Company ID" = ?', (company_id,))
    crow = cursor.fetchone()
    if crow:
        parent_id = crow.get('Parent Company ID')

    if parent_id:
        cursor.execute("""
            SELECT id, company_id, name, latitude, longitude, radius
            FROM ClassroomLocations
            WHERE company_id IN (?, ?)
            ORDER BY CASE WHEN company_id = ? THEN 0 ELSE 1 END, id ASC
        """, (company_id, parent_id, company_id))
    else:
        cursor.execute("""
            SELECT id, company_id, name, latitude, longitude, radius
            FROM ClassroomLocations
            WHERE company_id = ?
            ORDER BY id ASC
        """, (company_id,))

    locs = []
    for r in cursor.fetchall():
        locs.append({
            'id': r['id'],
            'company_id': r['company_id'],
            'name': r['name'],
            'latitude': float(r['latitude']),
            'longitude': float(r['longitude']),
            'radius': int(r['radius'] or 30),
            'is_shared': bool(parent_id and r['company_id'] == parent_id),
        })
    return locs


def _resolve_lecture_location(cursor, write_cid, raw_location_id):
    """
    Resolve (location_id, location_name) from frontend selection:
    - None / '' / 'default' -> (None, '')
    - 'any' or 0 -> (0, 'Any Saved Room / Lab')
    - int > 0 -> matching ClassroomLocations row in scope
    """
    if raw_location_id is None or str(raw_location_id).strip() in ('', 'default'):
        return None, ''
    if str(raw_location_id).strip().lower() == 'any' or str(raw_location_id).strip() == '0':
        return 0, 'Any Saved Room / Lab'
    try:
        loc_id = int(raw_location_id)
    except (TypeError, ValueError):
        return None, ''

    for loc in _get_scope_locations(cursor, write_cid):
        if loc['id'] == loc_id:
            return loc['id'], loc['name']
    return None, ''


def resolve_eligibility_policy(cursor, company_id):
    """
    Returns (min_pct: int, eligibility_mode: 'individual' | 'overall') for a classroom/college.
    """
    min_pct = 75
    mode = 'individual'
    if not cursor or not company_id:
        return min_pct, mode
    cursor.execute(
        'SELECT "Min Attendance Pct", "Eligibility Mode", "Parent Company ID" FROM Companies WHERE "Company ID" = ?',
        (company_id,)
    )
    row = cursor.fetchone()
    if row:
        raw_pct = row.get('Min Attendance Pct')
        raw_mode = row.get('Eligibility Mode')
        parent_id = row.get('Parent Company ID')
        if raw_pct is None and parent_id:
            cursor.execute(
                'SELECT "Min Attendance Pct", "Eligibility Mode" FROM Companies WHERE "Company ID" = ?',
                (parent_id,)
            )
            prow = cursor.fetchone()
            if prow:
                raw_pct = prow.get('Min Attendance Pct')
                if not raw_mode:
                    raw_mode = prow.get('Eligibility Mode')
        try:
            if raw_pct is not None:
                min_pct = min(100, max(50, int(raw_pct)))
        except (TypeError, ValueError):
            min_pct = 75
        if raw_mode and str(raw_mode).strip().lower() == 'overall':
            mode = 'overall'
    return min_pct, mode


def lectures_needed_for_pct(attended, total, threshold_pct=75):
    """
    Minimum consecutive lectures a student must attend to reach threshold_pct.
    Returns 0 if already eligible (or total == 0), or None if threshold_pct >= 100 and a class was missed.
    """
    if total <= 0 or (attended / total) * 100.0 >= threshold_pct:
        return 0
    if threshold_pct >= 100:
        return None
    num = int(threshold_pct) * int(total) - 100 * int(attended)
    den = 100 - int(threshold_pct)
    return max(0, (num + den - 1) // den)


def evaluate_student_eligibility(subject_items, overall_pct, total_conducted, min_pct=75, mode='individual'):
    """
    Evaluate eligibility across subjects and overall attendance.
    Returns (is_below_threshold: bool, short_subjects: list[str], short_subject_names: list[str]).
    """
    short_subjects = []
    short_subject_names = []
    for item in subject_items:
        tot = int(item.get('total') or 0)
        pct = float(item.get('percentage') or 0.0)
        sname = item.get('subject_name') or item.get('name') or ''
        if tot > 0 and pct < min_pct:
            short_subjects.append(f"{sname} ({pct}%)")
            short_subject_names.append(sname)

    if total_conducted <= 0:
        return False, short_subjects, short_subject_names
    if mode == 'overall':
        return bool(overall_pct < min_pct), short_subjects, short_subject_names
    return bool(len(short_subject_names) > 0 or overall_pct < min_pct), short_subjects, short_subject_names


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
            'min_attendance_pct': 75,
            'eligibility_mode': 'individual',
        }

    min_pct, eligibility_mode = resolve_eligibility_policy(cursor, target_cids[0])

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
        f"SELECT subject_name, COUNT(DISTINCT user_name) as cnt FROM LectureAttendance WHERE company_id IN ({placeholders}) AND date = ? AND COALESCE(status, 'Present') IN ('Present', 'Excused') GROUP BY subject_name",
        tuple(target_cids + [today_dmy])
    )
    today_present_by_subj = {r['subject_name']: int(r['cnt'] or 0) for r in cursor.fetchall()}

    # Student attendance counts per (company_id, user_name, subject_name)
    cursor.execute(
        f"SELECT company_id, user_name, subject_name, COUNT(*) as cnt FROM LectureAttendance WHERE company_id IN ({placeholders}) AND COALESCE(status, 'Present') IN ('Present', 'Excused') GROUP BY company_id, user_name, subject_name",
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
                is_sub_short = bool(tot > 0 and pct < min_pct)
                subj_breakdown[sname] = {
                    'subject_name': sname,
                    'attended': att,
                    'total': tot,
                    'percentage': pct,
                    'below_threshold': is_sub_short,
                    'lectures_needed': lectures_needed_for_pct(att, tot, min_pct) if is_sub_short else 0,
                }
                stu_attended += att
                stu_total += tot

        overall_pct = round((stu_attended / stu_total) * 100, 1) if stu_total > 0 else 0.0
        below_75, short_subjects, short_subject_names = evaluate_student_eligibility(
            subj_breakdown.values(),
            overall_pct,
            stu_total,
            min_pct=min_pct,
            mode=eligibility_mode,
        )
        if below_75:
            defaulter_count += 1
        if stu_total > 0:
            pct_sum += overall_pct
            pct_counted += 1

        prof_name = f"{ucid}_{uname}_profile.jpg"
        prof_url = (
            f"/api/attendance/snapshot/{urllib.parse.quote(prof_name)}"
            if os.path.exists(os.path.join(TEMP_CHECKIN_IMAGES_DIR, prof_name))
            else None
        )

        students_summary.append({
            'name': uname,
            'company_id': ucid,
            'branch_name': branch_map.get(ucid, 'Department'),
            'avatar_url': prof_url,
            'subjects': subj_breakdown,
            'total_attended': stu_attended,
            'total_conducted': stu_total,
            'overall_pct': overall_pct,
            'below_75': below_75,
            'short_subjects': short_subjects,
            'short_subject_names': short_subject_names,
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
                    if sb['percentage'] < min_pct:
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
        'min_attendance_pct': min_pct,
        'eligibility_mode': eligibility_mode,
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
                f'SELECT id, company_id, subject_id, subject_name, date, started_at, ended_at, is_active, location_id, location_name, buffer_minutes, buffer_expires_at FROM LectureSessions WHERE company_id IN ({placeholders}) AND is_active = 1 ORDER BY id DESC LIMIT 1',
                tuple(target_cids)
            )
            r = cursor.fetchone()
            if r:
                active_session = dict(r)
                active_session['started_at_formatted'] = format_time_ist(active_session.get('started_at', ''), include_seconds=False)
                active_session = _enrich_session_buffer(active_session)

        cursor.execute(
            f'SELECT id, company_id, subject_id, subject_name, date, started_at, ended_at, is_active, location_id, location_name FROM LectureSessions WHERE company_id IN ({placeholders}) AND date = ? ORDER BY id DESC',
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
    if current_user.get('role') == 'master_admin' or current_user.get('account_type') == 'master_admin':
        return jsonify({'error': 'Super Admin cannot start lectures. Only class coordinators/faculty can start lectures.'}), 403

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

        loc_id, loc_name = _resolve_lecture_location(cursor, write_cid, data.get('location_id'))
        raw_buf = data.get('buffer_minutes')
        if raw_buf is not None and str(raw_buf).strip() != '':
            try:
                buf_mins = min(60, max(0, int(raw_buf)))
            except (TypeError, ValueError):
                buf_mins = 0
        else:
            buf_mins = _resolve_default_buffer_minutes(cursor, write_cid)
        buf_expires = (now + timedelta(minutes=buf_mins)).isoformat() if buf_mins > 0 else ''

        # Auto-close any active lecture session for this department
        cursor.execute(
            'UPDATE LectureSessions SET is_active = 0, ended_at = ? WHERE company_id = ? AND is_active = 1',
            (time_str, write_cid)
        )

        cursor.execute("""
            INSERT INTO LectureSessions (
                company_id, subject_id, subject_name, date, started_at, ended_at,
                is_active, location_id, location_name, buffer_minutes, buffer_expires_at
            )
            VALUES (?, ?, ?, ?, ?, '', 1, ?, ?, ?, ?)
            RETURNING id, company_id, subject_id, subject_name, date, started_at, is_active,
                      location_id, location_name, buffer_minutes, buffer_expires_at
        """, (write_cid, subj_row['id'], subj_row['name'], today, time_str, loc_id, loc_name, buf_mins, buf_expires))
        new_sess = dict(cursor.fetchone())
        new_sess['started_at_formatted'] = format_time_ist(time_str, include_seconds=False)
        _enrich_session_buffer(new_sess)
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


@api_bp.route('/classroom/sessions/active/location', methods=['PATCH'])
@token_required
def switch_active_lecture_location(current_user):
    """Switch the Room / Lab geofence target for the currently running live lecture."""
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Faculty or Admin access required.'}), 403
    if current_user.get('role') == 'master_admin' or current_user.get('account_type') == 'master_admin':
        return jsonify({'error': 'Only class coordinators/faculty can modify active lectures.'}), 403

    data = request.get_json(silent=True) or {}
    requested_branch = data.get('branch_id', '')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        _, _, _, write_cid = _resolve_target_scope(cursor, current_user, requested_branch)
        loc_id, loc_name = _resolve_lecture_location(cursor, write_cid, data.get('location_id'))

        cursor.execute(
            'UPDATE LectureSessions SET location_id = ?, location_name = ? WHERE company_id = ? AND is_active = 1 RETURNING id, subject_name, location_id, location_name',
            (loc_id, loc_name, write_cid)
        )
        updated = cursor.fetchone()
        if not updated:
            return jsonify({'error': 'No active lecture found to switch room.'}), 404
        conn.commit()
        return jsonify({
            'success': True,
            'message': f"Updated active lecture room to {loc_name or 'Primary Classroom'}.",
            'session': dict(updated),
        }), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to update room location: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/classroom/locations', methods=['GET'])
@token_required
def list_classroom_locations(current_user):
    requested_branch = request.args.get('branch_id', '')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        _, _, is_master, write_cid = _resolve_target_scope(cursor, current_user, requested_branch)
        if is_master and (not requested_branch or str(requested_branch).strip().lower() == 'all'):
            locs = _get_scope_locations(cursor, current_user.get('company_id'))
            # If Master Admin has child rooms too, include them cleanly when viewing All
            if write_cid != current_user.get('company_id'):
                seen = {x['id'] for x in locs}
                for cl in _get_scope_locations(cursor, write_cid):
                    if cl['id'] not in seen:
                        cl['is_shared'] = False
                        locs.append(cl)
        else:
            locs = _get_scope_locations(cursor, write_cid)
        return jsonify({'locations': locs}), 200
    finally:
        conn.close()


@api_bp.route('/classroom/locations', methods=['POST'])
@token_required
def save_classroom_location(current_user):
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Faculty or Admin access required.'}), 403

    data = request.get_json(silent=True) or {}
    name = (data.get('name') or '').strip()
    requested_branch = data.get('branch_id', '')
    if not name:
        return jsonify({'error': 'Room or lab name is required.'}), 400

    try:
        lat_val = float(data.get('latitude'))
        lon_val = float(data.get('longitude'))
        if not (-90.0 <= lat_val <= 90.0) or not (-180.0 <= lon_val <= 180.0):
            return jsonify({'error': 'Latitude (-90..90) and Longitude (-180..180) must be valid coordinates.'}), 400
    except (TypeError, ValueError):
        return jsonify({'error': 'Valid GPS latitude and longitude are required.'}), 400

    try:
        rad_val = min(500, max(3, int(data.get('radius') or 30)))
    except (TypeError, ValueError):
        rad_val = 30

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        _, _, is_master, write_cid = _resolve_target_scope(cursor, current_user, requested_branch)
        owner_cid = (
            current_user.get('company_id')
            if (is_master and (not requested_branch or str(requested_branch).strip().lower() == 'all'))
            else write_cid
        )
        cursor.execute("""
            INSERT INTO ClassroomLocations (company_id, name, latitude, longitude, radius)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (company_id, name) DO UPDATE SET
                latitude = excluded.latitude,
                longitude = excluded.longitude,
                radius = excluded.radius
            RETURNING id, company_id, name, latitude, longitude, radius
        """, (owner_cid, name, lat_val, lon_val, rad_val))
        row = cursor.fetchone()
        conn.commit()
        return jsonify({
            'success': True,
            'message': f'Saved location "{name}" ({rad_val}m).',
            'location': {
                'id': row['id'],
                'company_id': row['company_id'],
                'name': row['name'],
                'latitude': float(row['latitude']),
                'longitude': float(row['longitude']),
                'radius': int(row['radius'] or 30),
                'is_shared': False,
            }
        }), 201
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to save location: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/classroom/locations/<int:loc_id>', methods=['DELETE'])
@token_required
def delete_classroom_location(current_user, loc_id):
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Faculty or Admin access required.'}), 403

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        target_cids, _, is_master, _ = _resolve_target_scope(cursor, current_user)
        allowed_cids = list(dict.fromkeys(target_cids + ([current_user.get('company_id')] if is_master else [])))
        placeholders = ', '.join(['?'] * len(allowed_cids))
        cursor.execute(
            f'DELETE FROM ClassroomLocations WHERE id = ? AND company_id IN ({placeholders})',
            tuple([loc_id] + allowed_cids)
        )
        conn.commit()
        if cursor.rowcount == 0:
            return jsonify({'error': 'Location not found or cannot delete shared college-level room from department view.'}), 404
        return jsonify({'success': True, 'message': 'Location deleted.'}), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to delete location: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/classroom/sessions/extend', methods=['POST'])
@token_required
def extend_active_lecture_buffer(current_user):
    """Extend (or open) the mobile punch buffer window for the currently live lecture."""
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Faculty or Admin access required.'}), 403
    if current_user.get('role') == 'master_admin' or current_user.get('account_type') == 'master_admin':
        return jsonify({'error': 'Only class coordinators/faculty can modify active lectures.'}), 403

    data = request.get_json(silent=True) or {}
    requested_branch = data.get('branch_id', '')
    try:
        add_mins = min(60, max(1, int(data.get('add_minutes') or 2)))
    except (TypeError, ValueError):
        add_mins = 2

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        _, _, _, write_cid = _resolve_target_scope(cursor, current_user, requested_branch)
        active = _get_active_session_for_company(cursor, write_cid)
        if not active:
            return jsonify({'error': 'No active lecture found to extend.'}), 404

        now_ist = get_ist_now()
        base_dt = now_ist
        exp_raw = (active.get('buffer_expires_at') or '').strip()
        if exp_raw:
            try:
                cur_exp = datetime.fromisoformat(exp_raw)
                if cur_exp.tzinfo is None:
                    cur_exp = now_ist.tzinfo.localize(cur_exp) if hasattr(now_ist.tzinfo, 'localize') else cur_exp.replace(tzinfo=now_ist.tzinfo)
                if cur_exp > now_ist:
                    base_dt = cur_exp
            except Exception:
                base_dt = now_ist

        new_exp = base_dt + timedelta(minutes=add_mins)
        new_buf_mins = int(active.get('buffer_minutes') or 0)
        new_buf_mins = add_mins if new_buf_mins == 0 else min(60, new_buf_mins + add_mins)

        cursor.execute(
            '''
            UPDATE LectureSessions
            SET buffer_minutes = ?, buffer_expires_at = ?
            WHERE id = ?
            RETURNING id, company_id, subject_id, subject_name, date, started_at, ended_at,
                      is_active, location_id, location_name, buffer_minutes, buffer_expires_at
            ''',
            (new_buf_mins, new_exp.isoformat(), active['id'])
        )
        updated = dict(cursor.fetchone())
        updated['started_at_formatted'] = format_time_ist(updated.get('started_at', ''), include_seconds=False)
        _enrich_session_buffer(updated)
        conn.commit()
        return jsonify({
            'success': True,
            'message': f"Attendance window extended by +{add_mins} minute(s).",
            'session': updated,
        }), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to extend window: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/classroom/sessions/<int:session_id>', methods=['DELETE'])
@token_required
def delete_lecture_session(current_user, session_id):
    """Delete a lecture session (e.g. accidental test lecture) and cascade its punches."""
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Faculty or Admin access required.'}), 403

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        target_cids, _, _, _ = _resolve_target_scope(cursor, current_user)
        placeholders = ', '.join(['?'] * len(target_cids))
        cursor.execute(
            f'DELETE FROM LectureAttendance WHERE session_id = ? AND company_id IN ({placeholders})',
            tuple([session_id] + target_cids)
        )
        cursor.execute(
            f'DELETE FROM LectureSessions WHERE id = ? AND company_id IN ({placeholders})',
            tuple([session_id] + target_cids)
        )
        deleted_rows = cursor.rowcount
        conn.commit()
        if deleted_rows == 0:
            return jsonify({'error': 'Lecture session not found or unauthorized.'}), 404
        return jsonify({
            'success': True,
            'deleted_session_id': session_id,
            'message': 'Lecture session deleted.'
        }), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to delete lecture session: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/classroom/sessions/<int:session_id>/roster', methods=['GET'])
@token_required
def get_session_roll_call_roster(current_user, session_id):
    """Return full student roster and current status for a specific lecture session."""
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        target_cids, branch_map, _, _ = _resolve_target_scope(cursor, current_user)
        placeholders = ', '.join(['?'] * len(target_cids))
        cursor.execute(
            f'SELECT id, company_id, subject_id, subject_name, date, started_at, ended_at, is_active, location_name, buffer_minutes, buffer_expires_at FROM LectureSessions WHERE id = ? AND company_id IN ({placeholders})',
            tuple([session_id] + target_cids)
        )
        sess = cursor.fetchone()
        if not sess:
            return jsonify({'error': 'Lecture session not found.'}), 404
        sess_dict = _enrich_session_buffer(dict(sess))
        sess_dict['started_at_formatted'] = format_time_ist(sess_dict.get('started_at', ''), include_seconds=False)

        cursor.execute(
            'SELECT "User Name" FROM Users WHERE "Company ID" = ? ORDER BY "User Name" ASC',
            (sess_dict['company_id'],)
        )
        students = [r['User Name'] for r in cursor.fetchall()]

        cursor.execute(
            'SELECT user_name, status, marked_at, location_status, marked_by, adjustment_reason FROM LectureAttendance WHERE session_id = ?',
            (session_id,)
        )
        att_map = {r['user_name']: dict(r) for r in cursor.fetchall()}

        roster = []
        counts = {'Present': 0, 'Excused': 0, 'Absent': 0, 'Not Marked': 0}
        ucid = sess_dict['company_id']
        for sname in students:
            rec = att_map.get(sname)
            st_val = (rec.get('status') or 'Present') if rec else 'Not Marked'
            counts[st_val] = counts.get(st_val, 0) + 1
            was_scanned = bool(rec and st_val in ('Present', 'Excused') and not (rec.get('marked_by') or '').strip())
            snap_url = (
                _resolve_lecture_scan_photo_url(
                    ucid,
                    sname,
                    session_id=session_id,
                    date_str=sess_dict.get('date'),
                    allow_date_fallback=was_scanned,
                )
                if (rec and st_val in ('Present', 'Excused'))
                else None
            )
            roster.append({
                'name': sname,
                'status': st_val,
                'marked_at': format_time_ist(rec['marked_at'], include_seconds=False) if rec and rec.get('marked_at') else '',
                'location_status': rec.get('location_status', '') if rec else '',
                'marked_by': rec.get('marked_by', '') if rec else '',
                'adjustment_reason': rec.get('adjustment_reason', '') if rec else '',
                'snapshot_url': snap_url,
            })

        return jsonify({
            'session': sess_dict,
            'branch_name': branch_map.get(sess_dict['company_id'], 'Department'),
            'roster': roster,
            'summary': {
                'total_students': len(roster),
                'present': counts['Present'],
                'excused': counts['Excused'],
                'absent': counts['Absent'],
                'unmarked': counts['Not Marked'],
            },
        }), 200
    finally:
        conn.close()


@api_bp.route('/classroom/attendance/manual', methods=['POST'])
@token_required
def manual_adjust_lecture_attendance(current_user):
    """Allow faculty/admin to manually mark Present, Excused (OD/Medical), or Absent for a student."""
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Faculty or Admin access required.'}), 403

    data = request.get_json(silent=True) or {}
    session_id = data.get('session_id')
    user_name = (data.get('user_name') or data.get('name') or '').strip()
    raw_status = (data.get('status') or '').strip().lower()
    reason = (data.get('reason') or '').strip()[:250]

    status_map = {
        'present': 'Present',
        'excused': 'Excused',
        'od': 'Excused',
        'absent': 'Absent',
    }
    if not session_id or not user_name or raw_status not in status_map:
        return jsonify({'error': 'Valid session_id, user_name, and status (Present/Excused/Absent) are required.'}), 400
    norm_status = status_map[raw_status]

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        target_cids, _, _, _ = _resolve_target_scope(cursor, current_user)
        placeholders = ', '.join(['?'] * len(target_cids))
        cursor.execute(
            f'SELECT id, company_id, subject_id, subject_name, date FROM LectureSessions WHERE id = ? AND company_id IN ({placeholders})',
            tuple([int(session_id)] + target_cids)
        )
        sess = cursor.fetchone()
        if not sess:
            return jsonify({'error': 'Lecture session not found or unauthorized.'}), 404

        cursor.execute(
            'SELECT 1 FROM Users WHERE "Company ID" = ? AND "User Name" = ?',
            (sess['company_id'], user_name)
        )
        if not cursor.fetchone():
            return jsonify({'error': f'Student "{user_name}" not found in this department.'}), 404

        now_time = get_ist_now().strftime('%H:%M:%S')
        faculty_actor = (current_user.get('username') or 'Faculty').strip()
        loc_tag = 'Manual - Faculty'

        cursor.execute("""
            INSERT INTO LectureAttendance (
                session_id, company_id, subject_id, subject_name, user_name,
                date, marked_at, status, location_status, marked_by, adjustment_reason
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (session_id, user_name) DO UPDATE SET
                status = excluded.status,
                marked_at = excluded.marked_at,
                location_status = excluded.location_status,
                marked_by = excluded.marked_by,
                adjustment_reason = excluded.adjustment_reason
        """, (
            sess['id'], sess['company_id'], sess['subject_id'], sess['subject_name'],
            user_name, sess['date'], now_time, norm_status, loc_tag, faculty_actor, reason
        ))
        conn.commit()
        return jsonify({
            'success': True,
            'message': f'{user_name} marked as {norm_status} for {sess["subject_name"]}.',
            'status': norm_status,
            'marked_by': faculty_actor,
            'adjustment_reason': reason,
        }), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to update attendance: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/classroom/sessions/end', methods=['POST'])
@token_required
def end_lecture_session(current_user):
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Faculty or Admin access required.'}), 403
    if current_user.get('role') == 'master_admin' or current_user.get('account_type') == 'master_admin':
        return jsonify({'error': 'Only class coordinators/faculty can end lectures.'}), 403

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
                   la.location_status, la.punch_distance_meters, la.marked_by, la.adjustment_reason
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
            row_status = row['status'] or 'Present'
            if active_session and row['session_id'] == active_session['id'] and row_status in ('Present', 'Excused'):
                active_present += 1

            was_scanned = bool(row_status in ('Present', 'Excused') and not (row.get('marked_by') or '').strip())
            records.append({
                'id': row['id'],
                'session_id': row['session_id'],
                'name': uname,
                'company_id': ucid,
                'branch_name': branch_map.get(ucid, 'Department'),
                'subject_name': row['subject_name'],
                'date': row['date'],
                'marked_at': format_time_ist(row['marked_at'], include_seconds=False),
                'status': row_status,
                'location_status': row['location_status'] or 'Verified',
                'punch_distance_meters': row['punch_distance_meters'],
                'marked_by': row.get('marked_by') or '',
                'adjustment_reason': row.get('adjustment_reason') or '',
                'snapshot_url': (
                    _resolve_lecture_scan_photo_url(
                        ucid,
                        uname,
                        session_id=row['session_id'],
                        date_str=row['date'],
                        allow_date_fallback=was_scanned,
                    )
                    if row_status in ('Present', 'Excused')
                    else None
                ),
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
    min_pct = summary.get('min_attendance_pct', 75)
    elig_mode = summary.get('eligibility_mode', 'individual')
    headers = ['Student Name', 'Department'] + subjects + ['Total Attended', 'Total Conducted', 'Overall %', f'{min_pct}% Eligibility']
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
        short_list = stu.get('short_subjects') or []
        if stu['total_conducted'] == 0:
            status_label = 'No Lectures'
        elif elig_mode == 'individual' and short_list:
            status_label = f"Short: {', '.join(short_list)}"
        elif stu['below_75']:
            status_label = f'Below {min_pct}% Alert'
        else:
            status_label = f'Eligible (All >= {min_pct}%)' if elig_mode == 'individual' else f'Eligible (>={min_pct}%)'
        row_vals.extend([stu['total_attended'], stu['total_conducted'], f"{stu['overall_pct']}%", status_label])
        ws.append(row_vals)

        last_row = ws.max_row
        # Highlight each individual subject cell below threshold in red
        for s_idx, sname in enumerate(subjects):
            sb = stu['subjects'].get(sname)
            if sb and sb.get('total', 0) > 0:
                sub_cell = ws.cell(row=last_row, column=3 + s_idx)
                sub_cell.fill = red_fill if sb.get('percentage', 0) < min_pct else green_fill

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
