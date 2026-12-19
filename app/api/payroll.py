import logging
from datetime import datetime
from functools import wraps
from flask import request, jsonify
from app.utils.db_utils import get_db_connection
from app.utils.attendance_utils import reconcile_missed_checkouts, classify_day_grade
from .auth import token_required
from . import api_bp

logger = logging.getLogger(__name__)


def admin_only(f):
    @wraps(f)
    def decorated(current_user, *args, **kwargs):
        if current_user.get('role') in ('kiosk', 'member'):
            return jsonify({'error': 'Access Denied: Confidential payroll data is restricted to company administrators.'}), 403
        company_id = current_user.get('company_id')
        if current_user.get('organization_type') == 'college':
            return jsonify({'error': 'Payroll module is disabled for College / Campus accounts.'}), 403
        if company_id:
            chk_conn = get_db_connection()
            if chk_conn:
                try:
                    chk_cur = chk_conn.cursor()
                    chk_cur.execute('SELECT "Organization Type" FROM Companies WHERE "Company ID" = ?', (company_id,))
                    row = chk_cur.fetchone()
                    if row and str(row.get('Organization Type') or '').strip().lower() == 'college':
                        return jsonify({'error': 'Payroll module is disabled for College / Campus accounts.'}), 403
                finally:
                    chk_conn.close()
        return f(current_user, *args, **kwargs)
    return decorated


@api_bp.route('/payroll/members', methods=['GET'])
@token_required
@admin_only
def get_payroll_members(current_user):
    """
    Returns only members who have been explicitly configured on payroll for the tenant company.
    """
    company_id = current_user.get('company_id')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT u."User Name" as name, s.base_salary,
                   COALESCE(s.designation, 'Staff Member') as designation,
                   COALESCE(s.hra, 0.0) as hra, COALESCE(s.allowances, 0.0) as allowances
            FROM SalaryStructures s
            JOIN Users u ON u."Company ID" = s.company_id AND u."User Name" = s.user_name
            WHERE s.company_id = ?
            ORDER BY u."User Name" ASC
        """, (company_id,))

        members = []
        for row in cursor.fetchall():
            members.append({
                'name': row['name'],
                'base_salary': float(row['base_salary']),
                'designation': row['designation'] or 'Staff Member',
                'hra': float(row['hra']),
                'allowances': float(row['allowances'])
            })

        return jsonify({'members': members, 'total': len(members)}), 200
    except Exception as e:
        logger.error(f"Error fetching payroll members for {company_id}: {e}")
        return jsonify({'error': str(e)}), 500
    finally:
        conn.close()


@api_bp.route('/payroll/available-users', methods=['GET'])
@token_required
@admin_only
def get_available_users_for_payroll(current_user):
    """
    Returns registered members who are NOT yet added to SalaryStructures (available to put on payroll).
    """
    company_id = current_user.get('company_id')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT u."User Name" as name
            FROM Users u
            LEFT JOIN SalaryStructures s ON s.company_id = u."Company ID" AND s.user_name = u."User Name"
            WHERE u."Company ID" = ? AND s.user_name IS NULL
            ORDER BY u."User Name" ASC
        """, (company_id,))

        users = [row['name'] for row in cursor.fetchall()]
        return jsonify({'available_users': users, 'total': len(users)}), 200
    except Exception as e:
        logger.error(f"Error fetching available payroll users for {company_id}: {e}")
        return jsonify({'error': str(e)}), 500
    finally:
        conn.close()


