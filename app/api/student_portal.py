"""
student_portal.py - Student Self-Service Onboarding & Read-Only Dashboard API
Allows students to register using their organization's access code, log in,
and view/download their personal attendance and compensation data.
"""

import io
import re
from datetime import datetime, timedelta
from flask import request, jsonify, send_file
from werkzeug.security import generate_password_hash, check_password_hash
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
from openpyxl.utils import get_column_letter

from app.utils.db_utils import (
    get_db_connection,
    fetch_student_by_email,
    fetch_company_by_code_or_slug
)
import os
import base64
from app.utils.attendance_utils import (
    log_attendance,
    read_attendance_from_db,
    format_time_ist,
    TEMP_CHECKIN_IMAGES_DIR
)
from .auth import token_required, generate_token
from . import api_bp


def get_ist_now():
    """Returns datetime in Indian Standard Time (UTC+5:30)."""
    return datetime.utcnow() + timedelta(hours=5, minutes=30)


@api_bp.route('/student/signup', methods=['POST'])
@api_bp.route('/student/register', methods=['POST'])
@api_bp.route('/user/signup', methods=['POST'])
@api_bp.route('/user/register', methods=['POST'])
def student_signup():
    """
    Student self-service registration using organization code.
    Enrolls student in Users roster and creates a student authentication account.
    """
    data = request.get_json(silent=True) or {}

    student_name = (data.get('student_name') or data.get('name') or data.get('full_name') or data.get('username') or '').strip()
    email = data.get('email', '').strip().lower()
    password = data.get('password', '').strip()
    code = (data.get('code') or data.get('pin') or '').strip()
    slug = data.get('slug', '').strip().lower()

    if not student_name or len(student_name) < 2:
        return jsonify({'error': 'Please provide your full name.'}), 400

    if not email or not re.match(r'^[^\s@]+@[^\s@]+\.[^\s@]+$', email):
        return jsonify({'error': 'Please enter a valid email address.'}), 400

    if not password or len(password) < 6:
        return jsonify({'error': 'Password must be at least 6 characters long.'}), 400

    if not code and not slug:
        return jsonify({'error': 'Organization code or link identifier is required.'}), 400

    # 1. Verify organization by access code or slug
    company = fetch_company_by_code_or_slug(code or slug)
    if not company:
        # Also try by slug if code was passed as slug or vice-versa
        company = fetch_company_by_code_or_slug(slug or code)

    if not company:
        return jsonify({
            'error': f'Invalid organization access code "{code}". Please verify the code provided by your organization.'
        }), 400

    company_id = company['Company ID']
    company_name = company['Company Name']

    # 2. Check if email already registered in Students
    existing_student = fetch_student_by_email(email)
    if existing_student:
        return jsonify({
            'error': f'An account with email "{email}" already exists. Please sign in instead.'
        }), 409

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error. Please try again.'}), 500

    try:
        cursor = conn.cursor()

        # Check if student with same name already registered in this organization
        cursor.execute(
            'SELECT 1 FROM Students WHERE company_id = %s AND LOWER(TRIM(student_name)) = LOWER(%s)',
            (company_id, student_name)
        )
        if cursor.fetchone():
            return jsonify({
                'error': f'A user named "{student_name}" is already registered in {company_name}. If this is you, please sign in.'
            }), 409

        # Hash password securely
        password_hash = generate_password_hash(password)

        # 3. Insert into Students table
        cursor.execute("""
            INSERT INTO Students (company_id, student_name, email, password_hash)
            VALUES (%s, %s, %s, %s)
            RETURNING id;
        """, (company_id, student_name, email, password_hash))
        new_row = cursor.fetchone()
        student_id = new_row['id'] if new_row else None

        # 4. Enroll student into Users table (so admin panel sees student immediately)
        cursor.execute("""
            INSERT INTO Users ("Company ID", "User Name")
            VALUES (%s, %s)
            ON CONFLICT ("Company ID", "User Name") DO NOTHING;
        """, (company_id, student_name))

        # 5. Insert into company's dynamic attendance table if exists
        try:
            table_name = company_id.replace(" ", "_")
            cursor.execute(f'CREATE TABLE IF NOT EXISTS "{table_name}" (Name TEXT)')
            cursor.execute(f'INSERT INTO "{table_name}" (Name) VALUES (%s)', (student_name,))
        except Exception:
            pass

        conn.commit()

        # 6. Generate JWT Session Token
        token = generate_token({
            'student_id': student_id,
            'student_name': student_name,
            'username': student_name,
            'email': email,
            'role': 'student',
            'company_id': company_id,
            'company_name': company_name,
            'slug': company.get('Slug', '')
        })

        return jsonify({
            'success': True,
            'message': f'Welcome, {student_name}! Your account is active.',
            'token': token,
            'user': {
                'student_id': student_id,
                'student_name': student_name,
                'username': student_name,
                'email': email,
                'role': 'student',
                'company_id': company_id,
                'company_name': company_name,
                'slug': company.get('Slug', '')
            }
        }), 201

    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Registration failed: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/student/login', methods=['POST'])
