import os
import io
from datetime import datetime, timedelta
from flask import request, jsonify, send_file
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Font, Alignment
from openpyxl.utils import get_column_letter

from app.utils.db_utils import get_db_connection
from app.utils.attendance_utils import (
    read_attendance_from_db,
    update_attendance_in_db,
    calculate_hours,
    calculate_working_days,
    get_ist_now,
    log_attendance,
    format_time_ist,
    get_company_attendance_policy,
    evaluate_checkout_policy,
    reconcile_missed_checkouts,
    classify_day_grade,
    parse_record_date,
    TEMP_CHECKIN_IMAGES_DIR
)
from .auth import token_required
from . import api_bp


def _get_scoped_companies(conn, current_user, requested_branch_id=None, requested_dept_id=None):
    """Resolve accessible company IDs and branch display names for Single or Master Admin."""
    company_id = current_user.get('company_id')
    cursor = conn.cursor()
    cursor.execute('SELECT "Role", "Account Type", "Company Name" FROM Companies WHERE "Company ID" = ?', (company_id,))
    caller_comp = cursor.fetchone()
    is_master = bool(caller_comp and (caller_comp['Role'] == 'master_admin' or caller_comp['Account Type'] == 'multi_branch'))

    target_ids = [company_id]
    branch_map = {company_id: caller_comp['Company Name'] if caller_comp else 'Headquarters'}

    branch_id = (requested_branch_id or '').strip()
    dept_id_arg = (requested_dept_id or '').strip()
    if branch_id.lower().startswith('dept:') and not dept_id_arg:
        dept_id_arg = branch_id.split(':', 1)[1].strip()
        branch_id = ''

    if is_master:
        cursor.execute(
            'SELECT "Company ID", "Branch Name", "Company Name", "Department ID" FROM Companies WHERE "Parent Company ID" = ?',
            (company_id,)
        )
        child_branches = cursor.fetchall()
        for b in child_branches:
            b_cid = b['Company ID']
            branch_map[b_cid] = b['Branch Name'] or b['Company Name'] or f"Branch #{b_cid}"

        if branch_id and branch_id != 'all':
            if branch_id in branch_map:
                target_ids = [branch_id]
        elif dept_id_arg and dept_id_arg.lower() != 'all':
            try:
                did_int = int(dept_id_arg)
                target_ids = [b['Company ID'] for b in child_branches if b.get('Department ID') == did_int] or ['__NO_MATCH__']
            except ValueError:
                target_ids = [company_id] + [b['Company ID'] for b in child_branches]
        else:
            target_ids = [company_id] + [b['Company ID'] for b in child_branches]

    return target_ids, branch_map, is_master


