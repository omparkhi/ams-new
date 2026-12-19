"""
Database utilities and multi-tenant schema manager for AMS Cloud.
100% Pure PostgreSQL architecture for development and production (Render).
"""

import os
import re
import threading
import psycopg2
from psycopg2 import pool as pg_pool
import logging
from datetime import datetime

logger = logging.getLogger(__name__)

# Default to local PostgreSQL on Windows; Render injects DATABASE_URL automatically
DATABASE_URL = os.environ.get('DATABASE_URL') or 'postgresql://postgres:root@localhost:5432/attendify_db'


def sanitize_pg_query(query, params=None):
    """
    Sanitizes SQL queries for seamless PostgreSQL execution:
    1. Replaces MySQL/SQLite backticks with double quotes.
    2. Enforces double quotes on case-sensitive column identifiers (Username, Password, Email, Address, Contact).
    3. Replaces ? with %s parameter placeholders.
    """
    if isinstance(query, str):
        if '`' in query:
            query = query.replace('`', '"')
        query = re.sub(r'(?<!")\bUsername\b(?!")', '"Username"', query)
        query = re.sub(r'(?<!")\bPassword\b(?!")', '"Password"', query)
        query = re.sub(r'(?<!")\bEmail\b(?!")', '"Email"', query)
        query = re.sub(r'(?<!")\bAddress\b(?!")', '"Address"', query)
        query = re.sub(r'(?<!")\bContact\b(?!")', '"Contact"', query)
        if '?' in query and params is not None:
            query = query.replace('?', '%s')
    return query


class DBRow(dict):
    """
    Hybrid Row object allowing column access by:
    - Exact column name: row['Company ID']
    - Lowercase column name: row['company id']
    - Snake case column name: row['company_id']
    - Integer column index: row[0], row[1]
    - Dict methods: row.get('key'), dict(row)
    """
    def __init__(self, description, values):
        super().__init__()
        self._values = tuple(values)
        if description:
            for i, col in enumerate(description):
                col_name = col.name if hasattr(col, 'name') else col[0]
                val = values[i]
                self[col_name] = val
                self[col_name.lower()] = val
                self[col_name.replace(' ', '_').lower()] = val

    def __getitem__(self, item):
        if isinstance(item, int):
            return self._values[item]
        return super().__getitem__(item)


class PGCursorWrapper:
    def __init__(self, cursor):
        self._cursor = cursor

    def execute(self, query, params=None):
        query = sanitize_pg_query(query, params)
        return self._cursor.execute(query, params)

    def executemany(self, query, seq_of_params):
        query = sanitize_pg_query(query, seq_of_params)
        return self._cursor.executemany(query, seq_of_params)

    def fetchone(self):
        row = self._cursor.fetchone()
        if row is None:
            return None
        return DBRow(self._cursor.description, row)

    def fetchall(self):
        desc = self._cursor.description
        if not desc:
            return []
        return [DBRow(desc, r) for r in self._cursor.fetchall()]

    def fetchmany(self, size=None):
        desc = self._cursor.description
        if not desc:
            return []
        rows = self._cursor.fetchmany(size) if size else self._cursor.fetchmany()
        return [DBRow(desc, r) for r in rows]

    @property
    def lastrowid(self):
        return getattr(self._cursor, 'lastrowid', None)

    def __getattr__(self, name):
        return getattr(self._cursor, name)


class PGConnectionWrapper:
    def __init__(self, conn, pool_ref=None):
        self._conn = conn
        self._pool = pool_ref
        self._released = False

    def cursor(self):
        return PGCursorWrapper(self._conn.cursor())

    def commit(self):
        return self._conn.commit()

    def rollback(self):
        return self._conn.rollback()

    def close(self):
        if self._released:
            return
        self._released = True
        if self._pool is not None:
            try:
                is_closed = bool(getattr(self._conn, 'closed', 1))
                if not is_closed:
                    try:
                        self._conn.rollback()
                    except Exception:
                        is_closed = True
                self._pool.putconn(self._conn, close=is_closed)
                return
            except Exception as e:
                logger.warning(f"Error returning connection to pool: {e}")
        try:
            self._conn.close()
        except Exception:
            pass

    def __getattr__(self, name):
        return getattr(self._conn, name)


_pool_lock = threading.Lock()
_connection_pool = None
_connection_pool_dsn = None


def _get_or_create_pool(db_url):
    global _connection_pool, _connection_pool_dsn
    with _pool_lock:
        if _connection_pool is not None and _connection_pool_dsn == db_url and not _connection_pool.closed:
            return _connection_pool
        if _connection_pool is not None:
            try:
                _connection_pool.closeall()
            except Exception:
                pass
        _connection_pool = pg_pool.ThreadedConnectionPool(
            minconn=1,
            maxconn=8,
            dsn=db_url,
            connect_timeout=10
        )
        _connection_pool_dsn = db_url
        return _connection_pool


