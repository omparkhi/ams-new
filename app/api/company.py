import re
import logging
from flask import request, jsonify
from app.utils.db_utils import get_db_connection, normalize_attendance_mode, resolve_attendance_mode, resolve_scoped_company_id
from app.utils.geo_utils import extract_client_ip
from .auth import token_required
from . import api_bp

logger = logging.getLogger(__name__)


@api_bp.route('/company/my-ip', methods=['GET'])
def get_my_ip():
    """
    Returns the client's current public IP address.
    Zero external API calls; extracted directly from request headers.
    """
    client_ip = extract_client_ip(request)
    return jsonify({'ip': client_ip}), 200


@api_bp.route('/company/settings', methods=['GET'])
@token_required
def get_company_settings(current_user):
    """
    Returns shift policy, geofencing, IP rules, and company configuration.
    """
    company_id = current_user.get('company_id')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()
        req_bid = request.args.get('branch_id', '')
        company_id, scoped_ok = resolve_scoped_company_id(cursor, current_user, req_bid)
        if not scoped_ok:
            return jsonify({'error': 'Unauthorized access to selected classroom.'}), 403
        cursor.execute('SELECT * FROM Companies WHERE "Company ID" = ?', (company_id,))
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': 'Company not found.'}), 404

        data = dict(row)
        if 'Password' in data:
            del data['Password']

        data['attendance_mode'] = resolve_attendance_mode(
            cursor,
            data.get('Attendance Mode'),
            data.get('Parent Company ID')
        )
        raw_min_pct = data.get('Min Attendance Pct')
        try:
            min_pct = int(raw_min_pct) if raw_min_pct is not None else 75
        except (TypeError, ValueError):
            min_pct = 75
        data['min_attendance_pct'] = min(100, max(50, min_pct))
        raw_elig_mode = str(data.get('Eligibility Mode') or 'individual').strip().lower()
        data['eligibility_mode'] = 'overall' if raw_elig_mode == 'overall' else 'individual'
        raw_buf = data.get('Default Buffer Minutes')
        try:
            buf_mins = int(raw_buf) if raw_buf is not None else 0
        except (TypeError, ValueError):
            buf_mins = 0
        data['default_buffer_minutes'] = min(60, max(0, buf_mins))

        # Include client's current IP and default attendance policy fallbacks
        data['current_detected_ip'] = extract_client_ip(request)
        if data.get('Grace Minutes') is None:
            data['Grace Minutes'] = 30
        if not data.get('Half Day Min Hours'):
            data['Half Day Min Hours'] = '3.5'
        if data.get('Min Checkout Cooldown') is None:
            data['Min Checkout Cooldown'] = 15
        if data.get('Strict Half Day Lock') is None:
            data['Strict Half Day Lock'] = 0
        if not data.get('Missed Checkout Rule'):
            data['Missed Checkout Rule'] = 'half_day'
        if data.get('Block After Shift End') is None:
            data['Block After Shift End'] = 1
        if data.get('Bypass Geofence Admin Kiosk') is None:
            data['Bypass Geofence Admin Kiosk'] = 1

        return jsonify({'settings': data}), 200
    finally:
        conn.close()


