import React, { useState, useEffect } from 'react';
import api from '../../../services/api';
import { useAdmin } from './AdminContext';
import { CustomPayrollSelect } from './adminUtils';

export default function AdminPayrollTab() {
  const { user, isCollege } = useAdmin();

  const currentJsDate = new Date();
  const [payrollMonth, setPayrollMonth] = useState(currentJsDate.getMonth() + 1);
  const [payrollYear, setPayrollYear] = useState(currentJsDate.getFullYear());
  const [payrollWorkingDays, setPayrollWorkingDays] = useState(26);
  const [payrollItems, setPayrollItems] = useState([]);
  const [payrollSummary, setPayrollSummary] = useState(null);
  const [payrollMembers, setPayrollMembers] = useState([]);
  const [availablePayrollUsers, setAvailablePayrollUsers] = useState([]);
  const [payrollSubTab, setPayrollSubTab] = useState('payout');
  const [payrollLoading, setPayrollLoading] = useState(false);
  const [payrollFinalizing, setPayrollFinalizing] = useState(false);
  const [payrollAlert, setPayrollAlert] = useState({ text: '', type: '' });
  const [payrollSearch, setPayrollSearch] = useState('');

  const [selectedPayslip, setSelectedPayslip] = useState(null);
  const [showPayslipModal, setShowPayslipModal] = useState(false);
  const [salaryEditModal, setSalaryEditModal] = useState({ open: false, userName: '', designation: 'Staff Member', baseSalary: 25000, saving: false });
  const [addStaffModal, setAddStaffModal] = useState({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false });

  if (isCollege) return null;

  const formatCurrency = (amount) => {
    const val = Number(amount) || 0;
    return '₹' + val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const getMonthName = (m) => {
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    return months[(parseInt(m, 10) - 1)] || `Month ${m}`;
  };

  const loadPayrollData = async (m = payrollMonth, y = payrollYear, wd = payrollWorkingDays) => {
    setPayrollLoading(true);
    setPayrollAlert({ text: '', type: '' });
    try {
      const res = await api.calculatePayroll(m, y, wd);
      if (res) {
        setPayrollItems(res.items || []);
        setPayrollSummary(res.summary || null);
      }
    } catch (err) {
      console.error('Error calculating payroll:', err);
      setPayrollAlert({ text: err.message || 'Failed to calculate payroll from attendance records', type: 'error' });
    } finally {
      setPayrollLoading(false);
    }
  };

  const loadPayrollMembers = async () => {
    try {
      const res = await api.getPayrollMembers();
      if (res && res.members) {
        setPayrollMembers(res.members);
      }
    } catch (err) {
      console.error('Error loading payroll members:', err);
    }
  };

  const loadAvailablePayrollUsers = async () => {
    try {
      const res = await api.getPayrollAvailableUsers();
      if (res && res.available_users) {
        setAvailablePayrollUsers(res.available_users);
      }
    } catch (err) {
      console.error('Error loading available payroll users:', err);
    }
  };

  useEffect(() => {
    if (payrollSubTab === 'payout') {
      loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays);
      loadPayrollMembers();
    } else if (payrollSubTab === 'staff') {
      loadPayrollMembers();
      loadAvailablePayrollUsers();
    }
  }, [payrollSubTab]);

  const handleFinalizePayroll = async () => {
    if (!payrollItems || payrollItems.length === 0) return;
    const confirmMsg = `Approve and finalize payroll for ${getMonthName(payrollMonth)} ${payrollYear}?\n\nTotal Net Disbursement: ${formatCurrency(payrollSummary?.total_payout)}\nTotal Employees: ${payrollSummary?.total_employees || payrollItems.length}\n\nThis will lock the monthly payroll and record individual payslips in the database.`;
    if (!window.confirm(confirmMsg)) return;

    setPayrollFinalizing(true);
    try {
      const res = await api.finalizePayroll({
        month: payrollMonth,
        year: payrollYear,
        working_days: payrollWorkingDays,
        items: payrollItems
      });
      setPayrollAlert({ text: res.message || 'Payroll finalized and locked successfully.', type: 'success' });
      await loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays);
    } catch (err) {
      console.error('Error finalizing payroll:', err);
      setPayrollAlert({ text: err.message || 'Failed to finalize payroll', type: 'error' });
    } finally {
      setPayrollFinalizing(false);
    }
  };

  const handleSaveSalary = async (e) => {
    e.preventDefault();
    if (!salaryEditModal.userName) return;
    setSalaryEditModal(prev => ({ ...prev, saving: true }));
    try {
      await api.updateMemberSalary(salaryEditModal.userName, salaryEditModal.baseSalary, salaryEditModal.designation);
      setPayrollAlert({ text: `Salary for ${salaryEditModal.userName} updated to ${formatCurrency(salaryEditModal.baseSalary)} (${salaryEditModal.designation})`, type: 'success' });
      setSalaryEditModal({ open: false, userName: '', designation: 'Staff Member', baseSalary: 25000, saving: false });
      await loadPayrollMembers();
      loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays);
    } catch (err) {
      console.error('Error updating salary:', err);
      alert(err.message || 'Failed to update salary');
      setSalaryEditModal(prev => ({ ...prev, saving: false }));
    }
  };

  const handleAddStaff = async (e) => {
    e.preventDefault();
    if (!addStaffModal.userName) {
      alert('Please select a member to place on payroll.');
      return;
    }
    setAddStaffModal(prev => ({ ...prev, saving: true }));
    try {
      await api.updateMemberSalary(addStaffModal.userName, addStaffModal.baseSalary, addStaffModal.designation);
      setPayrollAlert({ text: `${addStaffModal.userName} has been added to payroll with salary ${formatCurrency(addStaffModal.baseSalary)} (${addStaffModal.designation})`, type: 'success' });
      setAddStaffModal({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false });
      await loadPayrollMembers();
      await loadAvailablePayrollUsers();
      loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays);
    } catch (err) {
      console.error('Error adding staff to payroll:', err);
      alert(err.message || 'Failed to add staff to payroll');
      setAddStaffModal(prev => ({ ...prev, saving: false }));
    }
  };

  const handleDeleteStaff = async (userName) => {
    if (!window.confirm(`Are you sure you want to remove "${userName}" from payroll?\n\nThey will remain registered in Attendify, but will no longer appear on monthly payroll payouts.`)) return;
    try {
      await api.deletePayrollMember(userName);
      setPayrollAlert({ text: `${userName} has been removed from payroll.`, type: 'success' });
      await loadPayrollMembers();
      await loadAvailablePayrollUsers();
      loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays);
    } catch (err) {
      console.error('Error removing staff from payroll:', err);
      alert(err.message || 'Failed to remove staff from payroll');
    }
  };

  const handleExportPayrollCsv = () => {
    if (!payrollItems || payrollItems.length === 0) {
      alert('No payroll records available to export for this period.');
      return;
    }
    const headers = ['Employee Name', 'Designation', 'Monthly Salary', 'Working Days', 'Days Present', 'Half Days', 'Days Absent', 'Absent Deduction', 'Final Net Pay', 'Status'];
    const rows = payrollItems.map(it => [
      `"${it.user_name}"`,
      `"${it.designation || 'Staff Member'}"`,
      it.base_salary,
      it.working_days,
      it.present_days,
      it.half_days,
      it.absent_days,
      it.lop_deduction,
      it.net_pay,
      it.status
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Payroll_${getMonthName(payrollMonth)}_${payrollYear}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenPayslip = (item) => {
    setSelectedPayslip({
      ...item,
      month: payrollMonth,
      year: payrollYear,
      company_name: user?.company_name || 'Attendify Technologies Inc.',
      date_generated: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    });
    setShowPayslipModal(true);
  };

  const filteredPayrollItems = payrollItems.filter(it =>
    it.user_name.toLowerCase().includes(payrollSearch.toLowerCase()) ||
    (it.designation && it.designation.toLowerCase().includes(payrollSearch.toLowerCase()))
  );
  const filteredPayrollMembers = payrollMembers.filter(m =>
    m.name.toLowerCase().includes(payrollSearch.toLowerCase()) ||
    (m.designation && m.designation.toLowerCase().includes(payrollSearch.toLowerCase()))
  );

  return (
    <>
      <div className="payroll-layout-wrapper">
        <aside className="payroll-secondary-sidebar">
          <div className="payroll-secondary-header">
            <div className="payroll-sec-badge">Payroll Management</div>
          </div>

          <nav className="payroll-secondary-nav">
            <button
              type="button"
              className={`payroll-sec-nav-item ${payrollSubTab === 'payout' ? 'active' : ''}`}
              onClick={() => setPayrollSubTab('payout')}
              title="Monthly Payout & Attendance"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="4" width="20" height="16" rx="2" />
                <line x1="12" y1="8" x2="12" y2="16" />
                <line x1="8" y1="12" x2="16" y2="12" />
              </svg>
              <span className="payroll-sec-label">Monthly Payout</span>
            </button>

            <button
              type="button"
              className={`payroll-sec-nav-item ${payrollSubTab === 'staff' ? 'active' : ''}`}
              onClick={() => setPayrollSubTab('staff')}
              title="Staff & Salary Configuration"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span className="payroll-sec-label">Staff &amp; Salary</span>
              {payrollMembers.length > 0 && (
                <span className="payroll-sec-count">{payrollMembers.length}</span>
              )}
            </button>
          </nav>

          <div className="payroll-secondary-footer">
            <div className="tenant-badge" style={{ cursor: 'default' }}>
              <div className="tenant-avatar" style={{ background: '#EEF2FF', color: '#6857DF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                </svg>
              </div>
              <div className="tenant-info">
                <div className="name">{payrollMembers.length} Staff Configured</div>
                <div className="role">Active Biometrics</div>
              </div>
            </div>
          </div>
        </aside>

        <div className="payroll-main-panel">
          {payrollAlert.text && (
            <div
              style={{
                padding: '12px 18px',
                borderRadius: '12px',
                fontSize: '0.86rem',
                fontWeight: 500,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: payrollAlert.type === 'error' ? '#FEF2F2' : '#F0FDF4',
                border: `1px solid ${payrollAlert.type === 'error' ? '#FECACA' : '#BBF7D0'}`,
                color: payrollAlert.type === 'error' ? '#B91C1C' : '#15803D'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {payrollAlert.type === 'error' ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                )}
                <span>{payrollAlert.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setPayrollAlert({ text: '', type: '' })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          )}

          {payrollSubTab === 'payout' && (
            <>
              <div className="payroll-filter-bar">
                <div className="payroll-controls-left">
                  <div className="payroll-control-group">
                    <label className="payroll-control-label">Month:</label>
                    <CustomPayrollSelect
                      value={payrollMonth}
                      onChange={(m) => setPayrollMonth(m)}
                      minWidth="140px"
                      options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(m => ({
                        value: m,
                        label: getMonthName(m)
                      }))}
                    />
                  </div>

                  <div className="payroll-control-group">
                    <label className="payroll-control-label">Year:</label>
                    <CustomPayrollSelect
                      value={payrollYear}
                      onChange={(y) => setPayrollYear(y)}
                      minWidth="95px"
                      options={[2024, 2025, 2026, 2027].map(y => ({
                        value: y,
                        label: y.toString()
                      }))}
                    />
                  </div>

                  <div className="payroll-control-group">
                    <label className="payroll-control-label">Working Days:</label>
                    <input
                      type="number"
                      className="payroll-input"
                      style={{ width: '70px' }}
                      min="1"
                      max="31"
                      value={payrollWorkingDays}
                      onChange={(e) => setPayrollWorkingDays(Math.max(1, parseInt(e.target.value, 10) || 26))}
                    />
                  </div>
                </div>

                <div className="payroll-controls-right">
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={handleExportPayrollCsv}
                    disabled={!payrollItems.length}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                    title="Download CSV for Accountant or Excel"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    Export CSV
                  </button>

                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays)}
                    disabled={payrollLoading}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="23 4 23 10 17 10" />
                      <polyline points="1 20 1 14 7 14" />
                      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                    </svg>
                    {payrollLoading ? 'Calculating...' : 'Recalculate'}
                  </button>

                  <button
                    type="button"
                    className="btn-solid-primary"
                    onClick={handleFinalizePayroll}
                    disabled={payrollFinalizing || !payrollItems.length || payrollSummary?.is_locked}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                  >
                    {payrollSummary?.is_locked ? (
                      <>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                        Locked &amp; Finalized
                      </>
                    ) : (
                      <>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        {payrollFinalizing ? 'Finalizing...' : 'Finalize & Approve'}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="payroll-kpi-grid">
                <div className="payroll-kpi-card">
                  <div className="payroll-kpi-info">
                    <span className="payroll-kpi-label">Total Net Payout</span>
                    <span className="payroll-kpi-val">
                      {formatCurrency(payrollSummary?.total_payout || 0)}
                    </span>
                  </div>
                </div>

                <div className="payroll-kpi-card">
                  <div className="payroll-kpi-info">
                    <span className="payroll-kpi-label">Salaried Staff</span>
                    <span className="payroll-kpi-val">
                      {payrollSummary?.total_employees || payrollItems.length} Active
                    </span>
                  </div>
                </div>

                <div className="payroll-kpi-card">
                  <div className="payroll-kpi-info">
                    <span className="payroll-kpi-label">Avg Attendance Rate</span>
                    <span className="payroll-kpi-val">
                      {payrollSummary?.avg_attendance_rate || 0}%
                    </span>
                  </div>
                </div>

                <div className="payroll-kpi-card">
                  <div className="payroll-kpi-info">
                    <span className="payroll-kpi-label">Month Status</span>
                    <div>
                      {payrollSummary?.is_locked ? (
                        <span className="payroll-status-badge approved">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                          Approved &amp; Locked
                        </span>
                      ) : (
                        <span className="payroll-status-badge calculated">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                          </svg>
                          Active Draft
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="modern-card">
                <div className="card-header-flex">
                  <div>
                    <h3 className="card-title">
                      Monthly Attendance-Linked Payout ({filteredPayrollItems.length})
                    </h3>
                    <p className="card-subtitle">
                      Automated payout calculated strictly from facial biometric punches for {getMonthName(payrollMonth)} {payrollYear}
                    </p>
                  </div>

                  <div className="member-search-wrap">
                    <svg className="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                    <input
                      type="text"
                      className="member-search-input"
                      placeholder="Search staff, employee, intern..."
                      value={payrollSearch}
                      onChange={(e) => setPayrollSearch(e.target.value)}
                    />
                  </div>
                </div>

                <div className="table-responsive">
                  <table className="roster-table payroll-table">
                    <thead>
                      <tr>
                        <th>Staff Member</th>
                        <th>Designation</th>
                        <th>Monthly Salary</th>
                        <th>Days Present</th>
                        <th>Absent Deduction</th>
                        <th>Net Payable</th>
                        <th>Status</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPayrollItems.map((item) => (
                        <tr key={item.user_name}>
                          <td>
                            <div className="member-cell">
                              <div className="avatar">{item.user_name[0]}</div>
                              <div>
                                <div className="name">{item.user_name}</div>
                                <div className="sub">{user?.company_name || 'Staff Member'}</div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: '6px', color: '#475569', fontSize: '0.78rem', fontWeight: 500 }}>
                              {item.designation || 'Staff Member'}
                            </span>
                          </td>
                          <td className="payroll-num">{formatCurrency(item.base_salary)}</td>
                          <td className="payroll-num">
                            <span style={{ color: '#15803D', fontWeight: 600 }}>{item.present_days}</span>
                            <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}> / {item.working_days}d</span>
                            {item.half_days > 0 && (
                              <div style={{ fontSize: '0.72rem', color: '#D97706' }}>({item.half_days} half-day)</div>
                            )}
                          </td>
                          <td className="payroll-num lop">
                            {item.lop_deduction > 0 ? `-${formatCurrency(item.lop_deduction)}` : '₹0.00'}
                          </td>
                          <td className="payroll-num net">{formatCurrency(item.net_pay)}</td>
                          <td>
                            {item.status === 'Approved' ? (
                              <span className="payroll-status-badge approved">Approved</span>
                            ) : (
                              <span className="payroll-status-badge calculated">Calculated</span>
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '8px', justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                className="payroll-btn-action payslip"
                                onClick={() => handleOpenPayslip(item)}
                                title="View Branded Payslip"
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                  <polyline points="14 2 14 8 20 8" />
                                  <line x1="16" y1="13" x2="8" y2="13" />
                                  <line x1="16" y1="17" x2="8" y2="17" />
                                </svg>
                                View Payslip
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}

                      {filteredPayrollItems.length === 0 && (
                        <tr className="payroll-empty-row">
                          <td colSpan="8" style={{ textAlign: 'center', padding: '80px 24px 85px 24px', background: 'transparent' }}>
                            {payrollLoading ? (
                              <div style={{ color: '#64748B' }}>Calculating payroll from attendance logs...</div>
                            ) : payrollMembers.length === 0 ? (
                              <div style={{ padding: '8px 0' }}>
                                <h4 style={{ fontSize: '1.05rem', fontWeight: 600, color: '#1E293B', marginBottom: '8px', marginTop: '0' }}>
                                  No Staff Members on Payroll Yet
                                </h4>
                                <p style={{ fontSize: '0.84rem', color: '#64748B', maxWidth: '440px', margin: '0 auto 24px', lineHeight: 1.6 }}>
                                  Enrolled students and users are not placed on payroll automatically. Add your paid faculty or staff in <strong>Staff &amp; Salary Setup</strong> to start tracking compensation.
                                </p>
                                <button
                                  type="button"
                                  className="btn-solid-primary"
                                  onClick={() => setPayrollSubTab('staff')}
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 20px' }}
                                >
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                                  </svg>
                                  Go to Staff &amp; Salary Setup
                                </button>
                              </div>
                            ) : (
                              <div style={{ color: '#94A3B8' }}>
                                No staff records match your search query &quot;{payrollSearch}&quot;.
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {payrollSubTab === 'staff' && (
            <div className="modern-card">
              <div className="card-header-flex">
                <div>
                  <h3 className="card-title">Staff Members on Payroll ({filteredPayrollMembers.length})</h3>
                  <p className="card-subtitle">
                    Select which registered members are paid staff and set their monthly compensation. Regular students are excluded.
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div className="member-search-wrap">
                    <svg className="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                    <input
                      type="text"
                      className="member-search-input"
                      placeholder="Search staff, employee, intern..."
                      value={payrollSearch}
                      onChange={(e) => setPayrollSearch(e.target.value)}
                    />
                  </div>

                  <button
                    type="button"
                    className="btn-solid-primary"
                    onClick={() => {
                      loadAvailablePayrollUsers();
                      setAddStaffModal({
                        open: true,
                        userName: availablePayrollUsers[0] || '',
                        designation: 'Faculty / Staff',
                        baseSalary: 25000,
                        saving: false
                      });
                    }}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap' }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    Add Staff to Payroll
                  </button>
                </div>
              </div>

              <div className="table-responsive">
                <table className="roster-table payroll-table">
                  <thead>
                    <tr>
                      <th>Staff Member</th>
                      <th>Designation / Role</th>
                      <th>Monthly Base Salary</th>
                      <th>Standard Daily Rate (26d)</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPayrollMembers.map((m) => (
                      <tr key={m.name}>
                        <td>
                          <div className="member-cell">
                            <div className="avatar">{m.name[0]}</div>
                            <div>
                              <div className="name">{m.name}</div>
                              <div className="sub">{user?.company_name || 'Enrolled Staff'}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: '6px', background: '#EEF2FF', color: '#6857DF', fontSize: '0.80rem', fontWeight: 500 }}>
                            {m.designation || 'Staff Member'}
                          </span>
                        </td>
                        <td className="payroll-num">{formatCurrency(m.base_salary)}</td>
                        <td className="payroll-num" style={{ color: '#64748B' }}>
                          ~{formatCurrency(m.base_salary / 26)} / day
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: '8px', justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="payroll-btn-action edit-salary"
                              onClick={() => setSalaryEditModal({
                                open: true,
                                userName: m.name,
                                designation: m.designation || 'Staff Member',
                                baseSalary: m.base_salary,
                                saving: false
                              })}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                              </svg>
                              Edit Salary
                            </button>

                            <button
                              type="button"
                              className="payroll-btn-action remove-staff"
                              onClick={() => handleDeleteStaff(m.name)}
                              title="Remove from payroll"
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              </svg>
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}

                    {filteredPayrollMembers.length === 0 && (
                      <tr className="payroll-empty-row">
                        <td colSpan="5" style={{ textAlign: 'center', padding: '80px 24px 85px 24px', background: 'transparent' }}>
                          {payrollMembers.length === 0 ? (
                            <div style={{ padding: '8px 0' }}>
                              <h4 style={{ fontSize: '1.05rem', fontWeight: 600, color: '#1E293B', marginBottom: '8px', marginTop: '0' }}>
                                No Staff Configured on Payroll
                              </h4>
                              <p style={{ fontSize: '0.84rem', color: '#64748B', maxWidth: '440px', margin: '0 auto 24px', lineHeight: 1.6 }}>
                                Regular students and members are not charged or salaried. Click below button to pick an employee and configure their monthly salary.
                              </p>
                              <button
                                type="button"
                                className="btn-solid-primary"
                                onClick={() => {
                                  loadAvailablePayrollUsers();
                                  setAddStaffModal({
                                    open: true,
                                    userName: availablePayrollUsers[0] || '',
                                    designation: 'Faculty / Staff',
                                    baseSalary: 25000,
                                    saving: false
                                  });
                                }}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 20px' }}
                              >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                  <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                                </svg>
                                Add Staff to Payroll
                              </button>
                            </div>
                          ) : (
                            <div style={{ color: '#94A3B8' }}>
                              No staff records match your search query &quot;{payrollSearch}&quot;.
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* PRINTABLE PAYSLIP MODAL */}
      {showPayslipModal && selectedPayslip && (
        <div className="payslip-modal-overlay" onClick={() => setShowPayslipModal(false)}>
          <div className="payslip-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="payslip-modal-actions-top">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6857DF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
                <span>Attendify Verified Payslip</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <button
                  type="button"
                  className="btn-solid-primary"
                  style={{ padding: '7px 14px', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  onClick={() => window.print()}
                  title="Print or Save as PDF"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="6 9 6 2 18 2 18 9" />
                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                    <rect x="6" y="14" width="12" height="8" />
                  </svg>
                  Print / Save PDF
                </button>

                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: '32px', height: '32px' }}
                  onClick={() => setShowPayslipModal(false)}
                  title="Close preview"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="payslip-sheet">
              <div className="payslip-sheet-header">
                <div className="payslip-brand-col">
                  <div className="payslip-brand-mark">A</div>
                  <div>
                    <div className="payslip-brand-title">
                      {selectedPayslip.company_name || 'Attendify Technologies'}
                    </div>
                    <div className="payslip-brand-sub">
                      Automated Biometric Attendance &amp; Payroll Reconciliation
                    </div>
                  </div>
                </div>

                <div className="payslip-sheet-title-col">
                  <div className="payslip-badge-title">Salary Payslip</div>
                  <div className="payslip-period-text">
                    {getMonthName(selectedPayslip.month).toUpperCase()} {selectedPayslip.year}
                  </div>
                </div>
              </div>

              <div className="payslip-details-grid">
                <div className="payslip-detail-item">
                  <span className="payslip-detail-label">Employee Name</span>
                  <span className="payslip-detail-value">{selectedPayslip.user_name}</span>
                </div>
                <div className="payslip-detail-item">
                  <span className="payslip-detail-label">Organization</span>
                  <span className="payslip-detail-value">{selectedPayslip.company_name || 'Attendify Tenant'}</span>
                </div>
                <div className="payslip-detail-item">
                  <span className="payslip-detail-label">Pay Period</span>
                  <span className="payslip-detail-value">
                    01 {getMonthName(selectedPayslip.month).substring(0, 3)} - {selectedPayslip.working_days} {getMonthName(selectedPayslip.month).substring(0, 3)} {selectedPayslip.year}
                  </span>
                </div>
                <div className="payslip-detail-item">
                  <span className="payslip-detail-label">Issue Date</span>
                  <span className="payslip-detail-value">{selectedPayslip.date_generated}</span>
                </div>
              </div>

              <div className="payslip-attendance-strip">
                <div className="payslip-att-col">
                  <div className="payslip-att-col-lbl">Total Working Days</div>
                  <div className="payslip-att-col-val">{selectedPayslip.working_days}</div>
                </div>
                <div className="payslip-att-col">
                  <div className="payslip-att-col-lbl">Days Present</div>
                  <div className="payslip-att-col-val" style={{ color: '#15803D' }}>{selectedPayslip.present_days}</div>
                </div>
                <div className="payslip-att-col">
                  <div className="payslip-att-col-lbl">Half Days</div>
                  <div className="payslip-att-col-val" style={{ color: '#D97706' }}>{selectedPayslip.half_days}</div>
                </div>
                <div className="payslip-att-col">
                  <div className="payslip-att-col-lbl">Absent (LOP) Days</div>
                  <div className="payslip-att-col-val" style={{ color: '#EF4444' }}>{selectedPayslip.absent_days}</div>
                </div>
              </div>

              <div className="payslip-breakdown-grid">
                <div className="payslip-col-box">
                  <div className="payslip-col-head">Earnings Breakdown</div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">Base Monthly Salary</span>
                    <span className="payslip-col-row-val">{formatCurrency(selectedPayslip.base_salary)}</span>
                  </div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">HRA &amp; Allowances</span>
                    <span className="payslip-col-row-val">₹0.00</span>
                  </div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">Performance Bonus</span>
                    <span className="payslip-col-row-val">₹0.00</span>
                  </div>
                  <div className="payslip-col-row total-row">
                    <span>Total Gross Earnings</span>
                    <span>{formatCurrency(selectedPayslip.base_salary)}</span>
                  </div>
                </div>

                <div className="payslip-col-box">
                  <div className="payslip-col-head">Deductions Breakdown</div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">Loss of Pay (Absenteeism)</span>
                    <span className="payslip-col-row-val" style={{ color: '#EF4444' }}>
                      {selectedPayslip.lop_deduction > 0 ? `-${formatCurrency(selectedPayslip.lop_deduction)}` : '₹0.00'}
                    </span>
                  </div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">Professional Tax</span>
                    <span className="payslip-col-row-val">₹0.00</span>
                  </div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">Statutory Provident Fund</span>
                    <span className="payslip-col-row-val">₹0.00</span>
                  </div>
                  <div className="payslip-col-row total-row">
                    <span>Total Deductions</span>
                    <span style={{ color: '#EF4444' }}>-{formatCurrency(selectedPayslip.lop_deduction)}</span>
                  </div>
                </div>
              </div>

              <div className="payslip-net-box">
                <div>
                  <div className="payslip-net-label">Net Disbursed Pay</div>
                  <div className="payslip-net-note">
                    Verified through facial biometric attendance audit logs
                  </div>
                </div>
                <div className="payslip-net-amount">{formatCurrency(selectedPayslip.net_pay)}</div>
              </div>

              <div className="payslip-footer-signatures">
                <div className="payslip-sig-box">
                  <div className="payslip-sig-line"></div>
                  <div className="payslip-sig-label">Employee Signature</div>
                </div>
                <div className="payslip-sig-box">
                  <div className="payslip-sig-line"></div>
                  <div className="payslip-sig-label">Authorized Signatory</div>
                </div>
              </div>

              <div className="payslip-computer-gen">
                This is a digitally generated document approved via Attendify Biometric Cloud. No physical signature is required.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EDIT STAFF SALARY MODAL */}
      {salaryEditModal.open && (
        <div
          className="modern-modal-overlay"
          onClick={() => !salaryEditModal.saving && setSalaryEditModal({ open: false, userName: '', designation: 'Staff Member', baseSalary: 25000, saving: false })}
        >
          <div className="modern-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="card-header-flex">
              <div>
                <h3 className="card-title">Edit Staff Compensation</h3>
                <p className="card-subtitle">
                  Update role and monthly salary for <strong>{salaryEditModal.userName}</strong>
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                style={{ width: '32px', height: '32px' }}
                onClick={() => setSalaryEditModal({ open: false, userName: '', designation: 'Staff Member', baseSalary: 25000, saving: false })}
                disabled={salaryEditModal.saving}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSaveSalary} style={{ marginTop: '16px' }}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Designation / Role:
                </label>
                <input
                  type="text"
                  className="modern-input"
                  value={salaryEditModal.designation}
                  onChange={(e) => setSalaryEditModal({ ...salaryEditModal, designation: e.target.value })}
                  placeholder="e.g. Senior Faculty, Lab Assistant, Office Staff"
                  required
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.92rem' }}
                />
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Monthly Base Salary (₹):
                </label>
                <input
                  type="number"
                  min="0"
                  step="500"
                  className="modern-input"
                  value={salaryEditModal.baseSalary}
                  onChange={(e) => setSalaryEditModal({ ...salaryEditModal, baseSalary: Math.max(0, parseFloat(e.target.value) || 0) })}
                  required
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '1rem', fontWeight: 600 }}
                />
                <div style={{ marginTop: '6px', fontSize: '0.78rem', color: '#64748B' }}>
                  Daily rate equivalent: ~{formatCurrency(salaryEditModal.baseSalary / 26)} / day (standard 26 working days)
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setSalaryEditModal({ open: false, userName: '', designation: 'Staff Member', baseSalary: 25000, saving: false })}
                  disabled={salaryEditModal.saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-solid-primary"
                  disabled={salaryEditModal.saving}
                >
                  {salaryEditModal.saving ? 'Updating...' : 'Save Compensation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD STAFF TO PAYROLL MODAL */}
      {addStaffModal.open && (
        <div
          className="modern-modal-overlay"
          onClick={() => !addStaffModal.saving && setAddStaffModal({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false })}
        >
          <div className="modern-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="card-header-flex">
              <div>
                <h3 className="card-title">+ Add Staff to Payroll</h3>
                <p className="card-subtitle">
                  Pick an enrolled member to put on active payroll and set their salary
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                style={{ width: '32px', height: '32px' }}
                onClick={() => setAddStaffModal({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false })}
                disabled={addStaffModal.saving}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {availablePayrollUsers.length === 0 ? (
              <div style={{ padding: '24px 0', textAlign: 'center' }}>
                <p style={{ color: '#64748B', fontSize: '0.9rem', marginBottom: '16px' }}>
                  All registered members are already configured on payroll.
                </p>
                <p style={{ color: '#94A3B8', fontSize: '0.82rem', marginBottom: '20px' }}>
                  To add a new employee or staff member, enroll them first using the &quot;+ Enroll Student/Member&quot; face scan button.
                </p>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setAddStaffModal({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false })}
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleAddStaff} style={{ marginTop: '16px' }}>
                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                    Select Enrolled Member:
                  </label>
                  <select
                    className="modern-input"
                    value={addStaffModal.userName}
                    onChange={(e) => setAddStaffModal({ ...addStaffModal, userName: e.target.value })}
                    required
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.92rem', background: '#FFFFFF' }}
                  >
                    <option value="" disabled>-- Choose a registered member --</option>
                    {availablePayrollUsers.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                    Designation / Role:
                  </label>
                  <input
                    type="text"
                    className="modern-input"
                    value={addStaffModal.designation}
                    onChange={(e) => setAddStaffModal({ ...addStaffModal, designation: e.target.value })}
                    placeholder="e.g. Senior Faculty, Lab Assistant, Office Staff"
                    required
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.92rem' }}
                  />
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                    {['Faculty', 'Office Staff', 'Admin', 'Lab Assistant', 'Intern'].map((role) => (
                      <button
                        key={role}
                        type="button"
                        onClick={() => setAddStaffModal({ ...addStaffModal, designation: role })}
                        style={{ fontSize: '0.72rem', padding: '2px 8px', borderRadius: '12px', border: '1px solid #E2E8F0', background: '#F8FAFC', color: '#475569', cursor: 'pointer' }}
                      >
                        {role}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                    Monthly Base Salary (₹):
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="500"
                    className="modern-input"
                    value={addStaffModal.baseSalary}
                    onChange={(e) => setAddStaffModal({ ...addStaffModal, baseSalary: Math.max(0, parseFloat(e.target.value) || 0) })}
                    required
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '1rem', fontWeight: 600 }}
                  />
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                    {[15000, 25000, 35000, 50000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setAddStaffModal({ ...addStaffModal, baseSalary: amt })}
                        style={{ fontSize: '0.72rem', padding: '2px 8px', borderRadius: '12px', border: '1px solid #E2E8F0', background: '#F8FAFC', color: '#475569', cursor: 'pointer' }}
                      >
                        ₹{amt.toLocaleString('en-IN')}
                      </button>
                    ))}
                  </div>
                  <div style={{ marginTop: '6px', fontSize: '0.78rem', color: '#64748B' }}>
                    Daily rate equivalent: ~{formatCurrency(addStaffModal.baseSalary / 26)} / day (standard 26 working days)
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => setAddStaffModal({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false })}
                    disabled={addStaffModal.saving}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-solid-primary"
                    disabled={addStaffModal.saving || !addStaffModal.userName}
                  >
                    {addStaffModal.saving ? 'Adding...' : 'Save & Add to Payroll'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
