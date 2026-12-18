import os
import re
import random
import secrets
import logging
from datetime import datetime
from flask import request, jsonify
from werkzeug.security import generate_password_hash
from app.utils.db_utils import get_db_connection, normalize_attendance_mode, resolve_attendance_mode
from app.utils.attendance_utils import get_ist_now
from app.utils.email_utils import verify_otp_verified_token
from .auth import token_required, _check_email_available, _is_consent_accepted, EMAIL_REGEX, PRIVACY_POLICY_VERSION
from . import api_bp

logger = logging.getLogger(__name__)

DEFAULT_YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year']


def _is_master_operator(current_user):
    user_role = current_user.get('role', '')
    return not (
        user_role not in ('master_admin', 'super_admin', 'company_admin')
        or current_user.get('parent_company_id')
    )


def _fetch_departments_map(cursor, master_id):
    cursor.execute(
        'SELECT id, name, code, created_at FROM Departments WHERE master_company_id = ? ORDER BY id ASC',
        (master_id,)
    )
    rows = [dict(r) for r in cursor.fetchall()]
    return rows, {r['id']: r for r in rows}


def _unique_username(cursor, base_username, exclude_company_id=None):
    clean_base = re.sub(r'[^a-z0-9_]+', '', (base_username or '').lower())[:20] or 'class_admin'
    candidate = clean_base
    idx = 2
    while True:
        if exclude_company_id:
            cursor.execute(
                'SELECT 1 FROM Companies WHERE LOWER("Username") = LOWER(?) AND "Company ID" != ?',
                (candidate, exclude_company_id)
            )
        else:
            cursor.execute('SELECT 1 FROM Companies WHERE LOWER("Username") = LOWER(?)', (candidate,))
        if not cursor.fetchone():
            return candidate
        candidate = f"{clean_base[:16]}_{idx}"
        idx += 1


def _build_share_payload(origin, master_name, branch_name, username, password, kiosk_pin, slug, is_college=False):
    portal_login_url = f"{origin}/login"
    kiosk_url = f"{origin}/kiosk/{slug}"
    if is_college:
        share_text = (
            f"━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n"
            f"Welcome to Attendify - Faculty / Coordinator Access\n"
            f"━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n"
            f"College: {master_name}\n"
            f"Class: {branch_name}\n"
            f"Portal Login: {portal_login_url}\n"
            f"Username: {username}\n"
            f"Password: {password}\n"
            f"First Login Setup: Verify coordinator email via OTP & add subjects.\n\n"
            f"Student Portal Link: {kiosk_url}\n"
            f"Kiosk PIN: {kiosk_pin}\n"
            f"━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
        )
    else:
        share_text = (
            f"━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n"
            f"Welcome to Attendify - Branch Admin Access\n"
            f"━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n"
            f"Organization: {master_name}\n"
            f"Branch / Campus: {branch_name}\n"
            f"Portal Login: {portal_login_url}\n"
            f"Username: {username}\n"
            f"Password: {password}\n"
            f"First Login Setup: Branch manager will add & verify their email via OTP.\n\n"
            f"Dedicated Kiosk URL: {kiosk_url}\n"
            f"Kiosk PIN: {kiosk_pin}\n"
            f"━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
        )
    return portal_login_url, kiosk_url, share_text


