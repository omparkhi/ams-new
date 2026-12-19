import os
import io
import base64
import logging
import sqlite3
import datetime
import numpy as np
from PIL import Image
from flask import request, jsonify

try:
    import face_recognition
except ImportError:
    face_recognition = None

from app.utils.db_utils import get_db_connection, resolve_scoped_company_id
from app.utils.crypto_utils import decrypt_vectors_payload
from app.utils.face_utils import (
    load_encodings,
    save_encodings,
    extract_face_embedding,
    check_duplicate_face,
    invalidate_encodings_cache
)
from .auth import token_required
from . import api_bp

logger = logging.getLogger(__name__)


@api_bp.route('/students', methods=['GET'])
@token_required
def list_students(current_user):
    """
    List all students enrolled in the current company tenant.
    Supports multi-branch roll-up or branch filtering for Master Admins.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    company_id = current_user.get('company_id')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute('SELECT "Role", "Account Type", "Company Name" FROM Companies WHERE "Company ID" = ?', (company_id,))
        caller_comp = cursor.fetchone()
        is_master = caller_comp and (caller_comp['Role'] == 'master_admin' or caller_comp['Account Type'] == 'multi_branch')

        branch_id = (request.args.get('branch_id') or '').strip()
        dept_id_arg = (request.args.get('department_id') or '').strip()
        if branch_id.lower().startswith('dept:') and not dept_id_arg:
            dept_id_arg = branch_id.split(':', 1)[1].strip()
            branch_id = ''

        target_ids = [company_id]
        branch_map = {company_id: caller_comp['Company Name'] if caller_comp else 'Headquarters'}

        if is_master:
            cursor.execute('SELECT "Company ID", "Branch Name", "Company Name", "Department ID" FROM Companies WHERE "Parent Company ID" = ?', (company_id,))
            child_branches = cursor.fetchall()
            for b in child_branches:
                b_cid = b['Company ID']
                b_name = b['Branch Name'] or b['Company Name'] or f"Branch #{b_cid}"
                branch_map[b_cid] = b_name

            if branch_id and branch_id != 'all':
                if branch_id in branch_map:
                    target_ids = [branch_id]
            elif dept_id_arg and dept_id_arg.lower() != 'all':
                try:
                    did_int = int(dept_id_arg)
                    target_ids = [b['Company ID'] for b in child_branches if b.get('Department ID') == did_int] or ['__NO_MATCH__']
                except ValueError:
                    target_ids = [company_id] + [b['Company ID'] for b in child_branches]
            else:
                target_ids = [company_id] + [b['Company ID'] for b in child_branches]

        placeholders = ', '.join(['?'] * len(target_ids))
        cursor.execute(f'SELECT "User Name", "Company ID" FROM Users WHERE "Company ID" IN ({placeholders}) ORDER BY "User Name" ASC', tuple(target_ids))
        users_rows = cursor.fetchall()

        from app.utils.attendance_utils import TEMP_CHECKIN_IMAGES_DIR
        import urllib.parse
        students = []

        # Map any pending student deletion requests inside scoped targets
        pending_map = {}
        try:
            cursor.execute(
                f"SELECT id, company_id, target_id, reason, requested_by, created_at FROM DeletionRequests WHERE company_id IN ({placeholders}) AND target_type = 'student' AND status = 'pending'",
                tuple(target_ids)
            )
            for dr in cursor.fetchall():
                pending_map[(dr['company_id'], dr['target_id'])] = {
                    'id': dr['id'],
                    'reason': dr.get('reason') or '',
                    'requested_by': dr.get('requested_by') or '',
                    'created_at': dr['created_at'].isoformat() if dr.get('created_at') else '',
                }
        except Exception as pe:
            logger.debug(f"Could not query DeletionRequests map: {pe}")

        # Single batched query across all scoped branches avoids N+1 biometric reads
        cursor.execute(
            f'SELECT company_id, user_name, encodings_data FROM FaceEmbeddings WHERE company_id IN ({placeholders})',
            tuple(target_ids)
        )
        bio_rows = cursor.fetchall()
        bio_counts = {}
        for br in bio_rows:
            raw_blob = br.get('encodings_data')
            vecs = decrypt_vectors_payload(bytes(raw_blob)) if raw_blob is not None else []
            bio_counts[(br['company_id'], br['user_name'])] = len(vecs) if vecs else 0

        for u in users_rows:
            name = u['User Name']
            u_cid = u['Company ID']
            vec_count = bio_counts.get((u_cid, name), 0)
            profile_name = f"{u_cid}_{name}_profile.jpg"
            has_profile = os.path.exists(os.path.join(TEMP_CHECKIN_IMAGES_DIR, profile_name))
            pend = pending_map.get((u_cid, name))
            students.append({
                'name': name,
                'company_id': u_cid,
                'branch_name': branch_map.get(u_cid, 'Headquarters'),
                'has_biometrics': vec_count > 0,
                'vector_count': vec_count,
                'avatar_url': f"/api/attendance/snapshot/{urllib.parse.quote(profile_name)}" if has_profile else None,
                'pending_deletion': bool(pend),
                'pending_deletion_request': pend,
            })

        return jsonify({'students': students, 'total': len(students)}), 200
    except Exception:
        logger.exception("Error fetching students")
        return jsonify({'error': 'Failed to load students.'}), 500
    finally:
        conn.close()


@api_bp.route('/students/enroll', methods=['POST'])
@token_required
def enroll_student(current_user):
    """
    Biometric Student Enrollment.
    Receives student name and array of 20 webcam frames (Base64 JPEG).
    Extracts 128-d face embeddings and registers student into tenant DB and biometric store.
    """
    try:
        data = request.get_json(silent=True) or {}
        req_bid = data.get('branch_id') or request.args.get('branch_id', '')

        conn_scope = get_db_connection()
        if not conn_scope:
            return jsonify({'error': 'Database connection unavailable.'}), 500
        try:
            sc_cur = conn_scope.cursor()
            company_id, scoped_ok = resolve_scoped_company_id(sc_cur, current_user, req_bid)
            if not scoped_ok:
                return jsonify({'error': 'Unauthorized access to selected classroom.'}), 403
        finally:
            conn_scope.close()
        table_name = company_id.replace(" ", "_")

        name = data.get('name', '').strip()
        images = data.get('images', [])

        if not name:
            return jsonify({'error': 'Student Name is required.'}), 400
        if any(sep in name for sep in ('/', '\\', '..')):
            return jsonify({'error': 'Student Name contains invalid path characters.'}), 400

        if not images or not isinstance(images, list):
            return jsonify({'error': 'An array of captured camera images is required.'}), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'error': 'Database connection unavailable.'}), 500

        # Check for existing student in Users table
        try:
            cursor = conn.cursor()
            cursor.execute('SELECT 1 FROM Users WHERE "Company ID" = ? AND "User Name" = ?', (company_id, name))
            if cursor.fetchone():
                return jsonify({'error': f'Student "{name}" is already registered in your company.'}), 400
        finally:
            conn.close()

        # Load existing encodings for this company
        encodings = load_encodings(company_id)
        if name in encodings:
            # Check if user is already in Users table
            conn_chk = get_db_connection()
            user_already_registered = False
            if conn_chk:
                try:
                    c = conn_chk.cursor()
                    c.execute('SELECT 1 FROM Users WHERE "Company ID" = ? AND "User Name" = ?', (company_id, name))
                    user_already_registered = c.fetchone() is not None
                finally:
                    conn_chk.close()
            if user_already_registered:
                return jsonify({'error': f'Student "{name}" is already registered in your company biometrics.'}), 400
            # If in encodings but NOT in Users table (prior partial enrollment attempt), allow completing enrollment!

        # Extract 128-dimensional normalized biometric face embeddings
        known_face_encodings = []
        for img_data in images:
            try:
                vec = extract_face_embedding(img_data)
                if vec is not None and len(vec) == 128:
                    known_face_encodings.append(vec)
            except Exception as ex:
                logger.debug(f"Frame processing error: {ex}")
                continue

        # Strict Quality Guard: Must have at least 2 clean face vectors
        if len(known_face_encodings) < 2:
            return jsonify({
                'error': f'Face not clearly detected ({len(known_face_encodings)} detected). Please hold your device at eye level so your entire face (eyes, nose, and mouth) is visible inside the square with good lighting.'
            }), 400

        # Strict Biometric Duplicate Face Check (Multi-Frame Consensus):
        # Prevent any student from enrolling under multiple names with the same face.
        if encodings:
            is_dup, dup_name, dup_score = check_duplicate_face(
                known_face_encodings,
                encodings,
                threshold=0.50,
                exclude_name=name
            )
            if is_dup:
                logger.warning(
                    f"Duplicate face detected! Candidate '{name}' matched existing student '{dup_name}' (consensus similarity: {dup_score:.4f} >= 0.50)"
                )
                return jsonify({
                    'error': f'Biometric validation failed: This face is already enrolled under "{dup_name}". A student cannot be registered multiple times under different names.'
                }), 400

        # 1. Insert student into Users table, company table, and default Leaves in PostgreSQL
        conn = get_db_connection()
        if conn:
            try:
                cursor = conn.cursor()
                # Ensure company table exists
                cursor.execute(f'CREATE TABLE IF NOT EXISTS "{table_name}" (Name TEXT)')

                # Insert into Users table
                cursor.execute(
                    'INSERT INTO Users ("Company ID", "User Name") VALUES (?, ?) ON CONFLICT ("Company ID", "User Name") DO NOTHING',
                    (company_id, name)
                )

                # Insert into company-specific table
                cursor.execute(f'INSERT INTO "{table_name}" (Name) VALUES (?)', (name,))

                # Initialize default leave balance for current month
                now = datetime.datetime.now()
                year_month = now.strftime('%Y-%m')
                cursor.execute('''
                    INSERT INTO Leaves ("Company ID", "User Name", "Year-Month", "Leaves Allowed", "Leaves Taken", "Leaves Carried")
                    VALUES (?, ?, ?, '2', '0', '0')
                    ON CONFLICT ("Company ID", "User Name", "Year-Month") DO NOTHING
                ''', (company_id, name, year_month))

                conn.commit()
            except Exception as err:
                logger.error(f"DB insert error during enrollment: {err}")
                conn.rollback()
                return jsonify({'error': f'Database error: {str(err)}'}), 500
            finally:
                conn.close()

        # 2. Save embeddings into tenant's persistent PostgreSQL FaceEmbeddings table
        encodings[name] = known_face_encodings
        try:
            save_encodings(company_id, encodings)
        except Exception:
            logger.exception("Failed to save biometric encodings")
            return jsonify({'error': 'Failed to save biometric encodings.'}), 500

        # 3. Save student reference portrait snapshot image
        try:
            from app.utils.attendance_utils import TEMP_CHECKIN_IMAGES_DIR
            os.makedirs(TEMP_CHECKIN_IMAGES_DIR, exist_ok=True)
            base_dir = os.path.realpath(TEMP_CHECKIN_IMAGES_DIR)
            safe_name = os.path.basename(name)
            profile_filename = f"{company_id}_{safe_name}_profile.jpg"
            profile_path = os.path.realpath(os.path.join(base_dir, profile_filename))
            if not profile_path.startswith(base_dir + os.sep):
                raise ValueError("Unsafe profile image path")

            first_img_data = images[0]
            if ',' in first_img_data:
                first_img_data = first_img_data.split(',')[1]
            first_img_data += '=' * (-len(first_img_data) % 4)
            profile_bytes = base64.b64decode(first_img_data)
            with open(profile_path, "wb") as pf:
                pf.write(profile_bytes)
            logger.info(f"Persisted profile snapshot for {safe_name} to {profile_filename}")
        except Exception as e:
            logger.warning(f"Could not persist student profile avatar image: {e}")

        return jsonify({
            'success': True,
            'message': f'Student "{name}" enrolled successfully with {len(known_face_encodings)} biometric vectors.',
            'student': {
                'name': name,
                'vectors_captured': len(known_face_encodings)
            }
        }), 201

    except Exception:
        logger.exception("Unexpected error in enroll_student")
        return jsonify({'error': 'Unexpected server error during enrollment.'}), 500


def execute_student_purge(company_id, name):
    """Permanently delete a student across all DB tables and local biometric vector store."""
    table_name = company_id.replace(" ", "_")
    conn = get_db_connection()
    if not conn:
        raise RuntimeError('Database error.')
    try:
        cursor = conn.cursor()
        cursor.execute('DELETE FROM Users WHERE "Company ID" = ? AND "User Name" = ?', (company_id, name))
        cursor.execute('SELECT to_regclass(?) AS tbl', (f'"{table_name}"',))
        tbl_row = cursor.fetchone()
        if tbl_row and tbl_row.get('tbl'):
            cursor.execute(f'DELETE FROM "{table_name}" WHERE Name = ?', (name,))
        cursor.execute('DELETE FROM Leaves WHERE "Company ID" = ? AND "User Name" = ?', (company_id, name))
        cursor.execute('DELETE FROM AttendanceRecords WHERE company_id = ? AND user_name = ?', (company_id, name))
        cursor.execute('DELETE FROM LectureAttendance WHERE company_id = ? AND user_name = ?', (company_id, name))
        cursor.execute('DELETE FROM SalaryStructures WHERE company_id = ? AND user_name = ?', (company_id, name))
        cursor.execute('DELETE FROM FaceEmbeddings WHERE company_id = ? AND user_name = ?', (company_id, name))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    try:
        invalidate_encodings_cache(company_id)
        encodings = load_encodings(company_id, use_cache=False)
        if name in encodings:
            del encodings[name]
            save_encodings(company_id, encodings)
            logger.info(f"Purged biometric encodings for student {name} in {company_id}")
    except Exception as e:
        logger.warning(f"Failed to purge encodings for {name}: {e}")


@api_bp.route('/students/<name>', methods=['DELETE'])
@token_required
def delete_student(current_user, name):
    """
    Deletes a student immediately if invoked by Super Admin / standalone org,
    or queues a Super Admin approval request if invoked by a teacher/branch coordinator.
    """
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403
    req_bid = request.args.get('branch_id', '')
    data = request.get_json(silent=True) or {}
    reason = (data.get('reason') or request.args.get('reason') or '').strip()[:250]

    conn_scope = get_db_connection()
    if not conn_scope:
        return jsonify({'error': 'Database error.'}), 500
    try:
        sc_cur = conn_scope.cursor()
        company_id, scoped_ok = resolve_scoped_company_id(sc_cur, current_user, req_bid)
        if not scoped_ok:
            return jsonify({'error': 'Unauthorized access to selected classroom.'}), 403

        is_master = (
            current_user.get('role') == 'master_admin'
            or current_user.get('account_type') == 'multi_branch'
        )
        sc_cur.execute(
            'SELECT "Parent Company ID", "Branch Name", "Company Name" FROM Companies WHERE "Company ID" = ?',
            (company_id,)
        )
        comp_row = sc_cur.fetchone()
        parent_cid = (comp_row.get('Parent Company ID') or '').strip() if comp_row else ''

        # Teacher / branch_admin inside a multi-branch/college hierarchy -> must go through Super Admin approval
        if not is_master and parent_cid:
            sc_cur.execute(
                'SELECT 1 FROM Users WHERE "Company ID" = ? AND "User Name" = ?',
                (company_id, name)
            )
            if not sc_cur.fetchone():
                return jsonify({'error': f'Student "{name}" was not found in this class.'}), 404

            sc_cur.execute(
                "SELECT id, status, reason, created_at FROM DeletionRequests WHERE company_id = ? AND target_type = 'student' AND target_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1",
                (company_id, name)
            )
            existing = sc_cur.fetchone()
            if existing:
                return jsonify({
                    'success': True,
                    'pending_approval': True,
                    'status': 'pending_approval',
                    'message': f'Deletion request for "{name}" is already awaiting Super Admin approval.',
                    'request': {
                        'id': existing['id'],
                        'target_id': name,
                        'status': existing['status'],
                        'reason': existing.get('reason') or '',
                    }
                }), 202

            actor = (current_user.get('username') or 'Teacher').strip()
            sc_cur.execute(
                """
                INSERT INTO DeletionRequests (
                    company_id, parent_company_id, target_type, target_id,
                    target_label, reason, requested_by, status
                ) VALUES (?, ?, 'student', ?, ?, ?, ?, 'pending')
                RETURNING id, status, created_at
                """,
                (company_id, parent_cid, name, name, reason, actor)
            )
            inserted = sc_cur.fetchone()
            conn_scope.commit()
            return jsonify({
                'success': True,
                'pending_approval': True,
                'status': 'pending_approval',
                'message': f'Deletion request for "{name}" sent to Super Admin for approval.',
                'request': {
                    'id': inserted['id'],
                    'company_id': company_id,
                    'target_type': 'student',
                    'target_id': name,
                    'target_label': name,
                    'reason': reason,
                    'requested_by': actor,
                    'status': inserted['status'],
                }
            }), 202
    finally:
        conn_scope.close()

    # Immediate purge by Super Admin or standalone org
    try:
        execute_student_purge(company_id, name)
        conn_cleanup = get_db_connection()
        if conn_cleanup:
            try:
                cc = conn_cleanup.cursor()
                cc.execute(
                    "UPDATE DeletionRequests SET status = 'approved', reviewed_by = ?, review_note = 'Removed directly by Super Admin', reviewed_at = CURRENT_TIMESTAMP WHERE company_id = ? AND target_type = 'student' AND target_id = ? AND status = 'pending'",
                    ((current_user.get('username') or 'Super Admin').strip(), company_id, name)
                )
                conn_cleanup.commit()
            finally:
                conn_cleanup.close()
    except Exception as e:
        return jsonify({'error': f'Failed to delete student from database: {str(e)}'}), 500

    return jsonify({'success': True, 'pending_approval': False, 'message': f'Student "{name}" removed successfully.'}), 200


@api_bp.route('/approvals/deletions', methods=['GET'])
@token_required
def list_deletion_requests(current_user):
    """List pending and historical student deletion requests for Super Admin or branch coordinator."""
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized: Administrator privileges required.'}), 403

    company_id = current_user.get('company_id')
    status_filter = (request.args.get('status') or '').strip().lower()
    branch_filter = (request.args.get('branch_id') or '').strip()

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        cursor.execute(
            'SELECT "Role", "Account Type", "Company Name" FROM Companies WHERE "Company ID" = ?',
            (company_id,)
        )
        caller_comp = cursor.fetchone()
        is_master = (
            current_user.get('role') == 'master_admin'
            or current_user.get('account_type') == 'multi_branch'
            or (caller_comp and (caller_comp.get('Role') == 'master_admin' or caller_comp.get('Account Type') == 'multi_branch'))
        )

        params = []
        if is_master:
            where = ['d.parent_company_id = ?']
            params.append(company_id)
            if branch_filter and branch_filter.lower() != 'all':
                if branch_filter.lower().startswith('dept:'):
                    try:
                        did = int(branch_filter.split(':', 1)[1].strip())
                        where.append('c."Department ID" = ?')
                        params.append(did)
                    except ValueError:
                        pass
                else:
                    where.append('d.company_id = ?')
                    params.append(branch_filter)
        else:
            where = ['d.company_id = ?']
            params.append(company_id)

        if status_filter in ('pending', 'approved', 'rejected'):
            where.append('d.status = ?')
            params.append(status_filter)

        where_sql = ' AND '.join(where)
        cursor.execute(f"""
            SELECT d.id, d.company_id, d.parent_company_id, d.target_type, d.target_id, d.target_label,
                   d.reason, d.requested_by, d.status, d.reviewed_by, d.review_note, d.reviewed_at, d.created_at,
                   c."Branch Name" AS branch_name, c."Academic Year" AS academic_year,
                   c."Section" AS section, dep.name AS department_name, dep.code AS department_code
            FROM DeletionRequests d
            LEFT JOIN Companies c ON c."Company ID" = d.company_id
            LEFT JOIN Departments dep ON dep.id = c."Department ID"
            WHERE {where_sql}
            ORDER BY CASE WHEN d.status = 'pending' THEN 0 ELSE 1 END, d.id DESC
            LIMIT 250
        """, tuple(params))
        rows = cursor.fetchall()

        # Also fetch live pending count across scope
        if is_master:
            if branch_filter and branch_filter.lower() != 'all' and not branch_filter.lower().startswith('dept:'):
                cursor.execute(
                    "SELECT COUNT(*) AS cnt FROM DeletionRequests WHERE parent_company_id = ? AND company_id = ? AND status = 'pending'",
                    (company_id, branch_filter)
                )
            else:
                cursor.execute(
                    "SELECT COUNT(*) AS cnt FROM DeletionRequests WHERE parent_company_id = ? AND status = 'pending'",
                    (company_id,)
                )
        else:
            cursor.execute(
                "SELECT COUNT(*) AS cnt FROM DeletionRequests WHERE company_id = ? AND status = 'pending'",
                (company_id,)
            )
        cnt_row = cursor.fetchone()
        pending_count = int(cnt_row['cnt'] or 0) if cnt_row else 0

        items = []
        for r in rows:
            dept_label = r.get('department_code') or r.get('department_name') or ''
            cls_label = r.get('academic_year') or r.get('branch_name') or r['company_id']
            if r.get('section'):
                cls_label = f"{cls_label} ({r['section']})"
            display_class = f"{dept_label} • {cls_label}" if dept_label else cls_label
            items.append({
                'id': r['id'],
                'company_id': r['company_id'],
                'class_label': display_class,
                'branch_name': r.get('branch_name') or r['company_id'],
                'department_code': r.get('department_code') or '',
                'target_type': r['target_type'],
                'target_id': r['target_id'],
                'target_label': r['target_label'],
                'reason': r.get('reason') or '',
                'requested_by': r['requested_by'],
                'status': r['status'],
                'reviewed_by': r.get('reviewed_by') or '',
                'review_note': r.get('review_note') or '',
                'reviewed_at': r['reviewed_at'].isoformat() if r.get('reviewed_at') else '',
                'created_at': r['created_at'].isoformat() if r.get('created_at') else '',
            })

        return jsonify({'requests': items, 'pending_count': pending_count}), 200
    except Exception as e:
        logger.error(f"Error listing deletion requests: {e}")
        return jsonify({'error': str(e)}), 500
    finally:
        conn.close()


@api_bp.route('/approvals/deletions/<int:req_id>/approve', methods=['POST'])
@token_required
def approve_deletion_request(current_user, req_id):
    """Super Admin approves a pending deletion request and permanently purges the student."""
    if current_user.get('role') != 'master_admin' and current_user.get('account_type') != 'multi_branch':
        return jsonify({'error': 'Unauthorized: Only Super Admin can approve deletion requests.'}), 403

    company_id = current_user.get('company_id')
    data = request.get_json(silent=True) or {}
    note = (data.get('note') or '').strip()[:250]

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        cursor.execute(
            'SELECT * FROM DeletionRequests WHERE id = ? AND parent_company_id = ?',
            (req_id, company_id)
        )
        req_row = cursor.fetchone()
        if not req_row:
            return jsonify({'error': 'Deletion request not found.'}), 404
        if req_row['status'] != 'pending':
            return jsonify({'error': f'This request was already {req_row["status"]}.'}), 400

        target_cid = req_row['company_id']
        target_id = req_row['target_id']
        target_type = req_row['target_type']
    finally:
        conn.close()

    if target_type == 'student':
        try:
            execute_student_purge(target_cid, target_id)
        except Exception as e:
            return jsonify({'error': f'Failed to purge student data: {str(e)}'}), 500

    conn2 = get_db_connection()
    if not conn2:
        return jsonify({'error': 'Database error.'}), 500
    try:
        c2 = conn2.cursor()
        reviewer = (current_user.get('username') or 'Super Admin').strip()
        c2.execute(
            "UPDATE DeletionRequests SET status = 'approved', reviewed_by = ?, review_note = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?",
            (reviewer, note, req_id)
        )
        conn2.commit()
        return jsonify({
            'success': True,
            'message': f'Approved & permanently deleted "{req_row["target_label"]}".'
        }), 200
    except Exception as e:
        conn2.rollback()
        return jsonify({'error': str(e)}), 500
    finally:
        conn2.close()


@api_bp.route('/approvals/deletions/<int:req_id>/reject', methods=['POST'])
@token_required
def reject_deletion_request(current_user, req_id):
    """Super Admin rejects a pending deletion request and keeps the student enrolled."""
    if current_user.get('role') != 'master_admin' and current_user.get('account_type') != 'multi_branch':
        return jsonify({'error': 'Unauthorized: Only Super Admin can reject deletion requests.'}), 403

    company_id = current_user.get('company_id')
    data = request.get_json(silent=True) or {}
    note = (data.get('note') or '').strip()[:250]

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        cursor.execute(
            'SELECT * FROM DeletionRequests WHERE id = ? AND parent_company_id = ?',
            (req_id, company_id)
        )
        req_row = cursor.fetchone()
        if not req_row:
            return jsonify({'error': 'Deletion request not found.'}), 404
        if req_row['status'] != 'pending':
            return jsonify({'error': f'This request was already {req_row["status"]}.'}), 400

        reviewer = (current_user.get('username') or 'Super Admin').strip()
        cursor.execute(
            "UPDATE DeletionRequests SET status = 'rejected', reviewed_by = ?, review_note = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?",
            (reviewer, note, req_id)
        )
        conn.commit()
        return jsonify({
            'success': True,
            'message': f'Rejected deletion request for "{req_row["target_label"]}". Student remains enrolled.'
        }), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': str(e)}), 500
    finally:
        conn.close()


@api_bp.route('/approvals/deletions/<int:req_id>', methods=['DELETE'])
@token_required
def cancel_deletion_request(current_user, req_id):
    """Allow teacher or Super Admin to cancel a pending deletion request."""
    if current_user.get('role') in ('kiosk', 'member'):
        return jsonify({'error': 'Unauthorized.'}), 403

    company_id = current_user.get('company_id')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database error.'}), 500
    try:
        cursor = conn.cursor()
        cursor.execute(
            "DELETE FROM DeletionRequests WHERE id = ? AND status = 'pending' AND (company_id = ? OR parent_company_id = ?)",
            (req_id, company_id, company_id)
        )
        deleted = cursor.rowcount
        conn.commit()
        if deleted == 0:
            return jsonify({'error': 'Pending deletion request not found.'}), 404
        return jsonify({'success': True, 'message': 'Deletion request cancelled.'}), 200
    except Exception as e:
        conn.rollback()
        return jsonify({'error': str(e)}), 500
    finally:
        conn.close()