@api_bp.route('/attendance/today', methods=['GET'])
@token_required
def get_today_attendance(current_user):
    """
    Returns roster and aggregate stats for today or any selected previous date (?date=YYYY-MM-DD).
    Supports multi-branch roll-up, department filter, or branch filtering for Master Admins.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    company_id = current_user.get('company_id')
    now = get_ist_now()

    raw_date = (request.args.get('date') or '').strip()
    parsed_date = parse_record_date(raw_date) if raw_date else now.date()
    if raw_date and not parsed_date:
        return jsonify({'error': 'Invalid date format. Use YYYY-MM-DD or DD/MM/YYYY.'}), 400

    target_dmy = parsed_date.strftime('%d/%m/%Y')
    target_ymd = parsed_date.strftime('%Y-%m-%d')

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()
        target_ids, branch_map, _ = _get_scoped_companies(
            conn,
            current_user,
            request.args.get('branch_id'),
            request.args.get('department_id')
        )

        # Reconcile past open check-ins before building roster
        reconcile_missed_checkouts(target_ids)

        placeholders = ', '.join(['?'] * len(target_ids))
        cursor.execute(
            f'SELECT "User Name", "Company ID" FROM Users WHERE "Company ID" IN ({placeholders}) ORDER BY "User Name" ASC',
            tuple(target_ids)
        )
        users_list = cursor.fetchall()

        # Single-date SQL fetch (includes both clean_id variants)
        att_ids = []
        for cid in target_ids:
            att_ids.append(cid)
            clean_cid = cid.replace(' ', '_')
            if clean_cid != cid:
                att_ids.append(clean_cid)
        att_placeholders = ', '.join(['?'] * len(att_ids))
        cursor.execute(
            f"""
            SELECT company_id, user_name, date, in_time, out_time, status, expected_checkout,
                   hours, day_status, punch_distance_meters, punch_ip, location_status,
                   checkin_flag, checkout_status
            FROM AttendanceRecords
            WHERE company_id IN ({att_placeholders}) AND date IN (?, ?)
            """,
            tuple(att_ids) + (target_dmy, target_ymd)
        )
        date_rows = cursor.fetchall()
    finally:
        conn.close()

    att_lookup = {}
    for r in date_rows:
        att_lookup[(r['company_id'], r['user_name'])] = r

    import urllib.parse
    roster = []
    present_count = 0
    half_day_count = 0
    missed_checkout_count = 0
    absent_count = 0
    completed_count = 0

    for u in users_list:
        name = u['User Name']
        cid = u['Company ID']
        rec = att_lookup.get((cid, name)) or att_lookup.get((cid.replace(' ', '_'), name))

        checkin, checkout, status, hours, day_status = '', '', 'Absent', '0', 'Absent'
        checkin_flag, checkout_status = 'On Time', 'Normal'
        loc_status, dist_m, p_ip = 'Verified', None, ''
        allow_checkout = False

        if rec:
            checkin = rec.get('in_time') or ''
            checkout = rec.get('out_time') or ''
            status = rec.get('status') or 'Absent'
            hours = rec.get('hours') or '0'
            day_status = rec.get('day_status') or ('Present' if checkin else 'Absent')
            checkin_flag = rec.get('checkin_flag') or 'On Time'
            checkout_status = rec.get('checkout_status') or 'Normal'
            loc_status = rec.get('location_status') or 'Verified'
            dist_m = rec.get('punch_distance_meters')
            p_ip = rec.get('punch_ip') or ''
            allow_checkout = bool(checkin and not checkout and checkout_status != 'Missed Checkout')

        if checkout_status == 'Missed Checkout':
            missed_checkout_count += 1

        grade = classify_day_grade(status, day_status, checkin)
        if grade in ('P', 'H'):
            present_count += 1
            if grade == 'H':
                half_day_count += 1
            if checkout:
                completed_count += 1
        else:
            absent_count += 1

        snapshot_name = f"{cid}_{name}_{target_dmy.replace('/', '-')}.jpg"
        profile_name = f"{cid}_{name}_profile.jpg"

        has_today_snapshot = os.path.exists(os.path.join(TEMP_CHECKIN_IMAGES_DIR, snapshot_name))
        has_profile = os.path.exists(os.path.join(TEMP_CHECKIN_IMAGES_DIR, profile_name))

        if has_today_snapshot:
            chosen_img = snapshot_name
            has_snapshot = True
        elif has_profile:
            chosen_img = profile_name
            has_snapshot = True
        else:
            chosen_img = None
            has_snapshot = False

        encoded_img = urllib.parse.quote(chosen_img) if chosen_img else None

        roster.append({
            'name': name,
            'date': target_dmy,
            'company_id': cid,
            'branch_name': branch_map.get(cid, 'Headquarters'),
            'checkin': checkin,
            'checkout': checkout,
            'status': status,
            'hours': hours,
            'day_status': day_status,
            'checkin_flag': checkin_flag,
            'checkout_status': checkout_status,
            'allow_checkout': allow_checkout,
            'has_snapshot': has_snapshot,
            'has_today_snapshot': has_today_snapshot,
            'snapshot_url': f"/api/attendance/snapshot/{encoded_img}" if encoded_img else None,
            'location_status': loc_status,
            'punch_distance_meters': dist_m,
            'punch_ip': p_ip
        })

    return jsonify({
        'date': target_dmy,
        'date_iso': target_ymd,
        'company_id': company_id,
        'summary': {
            'total_enrolled': len(users_list),
            'present_today': present_count,
            'half_day_count': half_day_count,
            'missed_checkout_count': missed_checkout_count,
            'absent_today': absent_count,
            'completed_today': completed_count
        },
        'roster': roster
    }), 200


def _resolve_target_company_id(current_user, requested_branch_id):
    """Allow Master Admins to target a child branch they own; otherwise scope to caller company_id."""
    caller_cid = current_user.get('company_id')
    target_cid = (requested_branch_id or '').strip()
    if not target_cid or target_cid == caller_cid:
        return caller_cid

    conn = get_db_connection()
    if not conn:
        return caller_cid
    try:
        cursor = conn.cursor()
        cursor.execute(
            'SELECT 1 FROM Companies WHERE "Company ID" = ? AND "Parent Company ID" = ?',
            (target_cid, caller_cid)
        )
        return target_cid if cursor.fetchone() else caller_cid
    finally:
        conn.close()


@api_bp.route('/attendance/force-checkout', methods=['POST'])
@token_required
def force_checkout(current_user):
    """
    Administrative force check-out for a student/employee (today or a previous missed-checkout date).
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    data = request.get_json(silent=True) or {}
    company_id = _resolve_target_company_id(current_user, data.get('branch_id') or data.get('company_id'))
    name = (data.get('name') or data.get('student_name') or '').strip()

    if not name:
        return jsonify({'error': 'Student name is required.'}), 400

    now = get_ist_now()
    target_date = (data.get('date') or '').strip() or now.strftime('%d/%m/%Y')
    raw_time = (data.get('checkout_time') or '').strip()
    if raw_time:
        time_str = f"{raw_time}:00" if len(raw_time) == 5 else raw_time
    else:
        time_str = now.strftime('%H:%M:%S')

    clean_id = company_id.replace(" ", "_")
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        policy = get_company_attendance_policy(company_id, conn=conn)
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, in_time, out_time, day_status, checkin_flag
            FROM AttendanceRecords
            WHERE (company_id = ? OR company_id = ?)
              AND user_name = ?
              AND date = ?
              AND COALESCE(in_time, '') != ''
            LIMIT 1
        """, (company_id, clean_id, name, target_date))
        rec = cursor.fetchone()
        if not rec:
            return jsonify({'error': f'No check-in found for {name} on {target_date}.'}), 404

        if rec.get('out_time') and not raw_time:
            return jsonify({'error': f'{name} already has a check-out recorded on {target_date}.'}), 400

        hours_worked = calculate_hours(rec['in_time'], time_str) or '0'
        checkin_flag = rec.get('checkin_flag') or ('Late' if rec.get('day_status') == 'Half Day' else 'On Time')
        new_status, new_day_status = evaluate_checkout_policy(checkin_flag, hours_worked, policy)

        cursor.execute("""
            UPDATE AttendanceRecords
            SET out_time = ?, status = ?, hours = ?, day_status = ?,
                checkout_status = 'Admin Regularized', is_auto_closed = 0
            WHERE id = ?
        """, (time_str, new_status, hours_worked, new_day_status, rec['id']))
        conn.commit()

        return jsonify({
            'success': True,
            'message': f'Checkout recorded for {name} at {format_time_ist(time_str)}. Hours: {hours_worked} ({new_day_status}).',
            'checkout_time': format_time_ist(time_str),
            'hours': hours_worked,
            'day_status': new_day_status
        }), 200
    finally:
        conn.close()


@api_bp.route('/attendance/force-checkin', methods=['POST'])
@token_required
def force_checkin(current_user):
    """
    Administrative check-in for a student/employee directly from the dashboard.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    data = request.get_json(silent=True) or {}
    company_id = _resolve_target_company_id(current_user, data.get('branch_id') or data.get('company_id'))
    name = (data.get('name') or data.get('student_name') or '').strip()

    if not name:
        return jsonify({'error': 'Student name is required.'}), 400

    now = get_ist_now()
    time_str = now.strftime('%H:%M:%S')
    success, expected_checkout, day_status = log_attendance(company_id, name, 'checkin', bypass_cutoff=True)
    if success:
        return jsonify({
            'success': True,
            'message': f'Checked in {name} successfully! Expected out: {format_time_ist(expected_checkout)} ({day_status}).',
            'checkin_time': format_time_ist(time_str),
            'expected_checkout': format_time_ist(expected_checkout),
            'day_status': day_status
        }), 200
    return jsonify({'error': expected_checkout or 'Failed to record check-in.'}), 400


