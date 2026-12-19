import os
import io
import base64
import logging
import threading
from datetime import datetime, timedelta, date
from PIL import Image
import numpy as np
from flask import request, jsonify

try:
    import face_recognition
except ImportError:
    face_recognition = None

from app.utils.face_utils import (
    load_encodings,
    find_best_match,
    extract_face_embedding,
    extract_embedding_from_detected_face,
    get_face_pipeline,
)
from app.utils.liveness_utils import (
    issue_liveness_challenge,
    verify_and_consume_challenge,
    decode_base64_bgr,
    evaluate_liveness,
    get_antispoof_net,
)
from app.utils.db_utils import get_db_connection, resolve_attendance_mode, resolve_scoped_company_id
from app.utils.geo_utils import extract_client_ip, is_ip_matching, verify_geofence_for_scan
from .classroom import _get_scope_locations, _enrich_session_buffer
from app.utils.attendance_utils import (
    read_attendance_from_db,
    log_attendance,
    calculate_hours,
    get_ist_now,
    format_time_ist,
    get_company_attendance_policy,
    check_checkout_eligibility,
    find_open_overnight_record,
    reconcile_missed_checkouts,
    TEMP_CHECKIN_IMAGES_DIR
)
from .auth import token_required, generate_token, JWT_SECRET
from . import api_bp

logger = logging.getLogger(__name__)


def _warm_biometric_pipelines_async():
    """Preload YuNet, SFace, and MiniFASNetV2 ONNX weights in background on challenge prefetch."""
    def _warm():
        try:
            get_face_pipeline()
            get_antispoof_net()
        except Exception:
            pass
    threading.Thread(target=_warm, daemon=True).start()


def _save_snapshots_async(pil_copy, paths):
    """Persist JPEG audit proofs off the HTTP response critical path."""
    def _write():
        for p in paths:
            try:
                pil_copy.save(p)
            except Exception as e_snap:
                logger.warning(f"Could not save snapshot {p}: {e_snap}")
    threading.Thread(target=_write, daemon=True).start()


@api_bp.route('/kiosk/liveness-challenge', methods=['GET'])
@token_required
def get_liveness_challenge(current_user):
    """Issue a fast single-use HMAC challenge + tint color for sub-second anti-spoofing."""
    _warm_biometric_pipelines_async()
    req_bid = request.args.get('branch_id', '')
    company_id = current_user.get('company_id')
    if req_bid:
        sc_conn = get_db_connection()
        if sc_conn:
            try:
                sc_cur = sc_conn.cursor()
                company_id, scoped_ok = resolve_scoped_company_id(sc_cur, current_user, req_bid)
                if not scoped_ok:
                    return jsonify({'error': 'Unauthorized access to selected classroom.'}), 403
            finally:
                sc_conn.close()
    return jsonify(issue_liveness_challenge(company_id, JWT_SECRET)), 200