def get_db_connection():
    """
    Returns a pooled connection to PostgreSQL with hybrid row factory.
    Auto-corrects Render's 'postgres://' URI scheme and heals stale pooled sockets.
    """
    db_url = os.environ.get('DATABASE_URL') or DATABASE_URL
    if db_url and db_url.startswith('postgres://'):
        db_url = db_url.replace('postgres://', 'postgresql://', 1)

    try:
        pool = _get_or_create_pool(db_url)
        conn = pool.getconn()
        # Validate connection health in case DB recycled an idle socket
        try:
            if getattr(conn, 'closed', 1):
                raise psycopg2.InterfaceError("Pooled connection closed")
            with conn.cursor() as ping_cur:
                ping_cur.execute("SELECT 1")
            conn.rollback()
        except Exception:
            try:
                pool.putconn(conn, close=True)
            except Exception:
                pass
            conn = pool.getconn()
        return PGConnectionWrapper(conn, pool_ref=pool)
    except Exception as e:
        safe_host = db_url.split('@')[-1] if db_url and '@' in db_url else 'local'
        logger.warning(f"Pool checkout failed for {safe_host}, trying direct connect: {e}")
        try:
            conn = psycopg2.connect(db_url, connect_timeout=10)
            return PGConnectionWrapper(conn, pool_ref=None)
        except Exception as e2:
            logger.error(f"Error connecting to PostgreSQL database at {safe_host}: {e2}")
            return None


