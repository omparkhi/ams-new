"""
attendance_utils.py - High-Performance Normalized Attendance Utilities for Attendify (AMS).
Operates directly on the normalized `AttendanceRecords` table.
"""

import os
import sqlite3
import logging
from datetime import datetime, timedelta, time, date, timezone
from calendar import monthrange
from functools import lru_cache
from app.utils.db_utils import get_db_connection

logger = logging.getLogger(__name__)

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
DB_PATH = os.environ.get('DB_PATH') or os.path.join(BASE_DIR, "sqlite_exports", "attendance_data.db")

INDIA_OFFSET = timedelta(hours=5, minutes=30)
india_offset = INDIA_OFFSET  # backwards compatibility

def get_ist_now():
    """
    Returns naive datetime in India Standard Time (UTC+5:30)
    regardless of server's local OS timezone (fixes double-offset issue and offset-naive vs offset-aware conflicts).
    """
    return (datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)).replace(tzinfo=None)


def format_time_ist(time_str, include_seconds=True):
    """
    Format 24-hr time string (e.g. '15:04:50', '09:00:00', '18:00')
    into Indian Standard 12-hour format with AM/PM (e.g. '03:04:50 PM', '09:00 AM', '06:00 PM').
    """
    if not time_str or str(time_str).strip() in ('—', '-', ''):
        return '—'
    s_val = str(time_str).strip()
    if 'AM' in s_val or 'PM' in s_val or 'am' in s_val or 'pm' in s_val:
        return s_val
    try:
        parts = s_val.split(':')
        if len(parts) >= 2:
            h = int(parts[0])
            m = parts[1].zfill(2)
            s = parts[2].zfill(2) if len(parts) >= 3 else None
            period = 'PM' if h >= 12 else 'AM'
            h12 = h % 12
            h12 = 12 if h12 == 0 else h12
            if s and include_seconds:
                return f"{h12:02d}:{m}:{s} {period}"
            return f"{h12:02d}:{m} {period}"
    except Exception:
        pass
    return s_val

if os.environ.get('VERCEL') == '1' or os.environ.get('AWS_LAMBDA_FUNCTION_NAME'):
    TEMP_CHECKIN_IMAGES_DIR = "/tmp/temp_checkin_images"
else:
    TEMP_CHECKIN_IMAGES_DIR = os.path.join(BASE_DIR, "temp_checkin_images")

os.makedirs(TEMP_CHECKIN_IMAGES_DIR, exist_ok=True)


def parse_time_range(time_range):
    """
    Parse time range string 'HH:MM:SS - HH:MM:SS' into (in_time, out_time).
    """
    try:
        parts = time_range.split(" - ")
        in_time = parts[0].strip() if len(parts) > 0 else ''
        out_time = parts[1].strip() if len(parts) > 1 else ''
        return in_time, out_time
    except Exception:
        return '', ''


def calculate_hours(in_time, out_time):
    """
    Calculate hours worked between check-in and check-out timestamps.
    Handles cross-midnight overnight shifts safely.
    """
    if not in_time or not out_time:
        return ''
    try:
        t1 = datetime.strptime(in_time[:8], '%H:%M:%S' if len(in_time) >= 8 else '%H:%M')
        t2 = datetime.strptime(out_time[:8], '%H:%M:%S' if len(out_time) >= 8 else '%H:%M')
        diff = (t2 - t1).total_seconds()
        if diff < 0:
            diff += 86400
        return f"{diff / 3600:.2f}"
    except Exception:
        return ''


def _parse_time_obj(val, default_str='09:00:00'):
    raw = str(val or default_str).strip()
    for fmt in ('%H:%M:%S', '%H:%M'):
        try:
            return datetime.strptime(raw, fmt).time()
        except ValueError:
            continue
    return datetime.strptime(default_str, '%H:%M:%S').time()


def parse_record_date(date_str):
    """Parse DD/MM/YYYY or YYYY-MM-DD date string into a date object."""
    s = str(date_str or '').strip()
    for fmt in ('%d/%m/%Y', '%Y-%m-%d'):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None


