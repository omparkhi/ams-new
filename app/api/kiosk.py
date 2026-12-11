import os
import io
import base64
import logging
from datetime import datetime, timedelta, date
from PIL import Image
import numpy as np
from flask import request, jsonify

try:
    import face_recognition
except ImportError:
    face_recognition = None

from app.utils.face_utils import load_encodings, find_best_match, extract_face_embedding
from app.utils.db_utils import get_db_connection, resolve_attendance_mode
from app.utils.geo_utils import calculate_haversine_distance, extract_client_ip, is_ip_matching
from app.utils.attendance_utils import (
    read_attendance_from_db,
    log_attendance,
    calculate_hours,
    get_ist_now,
    format_time_ist,
    TEMP_CHECKIN_IMAGES_DIR
)
from .auth import token_required, generate_token
from . import api_bp

logger = logging.getLogger(__name__)


@api_bp.route('/kiosk/scan', methods=['POST'])
@token_required
def kiosk_scan(current_user):
    """
    Live Attendance Kiosk Recognition.
    Processes a webcam frame, matches against enrolled 128-d vectors,
    enforces IST shift timing, GPS Geofencing, and Office IP verification rules.
    """
    try:
        company_id = current_user.get('company_id')
        data = request.get_json(silent=True) or {}
        image_data = data.get('image', '')
        student_override = (data.get('student_name') or data.get('name') or '').strip()

        # GPS & Network parameters
        emp_lat = data.get('latitude')
        if emp_lat is None:
            emp_lat = data.get('lat')
        emp_lon = data.get('longitude')
        if emp_lon is None:
            emp_lon = data.get('lng') or data.get('lon')

        client_ip = extract_client_ip(request)

        # 0. Load Company Geofencing and Network Rules
        comp_conn = get_db_connection()
        c_cfg = None
        if comp_conn:
            try:
                c_cursor = comp_conn.cursor()
                c_cursor.execute(
                    'SELECT "Latitude", "Longitude", "Geofence Radius", "Geofence Enabled", "Office IP", "IP Verification Enabled", "Organization Type", "Parent Company ID", "Attendance Mode" FROM Companies WHERE "Company ID" = ?',
                    (company_id,)
                )
                c_cfg = c_cursor.fetchone()
                attendance_mode = resolve_attendance_mode(
                    c_cursor,
                    c_cfg.get('Attendance Mode') if c_cfg else None,
                    c_cfg.get('Parent Company ID') if c_cfg else None
                )
                if c_cfg and c_cfg.get('Parent Company ID') and (c_cfg.get('Organization Type') or '').lower() != 'college':
                    c_cursor.execute('SELECT "Organization Type" FROM Companies WHERE "Company ID" = ?', (c_cfg.get('Parent Company ID'),))
                    p_row = c_cursor.fetchone()
                    if p_row and p_row.get('Organization Type'):
                        c_cfg['Organization Type'] = p_row.get('Organization Type')
            finally:
                comp_conn.close()
        else:
            attendance_mode = 'daily_shift'

        is_college = bool(c_cfg and str(c_cfg.get('Organization Type') or '').strip().lower() == 'college')
        geofence_enabled = c_cfg.get('geofence_enabled') if c_cfg else 0
        comp_lat = c_cfg.get('latitude') if c_cfg else None
        comp_lon = c_cfg.get('longitude') if c_cfg else None
        geofence_radius = int(c_cfg.get('geofence_radius') or (25 if is_college else 100)) if c_cfg else 100

        ip_enabled = c_cfg.get('ip_verification_enabled') if c_cfg else 0
        office_ip = (c_cfg.get('office_ip') or '').strip() if c_cfg else ''

        distance_meters = None
        location_status = 'Verified'
        is_admin_kiosk = current_user.get('role') in ('company_admin', 'branch_admin', 'master_admin')

        # Enforcement 1: Geofencing (strict for member/kiosk; laptop-safe fallback for Admin Desk Kiosk)
        if geofence_enabled in [1, True, '1', 'true', 'True'] and comp_lat is not None and comp_lon is not None:
            if emp_lat is None or emp_lon is None or str(emp_lat).strip() == '' or str(emp_lon).strip() == '':
                if is_admin_kiosk:
                    location_status = 'Admin Desk Kiosk'
                else:
                    return jsonify({
                        'status': 'location_required',
                        'error': (
                            'Location permission required. Please enable GPS on this device to verify classroom/campus presence.'
                            if is_college else
                            'Location permission required. Please enable GPS on this device to verify in-office presence.'
                        )
                    }), 400
            else:
                distance_meters = calculate_haversine_distance(emp_lat, emp_lon, comp_lat, comp_lon)
                if distance_meters == -1:
                    if is_admin_kiosk:
                        location_status = 'Admin Desk Kiosk'
                    else:
                        return jsonify({
                            'status': 'location_error',
                            'error': (
                                'Could not calculate GPS distance from campus. Please retry with a clear GPS signal.'
                                if is_college else
                                'Could not calculate GPS distance from office. Please retry with a clear GPS signal.'
                            )
                        }), 400
                elif distance_meters > geofence_radius:
                    if is_admin_kiosk:
                        location_status = f'Admin Desk Kiosk ({distance_meters}m)'
                    else:
                        dist_str = f"{round(distance_meters / 1000.0, 1)} km" if distance_meters >= 1000 else f"{distance_meters} meters"
                        return jsonify({
                            'status': 'outside_geofence',
                            'error': (
                                f'Attendance Rejected: You are outside registered classroom / campus premises (Current distance: {dist_str}, Allowed: {geofence_radius}m).'
                                if is_college else
                                f'Attendance Rejected: You are outside registered office premises (Current distance: {dist_str}, Allowed: {geofence_radius}m).'
                            )
                        }), 403
                else:
                    location_status = f'In Classroom ({distance_meters}m)' if is_college else f'In-Office ({distance_meters}m)'

        # Enforcement 2: IP Network Verification
        if ip_enabled in [1, True, '1', 'true', 'True'] and office_ip:
            if not is_ip_matching(client_ip, office_ip):
                return jsonify({
                    'status': 'ip_mismatch',
                    'error': f'Attendance Rejected: Device must be connected to authorized office Wi-Fi (Connected IP: {client_ip}).'
                }), 403

        if not image_data or not isinstance(image_data, str):
            return jsonify({'error': 'Camera image data string is required.'}), 400

        known_faces = load_encodings(company_id)
        if not known_faces:
            return jsonify({
                'status': 'no_students',
                'message': 'No students enrolled yet. Please add students first in the Records tab.'
            }), 400

        # 1. Decode base64 frame
        try:
            if ',' in image_data:
                image_data = image_data.split(',')[1]
            image_data += '=' * (-len(image_data) % 4)
            image_bytes = base64.b64decode(image_data)
            pil_image = Image.open(io.BytesIO(image_bytes))
            if pil_image.mode != 'RGB':
                pil_image = pil_image.convert('RGB')
        except Exception as e:
            logger.error(f"Error decoding image in kiosk: {e}")
            return jsonify({'error': 'Invalid image format received from camera.'}), 400

        # 2. Extract deep biometric face encoding
        face_vec = extract_face_embedding(image_bytes)

        # 3. Match face against company's enrolled vectors
        matched_name = None
        best_similarity = 0.0

        # Direct student selection override (if admin explicitly picked a student - never allowed for member self-scan)
        if student_override and current_user.get('role') not in ('member', 'kiosk') and student_override in known_faces:
            matched_name = student_override
            logger.info(f"Direct attendance marking selected for: {matched_name}")

        # Biometric matching
        if not matched_name and face_vec is not None:
            match_result = find_best_match(face_vec, known_faces, threshold=0.40)
            if match_result:
                matched_name, best_similarity = match_result

        # Strict validation: If face is unrecognized or does not match company students, reject
        if not matched_name:
            return jsonify({
                'status': 'unknown',
                'name': 'Unknown',
                'message': 'Face not recognized. If you are new, please enroll first using the "New Member Register" tab above, or look directly at the camera with clear lighting.'
            }), 200

        # If a logged-in member is marking attendance from their personal portal, verify it's their own face
        # Exception: isolated DEMO_COLLEGE_01 demo_student account can test-scan any face enrolled in the demo class
        if current_user.get('role') == 'member':
            logged_member = (current_user.get('user_name') or current_user.get('username') or '').strip()
            is_demo_sandbox_student = (
                str(company_id or '').startswith('DEMO_COLLEGE_01')
                and logged_member.lower() == 'demo_student'
            )
            if not is_demo_sandbox_student and matched_name.lower() != logged_member.lower():
                return jsonify({
                    'status': 'identity_mismatch',
                    'error': f'Identity mismatch: Face matched "{matched_name}", but you are logged in as "{logged_member}". Proxy attendance is not permitted.'
                }), 403

        # 4. Process Attendance (Classroom Subject Lecture Mode vs Daily Shift Mode)
        now = get_ist_now()
        today = now.strftime('%d/%m/%Y')
        time_str = now.strftime('%H:%M:%S')

        os.makedirs(TEMP_CHECKIN_IMAGES_DIR, exist_ok=True)
        snapshot_filename = f"{company_id}_{matched_name}_{today.replace('/', '-')}.jpg"
        snapshot_path = os.path.join(TEMP_CHECKIN_IMAGES_DIR, snapshot_filename)

        if attendance_mode == 'classroom':
            requested_session_id = data.get('session_id')
            lec_conn = get_db_connection()
            if not lec_conn:
                return jsonify({'error': 'Database error.'}), 500
            try:
                lec_cur = lec_conn.cursor()
                sess_row = None
                if requested_session_id:
                    lec_cur.execute(
                        'SELECT id, company_id, subject_id, subject_name, date, started_at, is_active FROM LectureSessions WHERE id = ? AND company_id = ?',
                        (int(requested_session_id), company_id)
                    )
                    sess_row = lec_cur.fetchone()
                if not sess_row:
                    lec_cur.execute(
                        'SELECT id, company_id, subject_id, subject_name, date, started_at, is_active FROM LectureSessions WHERE company_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1',
                        (company_id,)
                    )
                    sess_row = lec_cur.fetchone()

                if not sess_row:
                    return jsonify({
                        'status': 'no_active_lecture',
                        'error': 'No active lecture right now. Ask your faculty to start a subject lecture.'
                    }), 400

                lec_cur.execute(
                    'SELECT id, marked_at FROM LectureAttendance WHERE session_id = ? AND user_name = ?',
                    (sess_row['id'], matched_name)
                )
                existing = lec_cur.fetchone()
                if existing:
                    return jsonify({
                        'status': 'already_marked_lecture',
                        'name': matched_name,
                        'subject_name': sess_row['subject_name'],
                        'session_id': sess_row['id'],
                        'marked_at': format_time_ist(existing['marked_at'], include_seconds=False),
                        'message': f"Already marked Present for {sess_row['subject_name']} at {format_time_ist(existing['marked_at'], include_seconds=False)}."
                    }), 200

                lec_cur.execute("""
                    INSERT INTO LectureAttendance (
                        session_id, company_id, subject_id, subject_name, user_name,
                        date, marked_at, status, punch_latitude, punch_longitude,
                        punch_distance_meters, punch_ip, location_status
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Present', ?, ?, ?, ?, ?)
                """, (
                    sess_row['id'], company_id, sess_row['subject_id'], sess_row['subject_name'],
                    matched_name, today, time_str, emp_lat, emp_lon, distance_meters,
                    client_ip, location_status
                ))
                lec_conn.commit()
            except Exception as e_lec:
                lec_conn.rollback()
                logger.error(f"Error recording lecture attendance: {e_lec}")
                return jsonify({'status': 'error', 'message': 'Failed to mark lecture attendance.'}), 500
            finally:
                lec_conn.close()

            try:
                pil_image.save(snapshot_path)
            except Exception as e_snap:
                logger.warning(f"Could not save lecture snapshot: {e_snap}")

            return jsonify({
                'status': 'lecture_marked_success',
                'name': matched_name,
                'subject_name': sess_row['subject_name'],
                'session_id': sess_row['id'],
                'marked_at': format_time_ist(time_str),
                'day_status': 'Present',
                'location_status': location_status,
                'message': f"Marked Present for {sess_row['subject_name']} at {format_time_ist(time_str)}!"
            }), 200

        attendance = read_attendance_from_db(company_id)
        today_records = [r for r in attendance if r[0] == matched_name and r[1] == today]

        def save_location_audit(student_name):
            try:
                rec_conn = get_db_connection()
                if rec_conn:
                    rec_cursor = rec_conn.cursor()
                    rec_cursor.execute("""
                        UPDATE AttendanceRecords
                        SET punch_latitude = ?, punch_longitude = ?, punch_distance_meters = ?, punch_ip = ?, location_status = ?
                        WHERE company_id = ? AND user_name = ? AND date = ?
                    """, (emp_lat, emp_lon, distance_meters, client_ip, location_status, company_id, student_name, today))
                    rec_conn.commit()
                    rec_conn.close()
            except Exception as e_audit:
                logger.warning(f"Could not record attendance location audit trail: {e_audit}")

        # Case A: First scan of the day -> Check-In
        if not today_records or (not today_records[-1][2] and not today_records[-1][3]):
            success, expected_checkout, day_status = log_attendance(company_id, matched_name, 'checkin')
            if success:
                save_location_audit(matched_name)
                try:
                    pil_image.save(snapshot_path)
                except Exception as e:
                    logger.warning(f"Could not save check-in snapshot: {e}")

                return jsonify({
                    'status': 'checkin_success',
                    'name': matched_name,
                    'checkin_time': format_time_ist(time_str),
                    'expected_checkout': format_time_ist(expected_checkout),
                    'day_status': day_status,
                    'location_status': location_status,
                    'message': f"Checked in successfully! Expected out: {format_time_ist(expected_checkout)} ({day_status})"
                }), 200
            else:
                return jsonify({'status': 'error', 'message': 'Failed to record check-in.'}), 500

        # Case B: Already has records today
        last_record = today_records[-1]
        checkin_str = last_record[2]
        checkout_str = last_record[3]

        if checkout_str:
            return jsonify({
                'status': 'already_completed',
                'name': matched_name,
                'message': f"Attendance already completed for today ({format_time_ist(checkin_str)} to {format_time_ist(checkout_str)})."
            }), 200

        if checkin_str and not checkout_str:
            try:
                checkin_dt = datetime.strptime(checkin_str, '%H:%M:%S').time()
                now_naive = now.replace(tzinfo=None) if hasattr(now, 'tzinfo') and now.tzinfo is not None else now
                checkin_full = datetime.combine(now_naive.date(), checkin_dt)
                time_worked = now_naive - checkin_full

                # Prevent immediate accidental duplicate scan within 3 seconds
                if time_worked.total_seconds() < 3:
                    return jsonify({
                        'status': 'checkout_blocked',
                        'name': matched_name,
                        'checkin_time': format_time_ist(checkin_str),
                        'message': f"Check-in just recorded at {format_time_ist(checkin_str)}. Please wait a moment before checking out."
                    }), 200

                # Qualified for Check-Out
                success, hours, day_status = log_attendance(company_id, matched_name, 'checkout')
                if success:
                    save_location_audit(matched_name)
                    # Preserve check-in snapshot proof for supervisor review, and optionally save checkout snapshot
                    try:
                        checkout_filename = f"{company_id}_{matched_name}_{today.replace('/', '-')}_out.jpg"
                        pil_image.save(os.path.join(TEMP_CHECKIN_IMAGES_DIR, checkout_filename))
                    except Exception as e:
                        logger.warning(f"Could not save checkout snapshot: {e}")

                    return jsonify({
                        'status': 'checkout_success',
                        'name': matched_name,
                        'checkout_time': format_time_ist(time_str),
                        'hours_worked': hours,
                        'day_status': day_status,
                        'location_status': location_status,
                        'message': f"Checked out successfully! Total worked: {hours} hours ({day_status})."
                    }), 200
                else:
                    return jsonify({'status': 'error', 'message': 'Failed to record check-out.'}), 500

            except Exception as ex:
                logger.error(f"Error checking worked duration: {ex}")
                return jsonify({'status': 'error', 'message': f'Error computing checkout: {str(ex)}'}), 500

        return jsonify({'status': 'unknown_state', 'message': 'Unexpected attendance state.'}), 200

    except Exception as e:
        logger.exception(f"Unexpected error in kiosk_scan: {e}")
        return jsonify({'error': f'Server error: {str(e)}'}), 500


