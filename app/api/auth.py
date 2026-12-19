import os
import re
import hmac
import jwt
import random
import logging
import datetime
from functools import wraps
from flask import request, jsonify, current_app
from werkzeug.security import generate_password_hash, check_password_hash
from app.extensions import limiter
from app.utils.crypto_utils import get_jwt_secret, is_production_env
from app.utils.db_utils import get_db_connection, fetch_user_by_username, resolve_attendance_mode
from app.utils.email_utils import (
    VALID_OTP_PURPOSES,
    OTP_RESEND_COOLDOWN_SECONDS,
    OTP_MAX_ATTEMPTS,
    get_otp_expiry_seconds,
    hash_otp,
    generate_otp_code,
    generate_otp_verified_token,
    verify_otp_verified_token,
    send_brevo_otp_email,
)
from . import api_bp

logger = logging.getLogger(__name__)
JWT_SECRET = get_jwt_secret()
SUPER_ADMIN_USERNAME = os.getenv("SUPER_ADMIN_USERNAME", "admin")
_env_super_admin_password = os.getenv("SUPER_ADMIN_PASSWORD", "").strip()
SUPER_ADMIN_PASSWORD = (
    _env_super_admin_password
    if is_production_env()
    else (_env_super_admin_password or "admin123")
)


def _resolve_org_type(cursor, raw_org_type, parent_company_id):
    """Resolve effective organization_type ('college' vs 'corporate'), inheriting from parent if needed."""
    org_type = (raw_org_type or 'corporate').strip().lower()
    if parent_company_id and org_type != 'college' and cursor:
        cursor.execute('SELECT "Organization Type" FROM Companies WHERE "Company ID" = ?', (parent_company_id,))
        p_row = cursor.fetchone()
        if p_row and p_row.get('Organization Type'):
            org_type = str(p_row.get('Organization Type')).strip().lower()
    return org_type or 'corporate'


def generate_token(payload_data, expires_in_days=7):
    payload = {
        **payload_data,
        'exp': datetime.datetime.utcnow() + datetime.timedelta(days=expires_in_days),
        'iat': datetime.datetime.utcnow()
    }
    return jwt.encode(payload, JWT_SECRET, algorithm='HS256')


def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = None
        if 'Authorization' in request.headers:
            auth_header = request.headers['Authorization']
            if auth_header.startswith('Bearer '):
                token = auth_header.split(' ')[1]
        
        if not token:
            token = request.args.get('token')
            
        if not token:
            return jsonify({'error': 'Authentication token is required.'}), 401

        try:
            current_user = jwt.decode(token, JWT_SECRET, algorithms=['HS256'])
        except jwt.ExpiredSignatureError:
            return jsonify({'error': 'Token has expired. Please log in again.'}), 401
        except Exception:
            return jsonify({'error': 'Invalid or malformed token.'}), 401

        return f(current_user, *args, **kwargs)
    return decorated


