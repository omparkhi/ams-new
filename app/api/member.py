import io
import os
import logging
import urllib.parse
from flask import request, jsonify, send_file
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Font, Alignment
from openpyxl.utils import get_column_letter

from app.utils.db_utils import get_db_connection, resolve_attendance_mode
from app.utils.attendance_utils import (
    read_attendance_from_db,
    calculate_working_days,
    get_ist_now,
    format_time_ist,
    get_company_attendance_policy,
    reconcile_missed_checkouts,
    classify_day_grade,
    TEMP_CHECKIN_IMAGES_DIR
)
from .auth import token_required, _resolve_org_type
from .classroom import resolve_eligibility_policy, lectures_needed_for_pct, evaluate_student_eligibility, _enrich_session_buffer
from . import api_bp

logger = logging.getLogger(__name__)


def _require_member(current_user):
    if current_user.get('role') != 'member':
        return jsonify({'error': 'Access restricted to employee/student member accounts.'}), 403
    return None


@api_bp.route('/member/dashboard', methods=['GET'])
@token_required
def get_member_dashboard(current_user):
    """
    Returns strictly scoped personal overview, shift info, today's status,
    monthly stats, and attendance logs for the authenticated member.
    """
    err = _require_member(current_user)
    if err:
        return err

    company_id = current_user.get('company_id')
    user_name = current_user.get('user_name') or current_user.get('username')

    now = get_ist_now()
    today = now.strftime('%d/%m/%Y')

    try:
        month = int(request.args.get('month', now.month))
        year = int(request.args.get('year', now.year))
    except ValueError:
        month, year = now.month, now.year

    # 1. Fetch Company / Branch metadata
    company_meta = {
        'company_name': current_user.get('company_name', ''),
        'branch_name': current_user.get('branch_name', ''),
        'slug': current_user.get('slug', ''),
        'organization_type': current_user.get('organization_type', 'corporate'),
        'attendance_mode': current_user.get('attendance_mode', 'daily_shift'),
        'check_in_time': '09:00 AM',
        'check_out_time': '06:00 PM',
        'required_hours': '8.0',
        'leaves_per_month': '2',
        'geofence_enabled': False,
        'ip_verification_enabled': False
    }
    member_email = current_user.get('email', '')
    classroom_payload = None

    conn = get_db_connection()
    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT "Company Name", "Branch Name", "Slug",
                       "Organization Type", "Parent Company ID", "Attendance Mode",
                       "Check In Time", "Check Out Time", "Required Hours",
                       "Leaves Per Month", "Geofence Enabled", "IP Verification Enabled"
                FROM Companies WHERE "Company ID" = ?
            """, (company_id,))
            crow = cursor.fetchone()
            if crow:
                resolved_org_type = _resolve_org_type(
                    cursor,
                    crow.get('Organization Type'),
                    crow.get('Parent Company ID')
                )
                resolved_att_mode = resolve_attendance_mode(
                    cursor,
                    crow.get('Attendance Mode'),
                    crow.get('Parent Company ID')
                )
                company_meta.update({
                    'company_name': crow['Company Name'] or company_meta['company_name'],
                    'branch_name': crow['Branch Name'] or '',
                    'slug': crow['Slug'] or company_meta['slug'],
                    'organization_type': resolved_org_type,
                    'attendance_mode': resolved_att_mode,
                    'check_in_time': format_time_ist(crow['Check In Time'] or '09:00:00', include_seconds=False),
                    'check_out_time': format_time_ist(crow['Check Out Time'] or '18:00:00', include_seconds=False),
                    'required_hours': crow['Required Hours'] or '8.0',
                    'leaves_per_month': crow['Leaves Per Month'] or '2',
                    'geofence_enabled': bool(crow['Geofence Enabled']),
                    'ip_verification_enabled': bool(crow['IP Verification Enabled'])
                })

            if company_meta['attendance_mode'] == 'classroom':
                cursor.execute(
                    'SELECT id, subject_id, subject_name, date, started_at, is_active, location_id, location_name, buffer_minutes, buffer_expires_at FROM LectureSessions WHERE company_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1',
                    (company_id,)
                )
                act_row = cursor.fetchone()
                active_lecture = None
                already_marked_active = False
                if act_row:
                    active_lecture = _enrich_session_buffer(dict(act_row))
                    active_lecture['started_at_formatted'] = format_time_ist(act_row['started_at'], include_seconds=False)
                    cursor.execute(
                        'SELECT marked_at, status FROM LectureAttendance WHERE session_id = ? AND user_name = ?',
                        (act_row['id'], user_name)
                    )
                    m_hit = cursor.fetchone()
                    if m_hit:
                        m_status = m_hit.get('status') or 'Present'
                        if m_status in ('Present', 'Excused'):
                            already_marked_active = True
                            active_lecture['marked_at'] = format_time_ist(m_hit['marked_at'], include_seconds=False)
                            active_lecture['marked_status'] = m_status
                        else:
                            active_lecture['marked_status'] = m_status

                cursor.execute('SELECT id, name, code, faculty_name FROM Subjects WHERE company_id = ? ORDER BY id ASC', (company_id,))
                subj_list = [dict(r) for r in cursor.fetchall()]

                cursor.execute('SELECT subject_name, COUNT(*) as cnt FROM LectureSessions WHERE company_id = ? GROUP BY subject_name', (company_id,))
                tot_map = {r['subject_name']: int(r['cnt'] or 0) for r in cursor.fetchall()}

                cursor.execute(
                    "SELECT subject_name, COUNT(*) as cnt FROM LectureAttendance WHERE company_id = ? AND user_name = ? AND COALESCE(status, 'Present') IN ('Present', 'Excused') GROUP BY subject_name",
                    (company_id, user_name)
                )
                att_map = {r['subject_name']: int(r['cnt'] or 0) for r in cursor.fetchall()}

                min_pct, eligibility_mode = resolve_eligibility_policy(cursor, company_id)

                subject_stats = []
                seen_subjs = set()
                sum_att = 0
                sum_tot = 0
                for s in subj_list:
                    sname = s['name']
                    seen_subjs.add(sname)
                    t = tot_map.get(sname, 0)
                    a = att_map.get(sname, 0)
                    sum_att += a
                    sum_tot += t
                    pct = round((a / t) * 100, 1) if t > 0 else 0.0
                    is_sub_short = bool(t > 0 and pct < min_pct)
                    subject_stats.append({
                        'subject_name': sname,
                        'code': s.get('code') or '',
                        'faculty_name': s.get('faculty_name') or '',
                        'attended': a,
                        'total': t,
                        'percentage': pct,
                        'below_threshold': is_sub_short,
                        'lectures_needed': lectures_needed_for_pct(a, t, min_pct) if is_sub_short else 0,
                    })
                for sname, t in tot_map.items():
                    if sname not in seen_subjs:
                        a = att_map.get(sname, 0)
                        sum_att += a
                        sum_tot += t
                        pct = round((a / t) * 100, 1) if t > 0 else 0.0
                        is_sub_short = bool(t > 0 and pct < min_pct)
                        subject_stats.append({
                            'subject_name': sname,
                            'code': '',
                            'faculty_name': '',
                            'attended': a,
                            'total': t,
                            'percentage': pct,
                            'below_threshold': is_sub_short,
                            'lectures_needed': lectures_needed_for_pct(a, t, min_pct) if is_sub_short else 0,
                        })

                overall_pct = round((sum_att / sum_tot) * 100, 1) if sum_tot > 0 else 0.0
                below_75, short_subjects, short_subject_names = evaluate_student_eligibility(
                    subject_stats, overall_pct, sum_tot, min_pct=min_pct, mode=eligibility_mode
                )
                cursor.execute(
                    'SELECT id, session_id, subject_name, date, marked_at, status, location_status, punch_distance_meters FROM LectureAttendance WHERE company_id = ? AND user_name = ? ORDER BY id DESC LIMIT 60',
                    (company_id, user_name)
                )
                lec_records = []
                for lr in cursor.fetchall():
                    lec_records.append({
                        'id': lr['id'],
                        'session_id': lr['session_id'],
                        'subject_name': lr['subject_name'],
                        'date': lr['date'],
                        'marked_at': format_time_ist(lr['marked_at'], include_seconds=False),
                        'status': lr['status'] or 'Present',
                        'location_status': lr['location_status'] or 'Verified',
                        'punch_distance_meters': lr['punch_distance_meters'],
                    })

                classroom_payload = {
                    'active_lecture': active_lecture,
                    'already_marked_active': already_marked_active,
                    'subjects': subject_stats,
                    'total_attended': sum_att,
                    'total_conducted': sum_tot,
                    'overall_pct': overall_pct,
                    'below_75': below_75,
                    'min_attendance_pct': min_pct,
                    'eligibility_mode': eligibility_mode,
                    'short_subjects': short_subjects,
                    'short_subject_names': short_subject_names,
                    'records': lec_records,
                }

            cursor.execute(
                'SELECT "Email" FROM Users WHERE "Company ID" = ? AND "User Name" = ?',
                (company_id, user_name)
            )
            urow = cursor.fetchone()
            if urow and urow['Email']:
                member_email = urow['Email']
        finally:
            conn.close()

    # 2. Fetch ONLY this member's attendance records (after reconciling past missed checkouts)
    reconcile_missed_checkouts(company_id)
    policy = get_company_attendance_policy(company_id)
    company_meta.update({
        'grace_minutes': policy.get('grace_minutes', 30),
        'half_day_min_hours': policy.get('half_day_min_hours', 3.5),
        'min_checkout_cooldown': policy.get('min_checkout_cooldown', 15),
        'strict_half_day_lock': policy.get('strict_half_day_lock', False),
        'missed_checkout_rule': policy.get('missed_checkout_rule', 'half_day')
    })

    all_attendance = read_attendance_from_db(company_id)
    my_records_raw = [r for r in all_attendance if r[0] == user_name]

    # Today's status
    today_rec = next((r for r in reversed(my_records_raw) if r[1] == today), None)
    today_checkin = today_rec[2] if today_rec and today_rec[2] else ''
    today_checkout = today_rec[3] if today_rec and today_rec[3] else ''
    today_status = today_rec[4] if today_rec and today_rec[4] else 'Absent'
    today_hours = today_rec[6] if today_rec and len(today_rec) > 6 and today_rec[6] else '0'
    today_day_status = today_rec[7] if today_rec and len(today_rec) > 7 and today_rec[7] else ('Present' if today_checkin else 'Absent')

    # Avatar snapshot
    snapshot_name = f"{company_id}_{user_name}_{today.replace('/', '-')}.jpg"
    profile_name = f"{company_id}_{user_name}_profile.jpg"
    if os.path.exists(os.path.join(TEMP_CHECKIN_IMAGES_DIR, snapshot_name)):
        avatar_url = f"/api/attendance/snapshot/{urllib.parse.quote(snapshot_name)}"
    elif os.path.exists(os.path.join(TEMP_CHECKIN_IMAGES_DIR, profile_name)):
        avatar_url = f"/api/attendance/snapshot/{urllib.parse.quote(profile_name)}"
    else:
        avatar_url = None

    # Monthly summary for selected month & year
    reconcile_missed_checkouts(company_id)
    working_days = calculate_working_days(year, month)
    present_count = 0
    half_day_count = 0
    absent_count = 0
    total_hours_val = 0.0

    for day_str in working_days:
        match = next((r for r in my_records_raw if r[1] == day_str), None)
        if match:
            grade = classify_day_grade(match[4], match[7] if len(match) > 7 else '', match[2])
        else:
            grade = 'A'

        if grade == 'P':
            present_count += 1
        elif grade == 'H':
            half_day_count += 1
        else:
            absent_count += 1

        if match and grade in ('P', 'H'):
            try:
                total_hours_val += float(match[6] or 0)
            except (TypeError, ValueError):
                pass

    records = []
    missed_checkouts = []
    for r in my_records_raw:
        co_status = r[12] if len(r) > 12 and r[12] else 'Normal'
        c_flag = r[11] if len(r) > 11 and r[11] else 'On Time'
        if co_status == 'Missed Checkout':
            missed_checkouts.append({
                'date': r[1],
                'checkin': format_time_ist(r[2]) if r[2] else '',
                'day_status': r[7] if len(r) > 7 else 'Half Day'
            })
        records.append({
            'date': r[1],
            'checkin': format_time_ist(r[2]) if r[2] else '',
            'checkout': format_time_ist(r[3]) if r[3] else '',
            'status': r[4] if len(r) > 4 else 'Absent',
            'expected_checkout': format_time_ist(r[5]) if len(r) > 5 and r[5] else '',
            'hours': r[6] if len(r) > 6 and r[6] else '0',
            'day_status': r[7] if len(r) > 7 and r[7] else 'Absent',
            'checkin_flag': c_flag,
            'checkout_status': co_status,
            'punch_distance_meters': r[8] if len(r) > 8 else None,
            'location_status': r[10] if len(r) > 10 and r[10] else 'Verified'
        })

    return jsonify({
        'member': {
            'name': user_name,
            'email': member_email,
            'avatar_url': avatar_url
        },
        'organization': company_meta,
        'missed_checkouts': missed_checkouts[:5],
        'today': {
            'date': today,
            'checkin': format_time_ist(today_checkin) if today_checkin else '',
            'raw_checkin': today_checkin,
            'checkout': format_time_ist(today_checkout) if today_checkout else '',
            'status': today_status,
            'hours': today_hours,
            'day_status': today_day_status,
            'allow_checkout': bool(today_checkin and not today_checkout),
            'location_status': today_rec[10] if (today_rec and len(today_rec) > 10 and today_rec[10]) else 'Verified'
        },
        'monthly_summary': {
            'month': month,
            'year': year,
            'working_days': len(working_days),
            'present_days': present_count,
            'half_days': half_day_count,
            'absent_days': absent_count,
            'effective_days': round(present_count + (0.5 * half_day_count), 1),
            'total_hours': round(total_hours_val, 2)
        },
        'classroom': classroom_payload,
        'records': records
    }), 200


@api_bp.route('/member/export-excel', methods=['GET'])
@token_required
def export_member_excel(current_user):
    """
    Exports a formatted Excel report containing ONLY the authenticated member's attendance.
    """
    err = _require_member(current_user)
    if err:
        return err

    company_id = current_user.get('company_id')
    user_name = current_user.get('user_name') or current_user.get('username')

    now = get_ist_now()
    try:
        year = int(request.args.get('year', now.year))
        month = int(request.args.get('month', now.month))
    except ValueError:
        year, month = now.year, now.month

    # Check if student belongs to Classroom (Subject-wise Lecture) mode
    conn_mode = get_db_connection()
    is_classroom_member = False
    subj_rows = []
    tot_map = {}
    att_map = {}
    lec_logs = []
    if conn_mode:
        try:
            cur_m = conn_mode.cursor()
            cur_m.execute('SELECT "Attendance Mode", "Parent Company ID" FROM Companies WHERE "Company ID" = ?', (company_id,))
            c_row = cur_m.fetchone()
            if c_row and resolve_attendance_mode(cur_m, c_row.get('Attendance Mode'), c_row.get('Parent Company ID')) == 'classroom':
                is_classroom_member = True
                min_pct, elig_mode = resolve_eligibility_policy(cur_m, company_id)
                cur_m.execute('SELECT name, code, faculty_name FROM Subjects WHERE company_id = ? ORDER BY id ASC', (company_id,))
                subj_rows = [dict(r) for r in cur_m.fetchall()]
                cur_m.execute('SELECT subject_name, COUNT(*) as cnt FROM LectureSessions WHERE company_id = ? GROUP BY subject_name', (company_id,))
                tot_map = {r['subject_name']: int(r['cnt'] or 0) for r in cur_m.fetchall()}
                cur_m.execute(
                    "SELECT subject_name, COUNT(*) as cnt FROM LectureAttendance WHERE company_id = ? AND user_name = ? AND COALESCE(status, 'Present') IN ('Present', 'Excused') GROUP BY subject_name",
                    (company_id, user_name)
                )
                att_map = {r['subject_name']: int(r['cnt'] or 0) for r in cur_m.fetchall()}
                cur_m.execute('SELECT date, subject_name, marked_at, status, location_status FROM LectureAttendance WHERE company_id = ? AND user_name = ? ORDER BY id DESC', (company_id, user_name))
                lec_logs = cur_m.fetchall()
        finally:
            conn_mode.close()

    if is_classroom_member:
        wb = Workbook()
        ws = wb.active
        ws.title = "Subject Attendance"
        header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
        header_font = Font(name="Arial", size=11, bold=True, color="FFFFFF")
        green_fill = PatternFill(start_color="DCFCE7", end_color="DCFCE7", fill_type="solid")
        red_fill = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")
        ws.append(["Subject", "Code", "Faculty", "Lectures Attended", "Total Conducted", "Attendance %", f"{min_pct}% Status"])
        for ci in range(1, 8):
            c = ws.cell(row=1, column=ci)
            c.fill = header_fill
            c.font = header_font
            c.alignment = Alignment(horizontal="center", vertical="center")
        seen_s = set()
        sum_a, sum_t = 0, 0
        has_short_sub = False
        for s in subj_rows:
            sn = s['name']
            seen_s.add(sn)
            a, t = att_map.get(sn, 0), tot_map.get(sn, 0)
            sum_a += a
            sum_t += t
            pct = round((a / t) * 100, 1) if t > 0 else 0.0
            is_sub_short = bool(t > 0 and pct < min_pct)
            if is_sub_short:
                has_short_sub = True
            st_lbl = "No Lectures" if t == 0 else (f"Below {min_pct}%" if is_sub_short else "Eligible")
            ws.append([sn, s.get('code') or '-', s.get('faculty_name') or '-', a, t, f"{pct}%", st_lbl])
            if t > 0:
                ws.cell(row=ws.max_row, column=7).fill = red_fill if is_sub_short else green_fill
        for sn, t in tot_map.items():
            if sn not in seen_s:
                a = att_map.get(sn, 0)
                sum_a += a
                sum_t += t
                pct = round((a / t) * 100, 1) if t > 0 else 0.0
                is_sub_short = bool(t > 0 and pct < min_pct)
                if is_sub_short:
                    has_short_sub = True
                st_lbl = "No Lectures" if t == 0 else (f"Below {min_pct}%" if is_sub_short else "Eligible")
                ws.append([sn, '-', '-', a, t, f"{pct}%", st_lbl])
                if t > 0:
                    ws.cell(row=ws.max_row, column=7).fill = red_fill if is_sub_short else green_fill
        overall = round((sum_a / sum_t) * 100, 1) if sum_t > 0 else 0.0
        overall_short = bool(sum_t > 0 and ((elig_mode == 'individual' and (has_short_sub or overall < min_pct)) or (elig_mode == 'overall' and overall < min_pct)))
        ws.append(["OVERALL TOTAL", "", "", sum_a, sum_t, f"{overall}%", "No Lectures" if sum_t == 0 else (f"Short / Below {min_pct}%" if overall_short else f"Eligible (All >= {min_pct}%)")])

        ws_log = wb.create_sheet(title="Lecture Log")
        ws_log.append(["Date", "Subject", "Marked At", "Status", "Location"])
        for ci in range(1, 6):
            c = ws_log.cell(row=1, column=ci)
            c.fill = header_fill
            c.font = header_font
            c.alignment = Alignment(horizontal="center", vertical="center")
        for lg in lec_logs:
            ws_log.append([lg['date'], lg['subject_name'], format_time_ist(lg['marked_at'], include_seconds=False), lg['status'], lg['location_status']])
        for s_sheet in (ws, ws_log):
            for col in s_sheet.columns:
                max_len = max((len(str(cell.value or '')) for cell in col), default=10)
                s_sheet.column_dimensions[get_column_letter(col[0].column)].width = max(max_len + 4, 12)
        out = io.BytesIO()
        wb.save(out)
        out.seek(0)
        return send_file(
            out,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=f"Subject_Attendance_{user_name.replace(' ', '_')}.xlsx"
        )

    reconcile_missed_checkouts(company_id)
    working_days = calculate_working_days(year, month)
    all_attendance = read_attendance_from_db(company_id)
    my_attendance = [r for r in all_attendance if r[0] == user_name]

    wb = Workbook()
    ws = wb.active
    ws.title = f"My Attendance {month:02d}-{year}"

    green_fill = PatternFill(start_color="90EE90", end_color="90EE90", fill_type="solid")
    red_fill = PatternFill(start_color="FFB6C1", end_color="FFB6C1", fill_type="solid")
    yellow_fill = PatternFill(start_color="FFFFE0", end_color="FFFFE0", fill_type="solid")
    header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
    header_font = Font(name="Arial", size=11, bold=True, color="FFFFFF")

    headers = ["Member Name"] + [d.split('/')[0] for d in working_days] + ["Total Present", "Total Half-Day", "Total Absent", "Effective Days"]
    ws.append(headers)

    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    p_count = 0
    h_count = 0
    a_count = 0
    row_cells = [user_name]

    for day in working_days:
        match = next((r for r in my_attendance if r[1] == day), None)
        if match:
            grade = classify_day_grade(match[4], match[7] if len(match) > 7 else '', match[2])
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

    for col_idx in range(2, len(working_days) + 2):
        c = ws.cell(row=2, column=col_idx)
        if c.value == 'P':
            c.fill = green_fill
        elif c.value == 'H':
            c.fill = red_fill
        elif c.value == 'A':
            c.fill = yellow_fill
        c.alignment = Alignment(horizontal="center", vertical="center")

    for col in ws.columns:
        max_len = max(len(str(cell.value or '')) for cell in col)
        col_letter = get_column_letter(col[0].column)
        ws.column_dimensions[col_letter].width = max(max_len + 3, 5)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    safe_name = user_name.replace(' ', '_')
    filename = f"My_Attendance_{safe_name}_{month:02d}_{year}.xlsx"
    return send_file(
        output,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        as_attachment=True,
        download_name=filename
    )


@api_bp.route('/member/payslips', methods=['GET'])
@token_required
def get_member_payslips(current_user):
    """
    Returns ONLY Admin-Approved payslips strictly belonging to the logged-in member.
    Draft runs and other employees' salary data are strictly excluded.
    """
    err = _require_member(current_user)
    if err:
        return err

    company_id = current_user.get('company_id')
    user_name = current_user.get('user_name') or current_user.get('username')

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute('SELECT "Organization Type", "Parent Company ID" FROM Companies WHERE "Company ID" = ?', (company_id,))
        org_row = cursor.fetchone()
        if org_row and _resolve_org_type(cursor, org_row.get('Organization Type'), org_row.get('Parent Company ID')) == 'college':
            return jsonify({'payslips': [], 'total': 0, 'disabled_for_college': True}), 200

        cursor.execute("""
            SELECT p.id, p.month, p.year, p.working_days, p.present_days,
                   p.half_days, p.absent_days, p.base_salary, p.hra, p.allowances,
                   p.gross_pay, p.lop_deduction, p.pf_deduction, p.tax_deduction,
                   p.net_pay, p.status, p.created_at,
                   COALESCE(s.designation, 'Staff Member') as designation,
                   c."Company Name" as company_name,
                   COALESCE(c."Branch Name", '') as branch_name
            FROM Payslips p
            JOIN PayrollRuns pr ON pr.id = p.payroll_run_id
            JOIN Companies c ON c."Company ID" = p.company_id
            LEFT JOIN SalaryStructures s ON s.company_id = p.company_id AND s.user_name = p.user_name
            WHERE p.company_id = ?
              AND p.user_name = ?
              AND p.status = 'Approved'
              AND pr.status = 'Approved'
            ORDER BY p.year DESC, p.month DESC
        """, (company_id, user_name))

        payslips = []
        for r in cursor.fetchall():
            payslips.append({
                'id': r['id'],
                'month': r['month'],
                'year': r['year'],
                'working_days': int(r['working_days'] or 26),
                'present_days': float(r['present_days'] or 0),
                'half_days': int(r['half_days'] or 0),
                'absent_days': float(r['absent_days'] or 0),
                'base_salary': float(r['base_salary'] or 0),
                'hra': float(r['hra'] or 0),
                'allowances': float(r['allowances'] or 0),
                'gross_pay': float(r['gross_pay'] or 0),
                'lop_deduction': float(r['lop_deduction'] or 0),
                'pf_deduction': float(r['pf_deduction'] or 0),
                'tax_deduction': float(r['tax_deduction'] or 0),
                'net_pay': float(r['net_pay'] or 0),
                'status': r['status'],
                'designation': r['designation'] or 'Staff Member',
                'company_name': r['company_name'] or '',
                'branch_name': r['branch_name'] or '',
                'created_at': str(r['created_at']) if r.get('created_at') else ''
            })

        return jsonify({'payslips': payslips, 'total': len(payslips)}), 200
    except Exception as e:
        logger.error(f"Error fetching member payslips for {user_name}: {e}")
        return jsonify({'error': str(e)}), 500
    finally:
        conn.close()