def get_company_attendance_policy(company_id, conn=None):
    """Load shift & edge-case attendance policy for a tenant company."""
    policy = {
        'check_in_time': '09:00:00',
        'check_out_time': '18:00:00',
        'required_hours': 8.0,
        'grace_minutes': 30,
        'half_day_min_hours': 3.5,
        'min_checkout_cooldown': 15,
        'strict_half_day_lock': False,
        'missed_checkout_rule': 'half_day',
        'block_after_shift_end': True,
        'bypass_geofence_admin_kiosk': True,
        'is_overnight_shift': False,
    }
    own_conn = conn is None
    if own_conn:
        conn = get_db_connection()
    if not conn:
        return policy

    try:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT "Check In Time", "Check Out Time", "Required Hours",
                   "Grace Minutes", "Half Day Min Hours", "Min Checkout Cooldown",
                   "Strict Half Day Lock", "Missed Checkout Rule",
                   "Block After Shift End", "Bypass Geofence Admin Kiosk"
            FROM Companies
            WHERE "Company ID" = ?
        """, (company_id,))
        row = cursor.fetchone()
        if row:
            policy['check_in_time'] = (row.get('Check In Time') or '09:00:00')
            policy['check_out_time'] = (row.get('Check Out Time') or '18:00:00')
            try:
                policy['required_hours'] = max(0.5, float(row.get('Required Hours') or 8.0))
            except (TypeError, ValueError):
                policy['required_hours'] = 8.0
            try:
                policy['grace_minutes'] = max(0, min(360, int(row.get('Grace Minutes') if row.get('Grace Minutes') is not None else 30)))
            except (TypeError, ValueError):
                policy['grace_minutes'] = 30
            try:
                policy['half_day_min_hours'] = max(0.5, float(row.get('Half Day Min Hours') or 3.5))
            except (TypeError, ValueError):
                policy['half_day_min_hours'] = 3.5
            try:
                policy['min_checkout_cooldown'] = max(0, min(480, int(row.get('Min Checkout Cooldown') if row.get('Min Checkout Cooldown') is not None else 15)))
            except (TypeError, ValueError):
                policy['min_checkout_cooldown'] = 15
            policy['strict_half_day_lock'] = bool(row.get('Strict Half Day Lock') in (1, True, '1', 'true', 'True'))
            rule = str(row.get('Missed Checkout Rule') or 'half_day').strip().lower()
            policy['missed_checkout_rule'] = rule if rule in ('half_day', 'absent') else 'half_day'
            block_val = row.get('Block After Shift End')
            policy['block_after_shift_end'] = True if block_val is None else bool(block_val in (1, True, '1', 'true', 'True'))
            bypass_val = row.get('Bypass Geofence Admin Kiosk')
            policy['bypass_geofence_admin_kiosk'] = True if bypass_val is None else bool(bypass_val in (1, True, '1', 'true', 'True'))

            in_t = _parse_time_obj(policy['check_in_time'], '09:00:00')
            out_t = _parse_time_obj(policy['check_out_time'], '18:00:00')
            policy['is_overnight_shift'] = (out_t <= in_t)
    except Exception as e:
        logger.warning(f"Could not load attendance policy for {company_id}: {e}")
    finally:
        if own_conn and conn:
            conn.close()
    return policy


def _get_shift_window(now_dt, policy):
    """Return (shift_start_dt, shift_end_dt) covering now_dt, supporting overnight shifts."""
    in_t = _parse_time_obj(policy['check_in_time'], '09:00:00')
    out_t = _parse_time_obj(policy['check_out_time'], '18:00:00')
    if policy.get('is_overnight_shift'):
        # If current time is early morning before shift end (+ 2h buffer), shift started yesterday
        morning_cutoff = (datetime.combine(now_dt.date(), out_t) + timedelta(hours=2)).time()
        if now_dt.time() <= morning_cutoff:
            start_date = now_dt.date() - timedelta(days=1)
        else:
            start_date = now_dt.date()
        shift_start = datetime.combine(start_date, in_t)
        shift_end = datetime.combine(start_date + timedelta(days=1), out_t)
    else:
        shift_start = datetime.combine(now_dt.date(), in_t)
        shift_end = datetime.combine(now_dt.date(), out_t)
    return shift_start, shift_end


def evaluate_checkin_policy(now_dt, policy):
    """
    Evaluate check-in timing against shift start, grace window, and shift-end cutoff.
    Returns (allowed, block_message, checkin_flag, day_status, expected_checkout).
    """
    shift_start, shift_end = _get_shift_window(now_dt, policy)
    expected_checkout = policy.get('check_out_time', '18:00:00')

    if policy.get('block_after_shift_end', True):
        # Block check-in after shift end OR within final 30 minutes of shift end
        latest_allowed = shift_end - timedelta(minutes=30)
        if now_dt > shift_end:
            return (
                False,
                f"Shift check-in closed (shift ended at {format_time_ist(expected_checkout, include_seconds=False)}). Please contact your administrator.",
                'Late',
                'Absent',
                expected_checkout,
            )
        if shift_end > shift_start + timedelta(minutes=60) and now_dt > latest_allowed:
            return (
                False,
                f"Check-in window closed within 30 minutes of shift end ({format_time_ist(expected_checkout, include_seconds=False)}). Please contact your administrator.",
                'Late',
                'Absent',
                expected_checkout,
            )

    grace_deadline = shift_start + timedelta(minutes=int(policy.get('grace_minutes', 30)))
    if now_dt <= grace_deadline:
        return True, '', 'On Time', 'Full Day', expected_checkout
    return True, '', 'Late', 'Half Day', expected_checkout


def evaluate_checkout_policy(checkin_flag, hours_worked, policy):
    """
    Compute final (status, day_status) at check-out using explicit hours & late lock.
    Late check-in never upgrades back to Full Day automatically.
    Working less than Half Day Min Hours yields Short Attendance (0 credit).
    """
    try:
        hrs = float(hours_worked or 0.0)
    except (TypeError, ValueError):
        hrs = 0.0

    req_hours = float(policy.get('required_hours', 8.0))
    half_min = float(policy.get('half_day_min_hours', 3.5))

    if hrs < half_min:
        return 'Absent', 'Short Attendance'
    if str(checkin_flag or '').strip().lower() == 'late':
        return 'Present', 'Half Day'
    if hrs >= req_hours:
        return 'Present', 'Full Day'
    return 'Present', 'Half Day'


def classify_day_grade(status_str, day_status_str, in_time_str=''):
    """
    Shared grading classifier across Excel exports, Payroll, and Member stats.
    Returns 'P' (Full Day), 'H' (Half Day), or 'A' (Absent / Short Attendance / Pending Regularization).
    """
    if not in_time_str:
        return 'A'
    ds = (day_status_str or '').strip().lower()
    st = (status_str or '').strip().lower()
    if st == 'absent' or ds in ('absent', 'short attendance', 'pending regularization'):
        return 'A'
    if ds == 'half day' or st == 'half day':
        return 'H'
    if ds in ('full day', 'present') or st == 'present':
        return 'P'
    return 'A'


def check_checkout_eligibility(checkin_time_str, record_date_str, now_dt, policy):
    """
    Verify whether enough time has elapsed since check-in for a valid check-out.
    Supports both standard cooldown (default 15m) and Strict Half-Day Timer Lock.
    Returns (allowed, remaining_seconds, message).
    """
    rec_date = parse_record_date(record_date_str) or now_dt.date()
    in_t = _parse_time_obj(checkin_time_str, '09:00:00')
    checkin_dt = datetime.combine(rec_date, in_t)
    elapsed_sec = max(0, int((now_dt - checkin_dt).total_seconds()))

    if policy.get('strict_half_day_lock'):
        required_sec = int(float(policy.get('half_day_min_hours', 3.5)) * 3600)
        label = f"minimum half-day requirement ({policy.get('half_day_min_hours', 3.5)} hrs)"
    else:
        required_sec = int(policy.get('min_checkout_cooldown', 15)) * 60
        label = f"{int(policy.get('min_checkout_cooldown', 15))}-minute cooldown"

    if elapsed_sec < required_sec:
        rem_sec = required_sec - elapsed_sec
        rem_mins = (rem_sec + 59) // 60
        hrs_part, mins_part = divmod(rem_mins, 60)
        rem_str = f"{hrs_part}h {mins_part}m" if hrs_part > 0 else f"{mins_part} min"
        msg = (
            f"Check-In already recorded at {format_time_ist(checkin_time_str)}. "
            f"Check-Out unlocks in {rem_str} ({label})."
        )
        return False, rem_sec, msg
    return True, 0, ''


def find_open_overnight_record(company_id, user_name, now_dt, policy, conn=None):
    """
    For overnight shifts (e.g. 22:00 -> 06:00), locate an open check-in from yesterday
    within an 18-hour window so morning scans close the night shift instead of starting a new check-in.
    """
    if not policy.get('is_overnight_shift'):
        return None
    own_conn = conn is None
    if own_conn:
        conn = get_db_connection()
    if not conn:
        return None
    try:
        yday = now_dt.date() - timedelta(days=1)
        dmy = yday.strftime('%d/%m/%Y')
        ymd = yday.strftime('%Y-%m-%d')
        clean_id = company_id.replace(" ", "_")
        cursor = conn.cursor()
        cursor.execute("""
            SELECT date, in_time, out_time, checkin_flag
            FROM AttendanceRecords
            WHERE (company_id = ? OR company_id = ?)
              AND user_name = ?
              AND date IN (?, ?)
              AND COALESCE(in_time, '') != ''
              AND COALESCE(out_time, '') = ''
              AND COALESCE(is_auto_closed, 0) = 0
            LIMIT 1
        """, (company_id, clean_id, user_name, dmy, ymd))
        row = cursor.fetchone()
        if row:
            rec_date = parse_record_date(row['date']) or yday
            in_t = _parse_time_obj(row['in_time'], '22:00:00')
            checkin_dt = datetime.combine(rec_date, in_t)
            if 0 <= (now_dt - checkin_dt).total_seconds() <= 18 * 3600:
                return dict(row)
    except Exception as e:
        logger.warning(f"Error looking up overnight record for {user_name}: {e}")
    finally:
        if own_conn and conn:
            conn.close()
    return None


def reconcile_missed_checkouts(company_ids):
    """
    Flag past-date open check-ins (where out_time is empty) as Missed Checkout so they
    never receive free Full Present / Full Salary without admin regularization.
    """
    if not company_ids:
        return 0
    if isinstance(company_ids, str):
        company_ids = [company_ids]

    expanded = []
    for cid in company_ids:
        if cid:
            expanded.append(cid)
            clean = cid.replace(" ", "_")
            if clean != cid:
                expanded.append(clean)
    expanded = list(dict.fromkeys(expanded))
    if not expanded:
        return 0

    conn = get_db_connection()
    if not conn:
        return 0

    now_ist = get_ist_now()
    today_ist = now_ist.date()
    updated_count = 0

    try:
        cursor = conn.cursor()
        placeholders = ', '.join(['?'] * len(expanded))
        cursor.execute(f"""
            SELECT id, company_id, date, in_time
            FROM AttendanceRecords
            WHERE company_id IN ({placeholders})
              AND COALESCE(in_time, '') != ''
              AND COALESCE(out_time, '') = ''
              AND COALESCE(is_auto_closed, 0) = 0
        """, tuple(expanded))
        open_rows = cursor.fetchall()
        if not open_rows:
            return 0

        policy_cache = {}
        for r in open_rows:
            cid = r['company_id']
            if cid not in policy_cache:
                policy_cache[cid] = get_company_attendance_policy(cid, conn=conn)
            pol = policy_cache[cid]

            rec_date = parse_record_date(r['date'])
            if not rec_date:
                continue

            is_missed = False
            if pol.get('is_overnight_shift'):
                in_t = _parse_time_obj(r['in_time'], '22:00:00')
                elapsed_hrs = (now_ist - datetime.combine(rec_date, in_t)).total_seconds() / 3600.0
                is_missed = elapsed_hrs > 18.0
            else:
                is_missed = rec_date < today_ist

            if not is_missed:
                continue

            if pol.get('missed_checkout_rule') == 'absent':
                new_status = 'Absent'
                new_day_status = 'Pending Regularization'
            else:
                new_status = 'Present'
                new_day_status = 'Half Day'

            cursor.execute("""
                UPDATE AttendanceRecords
                SET status = ?,
                    day_status = ?,
                    hours = '0',
                    checkout_status = 'Missed Checkout',
                    is_auto_closed = 1
                WHERE id = ?
            """, (new_status, new_day_status, r['id']))
            updated_count += 1

        if updated_count:
            conn.commit()
    except Exception as e:
        logger.warning(f"Error reconciling missed checkouts: {e}")
        try:
            conn.rollback()
        except Exception:
            pass
    finally:
        conn.close()
    return updated_count


def read_attendance_from_db(company_id):
    """
    Reads all attendance records for a company from the normalized `AttendanceRecords` table.
    Returns: List of [user_name, date, in_time, out_time, status, expected_checkout, hours, day_status]
    """
    clean_id = company_id.replace(" ", "_")
    attendance = []

    try:
        conn = get_db_connection()
        if not conn:
            return []
        cursor = conn.cursor()

        # 1. Primary Query: Normalized AttendanceRecords Table
        cursor.execute("""
            SELECT user_name, date, in_time, out_time, status, expected_checkout, hours, day_status,
                   punch_distance_meters, punch_ip, location_status, checkin_flag, checkout_status
            FROM AttendanceRecords
            WHERE company_id = ? OR company_id = ?
            ORDER BY date DESC, user_name ASC
        """, (company_id, clean_id))
        rows = cursor.fetchall()

        if rows:
            for r in rows:
                attendance.append([
                    r['user_name'],
                    r['date'],
                    r['in_time'] or '',
                    r['out_time'] or '',
                    r['status'] or 'Absent',
                    r['expected_checkout'] or '',
                    r['hours'] or '0',
                    r['day_status'] or 'Absent',
                    r.get('punch_distance_meters'),
                    r.get('punch_ip') or '',
                    r.get('location_status') or 'Verified',
                    r.get('checkin_flag') or 'On Time',
                    r.get('checkout_status') or 'Normal',
                ])
            conn.close()
            return attendance

        # 2. Fallback for legacy dynamic company tables if any
        cursor.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = %s", (clean_id.lower(),))
        if cursor.fetchone():
            cursor.execute(f'SELECT * FROM "{clean_id}"')
            legacy_rows = cursor.fetchall()
            if legacy_rows:
                columns = [desc[0] for desc in cursor.description]
                for row in legacy_rows:
                    row_dict = dict(row)
                    name = row_dict.get('Name') or row[0]
                    for i in range(1, len(columns), 4):
                        if i + 3 >= len(columns):
                            break
                        d = columns[i].replace(' Attendance', '')
                        tr = row_dict.get(columns[i], '')
                        exp = row_dict.get(columns[i + 1], '')
                        hrs = row_dict.get(columns[i + 2], '')
                        ds = row_dict.get(columns[i + 3], '')
                        if tr:
                            it, ot = parse_time_range(tr)
                            st = 'Present' if it else 'Absent'
                            attendance.append([name, d, it, ot, st, exp, hrs, ds])
                            # Auto-migrate legacy row to AttendanceRecords
                            try:
                                cursor.execute("""
                                    INSERT INTO AttendanceRecords
                                    (company_id, user_name, date, in_time, out_time, status, expected_checkout, hours, day_status)
                                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                                    ON CONFLICT (company_id, user_name, date) DO UPDATE SET
                                        in_time = EXCLUDED.in_time,
                                        out_time = EXCLUDED.out_time,
                                        status = EXCLUDED.status,
                                        expected_checkout = EXCLUDED.expected_checkout,
                                        hours = EXCLUDED.hours,
                                        day_status = EXCLUDED.day_status
                                """, (clean_id, name, d, it, ot, st, exp, hrs, ds))
                            except Exception:
                                pass
                conn.commit()

        conn.close()
        return attendance

    except Exception as e:
        logger.error(f"Error in read_attendance_from_db for {company_id}: {e}")
        return []


def update_attendance_in_db(company_id, attendance):
    """
    Saves or updates attendance records in the normalized `AttendanceRecords` table.
    `attendance` is a list of [user_name, date, in_time, out_time, status, expected_checkout, hours, day_status].
    """
    clean_id = company_id.replace(" ", "_")
    try:
        conn = get_db_connection()
        if not conn:
            return
        cursor = conn.cursor()

        for rec in attendance:
            if not rec or len(rec) < 2:
                continue
            name = rec[0]
            d = rec[1]
            it = rec[2] if len(rec) > 2 else ''
            ot = rec[3] if len(rec) > 3 else ''
            st = rec[4] if len(rec) > 4 else ('Present' if it else 'Absent')
            exp = rec[5] if len(rec) > 5 else ''
            hrs = rec[6] if len(rec) > 6 else ''
            ds = rec[7] if len(rec) > 7 else 'Full Day'

            if it and ot and not hrs:
                hrs = calculate_hours(it, ot)

            cursor.execute("""
                INSERT INTO AttendanceRecords
                (company_id, user_name, date, in_time, out_time, status, expected_checkout, hours, day_status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(company_id, user_name, date) DO UPDATE SET
                    in_time = excluded.in_time,
                    out_time = excluded.out_time,
                    status = excluded.status,
                    expected_checkout = excluded.expected_checkout,
                    hours = excluded.hours,
                    day_status = excluded.day_status
            """, (clean_id, name, d, it, ot, st, exp, hrs, ds))

        conn.commit()
        conn.close()
    except Exception as e:
        logger.error(f"Error in update_attendance_in_db for {company_id}: {e}")


def log_attendance(company_id, name, action, target_date_str=None, now_dt=None, bypass_cutoff=False):
    """
    Logs attendance check-in or check-out for a member directly with single-row SQL
    in AttendanceRecords (O(1) per punch, zero full-table rewrites).
    Enforces IST shift timing, configurable grace window, half-day lock, and shift-end cutoff.
    """
    now = now_dt or get_ist_now()
    date_str = target_date_str or now.strftime('%d/%m/%Y')
    time_str = now.strftime('%H:%M:%S')
    clean_id = company_id.replace(" ", "_")

    conn = get_db_connection()
    if not conn:
        return False, 'Database unavailable.', 'Absent'

    try:
        policy = get_company_attendance_policy(company_id, conn=conn)
        cursor = conn.cursor()

        cursor.execute("""
            SELECT id, company_id, in_time, out_time, status, expected_checkout, hours, day_status, checkin_flag
            FROM AttendanceRecords
            WHERE (company_id = ? OR company_id = ?) AND user_name = ? AND date = ?
            LIMIT 1
        """, (company_id, clean_id, name, date_str))
        existing = cursor.fetchone()

        if action == 'checkin':
            if existing and existing.get('in_time'):
                return False, f"Already checked in for {date_str}.", existing.get('day_status') or 'Full Day'

            allowed, block_msg, checkin_flag, day_status, expected_checkout = evaluate_checkin_policy(now, policy)
            if not allowed and not bypass_cutoff:
                return False, block_msg, 'Absent'
            if not allowed and bypass_cutoff:
                # Admin manual override after shift cutoff keeps accurate On Time/Late flag
                shift_start, _ = _get_shift_window(now, policy)
                grace_deadline = shift_start + timedelta(minutes=int(policy.get('grace_minutes', 30)))
                checkin_flag = 'On Time' if now <= grace_deadline else 'Late'
                day_status = 'Full Day' if checkin_flag == 'On Time' else 'Half Day'

            row_comp_id = existing['company_id'] if existing else company_id
            if existing:
                cursor.execute("""
                    UPDATE AttendanceRecords
                    SET in_time = ?, status = 'Present', expected_checkout = ?, day_status = ?,
                        checkin_flag = ?, checkout_status = 'Normal', is_auto_closed = 0
                    WHERE id = ?
                """, (time_str, expected_checkout, day_status, checkin_flag, existing['id']))
            else:
                cursor.execute("""
                    INSERT INTO AttendanceRecords
                    (company_id, user_name, date, in_time, out_time, status, expected_checkout, hours, day_status, checkin_flag, checkout_status, is_auto_closed)
                    VALUES (?, ?, ?, ?, '', 'Present', ?, '', ?, ?, 'Normal', 0)
                    ON CONFLICT(company_id, user_name, date) DO UPDATE SET
                        in_time = excluded.in_time,
                        status = 'Present',
                        expected_checkout = excluded.expected_checkout,
                        day_status = excluded.day_status,
                        checkin_flag = excluded.checkin_flag,
                        checkout_status = 'Normal',
                        is_auto_closed = 0
                """, (row_comp_id, name, date_str, time_str, expected_checkout, day_status, checkin_flag))
            conn.commit()
            return True, expected_checkout, day_status

        if action == 'checkout':
            if not existing or not existing.get('in_time') or existing.get('out_time'):
                cur_status = existing.get('day_status') if existing else 'Full Day'
                return False, 'No open check-in found to close.', cur_status

            in_time = existing['in_time']
            hours_str = calculate_hours(in_time, time_str) or '0'
            checkin_flag = existing.get('checkin_flag') or 'On Time'
            # Preserve existing Late lock if record was originally marked Half Day at check-in
            if checkin_flag == 'On Time' and (existing.get('day_status') or '') == 'Half Day':
                checkin_flag = 'Late'

            new_status, new_day_status = evaluate_checkout_policy(checkin_flag, hours_str, policy)
            cursor.execute("""
                UPDATE AttendanceRecords
                SET out_time = ?, status = ?, hours = ?, day_status = ?,
                    checkin_flag = ?, checkout_status = 'Normal', is_auto_closed = 0
                WHERE id = ?
            """, (time_str, new_status, hours_str, new_day_status, checkin_flag, existing['id']))
            conn.commit()
            return True, hours_str, new_day_status

        return False, 'Unsupported attendance action.', 'Absent'
    except Exception as e:
        logger.error(f"Error in log_attendance for {company_id}/{name}: {e}")
        try:
            conn.rollback()
        except Exception:
            pass
        return False, f'Attendance database error: {str(e)}', 'Absent'
    finally:
        conn.close()


@lru_cache(maxsize=128)
def get_checkin_image_base64(company_id, name, date_str):
    path = os.path.join(TEMP_CHECKIN_IMAGES_DIR, f"{company_id}_{name}_{date_str.replace('/', '-')}.jpg")
    if os.path.exists(path):
        with open(path, "rb") as f:
            import base64
            return f"data:image/jpeg;base64,{base64.b64encode(f.read()).decode()}"
    return None


def get_company_times_from_db(company_id):
    try:
        conn = get_db_connection()
        if not conn:
            return None, None, None
        cursor = conn.cursor()
        cursor.execute('SELECT "Check In Time", "Check Out Time", "Required Hours" FROM Companies WHERE "Company ID" = ?', (company_id,))
        row = cursor.fetchone()
        conn.close()
        if row:
            ci = row['Check In Time']
            co = row['Check Out Time']
            rh = row['Required Hours']
            return ci, co, float(rh) if rh else None
    except Exception as e:
        logger.error(f"Error in get_company_times_from_db: {e}")
    return None, None, None


def calculate_working_days(year, month):
    """
    Calculates working days excluding Sundays and 2nd/4th Saturdays.
    """
    working_days = []
    saturday_count = 0

    for day in range(1, monthrange(year, month)[1] + 1):
        current_date = datetime(year, month, day)
        weekday = current_date.weekday()

        if weekday < 5:  # Monday to Friday
            working_days.append(current_date.strftime('%d/%m/%Y'))
        elif weekday == 5:  # Saturday
            saturday_count += 1
            if saturday_count not in [2, 4]:  # Exclude 2nd & 4th Saturday
                working_days.append(current_date.strftime('%d/%m/%Y'))

    return working_days


def calculate_weekly_working_days(start_date):
    d = datetime.strptime(start_date, '%Y-%m-%d')
    monday = d - timedelta(days=d.weekday())
    return [(monday + timedelta(days=i)).strftime('%d/%m/%Y') for i in range(5)]


def get_leave_balance_from_db(company_id, name, ym):
    try:
        conn = get_db_connection()
        if not conn:
            return 2, 0
        cursor = conn.cursor()
        cursor.execute("""
            SELECT "Leaves Allowed", "Leaves Taken" FROM Leaves 
            WHERE "Company ID" = ? AND "User Name" = ? AND "Year-Month" = ?
        """, (company_id, name, ym))
        row = cursor.fetchone()
        conn.close()
        if row:
            return int(row['Leaves Allowed']), int(row['Leaves Taken'])
        return 2, 0
    except Exception as e:
        logger.error(f"Error in get_leave_balance_from_db: {e}")
        return 2, 0


def generate_company_id(company_name):
    try:
        conn = get_db_connection()
        if not conn:
            return f"{company_name}_01"
        cursor = conn.cursor()
        cursor.execute('SELECT "Company ID" FROM Companies WHERE "Company ID" LIKE ?', (f"{company_name}_%",))
        existing_ids = cursor.fetchall()
        conn.close()

        filtered = [cid['Company ID'] for cid in existing_ids if cid['Company ID'].startswith(company_name + "_")]
        if not filtered:
            return f"{company_name}_01"
        suffixes = [int(cid.split("_")[1]) for cid in filtered if len(cid.split("_")) == 2 and cid.split("_")[1].isdigit()]
        max_suffix = max(suffixes) if suffixes else 0
        return f"{company_name}_{str(max_suffix + 1).zfill(2)}"
    except Exception as e:
        logger.error(f"Error in generate_company_id: {e}")
        return f"{company_name}_01"


def get_table_name_if_exists(table_name):
    try:
        conn = get_db_connection()
        if not conn:
            return None
        cursor = conn.cursor()
        cursor.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND lower(table_name) = lower(%s)", (table_name,))
        result = cursor.fetchone()
        conn.close()
        return result[0] if result else None
    except Exception as e:
        logger.error(f"Error in get_table_name_if_exists: {e}")
        return None


def get_sheet_id(sheet_title):
    return get_table_name_if_exists(sheet_title)