def init_db_schema():
    """
    Initializes PostgreSQL multi-tenant tables:
    - Companies (tenants, shift settings, credentials)
    - Users (enrolled employees / students)
    - AttendanceRecords (normalized daily check-in / check-out records)
    - Leaves (monthly leave balance tracking)
    - SalaryStructures (payroll compensation configurations)
    - PayrollRuns (monthly payroll run batches)
    - Payslips (individual employee monthly itemized payslips)
    - FaceEmbeddings (persistent biometric 128-d vectors)
    """
    conn = get_db_connection()
    if not conn:
        return
    try:
        cursor = conn.cursor()

        # 1. Companies Table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS Companies (
                "Company ID" VARCHAR(100) PRIMARY KEY,
                "Company Name" VARCHAR(255),
                "Username" VARCHAR(100) UNIQUE,
                "Password" TEXT,
                "Leaves Per Month" VARCHAR(20) DEFAULT '2',
                "Address" TEXT DEFAULT '',
                "Contact" VARCHAR(100) DEFAULT '',
                "Email" VARCHAR(150) DEFAULT '',
                "Check In Time" VARCHAR(20) DEFAULT '09:00:00',
                "Check Out Time" VARCHAR(20) DEFAULT '18:00:00',
                "Required Hours" VARCHAR(20) DEFAULT '8.0',
                "Currency" VARCHAR(10) DEFAULT '₹',
                "Slug" VARCHAR(100) UNIQUE,
                "Kiosk PIN" VARCHAR(20) DEFAULT '123456',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_comp_slug ON Companies("Slug");
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Slug" VARCHAR(100);
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Kiosk PIN" VARCHAR(20) DEFAULT '123456';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Latitude" NUMERIC(10, 7) DEFAULT NULL;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Longitude" NUMERIC(10, 7) DEFAULT NULL;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Geofence Radius" INTEGER DEFAULT 100;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Geofence Enabled" INTEGER DEFAULT 0;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Office IP" VARCHAR(100) DEFAULT '';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "IP Verification Enabled" INTEGER DEFAULT 0;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Account Type" VARCHAR(50) DEFAULT 'single';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Organization Type" VARCHAR(50) DEFAULT 'corporate';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Role" VARCHAR(50) DEFAULT 'company_admin';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Parent Company ID" VARCHAR(100) DEFAULT NULL;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Branch Name" VARCHAR(255) DEFAULT '';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Is First Login" INTEGER DEFAULT 0;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Email Verified" INTEGER DEFAULT 0;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Privacy Consent Accepted" INTEGER DEFAULT 0;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Privacy Consent At" TIMESTAMP DEFAULT NULL;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Privacy Policy Version" VARCHAR(30) DEFAULT '';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Attendance Mode" VARCHAR(30) DEFAULT 'daily_shift';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Min Attendance Pct" INTEGER DEFAULT 75;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Eligibility Mode" VARCHAR(30) DEFAULT 'individual';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Default Buffer Minutes" INTEGER DEFAULT 0;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Department ID" INTEGER DEFAULT NULL;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Academic Year" VARCHAR(50) DEFAULT '';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Section" VARCHAR(30) DEFAULT '';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Credential Active" INTEGER DEFAULT 1;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Grace Minutes" INTEGER DEFAULT 30;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Half Day Min Hours" VARCHAR(20) DEFAULT '3.5';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Min Checkout Cooldown" INTEGER DEFAULT 15;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Strict Half Day Lock" INTEGER DEFAULT 0;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Missed Checkout Rule" VARCHAR(20) DEFAULT 'half_day';
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Block After Shift End" INTEGER DEFAULT 1;
            ALTER TABLE Companies ADD COLUMN IF NOT EXISTS "Bypass Geofence Admin Kiosk" INTEGER DEFAULT 1;
            CREATE INDEX IF NOT EXISTS idx_comp_parent ON Companies("Parent Company ID");
            CREATE INDEX IF NOT EXISTS idx_comp_dept ON Companies("Department ID");
        """)
        cursor.execute("""
            CREATE UNIQUE INDEX IF NOT EXISTS idx_companies_email_unique
            ON Companies (LOWER(TRIM("Email")))
            WHERE "Email" IS NOT NULL AND TRIM("Email") != '';
        """)

        # 2. Users Table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS Users (
                id SERIAL PRIMARY KEY,
                "Company ID" VARCHAR(100) NOT NULL REFERENCES Companies("Company ID") ON DELETE CASCADE,
                "User Name" VARCHAR(150) NOT NULL,
                UNIQUE("Company ID", "User Name")
            );
        """)
        cursor.execute('ALTER TABLE Users ADD COLUMN IF NOT EXISTS "Email" VARCHAR(255) DEFAULT \'\';')
        cursor.execute('ALTER TABLE Users ADD COLUMN IF NOT EXISTS "Password" TEXT DEFAULT \'\';')
        cursor.execute('ALTER TABLE Users ADD COLUMN IF NOT EXISTS "Role" VARCHAR(30) DEFAULT \'member\';')
        cursor.execute('ALTER TABLE Users ADD COLUMN IF NOT EXISTS "Email Verified" INTEGER DEFAULT 0;')
        cursor.execute('ALTER TABLE Users ADD COLUMN IF NOT EXISTS "Privacy Consent Accepted" INTEGER DEFAULT 0;')
        cursor.execute('ALTER TABLE Users ADD COLUMN IF NOT EXISTS "Privacy Consent At" TIMESTAMP DEFAULT NULL;')
        cursor.execute('ALTER TABLE Users ADD COLUMN IF NOT EXISTS "Privacy Policy Version" VARCHAR(30) DEFAULT \'\';')
        cursor.execute('ALTER TABLE Users ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;')
        cursor.execute("""
            CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique
            ON Users (LOWER(TRIM("Email")))
            WHERE "Email" IS NOT NULL AND TRIM("Email") != '';
        """)

        # 2b. Email OTP Verification Table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS EmailOTPs (
                id SERIAL PRIMARY KEY,
                email VARCHAR(255) NOT NULL,
                purpose VARCHAR(50) NOT NULL,
                otp_hash TEXT NOT NULL,
                attempts INTEGER DEFAULT 0,
                consumed INTEGER DEFAULT 0,
                expires_at TIMESTAMP NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_email_otps_lookup
            ON EmailOTPs (LOWER(email), purpose, consumed);
        """)

        # 3. Attendance Records Table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS AttendanceRecords (
                id SERIAL PRIMARY KEY,
                company_id VARCHAR(100) NOT NULL,
                user_name VARCHAR(150) NOT NULL,
                date VARCHAR(20) NOT NULL,
                in_time VARCHAR(20) DEFAULT '',
                out_time VARCHAR(20) DEFAULT '',
                status VARCHAR(50) DEFAULT 'Absent',
                expected_checkout VARCHAR(20) DEFAULT '',
                hours VARCHAR(20) DEFAULT '0',
                day_status VARCHAR(50) DEFAULT 'Absent',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(company_id, user_name, date)
            );
        """)
        cursor.execute('CREATE INDEX IF NOT EXISTS idx_att_comp_date ON AttendanceRecords(company_id, date);')
        cursor.execute('CREATE INDEX IF NOT EXISTS idx_att_comp_user ON AttendanceRecords(company_id, user_name);')
        cursor.execute('ALTER TABLE AttendanceRecords ADD COLUMN IF NOT EXISTS punch_latitude NUMERIC(10, 7) DEFAULT NULL;')
        cursor.execute('ALTER TABLE AttendanceRecords ADD COLUMN IF NOT EXISTS punch_longitude NUMERIC(10, 7) DEFAULT NULL;')
        cursor.execute('ALTER TABLE AttendanceRecords ADD COLUMN IF NOT EXISTS punch_distance_meters INTEGER DEFAULT NULL;')
        cursor.execute('ALTER TABLE AttendanceRecords ADD COLUMN IF NOT EXISTS punch_ip VARCHAR(100) DEFAULT \'\';')
        cursor.execute('ALTER TABLE AttendanceRecords ADD COLUMN IF NOT EXISTS location_status VARCHAR(50) DEFAULT \'Verified\';')
        cursor.execute('ALTER TABLE AttendanceRecords ADD COLUMN IF NOT EXISTS snapshot_base64 TEXT DEFAULT \'\';')
        cursor.execute('ALTER TABLE AttendanceRecords ADD COLUMN IF NOT EXISTS checkin_flag VARCHAR(30) DEFAULT \'On Time\';')
        cursor.execute('ALTER TABLE AttendanceRecords ADD COLUMN IF NOT EXISTS checkout_status VARCHAR(30) DEFAULT \'Normal\';')
        cursor.execute('ALTER TABLE AttendanceRecords ADD COLUMN IF NOT EXISTS is_auto_closed INTEGER DEFAULT 0;')

        # 4. Leaves Table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS Leaves (
                id SERIAL PRIMARY KEY,
                "Company ID" VARCHAR(100) NOT NULL,
                "User Name" VARCHAR(150) NOT NULL,
                "Year-Month" VARCHAR(20) NOT NULL,
                "Leaves Allowed" VARCHAR(20) DEFAULT '2',
                "Leaves Taken" VARCHAR(20) DEFAULT '0',
                "Leaves Carried" VARCHAR(20) DEFAULT '0',
                UNIQUE("Company ID", "User Name", "Year-Month")
            );
        """)

        # 5. Salary Structures Table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS SalaryStructures (
                id SERIAL PRIMARY KEY,
                company_id VARCHAR(100) NOT NULL,
                user_name VARCHAR(150) NOT NULL,
                base_salary NUMERIC(12, 2) DEFAULT 25000.0,
                hra NUMERIC(12, 2) DEFAULT 5000.0,
                allowances NUMERIC(12, 2) DEFAULT 2000.0,
                pf_enabled INTEGER DEFAULT 1,
                tax_rate NUMERIC(5, 2) DEFAULT 5.0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                conveyance_allowance NUMERIC(12, 2) DEFAULT 0.0,
                special_allowance NUMERIC(12, 2) DEFAULT 0.0,
                pf_rate NUMERIC(5, 2) DEFAULT 12.0,
                bank_name VARCHAR(100) DEFAULT '',
                account_number VARCHAR(100) DEFAULT '',
                ifsc_code VARCHAR(50) DEFAULT '',
                payment_mode VARCHAR(50) DEFAULT 'Bank Transfer',
                designation VARCHAR(100) DEFAULT 'Staff Member',
                UNIQUE(company_id, user_name)
            );
        """)
        cursor.execute("""
            ALTER TABLE SalaryStructures ADD COLUMN IF NOT EXISTS designation VARCHAR(100) DEFAULT 'Staff Member';
        """)

        # 6. Payroll Runs Table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS PayrollRuns (
                id SERIAL PRIMARY KEY,
                company_id VARCHAR(100) NOT NULL,
                month INTEGER NOT NULL,
                year INTEGER NOT NULL,
                total_employees INTEGER DEFAULT 0,
                total_gross NUMERIC(14, 2) DEFAULT 0.0,
                total_deductions NUMERIC(14, 2) DEFAULT 0.0,
                total_net NUMERIC(14, 2) DEFAULT 0.0,
                status VARCHAR(50) DEFAULT 'Completed',
                processed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                working_days INTEGER DEFAULT 26,
                processed_by VARCHAR(100) DEFAULT 'Admin',
                paid_at TIMESTAMP,
                notes TEXT DEFAULT '',
                UNIQUE(company_id, month, year)
            );
        """)

        # 7. Payslips Table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS Payslips (
                id SERIAL PRIMARY KEY,
                payroll_run_id INTEGER REFERENCES PayrollRuns(id) ON DELETE CASCADE,
                company_id VARCHAR(100) NOT NULL,
                user_name VARCHAR(150) NOT NULL,
                month INTEGER NOT NULL,
                year INTEGER NOT NULL,
                working_days INTEGER DEFAULT 26,
                present_days NUMERIC(5, 2) DEFAULT 0,
                half_days INTEGER DEFAULT 0,
                absent_days NUMERIC(5, 2) DEFAULT 0,
                paid_leave_days NUMERIC(5, 2) DEFAULT 0,
                lop_days NUMERIC(5, 2) DEFAULT 0,
                base_salary NUMERIC(12, 2) DEFAULT 0,
                hra NUMERIC(12, 2) DEFAULT 0,
                allowances NUMERIC(12, 2) DEFAULT 0,
                gross_pay NUMERIC(12, 2) DEFAULT 0,
                lop_deduction NUMERIC(12, 2) DEFAULT 0,
                pf_deduction NUMERIC(12, 2) DEFAULT 0,
                tax_deduction NUMERIC(12, 2) DEFAULT 0,
                net_pay NUMERIC(12, 2) DEFAULT 0,
                status VARCHAR(50) DEFAULT 'Generated',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        # 8. Face Embeddings (Persistent Biometrics)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS FaceEmbeddings (
                id SERIAL PRIMARY KEY,
                company_id VARCHAR(100) NOT NULL,
                user_name VARCHAR(150) NOT NULL,
                encodings_data BYTEA NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(company_id, user_name)
            );
        """)

        # 9. College Classroom Mode Tables (Departments, Subjects, LectureSessions, ClassroomLocations, LectureAttendance)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS Departments (
                id SERIAL PRIMARY KEY,
                master_company_id VARCHAR(100) NOT NULL REFERENCES Companies("Company ID") ON DELETE CASCADE,
                name VARCHAR(255) NOT NULL,
                code VARCHAR(50) DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(master_company_id, name)
            );
            CREATE INDEX IF NOT EXISTS idx_dept_master ON Departments(master_company_id);
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS Subjects (
                id SERIAL PRIMARY KEY,
                company_id VARCHAR(100) NOT NULL REFERENCES Companies("Company ID") ON DELETE CASCADE,
                name VARCHAR(150) NOT NULL,
                code VARCHAR(50) DEFAULT '',
                faculty_name VARCHAR(150) DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(company_id, name)
            );
            CREATE INDEX IF NOT EXISTS idx_subjects_comp ON Subjects(company_id);
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS LectureSessions (
                id SERIAL PRIMARY KEY,
                company_id VARCHAR(100) NOT NULL REFERENCES Companies("Company ID") ON DELETE CASCADE,
                subject_id INTEGER NOT NULL REFERENCES Subjects(id) ON DELETE CASCADE,
                subject_name VARCHAR(150) NOT NULL,
                date VARCHAR(20) NOT NULL,
                started_at VARCHAR(20) NOT NULL,
                ended_at VARCHAR(20) DEFAULT '',
                is_active INTEGER DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE LectureSessions ADD COLUMN IF NOT EXISTS ended_at VARCHAR(20) DEFAULT '';
            ALTER TABLE LectureSessions ADD COLUMN IF NOT EXISTS location_id INTEGER DEFAULT NULL;
            ALTER TABLE LectureSessions ADD COLUMN IF NOT EXISTS location_name VARCHAR(150) DEFAULT '';
            ALTER TABLE LectureSessions ADD COLUMN IF NOT EXISTS buffer_minutes INTEGER DEFAULT 0;
            ALTER TABLE LectureSessions ADD COLUMN IF NOT EXISTS buffer_expires_at VARCHAR(40) DEFAULT '';
            CREATE INDEX IF NOT EXISTS idx_lecture_sess_comp_date ON LectureSessions(company_id, date, is_active);
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS ClassroomLocations (
                id SERIAL PRIMARY KEY,
                company_id VARCHAR(100) NOT NULL REFERENCES Companies("Company ID") ON DELETE CASCADE,
                name VARCHAR(150) NOT NULL,
                latitude NUMERIC(10, 7) NOT NULL,
                longitude NUMERIC(10, 7) NOT NULL,
                radius INTEGER DEFAULT 30,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(company_id, name)
            );
            CREATE INDEX IF NOT EXISTS idx_cls_loc_comp ON ClassroomLocations(company_id);
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS LectureAttendance (
                id SERIAL PRIMARY KEY,
                session_id INTEGER NOT NULL REFERENCES LectureSessions(id) ON DELETE CASCADE,
                company_id VARCHAR(100) NOT NULL,
                subject_id INTEGER NOT NULL,
                subject_name VARCHAR(150) NOT NULL,
                user_name VARCHAR(150) NOT NULL,
                date VARCHAR(20) NOT NULL,
                marked_at VARCHAR(20) NOT NULL,
                status VARCHAR(30) DEFAULT 'Present',
                punch_latitude NUMERIC(10, 7) DEFAULT NULL,
                punch_longitude NUMERIC(10, 7) DEFAULT NULL,
                punch_distance_meters INTEGER DEFAULT NULL,
                punch_ip VARCHAR(100) DEFAULT '',
                location_status VARCHAR(50) DEFAULT 'Verified',
                snapshot_base64 TEXT DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(session_id, user_name)
            );
            ALTER TABLE LectureAttendance ADD COLUMN IF NOT EXISTS marked_by VARCHAR(150) DEFAULT '';
            ALTER TABLE LectureAttendance ADD COLUMN IF NOT EXISTS adjustment_reason VARCHAR(255) DEFAULT '';
            CREATE INDEX IF NOT EXISTS idx_lec_att_comp_date ON LectureAttendance(company_id, date);
            CREATE INDEX IF NOT EXISTS idx_lec_att_comp_user ON LectureAttendance(company_id, user_name);
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS DeletionRequests (
                id SERIAL PRIMARY KEY,
                company_id VARCHAR(100) NOT NULL REFERENCES Companies("Company ID") ON DELETE CASCADE,
                parent_company_id VARCHAR(100) NOT NULL,
                target_type VARCHAR(40) NOT NULL DEFAULT 'student',
                target_id VARCHAR(150) NOT NULL,
                target_label VARCHAR(200) NOT NULL,
                reason VARCHAR(255) DEFAULT '',
                requested_by VARCHAR(150) NOT NULL,
                status VARCHAR(30) NOT NULL DEFAULT 'pending',
                reviewed_by VARCHAR(150) DEFAULT '',
                review_note VARCHAR(255) DEFAULT '',
                reviewed_at TIMESTAMP DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_del_req_parent_status ON DeletionRequests(parent_company_id, status);
            CREATE INDEX IF NOT EXISTS idx_del_req_comp_status ON DeletionRequests(company_id, status);
        """)

        conn.commit()
        logger.info("PostgreSQL schema initialized successfully.")

    except Exception as e:
        conn.rollback()
        logger.error(f"Error initializing PostgreSQL schema: {e}")
    finally:
        conn.close()


def fetch_user_by_username(username):
    """
    Fetch tenant company data from PostgreSQL by username or email.
    Supports case-insensitive matching and whitespace trimming.
    """
    if not username:
        return None
    conn = get_db_connection()
    if conn:
        try:
            cursor = conn.cursor()
            clean_name = username.strip()
            cursor.execute(
                'SELECT * FROM Companies WHERE LOWER(TRIM("Username")) = LOWER(%s) OR LOWER(TRIM("Email")) = LOWER(%s) LIMIT 1',
                (clean_name, clean_name)
            )
            row = cursor.fetchone()
            if row:
                return dict(row)
        except Exception as e:
            logger.error(f"Error fetching user {username} from PostgreSQL: {e}")
        finally:
            conn.close()
    return None


def fetch_company_users(company_id):
    """
    Fetch all enrolled users for a given company from PostgreSQL.
    """
    conn = get_db_connection()
    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute('SELECT "User Name" AS Name FROM Users WHERE "Company ID" = %s ORDER BY "User Name" ASC', (company_id,))
            rows = cursor.fetchall()
            return [{'name': r['name']} for r in rows]
        except Exception as e:
            logger.error(f"Error fetching users for {company_id}: {e}")
        finally:
            conn.close()
    return []


def resolve_scoped_company_id(cursor, current_user, requested_branch_id=''):
    """
    If a Master Admin provides requested_branch_id belonging to their organization,
    returns (child_company_id, True). Otherwise validates authorization cleanly.
    """
    caller_cid = current_user.get('company_id')
    req_bid = (requested_branch_id or '').strip()
    if not req_bid or req_bid.lower() in ('all', 'hq') or req_bid == caller_cid:
        return caller_cid, True
    if current_user.get('parent_company_id'):
        return caller_cid, False
    role = (current_user.get('role') or '').lower()
    acc_type = (current_user.get('account_type') or '').lower()
    if role not in ('master_admin', 'super_admin', 'company_admin') and acc_type != 'multi_branch':
        return caller_cid, False
    cursor.execute(
        'SELECT "Company ID" FROM Companies WHERE "Company ID" = ? AND "Parent Company ID" = ?',
        (req_bid, caller_cid)
    )
    row = cursor.fetchone()
    if not row:
        return caller_cid, False
    return row['Company ID'], True


def delete_user_from_company(company_id, username):
    """
    Delete a user from the company across Users, AttendanceRecords, Leaves, SalaryStructures, and FaceEmbeddings.
    """
    conn = get_db_connection()
    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute('DELETE FROM Users WHERE "Company ID" = %s AND "User Name" = %s', (company_id, username))
            cursor.execute('DELETE FROM AttendanceRecords WHERE company_id = %s AND user_name = %s', (company_id, username))
            cursor.execute('DELETE FROM LectureAttendance WHERE company_id = %s AND user_name = %s', (company_id, username))
            cursor.execute('DELETE FROM Leaves WHERE "Company ID" = %s AND "User Name" = %s', (company_id, username))
            cursor.execute('DELETE FROM SalaryStructures WHERE company_id = %s AND user_name = %s', (company_id, username))
            cursor.execute('DELETE FROM FaceEmbeddings WHERE company_id = %s AND user_name = %s', (company_id, username))
            conn.commit()
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error deleting user {username} from {company_id}: {e}")
        finally:
            conn.close()
    return False


def normalize_attendance_mode(raw_mode):
    """Normalize attendance mode to 'classroom' or 'daily_shift'."""
    mode = (raw_mode or '').strip().lower()
    if mode == 'classroom':
        return 'classroom'
    return 'daily_shift'


def resolve_attendance_mode(cursor, raw_mode, parent_company_id=None):
    """Resolve effective attendance_mode, falling back to parent college if needed."""
    mode = normalize_attendance_mode(raw_mode)
    if mode == 'classroom':
        return 'classroom'
    if parent_company_id and cursor:
        cursor.execute('SELECT "Attendance Mode" FROM Companies WHERE "Company ID" = %s', (parent_company_id,))
        p_row = cursor.fetchone()
        if p_row and normalize_attendance_mode(p_row.get('Attendance Mode')) == 'classroom':
            return 'classroom'
    return 'daily_shift'


def read_attendance_from_db(company_id):
    """
    Reads attendance rows from PostgreSQL AttendanceRecords table.
    Returns: list of [user_name, date, in_time, out_time, status, expected_checkout, hours, day_status]
    """
    conn = get_db_connection()
    if not conn:
        return []
    try:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT user_name, date, in_time, out_time, status, expected_checkout, hours, day_status
            FROM AttendanceRecords
            WHERE company_id = %s
            ORDER BY date DESC, user_name ASC
        """, (company_id,))
        rows = cursor.fetchall()
        attendance = []
        for r in rows:
            attendance.append([
                r['user_name'],
                r['date'],
                r['in_time'] or '',
                r['out_time'] or '',
                r['status'] or 'Absent',
                r['expected_checkout'] or '',
                r['hours'] or '0',
                r['day_status'] or 'Absent'
            ])
        return attendance
    except Exception as e:
        logger.error(f"Error reading attendance for {company_id} from PostgreSQL: {e}")
        return []
    finally:
        conn.close()


def upsert_attendance_record(company_id, user_name, date_str, in_time='', out_time='', status='Absent', expected_checkout='', hours='0', day_status='Absent'):
    """
    Upserts an attendance record atomically in PostgreSQL.
    """
    conn = get_db_connection()
    if not conn:
        return False
    try:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO AttendanceRecords (company_id, user_name, date, in_time, out_time, status, expected_checkout, hours, day_status)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (company_id, user_name, date) DO UPDATE SET
                in_time = CASE WHEN EXCLUDED.in_time != '' THEN EXCLUDED.in_time ELSE AttendanceRecords.in_time END,
                out_time = CASE WHEN EXCLUDED.out_time != '' THEN EXCLUDED.out_time ELSE AttendanceRecords.out_time END,
                status = EXCLUDED.status,
                expected_checkout = CASE WHEN EXCLUDED.expected_checkout != '' THEN EXCLUDED.expected_checkout ELSE AttendanceRecords.expected_checkout END,
                hours = CASE WHEN EXCLUDED.hours != '0' AND EXCLUDED.hours != '' THEN EXCLUDED.hours ELSE AttendanceRecords.hours END,
                day_status = EXCLUDED.day_status;
        """, (company_id, user_name, date_str, in_time, out_time, status, expected_checkout, hours, day_status))
        conn.commit()
        return True
    except Exception as e:
        conn.rollback()
        logger.error(f"Error upserting attendance record: {e}")
        return False
    finally:
        conn.close()


def get_salary_structure(company_id, user_name):
    """
    Get configured salary structure for an employee from PostgreSQL.
    """
    conn = get_db_connection()
    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT base_salary, hra, allowances, pf_enabled, tax_rate,
                       conveyance_allowance, special_allowance, pf_rate, bank_name, account_number, ifsc_code, payment_mode
                FROM SalaryStructures
                WHERE company_id = %s AND user_name = %s
            """, (company_id, user_name))
            row = cursor.fetchone()
            if row:
                return dict(row)
        except Exception as e:
            logger.error(f"Error fetching salary structure: {e}")
        finally:
            conn.close()
    return {
        'base_salary': 25000.0,
        'hra': 5000.0,
        'allowances': 2000.0,
        'pf_enabled': 1,
        'tax_rate': 5.0,
        'conveyance_allowance': 0.0,
        'special_allowance': 0.0,
        'pf_rate': 12.0,
        'bank_name': '',
        'account_number': '',
        'ifsc_code': '',
        'payment_mode': 'Bank Transfer'
    }