@api_bp.route('/payroll/salary', methods=['POST'])
@token_required
@admin_only
def update_member_salary(current_user):
    """
    Sets or updates the base monthly salary and designation for a member.
    """
    company_id = current_user.get('company_id')
    data = request.get_json(silent=True) or {}
    user_name = data.get('user_name', '').strip()
    base_salary = data.get('base_salary')
    designation = data.get('designation', '').strip() or 'Staff Member'

    if not user_name:
        return jsonify({'error': 'User name is required.'}), 400

    try:
        base_salary = float(base_salary)
        if base_salary < 0:
            return jsonify({'error': 'Base salary cannot be negative.'}), 400
    except (TypeError, ValueError):
        return jsonify({'error': 'Invalid base salary amount.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO SalaryStructures (company_id, user_name, base_salary, designation)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(company_id, user_name) DO UPDATE 
            SET base_salary = excluded.base_salary,
                designation = excluded.designation
        """, (company_id, user_name, base_salary, designation))
        conn.commit()

        return jsonify({
            'success': True,
            'message': f'Salary for {user_name} updated to {base_salary:.2f}',
            'user_name': user_name,
            'base_salary': base_salary,
            'designation': designation
        }), 200
    except Exception as e:
        logger.error(f"Error updating salary for {user_name} ({company_id}): {e}")
        return jsonify({'error': str(e)}), 500
    finally:
        conn.close()


@api_bp.route('/payroll/salary/<path:user_name>', methods=['DELETE'])
@token_required
@admin_only
def delete_member_salary(current_user, user_name):
    """
    Removes an employee from active payroll (SalaryStructures table).
    """
    company_id = current_user.get('company_id')
    user_name = (user_name or '').strip()
    if not user_name:
        return jsonify({'error': 'User name is required.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute("""
            DELETE FROM SalaryStructures
            WHERE company_id = ? AND user_name = ?
        """, (company_id, user_name))
        conn.commit()

        return jsonify({
            'success': True,
            'message': f'{user_name} has been removed from payroll.',
            'user_name': user_name
        }), 200
    except Exception as e:
        logger.error(f"Error removing {user_name} from payroll ({company_id}): {e}")
        return jsonify({'error': str(e)}), 500
    finally:
        conn.close()


def _compute_monthly_payroll_items(cursor, company_id, month, year, working_days, is_locked=False):
    """
    Computes authoritative monthly payroll items from SalaryStructures and AttendanceRecords.
    """
    cursor.execute("""
        SELECT u."User Name" as name, s.base_salary,
               COALESCE(s.designation, 'Staff Member') as designation
        FROM SalaryStructures s
        JOIN Users u ON u."Company ID" = s.company_id AND u."User Name" = s.user_name
        WHERE s.company_id = ?
        ORDER BY u."User Name" ASC
    """, (company_id,))
    users = cursor.fetchall()
    if not users:
        return [], 0.0, 0.0

    reconcile_missed_checkouts(company_id)

    slash_pattern = f"%/{month:02d}/{year}"
    dash_pattern = f"{year}-{month:02d}-%"
    cursor.execute("""
        SELECT user_name, date, in_time, status, day_status, hours
        FROM AttendanceRecords
        WHERE company_id = ? AND (date LIKE ? OR date LIKE ?)
    """, (company_id, slash_pattern, dash_pattern))
    records = cursor.fetchall()

    att_by_user = {}
    for r in records:
        att_by_user.setdefault(r['user_name'], []).append(r)

    items = []
    total_payout = 0.0
    total_present_days = 0.0

    for u in users:
        name = u['name']
        base_salary = float(u['base_salary'])
        user_records = att_by_user.get(name, [])

        present_count = 0.0
        half_day_count = 0
        for rec in user_records:
            grade = classify_day_grade(rec['status'], rec['day_status'], rec.get('in_time', '1'))
            if grade == 'P':
                present_count += 1.0
            elif grade == 'H':
                half_day_count += 1

        payable_days = present_count + (half_day_count * 0.5)
        effective_payable = min(working_days, payable_days)
        absent_days = max(0.0, working_days - payable_days)

        per_day_rate = base_salary / working_days if working_days > 0 else 0.0
        lop_deduction = round(absent_days * per_day_rate, 2)
        net_pay = round(effective_payable * per_day_rate, 2)

        total_payout += net_pay
        total_present_days += payable_days

        items.append({
            'user_name': name,
            'designation': u.get('designation', 'Staff Member'),
            'base_salary': base_salary,
            'working_days': working_days,
            'present_days': present_count,
            'half_days': half_day_count,
            'absent_days': absent_days,
            'payable_days': payable_days,
            'lop_deduction': lop_deduction,
            'bonus': 0.0,
            'net_pay': net_pay,
            'status': 'Approved' if is_locked else 'Calculated'
        })

    avg_attendance = round((total_present_days / (len(users) * working_days) * 100), 1) if (users and working_days > 0) else 0.0
    return items, total_payout, avg_attendance


@api_bp.route('/payroll/calculate', methods=['GET'])
@token_required
@admin_only
def calculate_monthly_payroll(current_user):
    """
    Auto-calculates monthly payroll from biometric AttendanceRecords strictly for employees on payroll.
    """
    company_id = current_user.get('company_id')
    now = datetime.now()

    try:
        month = int(request.args.get('month', now.month))
        year = int(request.args.get('year', now.year))
        working_days = float(request.args.get('working_days', 26))
        if working_days <= 0:
            working_days = 26.0
    except ValueError:
        return jsonify({'error': 'Invalid month, year, or working_days parameter.'}), 400

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()

        # Check if this month is already approved/locked
        cursor.execute("""
            SELECT id, status, total_net, total_employees, processed_at
            FROM PayrollRuns
            WHERE company_id = ? AND month = ? AND year = ?
        """, (company_id, month, year))
        saved_run = cursor.fetchone()
        is_locked = bool(saved_run and saved_run['status'] in ('Approved', 'Processed', 'Paid'))

        items, total_payout, avg_attendance = _compute_monthly_payroll_items(
            cursor, company_id, month, year, working_days, is_locked=is_locked
        )

        if not items:
            return jsonify({
                'month': month,
                'year': year,
                'working_days': working_days,
                'items': [],
                'summary': {
                    'total_employees': 0,
                    'total_payout': 0.0,
                    'avg_attendance_rate': 0.0,
                    'is_locked': False,
                    'status': 'No Staff Configured'
                }
            }), 200

        summary = {
            'total_employees': len(items),
            'total_payout': round(total_payout, 2),
            'avg_attendance_rate': avg_attendance,
            'is_locked': is_locked,
            'status': saved_run['status'] if saved_run else 'Draft'
        }

        return jsonify({
            'month': month,
            'year': year,
            'working_days': working_days,
            'items': items,
            'summary': summary
        }), 200
    except Exception:
        logger.exception(f"Error calculating payroll for {company_id} ({month}/{year})")
        return jsonify({'error': 'Failed to calculate monthly payroll.'}), 500
    finally:
        conn.close()


@api_bp.route('/payroll/finalize', methods=['POST'])
@token_required
@admin_only
def finalize_payroll(current_user):
    """
    Approves, saves, and locks a monthly payroll run along with individual itemized payslips.
    Recomputes all salary, deduction, and net pay figures server-side to prevent tampering.
    """
    company_id = current_user.get('company_id')
    data = request.get_json(silent=True) or {}

    try:
        month = int(data.get('month'))
        year = int(data.get('year'))
        working_days = float(data.get('working_days', 26))
        if not (1 <= month <= 12) or not (2000 <= year <= 2100) or working_days <= 0:
            return jsonify({'error': 'Invalid month, year, or working days.'}), 400
    except (TypeError, ValueError):
        return jsonify({'error': 'Valid month, year, and working days are required.'}), 400

    client_items = data.get('items', [])
    if client_items and not isinstance(client_items, list):
        return jsonify({'error': 'Invalid payroll items list.'}), 400
    requested_names = {
        str(it.get('user_name')).strip()
        for it in (client_items or [])
        if isinstance(it, dict) and it.get('user_name')
    }

    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()
        server_items, _, _ = _compute_monthly_payroll_items(
            cursor, company_id, month, year, working_days, is_locked=True
        )
        if requested_names:
            items = [it for it in server_items if it['user_name'] in requested_names]
        else:
            items = server_items

        if not items:
            return jsonify({'error': 'No eligible salaried staff found to finalize.'}), 400

        total_gross = round(sum(float(it['base_salary']) for it in items), 2)
        total_net = round(sum(float(it['net_pay']) for it in items), 2)
        total_deductions = round(sum(float(it['lop_deduction']) for it in items), 2)
        total_employees = len(items)

        # 1. Upsert into PayrollRuns
        cursor.execute("""
            INSERT INTO PayrollRuns (company_id, month, year, total_employees, total_gross, total_deductions, total_net, status, working_days)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'Approved', ?)
            ON CONFLICT(company_id, month, year) DO UPDATE SET
                total_employees = excluded.total_employees,
                total_gross = excluded.total_gross,
                total_deductions = excluded.total_deductions,
                total_net = excluded.total_net,
                status = 'Approved',
                working_days = excluded.working_days,
                processed_at = CURRENT_TIMESTAMP
        """, (company_id, month, year, total_employees, total_gross, total_deductions, total_net, working_days))

        cursor.execute("SELECT id FROM PayrollRuns WHERE company_id = ? AND month = ? AND year = ?", (company_id, month, year))
        run_row = cursor.fetchone()
        run_id = run_row['id'] if run_row else None

        # 2. Upsert into Payslips
        for it in items:
            u_name = it['user_name']
            base_sal = float(it['base_salary'])
            pres_days = float(it['present_days'])
            half_days = int(it['half_days'])
            abs_days = float(it['absent_days'])
            lop_ded = float(it['lop_deduction'])
            net = float(it['net_pay'])

            cursor.execute("DELETE FROM Payslips WHERE payroll_run_id = ? AND user_name = ?", (run_id, u_name))

            cursor.execute("""
                INSERT INTO Payslips (
                    payroll_run_id, company_id, user_name, month, year, working_days,
                    present_days, half_days, absent_days, base_salary, gross_pay,
                    lop_deduction, net_pay, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved')
            """, (run_id, company_id, u_name, month, year, working_days, pres_days, half_days, abs_days, base_sal, base_sal, lop_ded, net))

        conn.commit()

        return jsonify({
            'success': True,
            'run_id': run_id,
            'total_gross': total_gross,
            'total_deductions': total_deductions,
            'total_net': total_net,
            'message': f'Payroll for {month:02d}/{year} finalized and locked successfully.'
        }), 200
    except Exception:
        conn.rollback()
        logger.exception(f"Error finalizing payroll for {company_id} ({month}/{year})")
        return jsonify({'error': 'Failed to finalize monthly payroll.'}), 500
    finally:
        conn.close()


@api_bp.route('/payroll/history', methods=['GET'])
@token_required
@admin_only
def get_payroll_history(current_user):
    """
    Returns previous approved payroll runs for the company tenant.
    """
    company_id = current_user.get('company_id')
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection error.'}), 500

    try:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, month, year, total_employees, total_gross, total_deductions, total_net, status, processed_at
            FROM PayrollRuns
            WHERE company_id = ?
            ORDER BY year DESC, month DESC
        """, (company_id,))

        history = []
        for r in cursor.fetchall():
            history.append({
                'id': r['id'],
                'month': r['month'],
                'year': r['year'],
                'total_employees': r['total_employees'],
                'total_gross': float(r['total_gross']),
                'total_deductions': float(r['total_deductions']),
                'total_net': float(r['total_net']),
                'status': r['status'],
                'processed_at': r['processed_at']
            })

        return jsonify({'history': history, 'total': len(history)}), 200
    except Exception as e:
        logger.error(f"Error fetching payroll history for {company_id}: {e}")
        return jsonify({'error': str(e)}), 500
    finally:
        conn.close()