@api_bp.route('/user/login', methods=['POST'])
def student_login():
    """
    Student login endpoint. Validates credentials and returns student JWT token.
    """
    data = request.get_json(silent=True) or {}
    email = data.get('email', '').strip().lower()
    password = data.get('password', '').strip()

    if not email or not password:
        return jsonify({'error': 'Please enter both your email address and password.'}), 400

    student = fetch_student_by_email(email)
    if not student:
        # Also try searching by student_name
        conn = get_db_connection()
        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    'SELECT * FROM Students WHERE LOWER(TRIM(student_name)) = LOWER(%s) LIMIT 1',
                    (email,)
                )
                student = cursor.fetchone()
                if student:
                    student = dict(student)
            finally:
                conn.close()

    if not student:
        return jsonify({'error': 'No account found with this email. Please sign up first.'}), 401

    if not check_password_hash(student['password_hash'], password):
        return jsonify({'error': 'Incorrect password. Please verify and try again.'}), 401

    company_id = student['company_id']
    student_name = student['student_name']
    student_email = student['email']

    # Fetch company name & slug
    company_name = company_id
    slug = ''
    conn = get_db_connection()
    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute('SELECT "Company Name", "Slug" FROM Companies WHERE "Company ID" = %s', (company_id,))
            c_row = cursor.fetchone()
            if c_row:
                company_name = c_row['Company Name'] or company_id
                slug = c_row['Slug'] or ''
        finally:
            conn.close()

    token = generate_token({
        'student_id': student.get('id'),
        'student_name': student_name,
        'username': student_name,
        'email': student_email,
        'role': 'student',
        'company_id': company_id,
        'company_name': company_name,
        'slug': slug
    })

    return jsonify({
        'success': True,
        'token': token,
        'user': {
            'student_id': student.get('id'),
            'student_name': student_name,
            'username': student_name,
            'email': student_email,
            'role': 'student',
            'company_id': company_id,
            'company_name': company_name,
            'slug': slug
        }
    }), 200


@api_bp.route('/student/verify-code', methods=['GET'])
@api_bp.route('/user/verify-code', methods=['GET'])
def verify_org_code():
    """
    Verifies an organization code or slug and returns public company information.
    Used by student signup page to display the organization name.
    """
    code = request.args.get('code', '').strip()
    slug = request.args.get('slug', '').strip()

    company = fetch_company_by_code_or_slug(code or slug)
    if not company and slug:
        company = fetch_company_by_code_or_slug(slug)

    if not company:
        return jsonify({'valid': False, 'message': 'Invalid organization code.'}), 404

    return jsonify({
        'valid': True,
        'company_id': company['Company ID'],
        'company_name': company['Company Name'],
        'slug': company.get('Slug', ''),
        'check_in_time': company.get('Check In Time', '09:00:00')[:5],
        'check_out_time': company.get('Check Out Time', '18:00:00')[:5]
    }), 200