def upsert_salary_structure(company_id, user_name, base_salary, hra=5000.0, allowances=2000.0, pf_enabled=1, tax_rate=5.0):
    """
    Save or update an employee's salary configuration in PostgreSQL.
    """
    conn = get_db_connection()
    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("""
                INSERT INTO SalaryStructures (company_id, user_name, base_salary, hra, allowances, pf_enabled, tax_rate)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (company_id, user_name) DO UPDATE SET
                    base_salary = EXCLUDED.base_salary,
                    hra = EXCLUDED.hra,
                    allowances = EXCLUDED.allowances,
                    pf_enabled = EXCLUDED.pf_enabled,
                    tax_rate = EXCLUDED.tax_rate;
            """, (company_id, user_name, float(base_salary), float(hra), float(allowances), int(pf_enabled), float(tax_rate)))
            conn.commit()
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error saving salary structure: {e}")
        finally:
            conn.close()
    return False


def normalize_attendance_mode(raw_mode):
    """Normalize attendance mode to 'classroom' or 'daily_shift'."""
    mode = (raw_mode or '').strip().lower()
    if mode == 'classroom':
        return 'classroom'
    return 'daily_shift'


def resolve_attendance_mode(cursor, raw_mode, parent_company_id=None):
    """Resolve effective attendance_mode, falling back to parent college if needed."""
    mode = normalize_attendance_mode(raw_mode)
    if mode == 'classroom':
        return 'classroom'
    if parent_company_id and cursor:
        cursor.execute('SELECT "Attendance Mode" FROM Companies WHERE "Company ID" = %s', (parent_company_id,))
        p_row = cursor.fetchone()
        if p_row and normalize_attendance_mode(p_row.get('Attendance Mode')) == 'classroom':
            return 'classroom'
    return 'daily_shift'