def _create_child_company_record(
    cursor,
    *,
    master_company_id,
    master_name,
    master_slug,
    master_org_type,
    branch_att_mode,
    branch_name,
    username,
    password='',
    department_id=None,
    academic_year='',
    section='',
    credential_active=1,
):
    clean_branch_tag = re.sub(r'[^a-zA-Z0-9]+', '_', branch_name).strip('_')[:20] or 'Class'
    base_branch_id = f"{master_company_id}_{clean_branch_tag}"
    branch_company_id = base_branch_id
    counter = 1
    while True:
        cursor.execute('SELECT 1 FROM Companies WHERE "Company ID" = ?', (branch_company_id,))
        if not cursor.fetchone():
            break
        counter += 1
        branch_company_id = f"{base_branch_id}_{counter:02d}"

    branch_slug_part = re.sub(r'[^a-z0-9]+', '-', branch_name.lower()).strip('-')[:25] or 'class'
    base_slug = f"{master_slug}-{branch_slug_part}"
    slug = base_slug
    slug_counter = 1
    while True:
        cursor.execute('SELECT 1 FROM Companies WHERE "Slug" = ?', (slug,))
        if not cursor.fetchone():
            break
        slug_counter += 1
        slug = f"{base_slug}-{slug_counter}"

    kiosk_pin = str(random.randint(100000, 999999))
    raw_secret = password if password else f"__UNSET__{secrets.token_urlsafe(20)}"
    password_hash = generate_password_hash(raw_secret)
    cred_flag = 1 if credential_active else 0

    cursor.execute("""
        INSERT INTO Companies (
            "Company ID", "Company Name", "Branch Name", "Username", "Password",
            "Leaves Per Month", "Email", "Email Verified",
            "Check In Time", "Check Out Time", "Required Hours",
            "Slug", "Kiosk PIN", "Latitude", "Longitude",
            "Geofence Radius", "Geofence Enabled", "Office IP",
            "IP Verification Enabled", "Parent Company ID",
            "Account Type", "Organization Type", "Attendance Mode", "Role", "Is First Login",
            "Department ID", "Academic Year", "Section", "Credential Active"
        )
        VALUES (?, ?, ?, ?, ?, ?, '', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        branch_company_id, master_name, branch_name, username, password_hash,
        '2',
        '09:00:00', '18:00:00', '8.0',
        slug, kiosk_pin, None, None,
        100, 0, '',
        0, master_company_id,
        'single', master_org_type, branch_att_mode, 'branch_admin', 1,
        department_id, (academic_year or '').strip(), (section or '').strip(), cred_flag
    ))

    table_name = branch_company_id.replace(" ", "_")
    cursor.execute(f'CREATE TABLE IF NOT EXISTS "{table_name}" (Name TEXT)')

    cursor.execute("""
        UPDATE Companies
        SET "Account Type" = 'multi_branch', "Role" = 'master_admin'
        WHERE "Company ID" = ? AND ("Account Type" != 'multi_branch' OR "Role" != 'master_admin')
    """, (master_company_id,))

    return {
        'id': branch_company_id,
        'company_id': branch_company_id,
        'branch_name': branch_name,
        'company_name': master_name,
        'username': username,
        'temporary_password': password if cred_flag else '',
        'credential_active': bool(cred_flag),
        'email': '',
        'email_verified': False,
        'is_first_login': True,
        'slug': slug,
        'kiosk_pin': kiosk_pin,
        'attendance_mode': branch_att_mode,
        'department_id': department_id,
        'academic_year': (academic_year or '').strip(),
        'section': (section or '').strip(),
    }


def _create_department_with_years(
    cursor,
    *,
    master_company_id,
    master_name,
    master_slug,
    master_org_type,
    master_att_mode,
    name,
    code,
    target_years,
    section='',
    default_password='',
    origin='http://localhost:3000',
):
    clean_name = (name or '').strip()
    clean_code = (code or '').strip().upper()
    if not clean_code:
        clean_code = re.sub(r'[^A-Za-z0-9]+', '', clean_name).upper()[:10] or 'DEPT'

    cursor.execute(
        'SELECT id FROM Departments WHERE master_company_id = ? AND LOWER(name) = LOWER(?)',
        (master_company_id, clean_name)
    )
    if cursor.fetchone():
        return None, f'Department "{clean_name}" already exists.'

    cursor.execute(
        'INSERT INTO Departments (master_company_id, name, code) VALUES (?, ?, ?)',
        (master_company_id, clean_name, clean_code)
    )
    cursor.execute(
        'SELECT id, name, code FROM Departments WHERE master_company_id = ? AND LOWER(name) = LOWER(?)',
        (master_company_id, clean_name)
    )
    dept_row = dict(cursor.fetchone())
    dept_id = dept_row['id']

    cred_active = 1 if default_password else 0
    created_classes = []
    dept_prefix = re.sub(r'[^a-z0-9]+', '', clean_code.lower())[:8] or re.sub(r'[^a-z0-9]+', '', clean_name.lower())[:8] or 'dept'
    label_prefix = clean_code if len(clean_name) > 12 else clean_name

    for yr in target_years:
        yr_clean = re.sub(r'[^a-z0-9]+', '', yr.lower())[:10] or 'yr'
        sec_clean = re.sub(r'[^a-z0-9]+', '', section.lower())[:4] if section else ''
        uname = _unique_username(cursor, f"{dept_prefix}_{yr_clean}{f'_{sec_clean}' if sec_clean else ''}")
        cls_name = f"{label_prefix} • {yr}" + (f" ({section})" if section else "")
        cls_info = _create_child_company_record(
            cursor,
            master_company_id=master_company_id,
            master_name=master_name,
            master_slug=master_slug,
            master_org_type=master_org_type,
            branch_att_mode=master_att_mode,
            branch_name=cls_name,
            username=uname,
            password=default_password,
            department_id=dept_id,
            academic_year=yr,
            section=section,
            credential_active=cred_active,
        )
        cls_info['kiosk_url'] = f"{origin}/kiosk/{cls_info['slug']}"
        cls_info['department_name'] = clean_name
        created_classes.append(cls_info)

    return {
        **dept_row,
        'total_classes': len(created_classes),
        'active_credentials_count': len(created_classes) if cred_active else 0,
        'pending_credentials_count': 0 if cred_active else len(created_classes),
        'classes': created_classes,
    }, None


def _collect_branches_and_departments(cursor, current_user):
    company_id = current_user.get('company_id')
    parent_id = current_user.get('parent_company_id')
    master_id = parent_id if parent_id else company_id

    dept_rows, dept_map = _fetch_departments_map(cursor, master_id)

    cursor.execute("""
        SELECT
            "Company ID", "Company Name", "Branch Name", "Username",
            "Email", "Email Verified", "Contact", "Address", "Slug", "Kiosk PIN",
            "Check In Time", "Check Out Time", "Required Hours",
            "Latitude", "Longitude", "Geofence Radius", "Geofence Enabled",
            "Office IP", "IP Verification Enabled", "Parent Company ID",
            "Role", "Account Type", "Organization Type", "Attendance Mode", "Is First Login",
            "Department ID", "Academic Year", "Section", "Credential Active",
            created_at
        FROM Companies
        WHERE "Company ID" = ? OR "Parent Company ID" = ?
        ORDER BY
            CASE WHEN "Parent Company ID" IS NULL THEN 0 ELSE 1 END ASC,
            "Academic Year" ASC,
            "Branch Name" ASC,
            created_at ASC
    """, (master_id, master_id))

    rows = cursor.fetchall()
    now_ist = get_ist_now()
    today_dmy = now_ist.strftime('%d/%m/%Y')
    today_ymd = now_ist.strftime('%Y-%m-%d')

    branches = []
    for r in rows:
        b_id = r['Company ID']
        is_hq = (r['Parent Company ID'] is None or r['Parent Company ID'] == '')

        cursor.execute('SELECT COUNT(*) as count FROM Users WHERE "Company ID" = ?', (b_id,))
        user_cnt_row = cursor.fetchone()
        total_users = user_cnt_row['count'] if user_cnt_row else 0

        b_att_mode = resolve_attendance_mode(cursor, r.get('Attendance Mode'), r.get('Parent Company ID'))
        if b_att_mode == 'classroom':
            cursor.execute("""
                SELECT COUNT(DISTINCT user_name) as count
                FROM LectureAttendance
                WHERE company_id = ? AND date = ? AND COALESCE(status, 'Present') IN ('Present', 'Excused')
            """, (b_id, today_dmy))
        else:
            cursor.execute("""
                SELECT COUNT(*) as count
                FROM AttendanceRecords
                WHERE company_id = ? AND (date = ? OR date = ?) AND (status = 'Present' OR day_status = 'Present' OR (in_time IS NOT NULL AND in_time != ''))
            """, (b_id, today_dmy, today_ymd))
        att_cnt_row = cursor.fetchone()
        today_present = att_cnt_row['count'] if att_cnt_row else 0

        att_rate = round((today_present / total_users * 100), 1) if total_users > 0 else 0
        dept_id = r.get('Department ID')
        dept_obj = dept_map.get(dept_id) if dept_id is not None else None
        raw_cred_active = r.get('Credential Active')
        cred_active = True if raw_cred_active is None else bool(raw_cred_active != 0)

        branches.append({
            'id': b_id,
            'company_id': b_id,
            'branch_name': r['Branch Name'] or r['Company Name'],
            'company_name': r['Company Name'],
            'is_hq': is_hq,
            'username': r['Username'],
            'email': r['Email'] or '',
            'email_verified': bool(r.get('Email Verified') == 1),
            'is_first_login': bool(r.get('Is First Login') == 1),
            'credential_active': cred_active,
            'contact': r['Contact'] or '',
            'address': r['Address'] or '',
            'slug': r['Slug'] or '',
            'kiosk_pin': r['Kiosk PIN'] or '',
            'check_in_time': (r['Check In Time'] or '09:00:00')[:5],
            'check_out_time': (r['Check Out Time'] or '18:00:00')[:5],
            'latitude': float(r['Latitude']) if r['Latitude'] is not None else None,
            'longitude': float(r['Longitude']) if r['Longitude'] is not None else None,
            'geofence_radius': int(r['Geofence Radius'] or 100),
            'geofence_enabled': bool(r['Geofence Enabled']),
            'office_ip': r['Office IP'] or '',
            'ip_verification_enabled': bool(r['IP Verification Enabled']),
            'role': r['Role'] or ('master_admin' if is_hq else 'branch_admin'),
            'account_type': r['Account Type'] or 'single',
            'attendance_mode': b_att_mode,
            'department_id': dept_id,
            'department_name': dept_obj['name'] if dept_obj else '',
            'department_code': dept_obj.get('code', '') if dept_obj else '',
            'academic_year': r.get('Academic Year') or '',
            'section': r.get('Section') or '',
            'total_headcount': total_users,
            'today_punches': today_present,
            'total_enrolled': total_users,
            'today_present': today_present,
            'attendance_rate': att_rate,
            'created_at': str(r['created_at']) if r.get('created_at') else ''
        })

    hq_branch = next((b for b in branches if b.get('is_hq')), None)
    child_branches = [b for b in branches if not b.get('is_hq')]

    departments_out = []
    for d in dept_rows:
        d_classes = [b for b in child_branches if b.get('department_id') == d['id']]
        d_enrolled = sum(c.get('total_headcount', 0) for c in d_classes)
        d_present = sum(c.get('today_punches', 0) for c in d_classes)
        d_rate = round((d_present / d_enrolled * 100), 1) if d_enrolled > 0 else 0.0
        active_creds = sum(1 for c in d_classes if c.get('credential_active'))
        departments_out.append({
            'id': d['id'],
            'name': d['name'],
            'code': d.get('code') or '',
            'total_classes': len(d_classes),
            'active_credentials_count': active_creds,
            'pending_credentials_count': len(d_classes) - active_creds,
            'total_enrolled': d_enrolled,
            'today_present': d_present,
            'attendance_rate': d_rate,
            'classes': d_classes,
        })

    unassigned_classes = [b for b in child_branches if b.get('department_id') is None]

    return {
        'master_id': master_id,
        'branches': child_branches,
        'hq': hq_branch or {
            'id': master_id,
            'company_id': master_id,
            'company_name': current_user.get('company_name', 'HQ'),
            'total_headcount': 0,
            'today_punches': 0,
            'attendance_rate': 0
        },
        'all_locations': branches,
        'total_branches': len(child_branches),
        'departments': departments_out,
        'unassigned_classes': unassigned_classes,
    }


@api_bp.route('/branches', methods=['GET'])
@token_required
def list_branches(current_user):
    """List all branches, classrooms, and departments linked to the master organization."""
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()
        payload = _collect_branches_and_departments(cursor, current_user)
        payload['success'] = True
        return jsonify(payload), 200
    except Exception as e:
        logger.error(f"Error fetching branches: {e}")
        return jsonify({'error': f'Failed to fetch branches: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/departments', methods=['GET'])
@token_required
def list_departments(current_user):
    """Return structured Departments -> Classes hierarchy for colleges."""
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        payload = _collect_branches_and_departments(cursor, current_user)
        return jsonify({
            'success': True,
            'departments': payload['departments'],
            'unassigned_classes': payload['unassigned_classes'],
            'total_departments': len(payload['departments']),
        }), 200
    finally:
        conn.close()


@api_bp.route('/departments', methods=['POST'])
@token_required
def create_department(current_user):
    """
    Create a college department (e.g., CSE, IT) and auto-create default Year slots
    (1st Year–4th Year) with Credential Active = 0 until Principal activates each year.
    """
    master_company_id = current_user.get('parent_company_id') or current_user.get('company_id')
    if not _is_master_operator(current_user):
        return jsonify({'error': 'Unauthorized. Only Principal / Master Administrators can add departments.'}), 403

    data = request.get_json(silent=True) or {}
    name = (data.get('name') or '').strip()
    code = (data.get('code') or '').strip().upper()
    years_input = data.get('years')
    create_defaults = bool(data.get('create_default_classes', True))
    section = (data.get('section') or '').strip()
    default_password = (data.get('default_password') or data.get('password') or '').strip()

    if not name:
        return jsonify({'error': 'Department name is required (e.g. CSE, IT).'}), 400

    if isinstance(years_input, list):
        target_years = [str(y).strip() for y in years_input if str(y).strip()]
    elif create_defaults:
        target_years = list(DEFAULT_YEARS)
    else:
        target_years = []

    if default_password and len(default_password) < 6:
        return jsonify({'error': 'Access password must be at least 6 characters.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        cursor.execute(
            'SELECT "Company Name", "Slug", "Organization Type", "Attendance Mode" FROM Companies WHERE "Company ID" = ?',
            (master_company_id,)
        )
        master_row = cursor.fetchone()
        if not master_row:
            return jsonify({'error': 'College organization not found.'}), 404

        origin = request.headers.get('Origin') or (request.host_url.rstrip('/') if request.host_url else 'http://localhost:3000')
        dept_result, err_msg = _create_department_with_years(
            cursor,
            master_company_id=master_company_id,
            master_name=master_row['Company Name'],
            master_slug=master_row['Slug'] or 'college',
            master_org_type=(master_row.get('Organization Type') or 'college').strip().lower(),
            master_att_mode=normalize_attendance_mode(master_row.get('Attendance Mode')),
            name=name,
            code=code,
            target_years=target_years,
            section=section,
            default_password=default_password,
            origin=origin,
        )
        if err_msg:
            return jsonify({'error': err_msg}), 409

        conn.commit()
        return jsonify({
            'success': True,
            'message': f'Department "{dept_result["name"]}" created with {len(dept_result["classes"])} year(s).',
            'department': dept_result,
            'created_classes': dept_result['classes'],
        }), 201
    except Exception as e:
        conn.rollback()
        logger.error(f"Error creating department: {e}")
        return jsonify({'error': f'Failed to create department: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/departments/quick-launch', methods=['POST'])
@token_required
def quick_launch_departments(current_user):
    """
    Batch-create multiple college departments (e.g. CSE, IT, ECE) with default Year slots
    when Super Admin launches Classroom Hub — zero passwords required up front.
    """
    master_company_id = current_user.get('parent_company_id') or current_user.get('company_id')
    if not _is_master_operator(current_user):
        return jsonify({'error': 'Unauthorized. Only Principal / Master Administrators can launch departments.'}), 403

    data = request.get_json(silent=True) or {}
    raw_depts = data.get('departments') or []
    years_input = data.get('years')
    target_years = (
        [str(y).strip() for y in years_input if str(y).strip()]
        if isinstance(years_input, list) and len(years_input) > 0
        else list(DEFAULT_YEARS)
    )

    cleaned_depts = []
    seen_names = set()
    for item in raw_depts:
        if isinstance(item, str):
            nm = item.strip()
            cd = re.sub(r'[^A-Za-z0-9]+', '', nm).upper()[:10]
        elif isinstance(item, dict):
            nm = (item.get('name') or '').strip()
            cd = (item.get('code') or '').strip().upper()
        else:
            continue
        if nm and nm.lower() not in seen_names:
            seen_names.add(nm.lower())
            cleaned_depts.append((nm, cd))

    if not cleaned_depts:
        return jsonify({'error': 'Please select or enter at least one branch / department.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        cursor.execute(
            'SELECT "Company Name", "Slug", "Organization Type", "Attendance Mode" FROM Companies WHERE "Company ID" = ?',
            (master_company_id,)
        )
        master_row = cursor.fetchone()
        if not master_row:
            return jsonify({'error': 'College organization not found.'}), 404

        origin = request.headers.get('Origin') or (request.host_url.rstrip('/') if request.host_url else 'http://localhost:3000')
        created_depts = []
        skipped = []
        for nm, cd in cleaned_depts:
            dept_res, err_msg = _create_department_with_years(
                cursor,
                master_company_id=master_company_id,
                master_name=master_row['Company Name'],
                master_slug=master_row['Slug'] or 'college',
                master_org_type=(master_row.get('Organization Type') or 'college').strip().lower(),
                master_att_mode=normalize_attendance_mode(master_row.get('Attendance Mode')),
                name=nm,
                code=cd,
                target_years=target_years,
                default_password='',
                origin=origin,
            )
            if err_msg:
                skipped.append(nm)
            else:
                created_depts.append(dept_res)

        if not created_depts:
            return jsonify({'error': f'All selected departments already exist ({", ".join(skipped)}).'}), 409

        conn.commit()
        payload = _collect_branches_and_departments(cursor, current_user)
        return jsonify({
            'success': True,
            'message': f'Created {len(created_depts)} department(s) with default year classrooms.',
            'created_departments': created_depts,
            'skipped': skipped,
            'departments': payload['departments'],
            'branches': payload['branches'],
        }), 201
    except Exception as e:
        conn.rollback()
        logger.error(f"Error quick-launching departments: {e}")
        return jsonify({'error': f'Failed to launch departments: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/departments/<int:dept_id>', methods=['PUT', 'DELETE'])
@token_required
def manage_department(current_user, dept_id):
    """Rename or remove a college department."""
    master_company_id = current_user.get('parent_company_id') or current_user.get('company_id')
    if not _is_master_operator(current_user):
        return jsonify({'error': 'Unauthorized. Only Principal / Master Administrators can modify departments.'}), 403

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        cursor.execute(
            'SELECT id, name, code FROM Departments WHERE id = ? AND master_company_id = ?',
            (dept_id, master_company_id)
        )
        dept = cursor.fetchone()
        if not dept:
            return jsonify({'error': 'Department not found.'}), 404

        if request.method == 'PUT':
            data = request.get_json(silent=True) or {}
            new_name = (data.get('name') or dept['name']).strip()
            new_code = (data.get('code') if data.get('code') is not None else (dept['code'] or '')).strip().upper()
            if not new_name:
                return jsonify({'error': 'Department name cannot be empty.'}), 400
            cursor.execute(
                'SELECT 1 FROM Departments WHERE master_company_id = ? AND LOWER(name) = LOWER(?) AND id != ?',
                (master_company_id, new_name, dept_id)
            )
            if cursor.fetchone():
                return jsonify({'error': f'Department "{new_name}" already exists.'}), 409
            cursor.execute(
                'UPDATE Departments SET name = ?, code = ? WHERE id = ?',
                (new_name, new_code, dept_id)
            )
            conn.commit()
            return jsonify({'success': True, 'department': {'id': dept_id, 'name': new_name, 'code': new_code}}), 200

        delete_classes = str(request.args.get('delete_classes', '0')).lower() in ('1', 'true', 'yes')
        if delete_classes:
            cursor.execute('SELECT "Company ID" FROM Companies WHERE "Department ID" = ? AND "Parent Company ID" = ?', (dept_id, master_company_id))
            for cr in cursor.fetchall():
                cid = cr['Company ID']
                tname = cid.replace(" ", "_")
                cursor.execute(f'DROP TABLE IF EXISTS "{tname}"')
                cursor.execute('DELETE FROM FaceEmbeddings WHERE company_id = ?', (cid,))
                cursor.execute('DELETE FROM LectureAttendance WHERE company_id = ?', (cid,))
                cursor.execute('DELETE FROM Users WHERE "Company ID" = ?', (cid,))
                cursor.execute('DELETE FROM AttendanceRecords WHERE company_id = ?', (cid,))
                cursor.execute('DELETE FROM Companies WHERE "Company ID" = ?', (cid,))
        else:
            cursor.execute(
                'UPDATE Companies SET "Department ID" = NULL WHERE "Department ID" = ? AND "Parent Company ID" = ?',
                (dept_id, master_company_id)
            )
        cursor.execute('DELETE FROM Departments WHERE id = ?', (dept_id,))
        conn.commit()
        return jsonify({'success': True, 'message': f'Department "{dept["name"]}" deleted.'}), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to update department: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/branches/<branch_id>/credentials', methods=['POST'])
@token_required
def activate_branch_credentials(current_user, branch_id):
    """
    Create or reset faculty/coordinator login credentials for a specific Department -> Year
    and return the ready-to-share credentials + Student Portal link.
    """
    master_company_id = current_user.get('parent_company_id') or current_user.get('company_id')
    if not _is_master_operator(current_user):
        return jsonify({'error': 'Unauthorized. Only Principal / Master Administrators can issue class credentials.'}), 403

    data = request.get_json(silent=True) or {}
    username = (data.get('username') or '').strip()
    password = (data.get('password') or '').strip()
    email = (data.get('email') or '').strip()

    if not username or len(username) < 3:
        return jsonify({'error': 'Coordinator username must be at least 3 characters.'}), 400
    if not re.match(r'^[a-zA-Z0-9_.-]+$', username):
        return jsonify({'error': 'Username can only contain letters, numbers, underscore, dot, or hyphen.'}), 400
    if not password or len(password) < 6:
        return jsonify({'error': 'Access password is required and must be at least 6 characters.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        cursor.execute(
            '''
            SELECT "Company ID", "Company Name", "Branch Name", "Slug", "Kiosk PIN",
                   "Email", "Email Verified", "Attendance Mode", "Organization Type",
                   "Department ID", "Academic Year", "Section"
            FROM Companies
            WHERE "Company ID" = ? AND "Parent Company ID" = ?
            ''',
            (branch_id, master_company_id)
        )
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': 'Classroom not found or unauthorized.'}), 404

        cursor.execute(
            'SELECT 1 FROM Companies WHERE LOWER("Username") = LOWER(?) AND "Company ID" != ?',
            (username, branch_id)
        )
        if cursor.fetchone():
            return jsonify({'error': f'Username "{username}" is already taken. Please choose another username.'}), 409

        updates = [
            '"Username" = ?',
            '"Password" = ?',
            '"Credential Active" = 1',
            '"Is First Login" = 1',
        ]
        params = [username, generate_password_hash(password)]

        if email:
            if not EMAIL_REGEX.match(email):
                return jsonify({'error': 'Please enter a valid coordinator email address.'}), 400
            is_avail, email_err = _check_email_available(cursor, email, exclude_company_id=branch_id)
            if not is_avail:
                return jsonify({'error': email_err}), 409
            updates.extend(['"Email" = ?', '"Email Verified" = 1'])
            params.extend([email])

        params.append(branch_id)
        cursor.execute(f'UPDATE Companies SET {", ".join(updates)} WHERE "Company ID" = ?', tuple(params))
        conn.commit()

        origin = request.headers.get('Origin') or (request.host_url.rstrip('/') if request.host_url else 'http://localhost:3000')
        slug = row.get('Slug') or ''
        kiosk_pin = row.get('Kiosk PIN') or ''
        is_college = (row.get('Organization Type') or 'college').strip().lower() == 'college'
        portal_login_url, kiosk_url, share_text = _build_share_payload(
            origin=origin,
            master_name=row['Company Name'],
            branch_name=row['Branch Name'] or row['Company Name'],
            username=username,
            password=password,
            kiosk_pin=kiosk_pin,
            slug=slug,
            is_college=is_college,
        )

        return jsonify({
            'success': True,
            'message': f'Login credentials activated for "{row["Branch Name"]}".',
            'branch': {
                'id': row['Company ID'],
                'company_id': row['Company ID'],
                'branch_name': row['Branch Name'] or row['Company Name'],
                'company_name': row['Company Name'],
                'username': username,
                'temporary_password': password,
                'credential_active': True,
                'email': email or (row.get('Email') or ''),
                'email_verified': bool(email or row.get('Email Verified') == 1),
                'is_first_login': True,
                'slug': slug,
                'kiosk_pin': kiosk_pin,
                'portal_login_url': portal_login_url,
                'kiosk_url': kiosk_url,
                'department_id': row.get('Department ID'),
                'academic_year': row.get('Academic Year') or '',
                'section': row.get('Section') or '',
                'share_text': share_text,
            }
        }), 200
    except Exception as e:
        conn.rollback()
        logger.error(f"Error activating branch credentials for {branch_id}: {e}")
        return jsonify({'error': f'Failed to activate credentials: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/branches', methods=['POST'])
@token_required
def create_branch(current_user):
    """
    Creates a new branch / section / partner hub under the Master Organization.
    Classroom Year/Section slots under a department can omit password (credential_active=0 until activated).
    """
    master_company_id = current_user.get('parent_company_id') or current_user.get('company_id')
    if not _is_master_operator(current_user):
        return jsonify({'error': 'Unauthorized. Only Master Administrators can add branches.'}), 403

    data = request.get_json(silent=True) or {}
    branch_name = (data.get('branch_name') or '').strip()
    username = (data.get('username') or '').strip()
    password = (data.get('password') or '').strip()

    if not branch_name:
        return jsonify({'error': 'Branch or Classroom Name is required.'}), 400

    is_classroom_req = bool(
        data.get('department_id') not in (None, '', 'null')
        or (current_user.get('attendance_mode') or '').lower() == 'classroom'
    )

    if password and len(password) < 6:
        return jsonify({'error': 'Access password must be at least 6 characters.'}), 400
    if not password and not is_classroom_req:
        return jsonify({'error': 'Access password is required and must be at least 6 characters.'}), 400

    cred_active = 1 if password else 0

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()

        if not username:
            base_user = re.sub(r'[^a-zA-Z0-9]+', '', branch_name.lower())[:14] or 'class'
            username = _unique_username(cursor, base_user)
        else:
            cursor.execute('SELECT "Company ID" FROM Companies WHERE LOWER("Username") = LOWER(?)', (username,))
            if cursor.fetchone():
                return jsonify({'error': f'Username "{username}" is already taken. Please choose another username.'}), 409

        cursor.execute('SELECT "Company Name", "Slug", "Organization Type", "Attendance Mode" FROM Companies WHERE "Company ID" = ?', (master_company_id,))
        master_row = cursor.fetchone()
        if not master_row:
            return jsonify({'error': 'Master organization not found.'}), 404

        master_name = master_row['Company Name']
        master_slug = master_row['Slug'] or 'org'
        master_org_type = (master_row.get('Organization Type') or 'corporate').strip().lower()
        master_att_mode = normalize_attendance_mode(master_row.get('Attendance Mode'))
        requested_att_mode = data.get('attendance_mode')
        branch_att_mode = normalize_attendance_mode(requested_att_mode) if requested_att_mode else master_att_mode

        raw_dept_id = data.get('department_id')
        department_id = None
        dept_name = ''
        if raw_dept_id not in (None, '', 'null'):
            try:
                cand_did = int(raw_dept_id)
                cursor.execute('SELECT id, name FROM Departments WHERE id = ? AND master_company_id = ?', (cand_did, master_company_id))
                drow = cursor.fetchone()
                if not drow:
                    return jsonify({'error': 'Selected department was not found.'}), 404
                department_id = drow['id']
                dept_name = drow['name']
            except (TypeError, ValueError):
                return jsonify({'error': 'Invalid department_id.'}), 400

        academic_year = (data.get('academic_year') or '').strip()
        section = (data.get('section') or '').strip()

        branch_obj = _create_child_company_record(
            cursor,
            master_company_id=master_company_id,
            master_name=master_name,
            master_slug=master_slug,
            master_org_type=master_org_type,
            branch_att_mode=branch_att_mode,
            branch_name=branch_name,
            username=username,
            password=password,
            department_id=department_id,
            academic_year=academic_year,
            section=section,
            credential_active=cred_active,
        )

        conn.commit()

        origin = request.headers.get('Origin') or (request.host_url.rstrip('/') if request.host_url else 'http://localhost:3000')
        portal_login_url, kiosk_url, share_card_text = _build_share_payload(
            origin=origin,
            master_name=master_name,
            branch_name=branch_name,
            username=username,
            password=password,
            kiosk_pin=branch_obj['kiosk_pin'],
            slug=branch_obj['slug'],
            is_college=(master_org_type == 'college'),
        )

        branch_obj['kiosk_url'] = kiosk_url
        branch_obj['portal_login_url'] = portal_login_url
        branch_obj['department_name'] = dept_name
        branch_obj['share_text'] = share_card_text if cred_active else ''

        return jsonify({
            'success': True,
            'message': f'"{branch_name}" created successfully!',
            'branch': branch_obj,
        }), 201

    except Exception as e:
        conn.rollback()
        logger.error(f"Error creating branch: {e}")
        return jsonify({'error': f'Failed to create branch: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/branches/<branch_id>', methods=['PUT'])
@token_required
def update_branch(current_user, branch_id):
    """
    Updates a child branch / classroom's display name, department mapping, coordinator email, and/or shared password
    without affecting Company ID, Slug, enrolled students, or attendance history.
    """
    master_company_id = current_user.get('parent_company_id') or current_user.get('company_id')
    if not _is_master_operator(current_user):
        return jsonify({'error': 'Unauthorized. Only Master Administrators can edit branches or classrooms.'}), 403

    data = request.get_json(silent=True) or {}

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute(
            '''
            SELECT "Company ID", "Company Name", "Branch Name", "Username", "Email", "Email Verified",
                   "Slug", "Kiosk PIN", "Is First Login", "Attendance Mode", "Credential Active"
            FROM Companies
            WHERE "Company ID" = ? AND "Parent Company ID" = ?
            ''',
            (branch_id, master_company_id)
        )
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': 'Branch or classroom not found or unauthorized.'}), 404

        updates = []
        params = []

        if 'branch_name' in data:
            new_branch_name = (data.get('branch_name') or '').strip()
            if not new_branch_name:
                return jsonify({'error': 'Classroom / branch name cannot be empty.'}), 400
            updates.append('"Branch Name" = ?')
            params.append(new_branch_name)

        if 'email' in data:
            new_email = (data.get('email') or '').strip()
            existing_email = (row.get('Email') or '').strip()
            if new_email:
                if not EMAIL_REGEX.match(new_email):
                    return jsonify({'error': 'Please enter a valid coordinator email address.'}), 400
                is_avail, email_err = _check_email_available(cursor, new_email, exclude_company_id=branch_id)
                if not is_avail:
                    return jsonify({'error': email_err}), 409
                updates.append('"Email" = ?')
                params.append(new_email)
                if new_email.lower() != existing_email.lower():
                    updates.append('"Email Verified" = 1')
            else:
                updates.append('"Email" = ?')
                params.append('')
                updates.append('"Email Verified" = 0')

        raw_pw = (data.get('new_password') if data.get('new_password') is not None else data.get('password'))
        if raw_pw is not None and str(raw_pw).strip() != '':
            clean_pw = str(raw_pw).strip()
            if len(clean_pw) < 6:
                return jsonify({'error': 'New password must be at least 6 characters long.'}), 400
            updates.append('"Password" = ?')
            params.append(generate_password_hash(clean_pw))
            updates.append('"Credential Active" = 1')

        if 'department_id' in data:
            raw_did = data.get('department_id')
            if raw_did in (None, '', 'null'):
                updates.append('"Department ID" = ?')
                params.append(None)
            else:
                try:
                    did = int(raw_did)
                    cursor.execute('SELECT id FROM Departments WHERE id = ? AND master_company_id = ?', (did, master_company_id))
                    if not cursor.fetchone():
                        return jsonify({'error': 'Selected department not found.'}), 404
                    updates.append('"Department ID" = ?')
                    params.append(did)
                except (TypeError, ValueError):
                    return jsonify({'error': 'Invalid department_id.'}), 400

        if 'academic_year' in data:
            updates.append('"Academic Year" = ?')
            params.append((data.get('academic_year') or '').strip())

        if 'section' in data:
            updates.append('"Section" = ?')
            params.append((data.get('section') or '').strip())

        if not updates:
            return jsonify({'error': 'Please provide at least one field to update.'}), 400

        params.append(branch_id)
        cursor.execute(
            f'UPDATE Companies SET {", ".join(updates)} WHERE "Company ID" = ?',
            tuple(params)
        )
        conn.commit()

        cursor.execute(
            '''
            SELECT "Company ID", "Company Name", "Branch Name", "Username", "Email", "Email Verified",
                   "Slug", "Kiosk PIN", "Is First Login", "Attendance Mode",
                   "Department ID", "Academic Year", "Section", "Credential Active"
            FROM Companies WHERE "Company ID" = ?
            ''',
            (branch_id,)
        )
        updated = cursor.fetchone()
        raw_cred_active = updated.get('Credential Active')
        return jsonify({
            'success': True,
            'message': f'"{updated["Branch Name"]}" updated successfully.',
            'branch': {
                'id': updated['Company ID'],
                'company_id': updated['Company ID'],
                'branch_name': updated['Branch Name'],
                'company_name': updated['Company Name'],
                'username': updated['Username'],
                'email': updated['Email'] or '',
                'email_verified': bool(updated.get('Email Verified') == 1),
                'slug': updated.get('Slug') or '',
                'kiosk_pin': updated.get('Kiosk PIN') or '',
                'is_first_login': bool(updated.get('Is First Login') == 1),
                'credential_active': True if raw_cred_active is None else bool(raw_cred_active != 0),
                'attendance_mode': updated.get('Attendance Mode') or 'daily_shift',
                'department_id': updated.get('Department ID'),
                'academic_year': updated.get('Academic Year') or '',
                'section': updated.get('Section') or '',
            }
        }), 200
    except Exception as e:
        conn.rollback()
        logger.error(f"Error updating branch {branch_id}: {e}")
        return jsonify({'error': f'Failed to update branch: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/branches/<branch_id>', methods=['DELETE'])
@token_required
def delete_branch(current_user, branch_id):
    """Deletes a child branch under the master organization."""
    master_company_id = current_user.get('parent_company_id') or current_user.get('company_id')
    if not _is_master_operator(current_user):
        return jsonify({'error': 'Unauthorized. Only Master Administrators can delete branches.'}), 403

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute('SELECT "Company ID", "Branch Name" FROM Companies WHERE "Company ID" = ? AND "Parent Company ID" = ?', (branch_id, master_company_id))
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': 'Branch not found or unauthorized.'}), 404

        branch_name = row['Branch Name']
        table_name = branch_id.replace(" ", "_")
        cursor.execute(f'DROP TABLE IF EXISTS "{table_name}"')
        cursor.execute('DELETE FROM FaceEmbeddings WHERE company_id = ?', (branch_id,))
        cursor.execute('DELETE FROM LectureAttendance WHERE company_id = ?', (branch_id,))
        cursor.execute('DELETE FROM Users WHERE "Company ID" = ?', (branch_id,))
        cursor.execute('DELETE FROM AttendanceRecords WHERE company_id = ?', (branch_id,))
        cursor.execute('DELETE FROM Companies WHERE "Company ID" = ?', (branch_id,))
        conn.commit()

        return jsonify({'success': True, 'message': f'Branch "{branch_name}" deleted successfully.'}), 200

    except Exception as e:
        conn.rollback()
        logger.error(f"Error deleting branch: {e}")
        return jsonify({'error': f'Failed to delete branch: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/branches/verify-manager-email', methods=['POST'])
@token_required
def verify_branch_manager_email(current_user):
    """
    Allows a branch administrator during first-login onboarding to bind and verify
    their manager email via Brevo OTP before configuring shifts & geofencing.
    """
    if current_user.get('role') in ('kiosk', 'member', 'super_admin'):
        return jsonify({'error': 'Unauthorized for this account type.'}), 403

    company_id = current_user.get('company_id')
    if not company_id:
        return jsonify({'error': 'Missing company session.'}), 400

    data = request.get_json(silent=True) or {}
    email = (data.get('email') or '').strip()
    otp_verification_token = (data.get('otp_verification_token') or '').strip()

    if not email or not EMAIL_REGEX.match(email):
        return jsonify({'error': 'Please enter a valid email address.'}), 400
    if not _is_consent_accepted(data):
        return jsonify({'error': 'Please accept the Privacy Policy (DPDP Act, 2023) to continue.'}), 400

    token_ok, token_err = verify_otp_verified_token(otp_verification_token, email, 'branch_setup')
    if not token_ok:
        return jsonify({'error': token_err}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()
        is_avail, email_err = _check_email_available(cursor, email, exclude_company_id=company_id)
        if not is_avail:
            return jsonify({'error': email_err}), 409

        consent_at = datetime.utcnow()
        cursor.execute("""
            UPDATE Companies
            SET "Email" = ?,
                "Email Verified" = 1,
                "Privacy Consent Accepted" = 1,
                "Privacy Consent At" = ?,
                "Privacy Policy Version" = ?
            WHERE "Company ID" = ?
        """, (email, consent_at, PRIVACY_POLICY_VERSION, company_id))
        conn.commit()

        return jsonify({
            'success': True,
            'email': email,
            'email_verified': True,
            'message': 'Branch manager email verified and linked successfully.'
        }), 200
    except Exception as e:
        conn.rollback()
        logger.error(f"Error verifying branch manager email: {e}")
        return jsonify({'error': f'Failed to save branch email: {str(e)}'}), 500
    finally:
        conn.close()