@api_bp.route('/kiosk/scan', methods=['POST'])
@token_required
def kiosk_scan(current_user):
    """
    Live Attendance Kiosk Recognition.
    Processes a webcam frame, matches against enrolled 128-d vectors,
    enforces IST shift timing, GPS Geofencing, and Office IP verification rules.
    """
    req_conn = None
    try:
        data = request.get_json(silent=True) or {}
        req_bid = data.get('branch_id') or request.args.get('branch_id', '')
        company_id = current_user.get('company_id')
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

        # Single pooled DB connection reused across scope, config, zones, encodings & lecture punch
        req_conn = get_db_connection()
        req_cur = req_conn.cursor() if req_conn else None

        if req_bid and req_cur is not None:
            company_id, scoped_ok = resolve_scoped_company_id(req_cur, current_user, req_bid)
            if not scoped_ok:
                return jsonify({'error': 'Unauthorized access to selected classroom.'}), 403

        # 0. Load Company Geofencing and Network Rules
        c_cfg = None
        if req_cur is not None:
            req_cur.execute(
                'SELECT "Latitude", "Longitude", "Geofence Radius", "Geofence Enabled", "Office IP", "IP Verification Enabled", "Organization Type", "Parent Company ID", "Attendance Mode" FROM Companies WHERE "Company ID" = ?',
                (company_id,)
            )
            c_cfg = req_cur.fetchone()
            attendance_mode = resolve_attendance_mode(
                req_cur,
                c_cfg.get('Attendance Mode') if c_cfg else None,
                c_cfg.get('Parent Company ID') if c_cfg else None
            )
            if c_cfg and c_cfg.get('Parent Company ID') and (c_cfg.get('Organization Type') or '').lower() != 'college':
                req_cur.execute('SELECT "Organization Type" FROM Companies WHERE "Company ID" = ?', (c_cfg.get('Parent Company ID'),))
                p_row = req_cur.fetchone()
                if p_row and p_row.get('Organization Type'):
                    c_cfg['Organization Type'] = p_row.get('Organization Type')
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
        policy = get_company_attendance_policy(company_id, conn=req_conn)
        is_admin_kiosk = current_user.get('role') in ('company_admin', 'branch_admin', 'master_admin')
        bypass_admin_gps = is_admin_kiosk and policy.get('bypass_geofence_admin_kiosk', True)

        # Build candidate geofence zones (supports primary campus + saved multi-location rooms/labs)
        candidate_zones = []
        if comp_lat is not None and comp_lon is not None:
            candidate_zones.append({
                'name': 'Classroom' if is_college else 'Office',
                'latitude': comp_lat,
                'longitude': comp_lon,
                'radius': geofence_radius,
            })

        prefetched_sess_row = None
        requested_session_id = data.get('session_id')
        if geofence_enabled in [1, True, '1', 'true', 'True'] and req_cur is not None:
            saved_locs = _get_scope_locations(req_cur, company_id)
            active_loc_id = None
            if attendance_mode == 'classroom':
                if requested_session_id:
                    req_cur.execute(
                        'SELECT id, company_id, subject_id, subject_name, date, started_at, is_active, buffer_minutes, buffer_expires_at, location_id FROM LectureSessions WHERE id = ? AND company_id = ?',
                        (int(requested_session_id), company_id)
                    )
                else:
                    req_cur.execute(
                        'SELECT id, company_id, subject_id, subject_name, date, started_at, is_active, buffer_minutes, buffer_expires_at, location_id FROM LectureSessions WHERE company_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1',
                        (company_id,)
                    )
                prefetched_sess_row = req_cur.fetchone()
                if prefetched_sess_row:
                    active_loc_id = prefetched_sess_row.get('location_id')

            if active_loc_id is not None and int(active_loc_id) > 0:
                specific = [z for z in saved_locs if z['id'] == int(active_loc_id)]
                if specific:
                    candidate_zones = specific
            elif (active_loc_id is not None and int(active_loc_id) == 0) or not candidate_zones:
                # 'Any Saved Room / Lab' (location_id == 0) OR no primary coords set -> allow all saved rooms + primary
                candidate_zones.extend(saved_locs)

        # Enforcement 1: Geofencing (strict for member/kiosk; laptop-safe fallback for Admin Desk Kiosk when enabled)
        allowed, geo_http, geo_code, geo_msg_or_status, distance_meters = verify_geofence_for_scan(
            emp_lat, emp_lon, geofence_enabled, candidate_zones, is_admin_kiosk=bypass_admin_gps, is_college=is_college
        )
        if not allowed:
            return jsonify({'status': geo_code, 'error': geo_msg_or_status}), geo_http
        location_status = geo_msg_or_status

        # Enforcement 2: IP Network Verification
        if ip_enabled in [1, True, '1', 'true', 'True'] and office_ip:
            if not is_ip_matching(client_ip, office_ip):
                return jsonify({
                    'status': 'ip_mismatch',
                    'error': f'Attendance Rejected: Device must be connected to authorized office Wi-Fi (Connected IP: {client_ip}).'
                }), 403

        if not image_data or not isinstance(image_data, str):
            return jsonify({'error': 'Camera image data string is required.'}), 400

        known_faces = load_encodings(company_id, cursor=req_cur)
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

        is_direct_admin_override = bool(
            student_override
            and current_user.get('role') not in ('member', 'kiosk')
            and student_override in known_faces
        )

        # 1b. Sub-second Face Anti-Spoofing Gate (blocks printed photos, screen displays, and video replays)
        primary_bgr = None
        detected_bbox = None
        if not is_direct_admin_override:
            primary_bgr = np.array(pil_image)[:, :, ::-1].copy()
            raw_burst = data.get('burst_frames')
            burst_bgrs = []
            if isinstance(raw_burst, list) and len(raw_burst) > 0:
                if len(raw_burst) <= 2:
                    burst_bgrs.append(primary_bgr)
                for b64_f in raw_burst[:3]:
                    dec = decode_base64_bgr(b64_f)
                    if dec is not None:
                        burst_bgrs.append(dec)

            expected_flash_rgb = None
            challenge_token = data.get('challenge_token')
            if challenge_token:
                chal_ok, expected_flash_rgb, chal_err = verify_and_consume_challenge(
                    challenge_token, company_id, JWT_SECRET
                )
                if not chal_ok:
                    return jsonify({
                        'status': 'spoof_detected',
                        'error': chal_err or 'Liveness verification expired. Please try scanning again.',
                    }), 403

            liveness_res = evaluate_liveness(
                primary_bgr,
                burst_bgrs=burst_bgrs if len(burst_bgrs) >= 2 else None,
                expected_flash_rgb=expected_flash_rgb,
            )
            detected_bbox = liveness_res.get('primary_bbox')
            if liveness_res.get('has_face') and not liveness_res.get('is_live'):
                return jsonify({
                    'status': 'spoof_detected',
                    'error': liveness_res.get('spoof_reason') or 'Spoof attempt detected: Please scan your live face directly.',
                    'liveness': {
                        'latency_ms': liveness_res.get('latency_ms'),
                        'real_prob': liveness_res.get('real_prob'),
                    },
                }), 403

        # 2. Extract deep biometric face encoding (reuses YuNet bbox from liveness to avoid 2x decode+detect)
        face_vec = None
        if not is_direct_admin_override:
            if primary_bgr is not None and detected_bbox is not None:
                face_vec = extract_embedding_from_detected_face(primary_bgr, detected_bbox)
            if face_vec is None:
                face_vec = extract_face_embedding(primary_bgr if primary_bgr is not None else image_bytes)

        # 3. Match face against company's enrolled vectors
        matched_name = None
        best_similarity = 0.0

        # Direct student selection override (if admin explicitly picked a student - never allowed for member self-scan)
        if is_direct_admin_override:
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
            if req_conn is None or req_cur is None:
                return jsonify({'error': 'Database error.'}), 500
            try:
                sess_row = prefetched_sess_row
                if not sess_row:
                    if requested_session_id:
                        req_cur.execute(
                            'SELECT id, company_id, subject_id, subject_name, date, started_at, is_active, buffer_minutes, buffer_expires_at FROM LectureSessions WHERE id = ? AND company_id = ?',
                            (int(requested_session_id), company_id)
                        )
                        sess_row = req_cur.fetchone()
                    if not sess_row:
                        req_cur.execute(
                            'SELECT id, company_id, subject_id, subject_name, date, started_at, is_active, buffer_minutes, buffer_expires_at FROM LectureSessions WHERE company_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1',
                            (company_id,)
                        )
                        sess_row = req_cur.fetchone()

                if not sess_row:
                    return jsonify({
                        'status': 'no_active_lecture',
                        'error': 'No active lecture right now. Ask your faculty to start a subject lecture.'
                    }), 400

                sess_enriched = _enrich_session_buffer(dict(sess_row))
                if not is_admin_kiosk and sess_enriched.get('buffer_expired'):
                    buf_min = sess_enriched.get('buffer_minutes') or 0
                    return jsonify({
                        'status': 'lecture_window_closed',
                        'subject_name': sess_row['subject_name'],
                        'session_id': sess_row['id'],
                        'buffer_minutes': buf_min,
                        'error': f"Attendance window ({buf_min} min) has closed. Ask faculty to extend (+2 min) or mark manually."
                    }), 403

                req_cur.execute(
                    'SELECT id, marked_at, status FROM LectureAttendance WHERE session_id = ? AND user_name = ?',
                    (sess_row['id'], matched_name)
                )
                existing = req_cur.fetchone()
                if existing and (existing.get('status') or 'Present') in ('Present', 'Excused'):
                    return jsonify({
                        'status': 'already_marked_lecture',
                        'name': matched_name,
                        'subject_name': sess_row['subject_name'],
                        'session_id': sess_row['id'],
                        'marked_at': format_time_ist(existing['marked_at'], include_seconds=False),
                        'day_status': existing.get('status') or 'Present',
                        'message': f"Already marked {existing.get('status') or 'Present'} for {sess_row['subject_name']} at {format_time_ist(existing['marked_at'], include_seconds=False)}."
                    }), 200

                if existing:
                    req_cur.execute("""
                        UPDATE LectureAttendance
                        SET marked_at = ?, status = 'Present',
                            punch_latitude = ?, punch_longitude = ?,
                            punch_distance_meters = ?, punch_ip = ?,
                            location_status = ?, marked_by = '', adjustment_reason = ''
                        WHERE id = ?
                    """, (
                        time_str, emp_lat, emp_lon, distance_meters,
                        client_ip, location_status, existing['id']
                    ))
                else:
                    req_cur.execute("""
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
                req_conn.commit()
            except Exception as e_lec:
                req_conn.rollback()
                logger.error(f"Error recording lecture attendance: {e_lec}")
                return jsonify({'status': 'error', 'message': 'Failed to mark lecture attendance.'}), 500

            sess_snap_filename = f"{company_id}_{matched_name}_sess_{sess_row['id']}.jpg"
            sess_snap_path = os.path.join(TEMP_CHECKIN_IMAGES_DIR, sess_snap_filename)
            _save_snapshots_async(pil_image.copy(), [sess_snap_path, snapshot_path])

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

        if req_conn is not None:
            try:
                req_conn.close()
            except Exception:
                pass
            req_conn = None
            req_cur = None

        reconcile_missed_checkouts(company_id)

        overnight_rec = find_open_overnight_record(company_id, matched_name, now, policy)
        today_records = []
        target_date = today

        if overnight_rec:
            target_date = overnight_rec['date']
            today_records = [[
                matched_name,
                overnight_rec['date'],
                overnight_rec['in_time'],
                overnight_rec.get('out_time') or '',
            ]]
        else:
            attendance = read_attendance_from_db(company_id)
            today_records = [r for r in attendance if r[0] == matched_name and r[1] == today]

        target_snapshot_filename = f"{company_id}_{matched_name}_{target_date.replace('/', '-')}.jpg"
        target_snapshot_path = os.path.join(TEMP_CHECKIN_IMAGES_DIR, target_snapshot_filename)

        def save_location_audit(student_name, audit_date):
            try:
                rec_conn = get_db_connection()
                if rec_conn:
                    rec_cursor = rec_conn.cursor()
                    rec_cursor.execute("""
                        UPDATE AttendanceRecords
                        SET punch_latitude = ?, punch_longitude = ?, punch_distance_meters = ?, punch_ip = ?, location_status = ?
                        WHERE company_id = ? AND user_name = ? AND date = ?
                    """, (emp_lat, emp_lon, distance_meters, client_ip, location_status, company_id, student_name, audit_date))
                    rec_conn.commit()
                    rec_conn.close()
            except Exception as e_audit:
                logger.warning(f"Could not record attendance location audit trail: {e_audit}")

        # Case A: First scan of the shift -> Check-In
        if not today_records or (not today_records[-1][2] and not today_records[-1][3]):
            success, result_val, day_status = log_attendance(company_id, matched_name, 'checkin')
            if success:
                save_location_audit(matched_name, target_date)
                _save_snapshots_async(pil_image.copy(), [target_snapshot_path])

                return jsonify({
                    'status': 'checkin_success',
                    'name': matched_name,
                    'checkin_time': format_time_ist(time_str),
                    'expected_checkout': format_time_ist(result_val),
                    'day_status': day_status,
                    'location_status': location_status,
                    'message': f"Checked in successfully! Expected out: {format_time_ist(result_val)} ({day_status})"
                }), 200
            else:
                return jsonify({
                    'status': 'shift_closed',
                    'error': result_val or 'Check-in rejected by shift policy.',
                    'message': result_val or 'Failed to record check-in.'
                }), 403

        # Case B: Already has open or completed record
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
                allowed, rem_sec, wait_msg = check_checkout_eligibility(checkin_str, target_date, now, policy)
                if not allowed:
                    return jsonify({
                        'status': 'checkout_blocked',
                        'name': matched_name,
                        'checkin_time': format_time_ist(checkin_str),
                        'remaining_seconds': rem_sec,
                        'message': wait_msg
                    }), 200

                # Qualified for Check-Out
                success, hours, day_status = log_attendance(
                    company_id, matched_name, 'checkout', target_date_str=target_date
                )
                if success:
                    save_location_audit(matched_name, target_date)
                    checkout_filename = f"{company_id}_{matched_name}_{target_date.replace('/', '-')}_out.jpg"
                    _save_snapshots_async(pil_image.copy(), [os.path.join(TEMP_CHECKIN_IMAGES_DIR, checkout_filename)])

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
                    return jsonify({'status': 'error', 'message': hours or 'Failed to record check-out.'}), 500

            except Exception as ex:
                logger.error(f"Error checking worked duration: {ex}")
                return jsonify({'status': 'error', 'message': f'Error computing checkout: {str(ex)}'}), 500

        return jsonify({'status': 'unknown_state', 'message': 'Unexpected attendance state.'}), 200

    except Exception as e:
        logger.exception(f"Unexpected error in kiosk_scan: {e}")
        return jsonify({'error': f'Server error: {str(e)}'}), 500
    finally:
        if req_conn is not None:
            try:
                req_conn.close()
            except Exception:
                pass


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
            'SELECT "Company ID", "Company Name", "Branch Name", "Slug", "Organization Type", "Parent Company ID", "Attendance Mode", "Check In Time", "Check Out Time", "Required Hours", "Department ID", "Academic Year", "Section" '
            'FROM Companies WHERE LOWER("Slug") = LOWER(?) OR LOWER("Company ID") = LOWER(?) LIMIT 1',
            (clean_slug, clean_slug)
        )
        row = cursor.fetchone()
        if not row:
            return jsonify({'error': f'Organization "{slug}" not found. Please verify the URL.'}), 404

        org_type = _resolve_org_type(cursor, row.get('Organization Type'), row.get('Parent Company ID'))
        att_mode = resolve_attendance_mode(cursor, row.get('Attendance Mode'), row.get('Parent Company ID'))
        dept_name = ''
        if row.get('Department ID'):
            cursor.execute('SELECT name FROM Departments WHERE id = ?', (row.get('Department ID'),))
            drow = cursor.fetchone()
            if drow:
                dept_name = drow.get('name') or ''

        return jsonify({
            'success': True,
            'company_id': row['Company ID'],
            'company_name': row['Company Name'],
            'branch_name': row['Branch Name'] or '',
            'department_name': dept_name,
            'academic_year': row.get('Academic Year') or '',
            'section': row.get('Section') or '',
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
    req_bid = request.args.get('branch_id', '')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database unavailable.'}), 500

    try:
        cursor = conn.cursor()
        company_id, scoped_ok = resolve_scoped_company_id(cursor, current_user, req_bid)
        if not scoped_ok:
            return jsonify({'error': 'Unauthorized access to selected classroom.'}), 403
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
    req_bid = data.get('branch_id') or request.args.get('branch_id', '')
    new_pin = data.get('kiosk_pin', '').strip()
    new_slug = data.get('slug', '').strip().lower()
    regenerate = data.get('regenerate', False)

    import random, re

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database unavailable.'}), 500

    try:
        cursor = conn.cursor()
        company_id, scoped_ok = resolve_scoped_company_id(cursor, current_user, req_bid)
        if not scoped_ok:
            return jsonify({'error': 'Unauthorized access to selected classroom.'}), 403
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
