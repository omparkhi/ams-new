"""
Idempotent Demo Setup Script for Attendify (Client Visits / Live College Demos).

Creates a clean, isolated College Classroom demo environment without modifying or
deleting any existing client data:
  1. College Super Admin (master_admin)  -> demo_college / Demo@123 (add classrooms, view reports)
  2. Classroom Teacher (branch_admin)    -> demo_teacher / Demo@123 (start/end lectures, scan kiosk)
  3. Demo Student (member)               -> demo_student / Demo@123 (student dashboard & attendance)

Geofencing and Wi-Fi IP checks are disabled by default on the demo college & classroom so
live attendance works from any meeting room, office, or mobile hotspot.

Usage:
  Local Postgres (.env / default localhost):
      python seed_demo.py

  Live Render PostgreSQL:
      python seed_demo.py --db-url "postgresql://user:pass@host/db"
"""

import argparse
import os
import sys
from datetime import timedelta
from urllib.parse import urlparse

from dotenv import load_dotenv
from werkzeug.security import generate_password_hash


DEMO_COLLEGE_ID = "DEMO_COLLEGE_01"
DEMO_CLASS_ID = "DEMO_COLLEGE_01_CSE_Demo_Class"
DEMO_PASSWORD_DEFAULT = "Demo@123"


def _mask_db_url(url: str) -> str:
    try:
        parsed = urlparse(url)
        host = parsed.hostname or "localhost"
        port = f":{parsed.port}" if parsed.port else ""
        dbname = parsed.path or ""
        return f"{parsed.scheme}://{host}{port}{dbname}"
    except Exception:
        return "PostgreSQL"


def _clean_demo_tenant(cursor):
    """Removes only the isolated DEMO_COLLEGE_01 tenant hierarchy."""
    demo_ids = (DEMO_COLLEGE_ID, DEMO_CLASS_ID)
    demo_emails = (
        "demo.college@attendify.local",
        "demo.teacher@attendify.local",
        "demo.student@attendify.local",
        "om.demo@attendify.local",
        "aarav.demo@attendify.local",
        "diya.demo@attendify.local",
        "rohan.demo@attendify.local",
        "sneha.demo@attendify.local",
    )

    # Also clean any extra classrooms created during previous demos under DEMO_COLLEGE_01
    cursor.execute(
        'SELECT "Company ID" FROM Companies WHERE "Company ID" = ? OR "Parent Company ID" = ?',
        (DEMO_COLLEGE_ID, DEMO_COLLEGE_ID),
    )
    all_demo_cids = [row["Company ID"] for row in cursor.fetchall()] or list(demo_ids)
    placeholders = ", ".join(["?"] * len(all_demo_cids))

    cursor.execute(f"DELETE FROM LectureAttendance WHERE company_id IN ({placeholders})", tuple(all_demo_cids))
    cursor.execute(f"DELETE FROM LectureSessions WHERE company_id IN ({placeholders})", tuple(all_demo_cids))
    cursor.execute(f"DELETE FROM Subjects WHERE company_id IN ({placeholders})", tuple(all_demo_cids))
    cursor.execute(f"DELETE FROM FaceEmbeddings WHERE company_id IN ({placeholders})", tuple(all_demo_cids))
    cursor.execute(f"DELETE FROM AttendanceRecords WHERE company_id IN ({placeholders})", tuple(all_demo_cids))
    cursor.execute(f'DELETE FROM Leaves WHERE "Company ID" IN ({placeholders})', tuple(all_demo_cids))
    cursor.execute(f'DELETE FROM Payslips WHERE company_id IN ({placeholders})', tuple(all_demo_cids))
    cursor.execute(f'DELETE FROM PayrollRuns WHERE company_id IN ({placeholders})', tuple(all_demo_cids))
    cursor.execute(f'DELETE FROM SalaryStructures WHERE company_id IN ({placeholders})', tuple(all_demo_cids))
    cursor.execute(f'DELETE FROM Users WHERE "Company ID" IN ({placeholders})', tuple(all_demo_cids))

    email_ph = ", ".join(["?"] * len(demo_emails))
    cursor.execute(f'DELETE FROM Users WHERE LOWER(TRIM("Email")) IN ({email_ph})', demo_emails)
    cursor.execute(
        f'DELETE FROM Companies WHERE "Company ID" IN ({placeholders}) OR LOWER(TRIM("Email")) IN ({email_ph}) OR "Username" IN (?, ?)',
        tuple(all_demo_cids) + demo_emails + ("demo_college", "demo_teacher"),
    )
    cursor.execute(f"DELETE FROM EmailOTPs WHERE LOWER(email) IN ({email_ph})", demo_emails)


