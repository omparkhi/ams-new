import os
import re
import random
import logging
from datetime import datetime, date
from flask import request, jsonify
from werkzeug.security import generate_password_hash
from app.utils.db_utils import get_db_connection, normalize_attendance_mode, resolve_attendance_mode
from app.utils.attendance_utils import get_ist_now
from app.utils.email_utils import verify_otp_verified_token
from .auth import token_required, generate_token, _check_email_available, _is_consent_accepted, EMAIL_REGEX, PRIVACY_POLICY_VERSION
from . import api_bp

logger = logging.getLogger(__name__)


@api_bp.route('/branches', methods=['GET'])
@token_required
def list_branches(current_user):
    """
    List all branches and hubs linked to the master organization.
    Returns live statistics: enrolled student count, today's attendance count, and kiosk details.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    company_id = current_user.get('company_id')
    parent_id = current_user.get('parent_company_id')

    # Determine Master Organization ID
    master_id = parent_id if parent_id else company_id

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()

        # Query all locations under this master organization (including HQ)
        cursor.execute("""
            SELECT 
                "Company ID", "Company Name", "Branch Name", "Username",
                "Email", "Email Verified", "Contact", "Address", "Slug", "Kiosk PIN",
                "Check In Time", "Check Out Time", "Required Hours",
                "Latitude", "Longitude", "Geofence Radius", "Geofence Enabled",
                "Office IP", "IP Verification Enabled", "Parent Company ID",
                "Role", "Account Type", "Organization Type", "Attendance Mode", "Is First Login",
                created_at
            FROM Companies
            WHERE "Company ID" = ? OR "Parent Company ID" = ?
            ORDER BY 
                CASE WHEN "Parent Company ID" IS NULL THEN 0 ELSE 1 END ASC,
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

            # Enrolled users in this branch
            cursor.execute('SELECT COUNT(*) as count FROM Users WHERE "Company ID" = ?', (b_id,))
            user_cnt_row = cursor.fetchone()
            total_users = user_cnt_row['count'] if user_cnt_row else 0

            # Today's present count (Classroom mode checks LectureAttendance; Daily Shift checks AttendanceRecords)
            b_att_mode = resolve_attendance_mode(cursor, r.get('Attendance Mode'), r.get('Parent Company ID'))
            if b_att_mode == 'classroom':
                cursor.execute("""
                    SELECT COUNT(DISTINCT user_name) as count
                    FROM LectureAttendance
                    WHERE company_id = ? AND date = ?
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
                'total_headcount': total_users,
                'today_punches': today_present,
                'total_enrolled': total_users,
                'today_present': today_present,
                'attendance_rate': att_rate,
                'created_at': str(r['created_at']) if r.get('created_at') else ''
            })

        hq_branch = next((b for b in branches if b.get('is_hq')), None)
        child_branches = [b for b in branches if not b.get('is_hq')]

        return jsonify({
            'success': True,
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
            'total_branches': len(child_branches)
        }), 200

    except Exception as e:
        logger.error(f"Error fetching branches: {e}")
        return jsonify({'error': f'Failed to fetch branches: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/branches', methods=['POST'])
@token_required
def create_branch(current_user):
    """
    Creates a new branch or partner hub under the Master Organization.
    Generates unique sub-tenant ID, kiosk slug, PIN, and manager login credentials.
    """
    master_company_id = current_user.get('parent_company_id') or current_user.get('company_id')
    user_role = current_user.get('role', '')

    if user_role in ('kiosk', 'member') or (user_role not in ('master_admin', 'super_admin', 'company_admin') and current_user.get('parent_company_id')):
        return jsonify({'error': 'Unauthorized. Only Master Administrators can add branches.'}), 403

    data = request.get_json(silent=True) or {}
    branch_name = (data.get('branch_name') or '').strip()
    username = (data.get('username') or '').strip()
    password = (data.get('password') or '').strip()
    email = (data.get('email') or '').strip()

    if not branch_name:
        return jsonify({'error': 'Branch or Location Name is required.'}), 400

    if not username:
        # Auto-generate username from branch name
        base_user = re.sub(r'[^a-zA-Z0-9]+', '', branch_name.lower())[:12] or 'branch'
        username = f"{base_user}_admin"

    if not password or len(password) < 6:
        return jsonify({'error': 'Access password is required and must be at least 6 characters.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()

        # Check if username is already taken across the system
        cursor.execute('SELECT "Company ID" FROM Companies WHERE LOWER("Username") = LOWER(?)', (username,))
        if cursor.fetchone():
            return jsonify({'error': f'Username "{username}" is already taken. Please choose another username.'}), 409

        # Fetch Master Company Name, Base Slug, Organization Type, and Attendance Mode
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

        # Generate unique Branch Company ID
        clean_branch_tag = re.sub(r'[^a-zA-Z0-9]+', '_', branch_name).strip('_')[:20]
        base_branch_id = f"{master_company_id}_{clean_branch_tag}"
        branch_company_id = base_branch_id
        counter = 1
        while True:
            cursor.execute('SELECT 1 FROM Companies WHERE "Company ID" = ?', (branch_company_id,))
            if not cursor.fetchone():
                break
            counter += 1
            branch_company_id = f"{base_branch_id}_{counter:02d}"

        # Generate unique Kiosk Slug: e.g. "tars-tech-pune-campus"
        branch_slug_part = re.sub(r'[^a-z0-9]+', '-', branch_name.lower()).strip('-')[:25]
        base_slug = f"{master_slug}-{branch_slug_part}"
        slug = base_slug
        slug_counter = 1
        while True:
            cursor.execute('SELECT 1 FROM Companies WHERE "Slug" = ?', (slug,))
            if not cursor.fetchone():
                break
            slug_counter += 1
            slug = f"{base_slug}-{slug_counter}"

        # Generate randomized 6-digit Kiosk PIN
        kiosk_pin = str(random.randint(100000, 999999))
        password_hash = generate_password_hash(password)

        # Insert new branch record with single account_type, unverified empty email, and Is First Login = 1
        cursor.execute("""
            INSERT INTO Companies (
                "Company ID", "Company Name", "Branch Name", "Username", "Password",
                "Leaves Per Month", "Email", "Email Verified",
                "Check In Time", "Check Out Time", "Required Hours",
                "Slug", "Kiosk PIN", "Latitude", "Longitude",
                "Geofence Radius", "Geofence Enabled", "Office IP",
                "IP Verification Enabled", "Parent Company ID",
                "Account Type", "Organization Type", "Attendance Mode", "Role", "Is First Login"
            )
            VALUES (?, ?, ?, ?, ?, ?, '', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            branch_company_id, master_name, branch_name, username, password_hash,
            '2',
            '09:00:00', '18:00:00', '8.0',
            slug, kiosk_pin, None, None,
            100, 0, '',
            0, master_company_id,
            'single', master_org_type, branch_att_mode, 'branch_admin', 1
        ))

        # Dynamically create attendance table for branch
        table_name = branch_company_id.replace(" ", "_")
        cursor.execute(f'CREATE TABLE IF NOT EXISTS "{table_name}" (Name TEXT)')

        # Ensure master company has account_type = 'multi_branch' and role = 'master_admin'
        cursor.execute("""
            UPDATE Companies 
            SET "Account Type" = 'multi_branch', "Role" = 'master_admin' 
            WHERE "Company ID" = ? AND ("Account Type" != 'multi_branch' OR "Role" != 'master_admin')
        """, (master_company_id,))

        conn.commit()

        origin = request.headers.get('Origin') or (request.host_url.rstrip('/') if request.host_url else 'http://localhost:3000')
        portal_login_url = f"{origin}/login"
        kiosk_url = f"{origin}/kiosk/{slug}"

        share_card_text = (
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

        return jsonify({
            'success': True,
            'message': f'Branch "{branch_name}" created successfully!',
            'branch': {
                'id': branch_company_id,
                'company_id': branch_company_id,
                'branch_name': branch_name,
                'company_name': master_name,
                'username': username,
                'password': password,
                'temporary_password': password,
                'email': '',
                'email_verified': False,
                'is_first_login': True,
                'slug': slug,
                'kiosk_pin': kiosk_pin,
                'kiosk_url': kiosk_url,
                'attendance_mode': branch_att_mode,
                'share_text': share_card_text
            }
        }), 201

    except Exception as e:
        conn.rollback()
        logger.error(f"Error creating branch: {e}")
        return jsonify({'error': f'Failed to create branch: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/branches/<branch_id>', methods=['DELETE'])
@token_required
def delete_branch(current_user, branch_id):
    """
    Deletes a child branch under the master organization.
    """
    master_company_id = current_user.get('parent_company_id') or current_user.get('company_id')
    user_role = current_user.get('role', '')

    if user_role not in ('master_admin', 'super_admin', 'company_admin') or current_user.get('parent_company_id'):
        return jsonify({'error': 'Unauthorized. Only Master Administrators can delete branches.'}), 403

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()
        # Verify that branch belongs to this master
        cursor.execute('SELECT "Company ID", "Branch Name" FROM Companies WHERE "Company ID" = ? AND "Parent Company ID" = ?', (branch_id, master_company_id))
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': 'Branch not found or unauthorized.'}), 404

        branch_name = row['Branch Name']
        table_name = branch_id.replace(" ", "_")
        cursor.execute(f'DROP TABLE IF EXISTS "{table_name}"')
        cursor.execute('DELETE FROM Companies WHERE "Company ID" = ?', (branch_id,))
        cursor.execute('DELETE FROM Users WHERE "Company ID" = ?', (branch_id,))
        cursor.execute('DELETE FROM AttendanceRecords WHERE company_id = ?', (branch_id,))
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