@api_bp.route('/student/dashboard', methods=['GET'])
@api_bp.route('/user/dashboard', methods=['GET'])
@token_required
def get_student_dashboard(current_user):
    """
    Returns personalized real-time dashboard data for the authenticated student:
    - Company shift rules
    - Today's attendance status & punch times
    - Monthly statistics (Present, Absent, Hours, On-Time %)
    - Historical attendance logs
    - Payslip itemizations (if generated)
    """
    company_id = current_user.get('company_id')
    student_name = current_user.get('student_name') or current_user.get('username')

    if not company_id or not student_name:
        return jsonify({'error': 'Unauthorized student session.'}), 401

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()

        # 1. Company shift details
        cursor.execute("""
            SELECT "Company ID", "Company Name", "Check In Time", "Check Out Time",
                   "Required Hours", "Leaves Per Month", "Currency", "Address", "Contact", "Email"
            FROM Companies
            WHERE "Company ID" = %s
        """, (company_id,))
        company_row = cursor.fetchone()
        company_data = dict(company_row) if company_row else {
            'Company Name': current_user.get('company_name', company_id),
            'Check In Time': '09:00:00',
            'Check Out Time': '18:00:00',
            'Required Hours': '8.0',
            'Leaves Per Month': '2',
            'Currency': '₹'
        }

        # 2. Today's Punch
        ist_now = get_ist_now()
        today_str = ist_now.strftime('%Y-%m-%d')

        cursor.execute("""
            SELECT in_time, out_time, status, expected_checkout, hours, day_status,
                   location_status, punch_distance_meters, punch_ip
            FROM AttendanceRecords
            WHERE company_id = %s AND user_name = %s AND date = %s
        """, (company_id, student_name, today_str))
        today_row = cursor.fetchone()

        today_punch = {
            'date': today_str,
            'in_time': today_row['in_time'] if today_row and today_row['in_time'] else '—',
            'out_time': today_row['out_time'] if today_row and today_row['out_time'] else '—',
            'status': today_row['status'] if today_row else 'Absent',
            'day_status': today_row['day_status'] if today_row else 'Absent',
            'hours': today_row['hours'] if today_row and today_row['hours'] else '0.0',
            'expected_checkout': today_row['expected_checkout'] if today_row else '',
            'location_status': today_row['location_status'] if today_row else 'Verified'
        }

        # 3. Current Month Attendance Records
        month_prefix = today_str[:7] + '%'
        cursor.execute("""
            SELECT date, in_time, out_time, status, hours, day_status, location_status
            FROM AttendanceRecords
            WHERE company_id = %s AND user_name = %s AND date LIKE %s
            ORDER BY date DESC
        """, (company_id, student_name, month_prefix))
        month_records = cursor.fetchall()

        present_count = 0
        absent_count = 0
        half_day_count = 0
        total_hours = 0.0
        on_time_count = 0
        shift_start = company_data.get('Check In Time', '09:00:00')

        for r in month_records:
            st = r['status'] or 'Absent'
            if st == 'Present':
                present_count += 1
                try:
                    total_hours += float(r['hours'] or 0)
                except ValueError:
                    pass
                # Check on-time
                in_t = r['in_time'] or ''
                if in_t and in_t <= shift_start:
                    on_time_count += 1
            else:
                absent_count += 1

            if r['day_status'] == 'Half Day':
                half_day_count += 1

        on_time_pct = round((on_time_count / present_count) * 100) if present_count > 0 else 100

        # Leave balance from Leaves table
        current_ym = today_str[:7]
        cursor.execute("""
            SELECT "Leaves Allowed", "Leaves Taken"
            FROM Leaves
            WHERE "Company ID" = %s AND "User Name" = %s AND "Year-Month" = %s
        """, (company_id, student_name, current_ym))
        leave_row = cursor.fetchone()
        allowed_leaves = int(leave_row['Leaves Allowed']) if leave_row else int(company_data.get('Leaves Per Month', 2) or 2)
        taken_leaves = int(leave_row['Leaves Taken']) if leave_row else 0
        leave_balance = max(0, allowed_leaves - taken_leaves)

        summary_stats = {
            'month': current_ym,
            'present_days': present_count,
            'absent_days': absent_count,
            'half_days': half_day_count,
            'total_hours': round(total_hours, 1),
            'on_time_percentage': on_time_pct,
            'leave_balance': leave_balance,
            'total_records': len(month_records)
        }

        # 4. Full Attendance History (up to 120 past records)
        cursor.execute("""
            SELECT date, in_time, out_time, status, expected_checkout, hours, day_status, location_status
            FROM AttendanceRecords
            WHERE company_id = %s AND user_name = %s
            ORDER BY date DESC
            LIMIT 120
        """, (company_id, student_name))
        history_rows = cursor.fetchall()
        history = [dict(r) for r in history_rows]

        # 5. Payslips
        cursor.execute("""
            SELECT id, month, year, working_days, present_days, gross_pay, net_pay, status,
                   lop_deduction, pf_deduction, tax_deduction, base_salary, hra, allowances
            FROM Payslips
            WHERE company_id = %s AND user_name = %s
            ORDER BY year DESC, month DESC
        """, (company_id, student_name))
        payslip_rows = cursor.fetchall()
        payslips = [dict(r) for r in payslip_rows]

        return jsonify({
            'success': True,
            'student_name': student_name,
            'email': current_user.get('email', ''),
            'company': company_data,
            'today': today_punch,
            'summary': summary_stats,
            'history': history,
            'payslips': payslips
        }), 200

    except Exception as e:
        return jsonify({'error': f'Failed to fetch dashboard: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/student/export-attendance', methods=['GET'])
@api_bp.route('/user/export-attendance', methods=['GET'])
@token_required
def export_student_attendance(current_user):
    """
    Downloads stylized Excel report (.xlsx) of the student's personal attendance history.
    """
    company_id = current_user.get('company_id')
    student_name = current_user.get('student_name') or current_user.get('username')

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT date, in_time, out_time, hours, status, day_status, location_status
            FROM AttendanceRecords
            WHERE company_id = %s AND user_name = %s
            ORDER BY date DESC
        """, (company_id, student_name))
        records = cursor.fetchall()

        # Build OpenPyXL Workbook
        wb = Workbook()
        ws = wb.active
        ws.title = "Attendance Statement"

        # Theme styling (matching Attendify Purple #6857DF)
        header_fill = PatternFill(start_color="6857DF", end_color="6857DF", fill_type="solid")
        title_font = Font(name="Segoe UI", size=15, bold=True, color="FFFFFF")
        sub_font = Font(name="Segoe UI", size=10, italic=True, color="E0E7FF")
        col_header_fill = PatternFill(start_color="1E1B4B", end_color="1E1B4B", fill_type="solid")
        col_header_font = Font(name="Segoe UI", size=10, bold=True, color="FFFFFF")
        data_font = Font(name="Segoe UI", size=9)
        bold_font = Font(name="Segoe UI", size=9, bold=True)
        center_align = Alignment(horizontal="center", vertical="center")
        left_align = Alignment(horizontal="left", vertical="center")
        thin_border = Border(
            left=Side(style='thin', color='E2E8F0'),
            right=Side(style='thin', color='E2E8F0'),
            top=Side(style='thin', color='E2E8F0'),
            bottom=Side(style='thin', color='E2E8F0')
        )

        # Title Row
        ws.merge_cells("A1:G1")
        title_cell = ws["A1"]
        title_cell.value = f"Attendify • Personal Attendance Statement"
        title_cell.fill = header_fill
        title_cell.font = title_font
        title_cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.row_dimensions[1].height = 36

        # Subtitle Row
        ws.merge_cells("A2:G2")
        sub_cell = ws["A2"]
        sub_cell.value = f"Name: {student_name}   |   Organization: {current_user.get('company_name', company_id)}   |   Exported: {datetime.now().strftime('%d %b %Y, %I:%M %p')}"
        sub_cell.fill = header_fill
        sub_cell.font = sub_font
        sub_cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.row_dimensions[2].height = 22

        # Empty spacing
        ws.row_dimensions[3].height = 10

        # Column Headers
        headers = ["Date", "Punch In", "Punch Out", "Hours Logged", "Status", "Day Status", "Verification"]
        ws.row_dimensions[4].height = 26
        for col_idx, h in enumerate(headers, start=1):
            cell = ws.cell(row=4, column=col_idx, value=h)
            cell.fill = col_header_fill
            cell.font = col_header_font
            cell.alignment = center_align

        # Populate Data
        row_num = 5
        for r in records:
            ws.row_dimensions[row_num].height = 20
            date_val = r['date']
            in_val = r['in_time'] or '—'
            out_val = r['out_time'] or '—'
            hours_val = f"{float(r['hours'] or 0):.2f} hrs" if r['hours'] else '—'
            status_val = r['status'] or 'Absent'
            day_val = r['day_status'] or 'Absent'
            loc_val = r['location_status'] or 'Verified'

            ws.cell(row=row_num, column=1, value=date_val).alignment = center_align
            ws.cell(row=row_num, column=2, value=in_val).alignment = center_align
            ws.cell(row=row_num, column=3, value=out_val).alignment = center_align
            ws.cell(row=row_num, column=4, value=hours_val).alignment = center_align

            c_status = ws.cell(row=row_num, column=5, value=status_val)
            c_status.alignment = center_align
            c_status.font = bold_font
            if status_val == 'Present':
                c_status.fill = PatternFill(start_color="DCFCE7", end_color="DCFCE7", fill_type="solid")
            else:
                c_status.fill = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")

            ws.cell(row=row_num, column=6, value=day_val).alignment = center_align
            ws.cell(row=row_num, column=7, value=loc_val).alignment = center_align

            for c in range(1, 8):
                cell = ws.cell(row=row_num, column=c)
                cell.border = thin_border
                if c != 5:
                    cell.font = data_font

            row_num += 1

        # Auto-adjust column widths
        for col in ws.columns:
            max_len = max(len(str(cell.value or '')) for cell in col)
            col_letter = get_column_letter(col[0].column)
            ws.column_dimensions[col_letter].width = max(max_len + 4, 15)

        output = io.BytesIO()
        wb.save(output)
        output.seek(0)

        filename = f"{student_name.replace(' ', '_')}_Attendance_Statement.xlsx"
        return send_file(
            output,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=filename
        )

    except Exception as e:
        return jsonify({'error': f'Failed to generate Excel export: {str(e)}'}), 500
    finally:
        conn.close()



@api_bp.route('/student/punch', methods=['POST'])
@api_bp.route('/user/punch', methods=['POST'])
@token_required
def student_punch(current_user):
    """
    Self-service punch (Clock In / Clock Out) for the authenticated student/user.
    Supports action: 'checkin', 'checkout', or 'auto'.
    """
    company_id = current_user.get('company_id')
    student_name = current_user.get('student_name') or current_user.get('username')

    if not company_id or not student_name:
        return jsonify({'error': 'Unauthorized user session.'}), 401

    data = request.get_json(silent=True) or {}
    action = (data.get('action') or 'auto').strip().lower()
    image_data = data.get('image')

    now = get_ist_now()
    date_str = now.strftime('%d/%m/%Y')
    time_str = now.strftime('%H:%M:%S')

    attendance = read_attendance_from_db(company_id)
    today_records = [r for r in attendance if r[0] == student_name and r[1] == date_str]

    # Save optional selfie image
    if image_data and isinstance(image_data, str) and ',' in image_data:
        try:
            _, encoded = image_data.split(',', 1)
            img_bytes = base64.b64decode(encoded)
            snap_file = f"{company_id}_{student_name}_{date_str.replace('/', '-')}.jpg"
            snap_path = os.path.join(TEMP_CHECKIN_IMAGES_DIR, snap_file)
            with open(snap_path, 'wb') as sf:
                sf.write(img_bytes)
        except Exception:
            pass

    has_checked_in = bool(today_records and today_records[-1][2])
    has_checked_out = bool(today_records and today_records[-1][3])

    if action == 'auto':
        if not has_checked_in:
            action = 'checkin'
        elif not has_checked_out:
            action = 'checkout'
        else:
            return jsonify({
                'success': True,
                'already_completed': True,
                'message': f'Attendance for today ({date_str}) is already completed.',
                'in_time': format_time_ist(today_records[-1][2]),
                'out_time': format_time_ist(today_records[-1][3]),
                'hours': today_records[-1][6] if len(today_records[-1]) > 6 else '0',
                'day_status': today_records[-1][7] if len(today_records[-1]) > 7 else 'Present'
            }), 200

    if action == 'checkin':
        if has_checked_in:
            return jsonify({
                'error': f'You have already clocked in today at {format_time_ist(today_records[-1][2])}.'
            }), 400

        success, expected_checkout, day_status = log_attendance(company_id, student_name, 'checkin')
        if success:
            return jsonify({
                'success': True,
                'action': 'checkin',
                'message': f'Clock-In recorded successfully at {format_time_ist(time_str)}!',
                'in_time': format_time_ist(time_str),
                'expected_checkout': format_time_ist(expected_checkout),
                'day_status': day_status
            }), 200
        else:
            return jsonify({'error': 'Failed to record Clock-In.'}), 500

    elif action == 'checkout':
        if not has_checked_in:
            return jsonify({'error': 'You must clock in before clocking out.'}), 400
        if has_checked_out:
            return jsonify({
                'error': f'You have already clocked out today at {format_time_ist(today_records[-1][3])}.'
            }), 400

        success, hours_val, day_status = log_attendance(company_id, student_name, 'checkout')
        if success:
            return jsonify({
                'success': True,
                'action': 'checkout',
                'message': f'Clock-Out recorded successfully at {format_time_ist(time_str)}! Total hours: {hours_val}.',
                'out_time': format_time_ist(time_str),
                'hours': hours_val,
                'day_status': day_status
            }), 200
        else:
            return jsonify({'error': 'Failed to record Clock-Out.'}), 500

    else:
        return jsonify({'error': f'Invalid action "{action}".'}), 400