@api_bp.route('/kiosk/org/<slug>', methods=['GET'])
def get_kiosk_org_info(slug):
    """
    Public endpoint to fetch basic organization info for the kiosk member portal.
    """
    clean_slug = slug.strip().lower()
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database unavailable.'}), 500

    try:
        from .auth import _resolve_org_type
        cursor = conn.cursor()
        cursor.execute(
            'SELECT "Company ID", "Company Name", "Branch Name", "Slug", "Organization Type", "Parent Company ID", "Attendance Mode", "Check In Time", "Check Out Time", "Required Hours" '
            'FROM Companies WHERE LOWER("Slug") = LOWER(?) OR LOWER("Company ID") = LOWER(?) LIMIT 1',
            (clean_slug, clean_slug)
        )
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': f'Organization "{slug}" not found. Please verify the URL.'}), 404

        org_type = _resolve_org_type(cursor, row.get('Organization Type'), row.get('Parent Company ID'))
        att_mode = resolve_attendance_mode(cursor, row.get('Attendance Mode'), row.get('Parent Company ID'))

        return jsonify({
            'success': True,
            'company_id': row['Company ID'],
            'company_name': row['Company Name'],
            'branch_name': row['Branch Name'] or '',
            'slug': row['Slug'] or clean_slug,
            'organization_type': org_type,
            'attendance_mode': att_mode,
            'check_in_time': format_time_ist(row['Check In Time'] or '09:00:00', include_seconds=False),
            'check_out_time': format_time_ist(row['Check Out Time'] or '18:00:00', include_seconds=False),
            'required_hours': row['Required Hours'] or '8.0'
        }), 200
    finally:
        conn.close()