@api_bp.route('/attendance/regularize', methods=['POST'])
@token_required
def regularize_attendance(current_user):
    """
    Administrative attendance regularization for today or any past date.
    Allows setting/updating Check-In time, Check-Out time, and explicit Day Status.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403

    data = request.get_json(silent=True) or {}
    company_id = _resolve_target_company_id(current_user, data.get('branch_id') or data.get('company_id'))
    name = (data.get('name') or data.get('student_name') or '').strip()
    raw_date = (data.get('date') or '').strip()
    raw_checkin = (data.get('checkin_time') or '').strip()
    raw_checkout = (data.get('checkout_time') or '').strip()
    req_day_status = (data.get('day_status') or '').strip()

    if not name:
        return jsonify({'error': 'Employee or student name is required.'}), 400

    parsed_date = parse_record_date(raw_date) if raw_date else get_ist_now().date()
    if not parsed_date:
        return jsonify({'error': 'Invalid date format. Use YYYY-MM-DD or DD/MM/YYYY.'}), 400
    target_dmy = parsed_date.strftime('%d/%m/%Y')
    target_ymd = parsed_date.strftime('%Y-%m-%d')

    def _norm_time(val):
        if not val:
            return ''
        return f"{val}:00" if len(val) == 5 else val[:8]

    in_time = _norm_time(raw_checkin)
    out_time = _norm_time(raw_checkout)
    clean_id = company_id.replace(' ', '_')

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute('SELECT 1 FROM Users WHERE "Company ID" = ? AND "User Name" = ?', (company_id, name))
        if not cursor.fetchone():
            return jsonify({'error': f'Member "{name}" not found in this organization/branch.'}), 404

        policy = get_company_attendance_policy(company_id, conn=conn)
        cursor.execute("""
            SELECT id, company_id, date, in_time, out_time
            FROM AttendanceRecords
            WHERE company_id IN (?, ?) AND user_name = ? AND date IN (?, ?)
            LIMIT 1
        """, (company_id, clean_id, name, target_dmy, target_ymd))
        existing = cursor.fetchone()

        if existing and not in_time:
            in_time = existing.get('in_time') or ''
        if existing and not out_time and raw_checkout == '':
            out_time = existing.get('out_time') or ''

        if req_day_status == 'Absent':
            final_status = 'Absent'
            final_day_status = 'Absent'
            final_in = ''
            final_out = ''
            final_hours = '0'
            checkin_flag = 'Late'
        else:
            if not in_time:
                in_time = policy.get('check_in_time', '09:00:00')
            final_in = in_time
            final_out = out_time
            final_hours = calculate_hours(final_in, final_out) if final_out else '0'

            if req_day_status in ('Full Day', 'Half Day'):
                final_status = 'Present'
                final_day_status = req_day_status
                checkin_flag = 'On Time' if req_day_status == 'Full Day' else 'Late'
            elif final_out:
                final_status, final_day_status = evaluate_checkout_policy('On Time', final_hours, policy)
                checkin_flag = 'On Time' if final_day_status == 'Full Day' else 'Late'
            else:
                final_status = 'Present'
                final_day_status = 'Full Day'
                checkin_flag = 'On Time'

        expected_co = policy.get('check_out_time', '18:00:00')

        if existing:
            cursor.execute("""
                UPDATE AttendanceRecords
                SET in_time = ?, out_time = ?, status = ?, expected_checkout = ?,
                    hours = ?, day_status = ?, checkin_flag = ?,
                    checkout_status = 'Admin Regularized', is_auto_closed = 0
                WHERE id = ?
            """, (final_in, final_out, final_status, expected_co, final_hours, final_day_status, checkin_flag, existing['id']))
        else:
            cursor.execute("""
                INSERT INTO AttendanceRecords
                (company_id, user_name, date, in_time, out_time, status, expected_checkout,
                 hours, day_status, checkin_flag, checkout_status, is_auto_closed)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Admin Regularized', 0)
            """, (company_id, name, target_dmy, final_in, final_out, final_status, expected_co, final_hours, final_day_status, checkin_flag))

        conn.commit()
        return jsonify({
            'success': True,
            'message': f'Attendance regularized for {name} on {target_dmy} ({final_day_status}).',
            'record': {
                'name': name,
                'date': target_dmy,
                'checkin': final_in,
                'checkout': final_out,
                'hours': final_hours,
                'status': final_status,
                'day_status': final_day_status,
                'checkout_status': 'Admin Regularized'
            }
        }), 200
    except Exception:
        conn.rollback()
        return jsonify({'error': 'Failed to regularize attendance.'}), 500
    finally:
        conn.close()


@api_bp.route('/attendance/history', methods=['GET'])
@token_required
def get_attendance_history(current_user):
    """
    Returns historical attendance records with filtering by branch, member name, date, month/year, or status.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403

    filter_name = request.args.get('name', '').strip()
    filter_date = request.args.get('date', '').strip()
    filter_month = request.args.get('month', '').strip()
    filter_year = request.args.get('year', '').strip()
    filter_status = request.args.get('status', '').strip().lower()
    branch_id = request.args.get('branch_id', '').strip()
    dept_id = request.args.get('department_id', '').strip()

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        target_ids, branch_map, _ = _get_scoped_companies(conn, current_user, branch_id, dept_id)
        reconcile_missed_checkouts(target_ids)

        att_ids = []
        for cid in target_ids:
            att_ids.append(cid)
            clean_cid = cid.replace(' ', '_')
            if clean_cid != cid:
                att_ids.append(clean_cid)

        placeholders = ', '.join(['?'] * len(att_ids))
        query = f"""
            SELECT company_id, user_name, date, in_time, out_time, status, expected_checkout,
                   hours, day_status, checkin_flag, checkout_status
            FROM AttendanceRecords
            WHERE company_id IN ({placeholders})
        """
        params = list(att_ids)

        if filter_name:
            query += ' AND LOWER(user_name) LIKE LOWER(?)'
            params.append(f'%{filter_name}%')
        if filter_date:
            pd = parse_record_date(filter_date)
            if pd:
                query += ' AND date IN (?, ?)'
                params.extend([pd.strftime('%d/%m/%Y'), pd.strftime('%Y-%m-%d')])
            else:
                query += ' AND date = ?'
                params.append(filter_date)
        elif filter_month and filter_year:
            try:
                m_int = int(filter_month)
                y_int = int(filter_year)
                query += ' AND (date LIKE ? OR date LIKE ?)'
                params.extend([f'%/{m_int:02d}/{y_int}', f'{y_int}-{m_int:02d}-%'])
            except ValueError:
                pass

        cursor = conn.cursor()
        cursor.execute(query, tuple(params))
        rows = cursor.fetchall()
    finally:
        conn.close()

    results = []
    for r in rows:
        co_status = r.get('checkout_status') or 'Normal'
        d_status = r.get('day_status') or ''
        if filter_status == 'missed_checkout' and co_status != 'Missed Checkout':
            continue
        if filter_status == 'half_day' and d_status != 'Half Day':
            continue
        if filter_status == 'short_attendance' and d_status != 'Short Attendance':
            continue

        parsed = parse_record_date(r['date'])
        cid = r['company_id']
        results.append({
            '_sort': parsed.toordinal() if parsed else 0,
            'name': r['user_name'],
            'company_id': cid,
            'branch_name': branch_map.get(cid, branch_map.get(cid.replace('_', ' '), 'Headquarters')),
            'date': r['date'],
            'date_iso': parsed.strftime('%Y-%m-%d') if parsed else '',
            'checkin': r.get('in_time') or '',
            'checkout': r.get('out_time') or '',
            'status': r.get('status') or 'Absent',
            'expected_checkout': r.get('expected_checkout') or '',
            'hours': r.get('hours') or '0',
            'day_status': d_status or 'Absent',
            'checkin_flag': r.get('checkin_flag') or 'On Time',
            'checkout_status': co_status
        })

    results.sort(key=lambda x: (-x['_sort'], x['name'].lower()))
    for item in results:
        item.pop('_sort', None)

    return jsonify({'total': len(results), 'records': results}), 200