def get_all_salary_structures(company_id):
    """
    Return all configured salary structures for a company from PostgreSQL.
    """
    conn = get_db_connection()
    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT user_name, base_salary, hra, allowances, pf_enabled, tax_rate
                FROM SalaryStructures
                WHERE company_id = %s
            """, (company_id,))
            rows = cursor.fetchall()
            return {r['user_name']: dict(r) for r in rows}
        except Exception as e:
            logger.error(f"Error fetching all salary structures: {e}")
        finally:
            conn.close()
    return {}


def save_payroll_run(company_id, month, year, run_data, payslips_data):
    """
    Saves a completed monthly payroll run batch and associated payslips atomically in PostgreSQL.
    """
    conn = get_db_connection()
    if not conn:
        return False
    try:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO PayrollRuns (company_id, month, year, total_employees, total_gross, total_deductions, total_net, status, working_days, processed_by)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (company_id, month, year) DO UPDATE SET
                total_employees = EXCLUDED.total_employees,
                total_gross = EXCLUDED.total_gross,
                total_deductions = EXCLUDED.total_deductions,
                total_net = EXCLUDED.total_net,
                status = EXCLUDED.status,
                working_days = EXCLUDED.working_days,
                processed_at = CURRENT_TIMESTAMP
            RETURNING id;
        """, (
            company_id, int(month), int(year),
            run_data.get('total_employees', 0),
            run_data.get('total_gross', 0.0),
            run_data.get('total_deductions', 0.0),
            run_data.get('total_net', 0.0),
            run_data.get('status', 'Completed'),
            run_data.get('working_days', 26),
            run_data.get('processed_by', 'Admin')
        ))
        res = cursor.fetchone()
        run_id = res['id'] if res else None

        if not run_id:
            cursor.execute("SELECT id FROM PayrollRuns WHERE company_id = %s AND month = %s AND year = %s", (company_id, int(month), int(year)))
            run_id = cursor.fetchone()['id']

        # Clear previous payslips for this run if re-calculating
        cursor.execute("DELETE FROM Payslips WHERE payroll_run_id = %s", (run_id,))

        for ps in payslips_data:
            cursor.execute("""
                INSERT INTO Payslips (
                    payroll_run_id, company_id, user_name, month, year, working_days,
                    present_days, half_days, absent_days, paid_leave_days, lop_days,
                    base_salary, hra, allowances, gross_pay, lop_deduction, pf_deduction, tax_deduction, net_pay, status
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """, (
                run_id, company_id, ps['user_name'], int(month), int(year), ps.get('working_days', 26),
                ps.get('present_days', 0), ps.get('half_days', 0), ps.get('absent_days', 0),
                ps.get('paid_leave_days', 0), ps.get('lop_days', 0),
                ps.get('base_salary', 0), ps.get('hra', 0), ps.get('allowances', 0),
                ps.get('gross_pay', 0), ps.get('lop_deduction', 0), ps.get('pf_deduction', 0),
                ps.get('tax_deduction', 0), ps.get('net_pay', 0), ps.get('status', 'Generated')
            ))

        conn.commit()
        return True
    except Exception as e:
        conn.rollback()
        logger.error(f"Error saving payroll run to PostgreSQL: {e}")
        return False
    finally:
        conn.close()


