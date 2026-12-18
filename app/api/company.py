import re
from flask import request, jsonify
from app.utils.db_utils import get_db_connection, normalize_attendance_mode, resolve_attendance_mode, resolve_scoped_company_id
from app.utils.geo_utils import extract_client_ip
from .auth import token_required
from . import api_bp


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

        # Include client's current IP for quick 1-click whitelist button
        data['current_detected_ip'] = extract_client_ip(request)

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

    # Handle Account Type, Role, Organization Type, and Attendance Mode
    account_type = data.get('account_type', '').strip().lower()
    role = data.get('role', '').strip().lower()
    organization_type = data.get('organization_type', '').strip().lower()
    raw_attendance_mode = data.get('attendance_mode')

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
    except Exception as e:
        conn.rollback()
        return jsonify({'error': f'Failed to update settings: {str(e)}'}), 500
    finally:
        conn.close()