@api_bp.route('/attendance/snapshot/<path:filename>', methods=['GET'])
@token_required
def get_snapshot(current_user, filename):
    """
    Serves a temporary check-in image for authorized tenant users only.
    Prevents directory traversal and cross-tenant image access.
    """
    import urllib.parse
    decoded = urllib.parse.unquote(filename or '')
    base_dir = os.path.realpath(TEMP_CHECKIN_IMAGES_DIR)

    safe_candidates = []
    for cand in (decoded, filename or ''):
        if not cand or '..' in cand or cand.startswith(('/', '\\')):
            return jsonify({'error': 'Invalid snapshot filename.'}), 403
        # Reject nested paths outside TEMP_CHECKIN_IMAGES_DIR
        clean_name = os.path.basename(cand)
        if clean_name != cand.replace('\\', '/').lstrip('/'):
            return jsonify({'error': 'Invalid snapshot path.'}), 403
        full_path = os.path.realpath(os.path.join(base_dir, clean_name))
        if not full_path.startswith(base_dir + os.sep):
            return jsonify({'error': 'Forbidden path traversal attempt.'}), 403
        safe_candidates.append((clean_name, full_path))

    # Resolve authorized company/user prefixes
    role = current_user.get('role')
    company_id = current_user.get('company_id') or ''
    if not company_id:
        return jsonify({'error': 'Unauthorized tenant context.'}), 403

    allowed_prefixes = set()
    if role == 'member':
        user_name = current_user.get('user_name') or current_user.get('username') or ''
        if not user_name:
            return jsonify({'error': 'Unauthorized member context.'}), 403
        for cid in {company_id, company_id.replace(' ', '_')}:
            allowed_prefixes.add(f"{cid}_{user_name}_")
    else:
        conn = get_db_connection()
        if not conn:
            return jsonify({'error': 'Database connection unavailable.'}), 500
        try:
            target_ids, _, _ = _get_scoped_companies(conn, current_user)
        finally:
            conn.close()
        for cid in target_ids:
            allowed_prefixes.add(f"{cid}_")
            allowed_prefixes.add(f"{cid.replace(' ', '_')}_")

    for clean_name, full_path in safe_candidates:
        if not any(clean_name.startswith(prefix) for prefix in allowed_prefixes):
            continue
        if os.path.exists(full_path) and os.path.isfile(full_path):
            return send_file(full_path, mimetype='image/jpeg')

    # If the filename belonged to another tenant, deny explicitly
    for clean_name, _ in safe_candidates:
        if not any(clean_name.startswith(prefix) for prefix in allowed_prefixes):
            return jsonify({'error': 'Access Denied: Snapshot belongs to another organization.'}), 403

    return jsonify({'error': 'Image snapshot not found.'}), 404