def seed_demo(password: str, clean_only: bool = False):
    from app.utils.db_utils import get_db_connection, init_db_schema
    from app.utils.attendance_utils import get_ist_now

    init_db_schema()
    conn = get_db_connection()
    if not conn:
        raise RuntimeError("Could not connect to PostgreSQL database. Check DATABASE_URL / --db-url.")

    try:
        cursor = conn.cursor()
        _clean_demo_tenant(cursor)

        if clean_only:
            conn.commit()
            return None

        pw_hash = generate_password_hash(password)

        # 1. Demo College Master Admin (Super Admin view for the college)
        cursor.execute(
            """
            INSERT INTO Companies (
                "Company ID", "Company Name", "Username", "Password",
                "Address", "Contact", "Email",
                "Check In Time", "Check Out Time", "Required Hours",
                "Slug", "Kiosk PIN",
                "Latitude", "Longitude", "Geofence Radius", "Geofence Enabled",
                "Office IP", "IP Verification Enabled",
                "Account Type", "Organization Type", "Role",
                "Parent Company ID", "Branch Name",
                "Is First Login", "Email Verified",
                "Privacy Consent Accepted", "Privacy Consent At", "Privacy Policy Version",
                "Attendance Mode"
            ) VALUES (
                ?, ?, ?, ?,
                ?, ?, ?,
                '09:00:00', '17:00:00', '7.0',
                ?, '123456',
                NULL, NULL, 100, 0,
                '', 0,
                'multi_branch', 'college', 'master_admin',
                NULL, '',
                0, 1,
                1, CURRENT_TIMESTAMP, 'v1.0',
                'classroom'
            )
            """,
            (
                DEMO_COLLEGE_ID,
                "Demo Engineering College",
                "demo_college",
                pw_hash,
                "Client Demo Campus",
                "9999999999",
                "demo.college@attendify.local",
                "demo-engineering-college",
            ),
        )

        # 2. Demo Classroom Teacher Account (branch_admin under Demo College)
        cursor.execute(
            """
            INSERT INTO Companies (
                "Company ID", "Company Name", "Username", "Password",
                "Address", "Contact", "Email",
                "Check In Time", "Check Out Time", "Required Hours",
                "Slug", "Kiosk PIN",
                "Latitude", "Longitude", "Geofence Radius", "Geofence Enabled",
                "Office IP", "IP Verification Enabled",
                "Account Type", "Organization Type", "Role",
                "Parent Company ID", "Branch Name",
                "Is First Login", "Email Verified",
                "Privacy Consent Accepted", "Privacy Consent At", "Privacy Policy Version",
                "Attendance Mode"
            ) VALUES (
                ?, ?, ?, ?,
                ?, ?, ?,
                '09:00:00', '17:00:00', '7.0',
                ?, '123456',
                NULL, NULL, 100, 0,
                '', 0,
                'single', 'college', 'branch_admin',
                ?, ?,
                0, 1,
                1, CURRENT_TIMESTAMP, 'v1.0',
                'classroom'
            )
            """,
            (
                DEMO_CLASS_ID,
                "Demo Engineering College",
                "demo_teacher",
                pw_hash,
                "CSE Demo Classroom",
                "9999999998",
                "demo.teacher@attendify.local",
                "demo-cse-class",
                DEMO_COLLEGE_ID,
                "CSE Demo Class",
            ),
        )

        # 3. Seed Subjects for the Classroom
        subjects_seed = [
            ("DBMS", "CS401", "Prof. Sharma"),
            ("Operating Systems", "CS402", "Prof. Verma"),
            ("Computer Networks", "CS403", "Prof. Nair"),
        ]
        subject_ids = {}
        for name, code, faculty in subjects_seed:
            cursor.execute(
                """
                INSERT INTO Subjects (company_id, name, code, faculty_name)
                VALUES (?, ?, ?, ?)
                RETURNING id
                """,
                (DEMO_CLASS_ID, name, code, faculty),
            )
            subject_ids[name] = cursor.fetchone()["id"]

        # 4. Seed Demo Student login + Om Parkhi + realistic sample classmates
        students_seed = [
            ("demo_student", "demo.student@attendify.local"),
            ("Om Parkhi", "om.demo@attendify.local"),
            ("Aarav Patel", "aarav.demo@attendify.local"),
            ("Diya Sharma", "diya.demo@attendify.local"),
            ("Rohan Verma", "rohan.demo@attendify.local"),
            ("Sneha Joshi", "sneha.demo@attendify.local"),
        ]
        for uname, uemail in students_seed:
            cursor.execute(
                """
                INSERT INTO Users (
                    "Company ID", "User Name", "Email", "Password", "Role",
                    "Email Verified", "Privacy Consent Accepted", "Privacy Consent At", "Privacy Policy Version"
                ) VALUES (?, ?, ?, ?, 'member', 1, 1, CURRENT_TIMESTAMP, 'v1.0')
                """,
                (DEMO_CLASS_ID, uname, uemail, pw_hash),
            )

        # 5. Seed sample past lecture sessions + attendance so dashboard graphs/KPIs & Excel are pre-populated
        now_ist = get_ist_now()
        d_prev = (now_ist - timedelta(days=2)).strftime("%d/%m/%Y")
        d_yest = (now_ist - timedelta(days=1)).strftime("%d/%m/%Y")
        d_today = now_ist.strftime("%d/%m/%Y")

        sessions_seed = [
            ("DBMS", d_prev, "09:30:00", "10:30:00", ["demo_student", "Om Parkhi", "Aarav Patel", "Diya Sharma", "Rohan Verma", "Sneha Joshi"]),
            ("Operating Systems", d_prev, "11:00:00", "12:00:00", ["demo_student", "Om Parkhi", "Aarav Patel", "Diya Sharma", "Sneha Joshi"]),
            ("DBMS", d_yest, "09:30:00", "10:30:00", ["demo_student", "Om Parkhi", "Aarav Patel", "Diya Sharma", "Sneha Joshi"]),
            ("Computer Networks", d_yest, "11:00:00", "12:00:00", ["demo_student", "Om Parkhi", "Aarav Patel", "Diya Sharma"]),
            ("Operating Systems", d_today, "09:15:00", "10:15:00", ["demo_student", "Om Parkhi", "Aarav Patel", "Diya Sharma", "Sneha Joshi"]),
        ]

        for subj_name, sdate, sstart, send, attendees in sessions_seed:
            sid = subject_ids[subj_name]
            cursor.execute(
                """
                INSERT INTO LectureSessions (company_id, subject_id, subject_name, date, started_at, ended_at, is_active)
                VALUES (?, ?, ?, ?, ?, ?, 0)
                RETURNING id
                """,
                (DEMO_CLASS_ID, sid, subj_name, sdate, sstart, send),
            )
            sess_id = cursor.fetchone()["id"]
            for stu in attendees:
                cursor.execute(
                    """
                    INSERT INTO LectureAttendance (
                        session_id, company_id, subject_id, subject_name,
                        user_name, date, marked_at, status, location_status
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Present', 'Demo Verified')
                    """,
                    (sess_id, DEMO_CLASS_ID, sid, subj_name, stu, sdate, sstart),
                )

        conn.commit()
        return {
            "college_id": DEMO_COLLEGE_ID,
            "class_id": DEMO_CLASS_ID,
            "password": password,
            "college_username": "demo_college",
            "teacher_username": "demo_teacher",
            "student_username": "demo_student",
            "student_email": "demo.student@attendify.local",
            "subjects": [s[0] for s in subjects_seed],
            "students_count": len(students_seed),
            "sessions_count": len(sessions_seed),
        }
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser(description="Seed or reset isolated Attendify client demo credentials.")
    parser.add_argument(
        "--db-url",
        default="",
        help="Target PostgreSQL connection URL (overrides .env DATABASE_URL, e.g. Render EXTERNAL_DB_URL).",
    )
    parser.add_argument(
        "--password",
        default=DEMO_PASSWORD_DEFAULT,
        help=f"Password to assign to all 3 demo accounts (default: {DEMO_PASSWORD_DEFAULT}).",
    )
    parser.add_argument(
        "--clean-only",
        action="store_true",
        help="Remove the DEMO_COLLEGE_01 demo data without re-seeding.",
    )
    args = parser.parse_args()

    load_dotenv(override=False)
    target_db_url = (args.db_url or os.environ.get("EXTERNAL_DB_URL") or os.environ.get("DATABASE_URL") or "").strip()
    if target_db_url:
        os.environ["DATABASE_URL"] = target_db_url

    effective_url = os.environ.get("DATABASE_URL") or "postgresql://postgres:root@localhost:5432/attendify_db"
    print(f"Connecting to: {_mask_db_url(effective_url)}")

    summary = seed_demo(password=args.password, clean_only=args.clean_only)
    if args.clean_only:
        print("Demo tenant DEMO_COLLEGE_01 cleaned successfully.")
        return

    print("\n" + "=" * 62)
    print("  ATTENDIFY CLIENT DEMO READY (Geofencing & IP Check: OFF)")
    print("=" * 62)
    print(f"  1) College Super Admin (Add Classrooms / Master Overview)")
    print(f"     Username : {summary['college_username']}")
    print(f"     Password : {summary['password']}")
    print()
    print(f"  2) Classroom Teacher (CSE Demo Class - Start Lectures / Kiosk)")
    print(f"     Username : {summary['teacher_username']}")
    print(f"     Password : {summary['password']}")
    print()
    print(f"  3) Demo Student (Student Portal & Subject Attendance)")
    print(f"     Username : {summary['student_username']}  (or {summary['student_email']})")
    print(f"     Password : {summary['password']}")
    print("-" * 62)
    print(f"  Seeded: {', '.join(summary['subjects'])} | {summary['students_count']} students | {summary['sessions_count']} lectures")
    print("  Tip: Enroll any face (e.g. Om Parkhi) in Teacher -> Students & Faculty; demo_student can test-scan any enrolled demo face.")
    print("=" * 62)


if __name__ == "__main__":
    main()