EMAIL_REGEX = re.compile(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
PRIVACY_POLICY_VERSION = 'dpdp-2026-v1'


def _is_consent_accepted(data):
    """Verify explicit affirmative DPDP consent flag in signup/verification payloads."""
    val = (data or {}).get('consent_accepted')
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return val == 1
    if isinstance(val, str):
        return val.strip().lower() in ('true', '1', 'yes')
    return False


def _check_email_available(cursor, email, exclude_company_id=None):
    """Ensure email is not already registered on Companies or Users."""
    clean_email = (email or '').strip()
    if exclude_company_id:
        cursor.execute(
            'SELECT "Company ID" FROM Companies WHERE LOWER(TRIM(COALESCE("Email", \'\'))) = LOWER(?) AND "Company ID" != ?',
            (clean_email, exclude_company_id)
        )
    else:
        cursor.execute(
            'SELECT "Company ID" FROM Companies WHERE LOWER(TRIM(COALESCE("Email", \'\'))) = LOWER(?)',
            (clean_email,)
        )
    if cursor.fetchone():
        return False, 'This email is already registered to an organization or branch account.'

    cursor.execute(
        'SELECT "Company ID", "User Name" FROM Users WHERE LOWER(TRIM(COALESCE("Email", \'\'))) = LOWER(?)',
        (clean_email,)
    )
    if cursor.fetchone():
        return False, 'An account with this email already exists. Please sign in instead.'

    return True, None


@api_bp.route('/auth/send-otp', methods=['POST'])
def send_email_otp():
    """
    Generate and dispatch a 6-digit email verification OTP via Brevo.
    Supports purposes: 'org_signup', 'member_signup', and 'branch_setup'.
    """
    data = request.get_json(silent=True) or {}
    email = (data.get('email') or '').strip()
    purpose = (data.get('purpose') or 'org_signup').strip()
    recipient_name = (data.get('name') or data.get('full_name') or data.get('username') or '').strip()
    username = (data.get('username') or '').strip()
    exclude_company_id = (data.get('exclude_company_id') or '').strip() or None

    if purpose not in VALID_OTP_PURPOSES:
        return jsonify({'error': 'Invalid verification purpose.'}), 400
    if not email or not EMAIL_REGEX.match(email):
        return jsonify({'error': 'Please enter a valid email address.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()

        # Pre-check username availability during org_signup before mailing OTP
        if purpose == 'org_signup' and username:
            cursor.execute('SELECT 1 FROM Companies WHERE LOWER("Username") = LOWER(?)', (username,))
            if cursor.fetchone():
                return jsonify({'error': f'Username "{username}" is already taken. If you already have an account, please sign in instead.'}), 409

        # Pre-check email uniqueness across system
        is_avail, email_err = _check_email_available(
            cursor,
            email,
            exclude_company_id=exclude_company_id if purpose == 'branch_setup' else None
        )
        if not is_avail:
            return jsonify({'error': email_err}), 409

        # Enforce resend cooldown per email + purpose
        cursor.execute("""
            SELECT created_at FROM EmailOTPs
            WHERE LOWER(email) = LOWER(?) AND purpose = ?
            ORDER BY created_at DESC LIMIT 1
        """, (email, purpose))
        recent = cursor.fetchone()
        if recent and recent.get('created_at'):
            last_sent = recent['created_at']
            if isinstance(last_sent, datetime.datetime):
                elapsed = (datetime.datetime.utcnow() - last_sent.replace(tzinfo=None)).total_seconds()
                if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
                    wait_secs = max(1, int(OTP_RESEND_COOLDOWN_SECONDS - elapsed))
                    return jsonify({
                        'error': f'Please wait {wait_secs}s before requesting another verification code.',
                        'retry_after': wait_secs
                    }), 429

        # Invalidate previous active OTPs for this email + purpose
        cursor.execute(
            'UPDATE EmailOTPs SET consumed = 1 WHERE LOWER(email) = LOWER(?) AND purpose = ? AND consumed = 0',
            (email, purpose)
        )

        otp_code = generate_otp_code()
        otp_digest = hash_otp(email, purpose, otp_code)
        expiry_seconds = get_otp_expiry_seconds()
        expires_at = datetime.datetime.utcnow() + datetime.timedelta(seconds=expiry_seconds)

        cursor.execute("""
            INSERT INTO EmailOTPs (email, purpose, otp_hash, attempts, consumed, expires_at, created_at)
            VALUES (?, ?, ?, 0, 0, ?, ?)
        """, (email.lower(), purpose, otp_digest, expires_at, datetime.datetime.utcnow()))

        sent_ok, send_err = send_brevo_otp_email(email, otp_code, purpose=purpose, recipient_name=recipient_name)
        if not sent_ok:
            conn.rollback()
            return jsonify({'error': send_err}), 502

        conn.commit()
        return jsonify({
            'success': True,
            'message': f'Verification code sent to {email}.',
            'expires_in': expiry_seconds,
            'resend_cooldown': OTP_RESEND_COOLDOWN_SECONDS
        }), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to send verification OTP: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/auth/verify-otp', methods=['POST'])
def verify_email_otp():
    """
    Validate a 6-digit OTP and issue a short-lived signed verification token.
    """
    data = request.get_json(silent=True) or {}
    email = (data.get('email') or '').strip()
    otp = (data.get('otp') or data.get('code') or '').strip()
    purpose = (data.get('purpose') or 'org_signup').strip()

    if purpose not in VALID_OTP_PURPOSES:
        return jsonify({'error': 'Invalid verification purpose.'}), 400
    if not email or not EMAIL_REGEX.match(email):
        return jsonify({'error': 'Please enter a valid email address.'}), 400
    if not re.match(r'^\d{6}$', otp):
        return jsonify({'error': 'Please enter the 6-digit verification code sent to your email.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, otp_hash, attempts, expires_at
            FROM EmailOTPs
            WHERE LOWER(email) = LOWER(?) AND purpose = ? AND consumed = 0
            ORDER BY created_at DESC LIMIT 1
        """, (email, purpose))
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': 'No active verification code found. Please request a new code.'}), 400

        expires_at = row['expires_at']
        if isinstance(expires_at, datetime.datetime) and datetime.datetime.utcnow() > expires_at.replace(tzinfo=None):
            cursor.execute('UPDATE EmailOTPs SET consumed = 1 WHERE id = ?', (row['id'],))
            conn.commit()
            return jsonify({'error': 'Verification code has expired. Please request a new code.'}), 400

        attempts = int(row['attempts'] or 0)
        if attempts >= OTP_MAX_ATTEMPTS:
            cursor.execute('UPDATE EmailOTPs SET consumed = 1 WHERE id = ?', (row['id'],))
            conn.commit()
            return jsonify({'error': 'Too many incorrect attempts. Please request a new verification code.'}), 429

        expected_digest = hash_otp(email, purpose, otp)
        if not hmac.compare_digest(row['otp_hash'], expected_digest):
            new_attempts = attempts + 1
            cursor.execute('UPDATE EmailOTPs SET attempts = ? WHERE id = ?', (new_attempts, row['id']))
            conn.commit()
            remaining = max(0, OTP_MAX_ATTEMPTS - new_attempts)
            msg = (
                'Too many incorrect attempts. Please request a new verification code.'
                if remaining == 0
                else f'Invalid verification code. {remaining} attempt(s) remaining.'
            )
            return jsonify({'error': msg}), 400

        cursor.execute('UPDATE EmailOTPs SET consumed = 1 WHERE id = ?', (row['id'],))
        conn.commit()

        verified_token = generate_otp_verified_token(email, purpose)
        return jsonify({
            'success': True,
            'verified': True,
            'email': email,
            'purpose': purpose,
            'otp_verification_token': verified_token
        }), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'OTP verification failed: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/auth/register', methods=['POST'])
def register_company():
    """
    Automated self-service signup for new clients.
    Requires verified Brevo Email OTP token and creates the company tenant dynamically.
    """
    data = request.get_json(silent=True) or {}

    company_name = data.get('company_name', '').strip()
    username = data.get('username', '').strip()
    password = data.get('password', '').strip()
    email = data.get('email', '').strip()
    otp_verification_token = (data.get('otp_verification_token') or '').strip()
    check_in_time = data.get('check_in_time', '10:00').strip()
    check_out_time = data.get('check_out_time', '18:30').strip()
    required_hours = str(data.get('required_hours', '7.0')).strip()
    leaves_per_month = str(data.get('leaves_per_month', '2')).strip()
    address = data.get('address', '').strip()
    contact = data.get('contact', '').strip()

    if not company_name or not username or not password or not email:
        return jsonify({'error': 'Company Name, Username, Work Email, and Password are required.'}), 400
    if not EMAIL_REGEX.match(email):
        return jsonify({'error': 'Please enter a valid work email address.'}), 400
    if not _is_consent_accepted(data):
        return jsonify({'error': 'Please accept the Privacy Policy (DPDP Act, 2023) to create your account.'}), 400

    token_ok, token_err = verify_otp_verified_token(otp_verification_token, email, 'org_signup')
    if not token_ok:
        return jsonify({'error': token_err}), 400

    if not re.match(r'^\d{2}:\d{2}(:\d{2})?$', check_in_time):
        check_in_time = '10:00:00'
    elif len(check_in_time) == 5:
        check_in_time += ':00'

    if not re.match(r'^\d{2}:\d{2}(:\d{2})?$', check_out_time):
        check_out_time = '18:30:00'
    elif len(check_out_time) == 5:
        check_out_time += ':00'

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()

        # Check if username already exists (case-insensitive)
        cursor.execute('SELECT * FROM Companies WHERE LOWER("Username") = LOWER(?)', (username,))
        if cursor.fetchone():
            return jsonify({'error': f'Username "{username}" is already taken. If you already have an account, please sign in instead.'}), 409

        # Check email uniqueness globally
        is_avail, email_err = _check_email_available(cursor, email)
        if not is_avail:
            return jsonify({'error': email_err}), 409

        # Generate unique company_id
        base_id = re.sub(r'[^A-Za-z0-9_]+', '_', company_name).strip('_') or 'org'
        company_id = f"{base_id}_01"
        counter = 1
        while True:
            cursor.execute('SELECT "Company ID" FROM Companies WHERE "Company ID" = ?', (company_id,))
            if not cursor.fetchone():
                break
            counter += 1
            company_id = f"{base_id}_{counter:02d}"

        # Generate unique slug
        base_slug = re.sub(r'[^a-z0-9]+', '-', company_name.lower()).strip('-') or 'org'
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

        # Hash password & stamp DPDP consent audit metadata
        password_hash = generate_password_hash(password)
        consent_at = datetime.datetime.utcnow()

        # Insert new company record
        cursor.execute("""
            INSERT INTO Companies (
                "Company ID", "Company Name", "Username", "Password",
                "Leaves Per Month", "Address", "Contact", "Email", "Email Verified",
                "Privacy Consent Accepted", "Privacy Consent At", "Privacy Policy Version",
                "Check In Time", "Check Out Time", "Required Hours",
                "Slug", "Kiosk PIN"
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?)
        """, (
            company_id, company_name, username, password_hash,
            leaves_per_month, address, contact, email,
            consent_at, PRIVACY_POLICY_VERSION,
            check_in_time, check_out_time, required_hours,
            slug, kiosk_pin
        ))

        # Dynamically create company attendance table
        table_name = company_id.replace(" ", "_")
        cursor.execute(f'CREATE TABLE IF NOT EXISTS "{table_name}" (Name TEXT)')

        conn.commit()

        # Generate JWT Token for immediate access
        token = generate_token({
            'company_id': company_id,
            'company_name': company_name,
            'username': username,
            'role': 'company_admin',
            'organization_type': 'corporate',
            'slug': slug
        })

        return jsonify({
            'success': True,
            'message': f'Company "{company_name}" onboarded successfully!',
            'token': token,
            'user': {
                'company_id': company_id,
                'company_name': company_name,
                'username': username,
                'role': 'company_admin',
                'organization_type': 'corporate',
                'email': email,
                'email_verified': True,
                'slug': slug,
                'kiosk_pin': kiosk_pin
            }
        }), 201

    except Exception:
        conn.rollback()
        logger.exception("Failed to create company")
        return jsonify({'error': 'Failed to create company. Please try again.'}), 500
    finally:
        conn.close()


@api_bp.route('/auth/login', methods=['POST'])
@limiter.limit("10 per minute")
def login():
    """
    Unified login endpoint for Company Admins and Super Admin.
    """
    data = request.get_json(silent=True) or {}
    username = data.get('username', '').strip()
    password = data.get('password', '').strip()

    if not username or not password:
        return jsonify({'error': 'Please provide both username and password.'}), 400

    # 1. Check Super Admin credentials
    if SUPER_ADMIN_PASSWORD and hmac.compare_digest(username, SUPER_ADMIN_USERNAME) and hmac.compare_digest(password, SUPER_ADMIN_PASSWORD):
        token = generate_token({
            'company_id': 'GLOBAL_ADMIN',
            'company_name': 'TARS Master Administration',
            'username': username,
            'role': 'super_admin'
        })
        return jsonify({
            'success': True,
            'token': token,
            'user': {
                'username': username,
                'role': 'super_admin',
                'company_name': 'TARS Global Super Admin'
            }
        }), 200

    # 2. Check Company credentials in DB
    user_data = fetch_user_by_username(username)
    if not user_data:
        # 3. Check Employee / Student Member credentials in Users table
        member_conn = get_db_connection()
        if member_conn:
            try:
                m_cursor = member_conn.cursor()
                clean_ident = username.strip()
                m_cursor.execute("""
                    SELECT u.*, c."Company Name", c."Branch Name", c."Slug",
                           c."Check In Time", c."Check Out Time", c."Required Hours",
                           c."Organization Type", c."Parent Company ID", c."Attendance Mode"
                    FROM Users u
                    JOIN Companies c ON c."Company ID" = u."Company ID"
                    WHERE (LOWER(TRIM(COALESCE(u."Email", ''))) = LOWER(?) OR LOWER(TRIM(u."User Name")) = LOWER(?))
                      AND COALESCE(u."Password", '') != ''
                    ORDER BY CASE WHEN LOWER(TRIM(COALESCE(u."Email", ''))) = LOWER(?) THEN 0 ELSE 1 END
                """, (clean_ident, clean_ident, clean_ident))
                candidates = m_cursor.fetchall()
                matched_member = None
                for cand in candidates:
                    pw_hash = cand['Password']
                    if pw_hash and (
                        (pw_hash.startswith(('scrypt:', 'pbkdf2:', 'argon2:')) and check_password_hash(pw_hash, password))
                        or pw_hash == password
                    ):
                        matched_member = dict(cand)
                        break

                if matched_member:
                    from app.utils.face_utils import load_encodings
                    m_comp_id = matched_member['Company ID']
                    m_name = matched_member['User Name']
                    m_email = matched_member.get('Email') or ''
                    m_comp_name = matched_member.get('Company Name') or ''
                    m_branch_name = matched_member.get('Branch Name') or ''
                    m_slug = matched_member.get('Slug') or ''
                    m_org_type = _resolve_org_type(
                        m_cursor,
                        matched_member.get('Organization Type'),
                        matched_member.get('Parent Company ID')
                    )
                    m_att_mode = resolve_attendance_mode(
                        m_cursor,
                        matched_member.get('Attendance Mode'),
                        matched_member.get('Parent Company ID')
                    )
                    encs = load_encodings(m_comp_id)
                    has_bio = m_name in encs and len(encs.get(m_name, [])) > 0

                    token = generate_token({
                        'company_id': m_comp_id,
                        'company_name': m_comp_name,
                        'branch_name': m_branch_name,
                        'username': m_name,
                        'user_name': m_name,
                        'email': m_email,
                        'role': 'member',
                        'organization_type': m_org_type,
                        'attendance_mode': m_att_mode,
                        'slug': m_slug
                    })
                    return jsonify({
                        'success': True,
                        'token': token,
                        'user': {
                            'company_id': m_comp_id,
                            'company_name': m_comp_name,
                            'branch_name': m_branch_name,
                            'username': m_name,
                            'user_name': m_name,
                            'email': m_email,
                            'role': 'member',
                            'organization_type': m_org_type,
                            'attendance_mode': m_att_mode,
                            'slug': m_slug,
                            'has_biometrics': has_bio,
                            'is_first_login': False
                        }
                    }), 200
            finally:
                member_conn.close()

        return jsonify({'error': 'Invalid username or password.'}), 401

    if user_data.get('Credential Active') == 0:
        return jsonify({
            'error': 'Login credentials for this class have not been activated yet. Ask your College Principal to issue your faculty login.'
        }), 403

    stored_password = user_data['Password']
    company_id = user_data['Company ID']
    company_name = user_data['Company Name']

    # Support both hashed password and legacy plaintext password
    is_valid = False
    if stored_password:
        if stored_password.startswith('scrypt:') or stored_password.startswith('pbkdf2:') or stored_password.startswith('argon2:'):
            is_valid = check_password_hash(stored_password, password)
        else:
            is_valid = (stored_password == password)
            if is_valid:
                # Silently auto-upgrade plaintext password to secure hash
                try:
                    conn = get_db_connection()
                    cursor = conn.cursor()
                    cursor.execute('UPDATE Companies SET "Password" = ? WHERE "Company ID" = ?',
                                   (generate_password_hash(password), company_id))
                    conn.commit()
                    conn.close()
                except Exception:
                    pass

    if not is_valid:
        return jsonify({'error': 'Invalid username or password.'}), 401

    slug = user_data.get('Slug') or ''
    kiosk_pin = user_data.get('Kiosk PIN') or ''
    db_role = user_data.get('Role') or 'company_admin'
    db_account_type = user_data.get('Account Type') or ('multi_branch' if db_role == 'master_admin' else 'single')
    db_org_type = user_data.get('Organization Type') or 'corporate'
    db_parent_id = user_data.get('Parent Company ID')
    db_att_mode = user_data.get('Attendance Mode') or 'daily_shift'
    if db_parent_id:
        p_conn = get_db_connection()
        if p_conn:
            try:
                p_cur = p_conn.cursor()
                p_cur.execute('SELECT "Organization Type", "Attendance Mode" FROM Companies WHERE "Company ID" = ?', (db_parent_id,))
                p_row = p_cur.fetchone()
                if p_row:
                    if db_org_type != 'college' and p_row.get('Organization Type'):
                        db_org_type = p_row.get('Organization Type')
                    if db_att_mode != 'classroom' and p_row.get('Attendance Mode'):
                        db_att_mode = p_row.get('Attendance Mode')
            finally:
                p_conn.close()
    db_att_mode = 'classroom' if str(db_att_mode).strip().lower() == 'classroom' else 'daily_shift'
    db_branch_name = user_data.get('Branch Name') or ''
    db_dept_id = user_data.get('Department ID')
    db_dept_name = ''
    db_academic_year = user_data.get('Academic Year') or ''
    db_section = user_data.get('Section') or ''
    if db_dept_id:
        d_conn = get_db_connection()
        if d_conn:
            try:
                d_cur = d_conn.cursor()
                d_cur.execute('SELECT name FROM Departments WHERE id = ?', (db_dept_id,))
                d_row = d_cur.fetchone()
                if d_row:
                    db_dept_name = d_row.get('name') or ''
            finally:
                d_conn.close()
    is_first_login = bool(user_data.get('Is First Login') == 1)

    token = generate_token({
        'company_id': company_id,
        'company_name': company_name,
        'username': username,
        'role': db_role,
        'account_type': db_account_type,
        'organization_type': db_org_type,
        'attendance_mode': db_att_mode,
        'parent_company_id': db_parent_id,
        'branch_name': db_branch_name,
        'department_id': db_dept_id,
        'department_name': db_dept_name,
        'academic_year': db_academic_year,
        'section': db_section,
        'slug': slug
    })

    return jsonify({
        'success': True,
        'token': token,
        'user': {
            'company_id': company_id,
            'company_name': company_name,
            'username': username,
            'role': db_role,
            'account_type': db_account_type,
            'organization_type': db_org_type,
            'attendance_mode': db_att_mode,
            'parent_company_id': db_parent_id,
            'branch_name': db_branch_name,
            'department_id': db_dept_id,
            'department_name': db_dept_name,
            'academic_year': db_academic_year,
            'section': db_section,
            'credential_active': bool(user_data.get('Credential Active', 1) != 0),
            'is_first_login': is_first_login,
            'email': user_data.get('Email', ''),
            'email_verified': bool(user_data.get('Email Verified') == 1),
            'slug': slug,
            'kiosk_pin': kiosk_pin
        }
    }), 200


@api_bp.route('/auth/me', methods=['GET'])
@token_required
def get_current_user(current_user):
    """
    Returns profile information for the authenticated user, always reflecting latest DB state.
    """
    company_id = current_user.get('company_id')
    role = current_user.get('role')

    if role == 'super_admin':
        return jsonify({
            'username': current_user.get('username'),
            'role': 'super_admin',
            'company_name': 'TARS Global Super Admin'
        }), 200

    if role == 'member':
        user_name = current_user.get('user_name') or current_user.get('username')
        conn = get_db_connection()
        member_data = {}
        comp_data = {}
        member_org_type = current_user.get('organization_type', 'corporate')
        member_att_mode = current_user.get('attendance_mode', 'daily_shift')
        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute("""
                    SELECT u."User Name", u."Email", u."Role",
                           c."Company Name", c."Branch Name", c."Slug",
                           c."Check In Time", c."Check Out Time", c."Required Hours",
                           c."Geofence Enabled", c."IP Verification Enabled",
                           c."Organization Type", c."Parent Company ID", c."Attendance Mode"
                    FROM Users u
                    JOIN Companies c ON c."Company ID" = u."Company ID"
                    WHERE u."Company ID" = ? AND u."User Name" = ?
                """, (company_id, user_name))
                row = cursor.fetchone()
                if row:
                    member_data = dict(row)
                    member_org_type = _resolve_org_type(
                        cursor,
                        member_data.get('Organization Type'),
                        member_data.get('Parent Company ID')
                    )
                    member_att_mode = resolve_attendance_mode(
                        cursor,
                        member_data.get('Attendance Mode'),
                        member_data.get('Parent Company ID')
                    )
            finally:
                conn.close()

        from app.utils.face_utils import load_encodings
        encs = load_encodings(company_id)
        has_bio = user_name in encs and len(encs.get(user_name, [])) > 0

        return jsonify({
            'username': member_data.get('User Name') or user_name,
            'user_name': member_data.get('User Name') or user_name,
            'email': member_data.get('Email') or current_user.get('email', ''),
            'role': 'member',
            'organization_type': member_org_type,
            'attendance_mode': member_att_mode,
            'company_id': company_id,
            'company_name': member_data.get('Company Name') or current_user.get('company_name', ''),
            'branch_name': member_data.get('Branch Name') or current_user.get('branch_name', ''),
            'slug': member_data.get('Slug') or current_user.get('slug', ''),
            'has_biometrics': has_bio,
            'is_first_login': False,
            'details': member_data
        }), 200

    conn = get_db_connection()
    company_info = {}
    db_role = role
    db_account_type = current_user.get('account_type', 'single')
    db_org_type = current_user.get('organization_type', 'corporate')
    db_att_mode = current_user.get('attendance_mode', 'daily_shift')
    db_parent_id = current_user.get('parent_company_id')
    db_branch_name = current_user.get('branch_name', '')
    db_company_name = current_user.get('company_name', '')
    db_username = current_user.get('username', '')
    db_slug = current_user.get('slug', '')
    db_kiosk_pin = ''
    db_dept_id = current_user.get('department_id')
    db_dept_name = current_user.get('department_name', '')
    db_academic_year = current_user.get('academic_year', '')
    db_section = current_user.get('section', '')
    db_cred_active = True
    is_first_login = False

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute('SELECT * FROM Companies WHERE "Company ID" = ?', (company_id,))
            row = cursor.fetchone()
            if row:
                company_info = dict(row)
                if 'Password' in company_info:
                    del company_info['Password']
                db_role = company_info.get('Role') or db_role
                db_account_type = company_info.get('Account Type') or db_account_type
                db_org_type = company_info.get('Organization Type') or db_org_type
                db_parent_id = company_info.get('Parent Company ID') or db_parent_id
                if db_parent_id and db_org_type != 'college':
                    cursor.execute('SELECT "Organization Type" FROM Companies WHERE "Company ID" = ?', (db_parent_id,))
                    p_row = cursor.fetchone()
                    if p_row and p_row.get('Organization Type'):
                        db_org_type = p_row.get('Organization Type')
                db_att_mode = resolve_attendance_mode(cursor, company_info.get('Attendance Mode'), db_parent_id)
                db_branch_name = company_info.get('Branch Name') or db_branch_name
                db_company_name = company_info.get('Company Name') or db_company_name
                db_username = company_info.get('Username') or db_username
                db_slug = company_info.get('Slug') or db_slug
                db_kiosk_pin = company_info.get('Kiosk PIN') or db_kiosk_pin
                db_dept_id = company_info.get('Department ID')
                db_academic_year = company_info.get('Academic Year') or ''
                db_section = company_info.get('Section') or ''
                db_cred_active = bool(company_info.get('Credential Active', 1) != 0)
                if db_dept_id:
                    cursor.execute('SELECT name FROM Departments WHERE id = ?', (db_dept_id,))
                    drow = cursor.fetchone()
                    if drow:
                        db_dept_name = drow.get('name') or ''
                is_first_login = bool(company_info.get('Is First Login') == 1)
        finally:
            conn.close()

    return jsonify({
        'username': db_username,
        'role': db_role,
        'account_type': db_account_type,
        'organization_type': db_org_type,
        'attendance_mode': db_att_mode,
        'parent_company_id': db_parent_id,
        'branch_name': db_branch_name,
        'department_id': db_dept_id,
        'department_name': db_dept_name,
        'academic_year': db_academic_year,
        'section': db_section,
        'credential_active': db_cred_active,
        'is_first_login': is_first_login,
        'email': company_info.get('Email', ''),
        'email_verified': bool(company_info.get('Email Verified') == 1),
        'slug': db_slug,
        'kiosk_pin': db_kiosk_pin,
        'company_id': company_id,
        'company_name': db_company_name,
        'details': company_info
    }), 200


def _extract_kiosk_slug(raw_value):
    val = (raw_value or '').strip()
    if not val:
        return ''
    if '://' in val:
        from urllib.parse import urlparse
        val = urlparse(val).path
    val = val.split('?')[0].split('#')[0].strip('/')
    parts = [p for p in val.split('/') if p]
    if 'kiosk' in parts:
        idx = parts.index('kiosk')
        if idx + 1 < len(parts):
            return parts[idx + 1].strip().lower()
        if idx > 0:
            return parts[idx - 1].strip().lower()
    return (parts[-1] if parts else val).strip().lower()


def _validate_member_kiosk_signup(cursor, full_name, email, password, kiosk_link, kiosk_pin):
    """
    Validates member signup payload against organization slug + Kiosk PIN and uniqueness checks.
    Returns (company_row_dict, error_message, status_code).
    """
    if not full_name or not email or not password:
        return None, 'Full Name, Email, and Password are required.', 400
    if not re.match(r'^[^\s@]+@[^\s@]+\.[^\s@]+$', email):
        return None, 'Please enter a valid email address.', 400
    if len(password) < 6:
        return None, 'Password must be at least 6 characters long.', 400

    clean_slug = _extract_kiosk_slug(kiosk_link)
    clean_pin = (kiosk_pin or '').strip()
    if not clean_slug or not clean_pin:
        return None, 'Kiosk Link / Code and Kiosk Security PIN are required.', 400

    cursor.execute(
        'SELECT * FROM Companies WHERE LOWER("Slug") = LOWER(?) OR LOWER("Company ID") = LOWER(?) LIMIT 1',
        (clean_slug, clean_slug)
    )
    comp = cursor.fetchone()
    if not comp:
        return None, 'Organization Kiosk not found. Please check the Kiosk Link or Code.', 404

    stored_pin = (comp['Kiosk PIN'] or '').strip()
    if not stored_pin or stored_pin != clean_pin:
        return None, 'Incorrect Kiosk PIN. Please verify the code shared by your administrator.', 401

    comp_dict = dict(comp)
    company_id = comp_dict['Company ID']

    # Check global email uniqueness across Companies and Users
    is_avail, email_err = _check_email_available(cursor, email)
    if not is_avail:
        return None, email_err, 409

    # Check if full name already has a password-protected account in this company
    cursor.execute(
        'SELECT "Password" FROM Users WHERE "Company ID" = ? AND LOWER(TRIM("User Name")) = LOWER(?)',
        (company_id, full_name)
    )
    existing_user = cursor.fetchone()
    if existing_user and (existing_user['Password'] or '').strip():
        return None, f'Member "{full_name}" already has an active login account. Please sign in instead.', 409

    return comp_dict, None, 200


@api_bp.route('/auth/member-verify-kiosk', methods=['POST'])
@limiter.limit("8 per minute")
def member_verify_kiosk():
    """
    Step 1 of Employee/Student self-signup:
    Verifies Full Name, Email, Password, Kiosk Link/Code, and Kiosk PIN before opening webcam enrollment.
    """
    data = request.get_json(silent=True) or {}
    full_name = (data.get('full_name') or data.get('name') or '').strip()
    email = (data.get('email') or '').strip()
    password = (data.get('password') or '').strip()
    kiosk_link = data.get('kiosk_link') or data.get('kiosk_code') or data.get('slug') or ''
    kiosk_pin = data.get('kiosk_pin') or data.get('pin') or ''

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection unavailable.'}), 500

    try:
        cursor = conn.cursor()
        comp, err_msg, code = _validate_member_kiosk_signup(cursor, full_name, email, password, kiosk_link, kiosk_pin)
        if err_msg:
            return jsonify({'error': err_msg}), code

        return jsonify({
            'success': True,
            'verified': True,
            'company_id': comp['Company ID'],
            'company_name': comp['Company Name'],
            'branch_name': comp.get('Branch Name') or '',
            'slug': comp.get('Slug') or '',
            'organization_type': _resolve_org_type(cursor, comp.get('Organization Type'), comp.get('Parent Company ID'))
        }), 200
    finally:
        conn.close()


@api_bp.route('/auth/member-register', methods=['POST'])
@limiter.limit("5 per minute")
def member_register():
    """
    Step 2 of Employee/Student self-signup:
    Re-validates Kiosk PIN & account details, extracts 128-d face embeddings from webcam frames,
    creates/links the member account in Users, and returns a member JWT session token.
    """
    data = request.get_json(silent=True) or {}
    full_name = (data.get('full_name') or data.get('name') or '').strip()
    email = (data.get('email') or '').strip()
    password = (data.get('password') or '').strip()
    kiosk_link = data.get('kiosk_link') or data.get('kiosk_code') or data.get('slug') or ''
    kiosk_pin = data.get('kiosk_pin') or data.get('pin') or ''
    otp_verification_token = (data.get('otp_verification_token') or '').strip()
    images = data.get('images', [])

    if not _is_consent_accepted(data):
        return jsonify({'error': 'Please accept the Privacy Policy (DPDP Act, 2023) before enrolling biometrics.'}), 400

    # Student / Kiosk PIN self-registration relies on Kiosk Link + Kiosk PIN + DPDP Consent + Face capture
    # (no costly email OTP dispatch required for kiosk-PIN members).
    email_verified_flag = 1 if (
        otp_verification_token and verify_otp_verified_token(otp_verification_token, email, 'member_signup')[0]
    ) else 0

    if not images or not isinstance(images, list):
        return jsonify({'error': 'Biometric camera frames are required to complete registration.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection unavailable.'}), 500

    try:
        cursor = conn.cursor()
        comp, err_msg, code = _validate_member_kiosk_signup(cursor, full_name, email, password, kiosk_link, kiosk_pin)
        if err_msg:
            return jsonify({'error': err_msg}), code

        company_id = comp['Company ID']
        company_name = comp['Company Name']
        branch_name = comp.get('Branch Name') or ''
        slug = comp.get('Slug') or ''
        member_org_type = _resolve_org_type(
            cursor,
            comp.get('Organization Type'),
            comp.get('Parent Company ID')
        )
        member_att_mode = resolve_attendance_mode(
            cursor,
            comp.get('Attendance Mode'),
            comp.get('Parent Company ID')
        )
        table_name = company_id.replace(' ', '_')

        from app.utils.face_utils import extract_face_embedding, load_encodings, save_encodings, check_duplicate_face
        from app.utils.attendance_utils import TEMP_CHECKIN_IMAGES_DIR
        import base64

        encodings = load_encodings(company_id)
        known_face_encodings = []
        for img_data in images:
            try:
                vec = extract_face_embedding(img_data)
                if vec is not None and len(vec) == 128:
                    known_face_encodings.append(vec)
            except Exception:
                continue

        if len(known_face_encodings) < 2:
            return jsonify({
                'error': f'Face not clearly detected ({len(known_face_encodings)} detected). Please center your face with good lighting and retry.'
            }), 400

        if encodings:
            is_dup, dup_name, _ = check_duplicate_face(
                known_face_encodings,
                encodings,
                threshold=0.50,
                exclude_name=full_name
            )
            if is_dup:
                return jsonify({
                    'error': f'Biometric validation failed: This face is already enrolled under "{dup_name}". Please sign in with your existing account.'
                }), 409

        password_hash = generate_password_hash(password)
        consent_at = datetime.datetime.utcnow()

        # Upsert member record into Users + tenant table + default Leaves
        cursor.execute(f'CREATE TABLE IF NOT EXISTS "{table_name}" (Name TEXT)')
        cursor.execute("""
            INSERT INTO Users (
                "Company ID", "User Name", "Email", "Email Verified",
                "Privacy Consent Accepted", "Privacy Consent At", "Privacy Policy Version",
                "Password", "Role"
            )
            VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'member')
            ON CONFLICT ("Company ID", "User Name") DO UPDATE SET
                "Email" = excluded."Email",
                "Email Verified" = excluded."Email Verified",
                "Privacy Consent Accepted" = 1,
                "Privacy Consent At" = excluded."Privacy Consent At",
                "Privacy Policy Version" = excluded."Privacy Policy Version",
                "Password" = excluded."Password",
                "Role" = 'member'
        """, (company_id, full_name, email, email_verified_flag, consent_at, PRIVACY_POLICY_VERSION, password_hash))

        cursor.execute(f'SELECT 1 FROM "{table_name}" WHERE Name = ?', (full_name,))
        if not cursor.fetchone():
            cursor.execute(f'INSERT INTO "{table_name}" (Name) VALUES (?)', (full_name,))

        year_month = datetime.datetime.now().strftime('%Y-%m')
        cursor.execute("""
            INSERT INTO Leaves ("Company ID", "User Name", "Year-Month", "Leaves Allowed", "Leaves Taken", "Leaves Carried")
            VALUES (?, ?, ?, '2', '0', '0')
            ON CONFLICT ("Company ID", "User Name", "Year-Month") DO NOTHING
        """, (company_id, full_name, year_month))

        conn.commit()

        # Persist 128-d biometric encodings
        encodings[full_name] = known_face_encodings
        save_encodings(company_id, encodings)

        # Save portrait snapshot for dashboard avatar
        try:
            os.makedirs(TEMP_CHECKIN_IMAGES_DIR, exist_ok=True)
            first_img = images[0].split(',')[1] if ',' in images[0] else images[0]
            first_img += '=' * (-len(first_img) % 4)
            img_bytes = base64.b64decode(first_img)
            safe_file_name = os.path.basename(full_name).replace('..', '').strip() or 'member'
            with open(os.path.join(TEMP_CHECKIN_IMAGES_DIR, f"{company_id}_{safe_file_name}_profile.jpg"), 'wb') as f:
                f.write(img_bytes)
        except Exception:
            pass

        token = generate_token({
            'company_id': company_id,
            'company_name': company_name,
            'branch_name': branch_name,
            'username': full_name,
            'user_name': full_name,
            'email': email,
            'role': 'member',
            'organization_type': member_org_type,
            'attendance_mode': member_att_mode,
            'slug': slug
        })

        return jsonify({
            'success': True,
            'message': f'Welcome {full_name}! Biometrics & member portal activated.',
            'token': token,
            'user': {
                'company_id': company_id,
                'company_name': company_name,
                'branch_name': branch_name,
                'username': full_name,
                'user_name': full_name,
                'email': email,
                'email_verified': bool(email_verified_flag),
                'role': 'member',
                'organization_type': member_org_type,
                'attendance_mode': member_att_mode,
                'slug': slug,
                'has_biometrics': True,
                'is_first_login': False
            }
        }), 201

    except Exception:
        conn.rollback()
        logger.exception("Failed to register member")
        return jsonify({'error': 'Failed to register member. Please try again.'}), 500
    finally:
        conn.close()


def _mask_email(email):
    """Mask an email address for unauthenticated password-reset hints (e.g. jo***@college.edu)."""
    if not email or '@' not in email:
        return ''
    local, domain = email.split('@', 1)
    if len(local) <= 2:
        masked_local = local[0] + '***'
    else:
        masked_local = local[:2] + '***'
    return f"{masked_local}@{domain}"


def _resolve_reset_account(cursor, identifier):
    """
    Resolve an account for password reset by Company Username, Company Email, or Member Email.
    Returns dict {'table': 'Companies'|'Users', 'id': ..., 'email': ..., 'name': ...} or None.
    """
    clean_id = (identifier or '').strip()
    if not clean_id:
        return None

    cursor.execute("""
        SELECT "Company ID", "Company Name", "Branch Name", "Username", "Email"
        FROM Companies
        WHERE LOWER(TRIM(COALESCE("Username", ''))) = LOWER(?)
           OR LOWER(TRIM(COALESCE("Email", ''))) = LOWER(?)
        LIMIT 1
    """, (clean_id, clean_id))
    comp = cursor.fetchone()
    if comp:
        return {
            'table': 'Companies',
            'company_id': comp['Company ID'],
            'email': (comp.get('Email') or '').strip(),
            'name': comp.get('Branch Name') or comp.get('Company Name') or comp.get('Username') or 'Admin'
        }

    cursor.execute("""
        SELECT id, "Company ID", "User Name", "Email"
        FROM Users
        WHERE LOWER(TRIM(COALESCE("Email", ''))) = LOWER(?)
          AND COALESCE(TRIM("Email"), '') != ''
        LIMIT 1
    """, (clean_id,))
    usr = cursor.fetchone()
    if usr:
        return {
            'table': 'Users',
            'user_id': usr['id'],
            'company_id': usr['Company ID'],
            'email': (usr.get('Email') or '').strip(),
            'name': usr.get('User Name') or 'Member'
        }

    return None


@api_bp.route('/auth/forgot-password/send-otp', methods=['POST'])
def forgot_password_send_otp():
    """
    Dispatch a 6-digit password reset OTP to the account's registered email.
    Accepts either an Email address or Admin/Classroom Username.
    """
    data = request.get_json(silent=True) or {}
    identifier = (data.get('identifier') or data.get('email') or data.get('username') or '').strip()
    if not identifier:
        return jsonify({'error': 'Please enter your registered email or username.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection unavailable.'}), 500

    try:
        cursor = conn.cursor()
        account = _resolve_reset_account(cursor, identifier)
        if not account:
            return jsonify({'error': 'No account found matching that email or username.'}), 404

        target_email = account.get('email') or ''
        if not target_email or not EMAIL_REGEX.match(target_email):
            return jsonify({'error': 'No recovery email is linked to this account. Please ask your Administrator to update your email or reset it.'}), 400

        # Cooldown check
        cursor.execute("""
            SELECT created_at FROM EmailOTPs
            WHERE LOWER(email) = LOWER(?) AND purpose = 'password_reset'
            ORDER BY created_at DESC LIMIT 1
        """, (target_email,))
        recent = cursor.fetchone()
        if recent and recent.get('created_at'):
            last_sent = recent['created_at']
            if isinstance(last_sent, datetime.datetime):
                elapsed = (datetime.datetime.utcnow() - last_sent.replace(tzinfo=None)).total_seconds()
                if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
                    wait_secs = max(1, int(OTP_RESEND_COOLDOWN_SECONDS - elapsed))
                    return jsonify({
                        'error': f'Please wait {wait_secs}s before requesting another reset code.',
                        'retry_after': wait_secs
                    }), 429

        cursor.execute(
            "UPDATE EmailOTPs SET consumed = 1 WHERE LOWER(email) = LOWER(?) AND purpose = 'password_reset' AND consumed = 0",
            (target_email,)
        )

        otp_code = generate_otp_code()
        otp_digest = hash_otp(target_email, 'password_reset', otp_code)
        expiry_seconds = get_otp_expiry_seconds()
        expires_at = datetime.datetime.utcnow() + datetime.timedelta(seconds=expiry_seconds)

        cursor.execute("""
            INSERT INTO EmailOTPs (email, purpose, otp_hash, attempts, consumed, expires_at, created_at)
            VALUES (?, 'password_reset', ?, 0, 0, ?, ?)
        """, (target_email.lower(), otp_digest, expires_at, datetime.datetime.utcnow()))

        sent_ok, send_err = send_brevo_otp_email(
            target_email,
            otp_code,
            purpose='password_reset',
            recipient_name=account.get('name', '')
        )
        if not sent_ok:
            conn.rollback()
            return jsonify({'error': send_err}), 502

        conn.commit()
        return jsonify({
            'success': True,
            'email_hint': _mask_email(target_email),
            'expires_in': expiry_seconds,
            'resend_cooldown': OTP_RESEND_COOLDOWN_SECONDS,
            'message': f"Password reset code sent to {_mask_email(target_email)}."
        }), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to send password reset code: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/auth/forgot-password/reset', methods=['POST'])
def forgot_password_reset():
    """
    Verify 6-digit password reset OTP and update password cleanly for Companies or Users.
    """
    data = request.get_json(silent=True) or {}
    identifier = (data.get('identifier') or data.get('email') or data.get('username') or '').strip()
    otp = (data.get('otp') or data.get('code') or '').strip()
    new_password = (data.get('new_password') or data.get('password') or '').strip()

    if not identifier:
        return jsonify({'error': 'Registered email or username is required.'}), 400
    if not re.match(r'^\d{6}$', otp):
        return jsonify({'error': 'Please enter the 6-digit verification code sent to your email.'}), 400
    if len(new_password) < 6:
        return jsonify({'error': 'New password must be at least 6 characters long.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection unavailable.'}), 500

    try:
        cursor = conn.cursor()
        account = _resolve_reset_account(cursor, identifier)
        if not account:
            return jsonify({'error': 'No account found matching that email or username.'}), 404

        target_email = account.get('email') or ''
        if not target_email:
            return jsonify({'error': 'No recovery email is linked to this account.'}), 400

        cursor.execute("""
            SELECT id, otp_hash, attempts, expires_at
            FROM EmailOTPs
            WHERE LOWER(email) = LOWER(?) AND purpose = 'password_reset' AND consumed = 0
            ORDER BY created_at DESC LIMIT 1
        """, (target_email,))
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': 'No active reset code found. Please request a new verification code.'}), 400

        expires_at = row['expires_at']
        if isinstance(expires_at, datetime.datetime) and datetime.datetime.utcnow() > expires_at.replace(tzinfo=None):
            cursor.execute('UPDATE EmailOTPs SET consumed = 1 WHERE id = ?', (row['id'],))
            conn.commit()
            return jsonify({'error': 'Reset code has expired. Please request a new code.'}), 400

        attempts = int(row['attempts'] or 0)
        if attempts >= OTP_MAX_ATTEMPTS:
            cursor.execute('UPDATE EmailOTPs SET consumed = 1 WHERE id = ?', (row['id'],))
            conn.commit()
            return jsonify({'error': 'Too many incorrect attempts. Please request a new reset code.'}), 429

        expected_digest = hash_otp(target_email, 'password_reset', otp)
        if not hmac.compare_digest(row['otp_hash'], expected_digest):
            new_attempts = attempts + 1
            cursor.execute('UPDATE EmailOTPs SET attempts = ? WHERE id = ?', (new_attempts, row['id']))
            conn.commit()
            remaining = max(0, OTP_MAX_ATTEMPTS - new_attempts)
            msg = (
                'Too many incorrect attempts. Please request a new reset code.'
                if remaining == 0
                else f'Invalid verification code. {remaining} attempt(s) remaining.'
            )
            return jsonify({'error': msg}), 400

        new_hash = generate_password_hash(new_password)
        if account['table'] == 'Companies':
            cursor.execute(
                'UPDATE Companies SET "Password" = ? WHERE "Company ID" = ?',
                (new_hash, account['company_id'])
            )
        else:
            cursor.execute(
                'UPDATE Users SET "Password" = ? WHERE id = ?',
                (new_hash, account['user_id'])
            )

        cursor.execute('UPDATE EmailOTPs SET consumed = 1 WHERE id = ?', (row['id'],))
        conn.commit()
        return jsonify({
            'success': True,
            'message': 'Password reset successfully! You can now sign in with your new password.'
        }), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to reset password: {str(e)}'}), 500
    finally:
        conn.close()


@api_bp.route('/auth/change-password', methods=['POST'])
@token_required
def change_password(current_user):
    """
    Allows an authenticated Admin, Classroom Teacher, or Student/Employee to change their password.
    """
    data = request.get_json(silent=True) or {}
    current_password = (data.get('current_password') or '').strip()
    new_password = (data.get('new_password') or '').strip()

    if not current_password or not new_password:
        return jsonify({'error': 'Both current password and new password are required.'}), 400
    if len(new_password) < 6:
        return jsonify({'error': 'New password must be at least 6 characters long.'}), 400
    if current_password == new_password:
        return jsonify({'error': 'New password must be different from your current password.'}), 400

    role = current_user.get('role')
    if role == 'super_admin':
        return jsonify({'error': 'System super admin password is managed via environment configuration.'}), 400

    company_id = current_user.get('company_id')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection unavailable.'}), 500

    try:
        cursor = conn.cursor()
        if role == 'member':
            member_name = (current_user.get('user_name') or current_user.get('username') or '').strip()
            cursor.execute(
                'SELECT id, "Password" FROM Users WHERE "Company ID" = ? AND LOWER("User Name") = LOWER(?) LIMIT 1',
                (company_id, member_name)
            )
            row = cursor.fetchone()
            if not row:
                return jsonify({'error': 'Member account not found.'}), 404
            stored_pw = row['Password'] or ''
            valid = (
                (stored_pw.startswith(('scrypt:', 'pbkdf2:', 'argon2:')) and check_password_hash(stored_pw, current_password))
                or (stored_pw == current_password)
            )
            if not valid:
                return jsonify({'error': 'Current password is incorrect.'}), 401
            cursor.execute('UPDATE Users SET "Password" = ? WHERE id = ?', (generate_password_hash(new_password), row['id']))
        else:
            cursor.execute('SELECT "Password" FROM Companies WHERE "Company ID" = ? LIMIT 1', (company_id,))
            row = cursor.fetchone()
            if not row:
                return jsonify({'error': 'Workspace account not found.'}), 404
            stored_pw = row['Password'] or ''
            valid = (
                (stored_pw.startswith(('scrypt:', 'pbkdf2:', 'argon2:')) and check_password_hash(stored_pw, current_password))
                or (stored_pw == current_password)
            )
            if not valid:
                return jsonify({'error': 'Current password is incorrect.'}), 401
            cursor.execute(
                'UPDATE Companies SET "Password" = ? WHERE "Company ID" = ?',
                (generate_password_hash(new_password), company_id)
            )

        conn.commit()
        return jsonify({'success': True, 'message': 'Password updated successfully.'}), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to update password: {str(e)}'}), 500
    finally:
        conn.close()