def get_payroll_runs(company_id):
    """
    Get all historical payroll runs for a tenant from PostgreSQL.
    """
    conn = get_db_connection()
    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT id, company_id, month, year, total_employees, total_gross, total_deductions, total_net, status, processed_at
                FROM PayrollRuns
                WHERE company_id = %s
                ORDER BY year DESC, month DESC
            """, (company_id,))
            rows = cursor.fetchall()
            return [dict(r) for r in rows]
        except Exception as e:
            logger.error(f"Error fetching payroll runs: {e}")
        finally:
            conn.close()
    return []


def get_payslips_for_run(company_id, run_id):
    """
    Get all payslips associated with a specific payroll run from PostgreSQL.
    """
    conn = get_db_connection()
    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT * FROM Payslips
                WHERE company_id = %s AND payroll_run_id = %s
                ORDER BY user_name ASC
            """, (company_id, run_id))
            rows = cursor.fetchall()
            return [dict(r) for r in rows]
        except Exception as e:
            logger.error(f"Error fetching payslips for run {run_id}: {e}")
        finally:
            conn.close()
    return []


def resolve_scoped_company_id(cursor, current_user, requested_branch_id=''):
    """
    If a Master Admin provides requested_branch_id belonging to their organization,
    returns (child_company_id, True). Otherwise validates authorization cleanly.
    """
    caller_cid = current_user.get('company_id')
    req_bid = (requested_branch_id or '').strip()
    if not req_bid or req_bid.lower() in ('all', 'hq') or req_bid == caller_cid:
        return caller_cid, True
    if current_user.get('parent_company_id'):
        return caller_cid, False
    role = (current_user.get('role') or '').lower()
    acc_type = (current_user.get('account_type') or '').lower()
    if role not in ('master_admin', 'super_admin', 'company_admin') and acc_type != 'multi_branch':
        return caller_cid, False
    cursor.execute(
        'SELECT "Company ID" FROM Companies WHERE "Company ID" = ? AND "Parent Company ID" = ?',
        (req_bid, caller_cid)
    )
    row = cursor.fetchone()
    if not row:
        return caller_cid, False
    return row['Company ID'], True