@api_bp.route('/attendance/export-excel', methods=['GET'])
@token_required
def export_attendance_excel(current_user):
    """
    Streams a fully formatted, color-coded OpenPyXL workbook:
    - Green for Present
    - Red for Half Day
    - Yellow for Absent
    Supports multi-branch, department, or branch-filtered export for Master Admins.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    company_id = current_user.get('company_id')
    branch_id = request.args.get('branch_id', '').strip()
    dept_id = request.args.get('department_id', '').strip()

    now = get_ist_now()
    year = int(request.args.get('year', now.year))
    month = int(request.args.get('month', now.month))

    working_days = calculate_working_days(year, month)

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        target_ids, branch_map, is_master = _get_scoped_companies(conn, current_user, branch_id, dept_id)
        reconcile_missed_checkouts(target_ids)

        cursor = conn.cursor()
        u_ph = ', '.join(['?'] * len(target_ids))
        cursor.execute(
            f'SELECT "User Name", "Company ID" FROM Users WHERE "Company ID" IN ({u_ph}) ORDER BY "User Name" ASC',
            tuple(target_ids)
        )
        users_rows = cursor.fetchall()

        att_ids = []
        for cid in target_ids:
            att_ids.append(cid)
            clean_cid = cid.replace(' ', '_')
            if clean_cid != cid:
                att_ids.append(clean_cid)
        a_ph = ', '.join(['?'] * len(att_ids))
        slash_pattern = f"%/{month:02d}/{year}"
        dash_pattern = f"{year}-{month:02d}-%"
        cursor.execute(
            f"""
            SELECT company_id, user_name, date, in_time, status, day_status
            FROM AttendanceRecords
            WHERE company_id IN ({a_ph}) AND (date LIKE ? OR date LIKE ?)
            """,
            tuple(att_ids) + (slash_pattern, dash_pattern)
        )
        att_rows = cursor.fetchall()
    finally:
        conn.close()

    att_map = {}
    for r in att_rows:
        pd = parse_record_date(r['date'])
        d_key = pd.strftime('%d/%m/%Y') if pd else r['date']
        att_map[(r['company_id'], r['user_name'], d_key)] = r

    include_branch_col = bool(is_master and len(target_ids) > 1)

    # Create Excel Workbook
    wb = Workbook()
    ws = wb.active
    ws.title = f"Attendance {month:02d}-{year}"

    # Fills & Fonts
    green_fill = PatternFill(start_color="90EE90", end_color="90EE90", fill_type="solid")
    red_fill = PatternFill(start_color="FFB6C1", end_color="FFB6C1", fill_type="solid")
    yellow_fill = PatternFill(start_color="FFFFE0", end_color="FFFFE0", fill_type="solid")
    header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
    header_font = Font(name="Arial", size=11, bold=True, color="FFFFFF")

    # Header Row
    headers = ["Student / Employee Name"] + (["Branch"] if include_branch_col else []) + [d.split('/')[0] for d in working_days] + ["Total Present", "Total Half-Day", "Total Absent", "Effective Days"]
    ws.append(headers)

    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    day_col_start = 3 if include_branch_col else 2

    # Data Rows
    for u in users_rows:
        name = u['User Name']
        cid = u['Company ID']
        p_count = 0
        h_count = 0
        a_count = 0
        row_cells = [name] + ([branch_map.get(cid, 'Headquarters')] if include_branch_col else [])

        for day in working_days:
            match = att_map.get((cid, name, day)) or att_map.get((cid.replace(' ', '_'), name, day))
            if match:
                grade = classify_day_grade(match.get('status'), match.get('day_status'), match.get('in_time'))
            else:
                grade = 'A'

            row_cells.append(grade)
            if grade == 'P':
                p_count += 1
            elif grade == 'H':
                h_count += 1
            else:
                a_count += 1

        effective_days = p_count + (0.5 * h_count)
        row_cells.extend([p_count, h_count, a_count, effective_days])
        ws.append(row_cells)

        current_row = ws.max_row
        for col_idx in range(day_col_start, day_col_start + len(working_days)):
            c = ws.cell(row=current_row, column=col_idx)
            val = c.value
            if val == 'P':
                c.fill = green_fill
            elif val == 'H':
                c.fill = red_fill
            elif val == 'A':
                c.fill = yellow_fill
            c.alignment = Alignment(horizontal="center", vertical="center")

    # Auto-adjust column widths
    for col in ws.columns:
        max_len = max(len(str(cell.value or '')) for cell in col)
        col_letter = get_column_letter(col[0].column)
        ws.column_dimensions[col_letter].width = max(max_len + 3, 5)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    export_tag = branch_id if (branch_id and branch_id != 'all') else company_id
    filename = f"AMS_Attendance_{export_tag}_{month:02d}_{year}.xlsx"
    return send_file(
        output,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        as_attachment=True,
        download_name=filename
    )