@api_bp.route('/company/settings', methods=['PUT'])
@token_required
def update_company_settings(current_user):
    """
    Updates shift timings, mandatory hours, geofencing, office IP, and company metadata.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    company_id = current_user.get('company_id')
    data = request.get_json(silent=True) or {}

    check_in_time = data.get('check_in_time', '').strip()
    check_out_time = data.get('check_out_time', '').strip()
    required_hours = str(data.get('required_hours', '')).strip()
    leaves_per_month = str(data.get('leaves_per_month', '')).strip()
    address = data.get('address', '').strip()
    contact = data.get('contact', '').strip()
    email = data.get('email', '').strip()
    kiosk_pin = str(data.get('kiosk_pin', '')).strip()

    # Geofencing & Office Location settings
    latitude = data.get('latitude')
    if latitude is None:
        latitude = data.get('lat')
    longitude = data.get('longitude')
    if longitude is None:
        longitude = data.get('lng') or data.get('lon')
    geofence_radius = data.get('geofence_radius')
    geofence_enabled = data.get('geofence_enabled')

    # Office IP & Network settings
    office_ip = data.get('office_ip', '').strip() if data.get('office_ip') is not None else None
    ip_verification_enabled = data.get('ip_verification_enabled')

    updates = []
    params = []

    if check_in_time:
        if not re.match(r'^\d{2}:\d{2}(:\d{2})?$', check_in_time):
            return jsonify({'error': 'Invalid check-in time format (HH:MM required)'}), 400
        if len(check_in_time) == 5:
            check_in_time += ':00'
        updates.append('"Check In Time" = ?')
        params.append(check_in_time)

    if check_out_time:
        if not re.match(r'^\d{2}:\d{2}(:\d{2})?$', check_out_time):
            return jsonify({'error': 'Invalid check-out time format (HH:MM required)'}), 400
        if len(check_out_time) == 5:
            check_out_time += ':00'
        updates.append('"Check Out Time" = ?')
        params.append(check_out_time)

    if required_hours:
        try:
            float(required_hours)
            updates.append('"Required Hours" = ?')
            params.append(required_hours)
        except ValueError:
            return jsonify({'error': 'Required hours must be a valid number.'}), 400

    if leaves_per_month:
        updates.append('"Leaves Per Month" = ?')
        params.append(leaves_per_month)

    if address:
        updates.append('"Address" = ?')
        params.append(address)

    if contact:
        updates.append('"Contact" = ?')
        params.append(contact)

    if email:
        updates.append('"Email" = ?')
        params.append(email)

    if kiosk_pin:
        if not re.match(r'^\d{4,8}$', kiosk_pin):
            return jsonify({'error': 'Kiosk PIN must be a 4-8 digit number.'}), 400
        updates.append('"Kiosk PIN" = ?')
        params.append(kiosk_pin)

    # Handle Geofencing fields
    if latitude is not None and latitude != '':
        try:
            lat_val = float(latitude)
            if not (-90.0 <= lat_val <= 90.0):
                return jsonify({'error': 'Latitude must be between -90 and 90.'}), 400
            updates.append('"Latitude" = ?')
            params.append(lat_val)
        except ValueError:
            return jsonify({'error': 'Invalid latitude value.'}), 400

    if longitude is not None and longitude != '':
        try:
            lon_val = float(longitude)
            if not (-180.0 <= lon_val <= 180.0):
                return jsonify({'error': 'Longitude must be between -180 and 180.'}), 400
            updates.append('"Longitude" = ?')
            params.append(lon_val)
        except ValueError:
            return jsonify({'error': 'Invalid longitude value.'}), 400

    if geofence_radius is not None and str(geofence_radius).strip() != '':
        try:
            radius_val = min(500, max(3, int(geofence_radius)))
            updates.append('"Geofence Radius" = ?')
            params.append(radius_val)
        except ValueError:
            return jsonify({'error': 'Geofence radius must be an integer.'}), 400

    if geofence_enabled is not None:
        val = 1 if geofence_enabled in [True, 1, '1', 'true', 'True'] else 0
        updates.append('"Geofence Enabled" = ?')
        params.append(val)

    # Handle IP verification fields
    if office_ip is not None:
        updates.append('"Office IP" = ?')
        params.append(office_ip)

    if ip_verification_enabled is not None:
        val = 1 if ip_verification_enabled in [True, 1, '1', 'true', 'True'] else 0
        updates.append('"IP Verification Enabled" = ?')
        params.append(val)

    # Handle Account Type, Role, Organization Type, and Attendance Mode with privilege-escalation checks
    account_type = data.get('account_type', '').strip().lower()
    role = data.get('role', '').strip().lower()
    organization_type = data.get('organization_type', '').strip().lower()
    raw_attendance_mode = data.get('attendance_mode')

    if role == 'super_admin':
        return jsonify({'error': 'Forbidden: Super admin role cannot be assigned.'}), 403

    if account_type and account_type not in ('single', 'multi_branch'):
        return jsonify({'error': 'Invalid account type.'}), 400
    if role and role not in ('company_admin', 'master_admin'):
        return jsonify({'error': 'Invalid administrator role.'}), 400
    if organization_type and organization_type not in ('corporate', 'college', 'institute'):
        return jsonify({'error': 'Invalid organization type.'}), 400

    if account_type or role:
        chk_conn = get_db_connection()
        if not chk_conn:
            return jsonify({'error': 'Database error.'}), 500
        try:
            chk_cur = chk_conn.cursor()
            chk_cur.execute('SELECT "Parent Company ID", "Role" FROM Companies WHERE "Company ID" = ?', (company_id,))
            caller_row = chk_cur.fetchone()
            is_branch = bool(
                (caller_row and caller_row.get('Parent Company ID'))
                or (caller_row and caller_row.get('Role') == 'branch_admin')
                or current_user.get('role') == 'branch_admin'
            )
            if is_branch:
                return jsonify({'error': 'Forbidden: Branch accounts cannot change organization role or tier.'}), 403
        finally:
            chk_conn.close()

    if account_type:
        updates.append('"Account Type" = ?')
        params.append(account_type)
    if role:
        updates.append('"Role" = ?')
        params.append(role)
    if organization_type:
        updates.append('"Organization Type" = ?')
        params.append(organization_type)
    if raw_attendance_mode is not None and str(raw_attendance_mode).strip() != '':
        updates.append('"Attendance Mode" = ?')
        params.append(normalize_attendance_mode(raw_attendance_mode))

    if 'is_first_login' in data and data.get('is_first_login') is not None:
        val = 1 if data.get('is_first_login') in [True, 1, '1', 'true', 'True'] else 0
        updates.append('"Is First Login" = ?')
        params.append(val)

    if 'min_attendance_pct' in data and str(data.get('min_attendance_pct') or '').strip() != '':
        try:
            pct_val = int(data.get('min_attendance_pct'))
            if not (50 <= pct_val <= 100):
                return jsonify({'error': 'Minimum attendance percentage must be between 50 and 100.'}), 400
            updates.append('"Min Attendance Pct" = ?')
            params.append(pct_val)
        except (TypeError, ValueError):
            return jsonify({'error': 'Minimum attendance percentage must be an integer.'}), 400

    if 'eligibility_mode' in data and data.get('eligibility_mode') is not None:
        raw_em = str(data.get('eligibility_mode')).strip().lower()
        updates.append('"Eligibility Mode" = ?')
        params.append('overall' if raw_em == 'overall' else 'individual')

    if 'default_buffer_minutes' in data and data.get('default_buffer_minutes') is not None and str(data.get('default_buffer_minutes')).strip() != '':
        try:
            buf_val = int(data.get('default_buffer_minutes'))
            if not (0 <= buf_val <= 60):
                return jsonify({'error': 'Default buffer window must be between 0 and 60 minutes.'}), 400
            updates.append('"Default Buffer Minutes" = ?')
            params.append(buf_val)
        except (TypeError, ValueError):
            return jsonify({'error': 'Default buffer window must be an integer.'}), 400

    # Attendance edge-case policy settings (Corporate Daily Shift)
    if data.get('grace_minutes') is not None and str(data.get('grace_minutes')).strip() != '':
        try:
            gm = max(0, min(360, int(data.get('grace_minutes'))))
            updates.append('"Grace Minutes" = ?')
            params.append(gm)
        except (TypeError, ValueError):
            return jsonify({'error': 'Grace minutes must be an integer between 0 and 360.'}), 400

    if data.get('half_day_min_hours') is not None and str(data.get('half_day_min_hours')).strip() != '':
        try:
            hdh = float(data.get('half_day_min_hours'))
            if not (0.5 <= hdh <= 12.0):
                return jsonify({'error': 'Half-day minimum hours must be between 0.5 and 12.'}), 400
            updates.append('"Half Day Min Hours" = ?')
            params.append(f"{hdh:.1f}".rstrip('0').rstrip('.') if '.' in f"{hdh:.1f}" else str(hdh))
        except (TypeError, ValueError):
            return jsonify({'error': 'Half-day minimum hours must be a valid number.'}), 400

    if data.get('min_checkout_cooldown') is not None and str(data.get('min_checkout_cooldown')).strip() != '':
        try:
            cd = max(0, min(480, int(data.get('min_checkout_cooldown'))))
            updates.append('"Min Checkout Cooldown" = ?')
            params.append(cd)
        except (TypeError, ValueError):
            return jsonify({'error': 'Checkout cooldown must be an integer between 0 and 480 minutes.'}), 400

    if 'strict_half_day_lock' in data and data.get('strict_half_day_lock') is not None:
        val = 1 if data.get('strict_half_day_lock') in [True, 1, '1', 'true', 'True'] else 0
        updates.append('"Strict Half Day Lock" = ?')
        params.append(val)

    if data.get('missed_checkout_rule') is not None and str(data.get('missed_checkout_rule')).strip() != '':
        rule = str(data.get('missed_checkout_rule')).strip().lower()
        if rule not in ('half_day', 'absent'):
            return jsonify({'error': 'Missed checkout rule must be "half_day" or "absent".'}), 400
        updates.append('"Missed Checkout Rule" = ?')
        params.append(rule)

    if 'block_after_shift_end' in data and data.get('block_after_shift_end') is not None:
        val = 1 if data.get('block_after_shift_end') in [True, 1, '1', 'true', 'True'] else 0
        updates.append('"Block After Shift End" = ?')
        params.append(val)

    if 'bypass_geofence_admin_kiosk' in data and data.get('bypass_geofence_admin_kiosk') is not None:
        val = 1 if data.get('bypass_geofence_admin_kiosk') in [True, 1, '1', 'true', 'True'] else 0
        updates.append('"Bypass Geofence Admin Kiosk" = ?')
        params.append(val)

    if not updates:
        return jsonify({'message': 'No changes provided.'}), 200

    params.append(company_id)
    req_bid = data.get('branch_id') or request.args.get('branch_id', '')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()
        target_cid, scoped_ok = resolve_scoped_company_id(cursor, current_user, req_bid)
        if not scoped_ok:
            return jsonify({'error': 'Unauthorized access to selected classroom.'}), 403
        params[-1] = target_cid
        query = f'UPDATE Companies SET {", ".join(updates)} WHERE "Company ID" = ?'
        cursor.execute(query, params)
        conn.commit()
        return jsonify({'success': True, 'message': 'Company settings updated successfully.'}), 200
    except Exception:
        conn.rollback()
        logger.exception("Failed to update company settings for %s", company_id)
        return jsonify({'error': 'Failed to update settings.'}), 500
    finally:
        conn.close()