@api_bp.route('/company/kiosk-settings', methods=['GET'])
@token_required
def get_kiosk_settings(current_user):
    """
    Returns Kiosk URL slug and active PIN for the authenticated company admin.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    company_id = current_user.get('company_id')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database unavailable.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute('SELECT "Slug", "Kiosk PIN", "Company Name" FROM Companies WHERE "Company ID" = ?', (company_id,))
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': 'Company not found.'}), 404

        slug = row['Slug'] or company_id.replace(' ', '_').lower()
        pin = row['Kiosk PIN'] or '123456'

        return jsonify({
            'success': True,
            'slug': slug,
            'kiosk_pin': pin,
            'company_name': row['Company Name'],
            'kiosk_url': f"/kiosk/{slug}"
        }), 200
    finally:
        conn.close()


@api_bp.route('/company/kiosk-settings', methods=['POST'])
@token_required
def update_kiosk_settings(current_user):
    """
    Update slug or regenerate/set Kiosk PIN for company admin.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    company_id = current_user.get('company_id')
    data = request.get_json(silent=True) or {}
    new_pin = data.get('kiosk_pin', '').strip()
    new_slug = data.get('slug', '').strip().lower()
    regenerate = data.get('regenerate', False)

    import random, re

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database unavailable.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute('SELECT "Slug", "Kiosk PIN" FROM Companies WHERE "Company ID" = ?', (company_id,))
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': 'Company not found.'}), 404

        current_slug = row['Slug']
        current_pin = row['Kiosk PIN']

        if regenerate:
            new_pin = str(random.randint(100000, 999999))
        elif not new_pin:
            new_pin = current_pin

        if new_slug and new_slug != current_slug:
            clean_slug = re.sub(r'[^a-z0-9]+', '-', new_slug).strip('-')
            cursor.execute('SELECT 1 FROM Companies WHERE "Slug" = ? AND "Company ID" != ?', (clean_slug, company_id))
            if cursor.fetchone():
                return jsonify({'error': f'Slug "{clean_slug}" is already taken by another organization.'}), 409
            current_slug = clean_slug

        cursor.execute('UPDATE Companies SET "Slug" = ?, "Kiosk PIN" = ? WHERE "Company ID" = ?',
                       (current_slug, new_pin, company_id))
        conn.commit()

        return jsonify({
            'success': True,
            'message': 'Kiosk settings updated successfully!',
            'slug': current_slug,
            'kiosk_pin': new_pin,
            'kiosk_url': f"/kiosk/{current_slug}"
        }), 200
    finally:
        conn.close()
