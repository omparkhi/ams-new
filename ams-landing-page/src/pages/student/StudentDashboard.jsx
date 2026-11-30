import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import {
  DashboardHouseIcon,
  AttendanceBadgeIcon,
  PayrollWalletIcon,
  ShiftSettingsIcon
} from '../../components/CustomNavIcons';
import '../../styles/ams-modern.css';
import './StudentDashboard.css';
import AMS from '../../assets/ams2.png';
import { formatTimeIST, formatShiftTime, getLiveTimeIST } from '../../utils/timeUtils';

export default function StudentDashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('overview'); // 'overview', 'attendance', 'payslips', 'policy'
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [liveTime, setLiveTime] = useState(getLiveTimeIST());

  // Dashboard Data State
  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  // Search & Filters for Attendance History
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all', 'present', 'absent'

  // Payslip Modal State
  const [selectedPayslip, setSelectedPayslip] = useState(null);
  const [showPayslipModal, setShowPayslipModal] = useState(false);

  // Live IST Clock
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveTime(getLiveTimeIST());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch Student Dashboard Data
  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.getStudentDashboard();
      setDashboardData(data);
    } catch (err) {
      console.error('Failed to load student dashboard:', err);
      setError(err.message || 'Could not fetch your attendance data. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  // Download Attendance Statement (.xlsx)
  const handleDownloadStatement = async () => {
    setDownloading(true);
    try {
      await api.downloadStudentAttendance();
    } catch (err) {
      alert(err.message || 'Failed to download attendance statement.');
    } finally {
      setDownloading(false);
    }
  };

  const studentName = dashboardData?.student_name || user?.student_name || user?.username || 'Student';
  const company = dashboardData?.company || {};
  const companyName = company['Company Name'] || user?.company_name || 'Organization';
  const todayPunch = dashboardData?.today || {};
  const summary = dashboardData?.summary || {};
  const history = dashboardData?.history || [];
  const payslips = dashboardData?.payslips || [];

  // Filter Attendance History
  const filteredHistory = history.filter((item) => {
    const dateMatch = item.date ? item.date.includes(searchQuery) : false;
    const statusMatch = item.status ? item.status.toLowerCase().includes(searchQuery.toLowerCase()) : false;
    const matchesSearch = dateMatch || statusMatch;

    if (statusFilter === 'present') return matchesSearch && item.status === 'Present';
    if (statusFilter === 'absent') return matchesSearch && item.status !== 'Present';
    return matchesSearch;
  });

  const formatCurrency = (amount) => {
    const val = Number(amount) || 0;
    return '₹' + val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const getMonthName = (m) => {
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    return months[parseInt(m, 10) - 1] || `Month ${m}`;
  };

  return (
    <div className="modern-app-layout">
      {/* Mobile Drawer Backdrop */}
      <div
        className={`sidebar-backdrop ${mobileMenuOpen ? 'active' : ''}`}
        onClick={() => setMobileMenuOpen(false)}
        aria-hidden="true"
      />

      {/* ==========================================================================
          LEFT SIDEBAR (100% Matching UnifiedAdminPanel)
          ========================================================================== */}
      <aside className={`modern-sidebar ${mobileMenuOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="sidebar-brand-row">
          <a
            href="#/student/dashboard"
            className="sidebar-brand-link"
            onClick={() => setMobileMenuOpen(false)}
            title="Student Portal"
          >
            <img
              src={AMS}
              alt="Attendify"
              className="sidebar-brand-logo"
              style={{ maxHeight: '30px', width: 'auto', objectFit: 'contain' }}
            />
          </a>

          {/* Collapse button on desktop */}
          <button
            className="sidebar-collapse-btn"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg
              className="collapse-chevron"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>

          {/* Close button on mobile */}
          <button
            className="sidebar-close-btn"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close menu"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <nav className="sidebar-nav">
          <button
            className={`nav-item ${activeTab === 'overview' ? 'active' : ''}`}
            onClick={() => { setActiveTab('overview'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title="Overview"
          >
            <DashboardHouseIcon size={20} />
            <span className="nav-label">Overview</span>
          </button>

          <button
            className={`nav-item ${activeTab === 'attendance' ? 'active' : ''}`}
            onClick={() => { setActiveTab('attendance'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title="Attendance Log"
          >
            <AttendanceBadgeIcon size={20} />
            <span className="nav-label">Attendance Log</span>
          </button>

          <button
            className={`nav-item ${activeTab === 'payslips' ? 'active' : ''}`}
            onClick={() => { setActiveTab('payslips'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title="My Payslips"
          >
            <PayrollWalletIcon size={20} />
            <span className="nav-label">My Payslips</span>
          </button>

          <button
            className={`nav-item ${activeTab === 'policy' ? 'active' : ''}`}
            onClick={() => { setActiveTab('policy'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title="Shift Policy"
          >
            <ShiftSettingsIcon size={20} />
            <span className="nav-label">Shift Policy</span>
          </button>
        </nav>

        {/* Sidebar Footer with Student Identity */}
        <div className="sidebar-footer">
          <div className="tenant-badge" title={studentName}>
            <div className="tenant-avatar" style={{ background: '#7268EA' }}>
              {(studentName[0] || 'S').toUpperCase()}
            </div>
            <div className="tenant-info">
              <div className="name" style={{ maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {studentName}
              </div>
              <div className="role">Student Member</div>
            </div>
          </div>

          <button
            onClick={() => { logout(); navigate('/student/login'); }}
            className="nav-item"
            style={{ color: '#EF4444' }}
            title="Logout"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span className="nav-label">Logout</span>
          </button>
        </div>
      </aside>

      {/* ==========================================================================
          MAIN CONTENT AREA
          ========================================================================== */}
      <main className={`modern-main ${sidebarCollapsed ? 'collapsed' : ''}`}>
        {/* TOP BAR */}
        <header className="modern-topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open Navigation Menu"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
            <h1 className="topbar-title">
              {activeTab === 'overview' && 'Student Overview'}
              {activeTab === 'attendance' && 'Personal Attendance Log'}
              {activeTab === 'payslips' && 'My Payslips & Compensation'}
              {activeTab === 'policy' && 'Shift Timing & Policy'}
            </h1>
          </div>

          <div className="topbar-right">
            {/* Live IST Clock */}
            <div className="live-clock-badge" title="Live IST Clock">
              <span className="pulse-dot" />
              <span>{liveTime} IST</span>
            </div>

            {/* Read-Only Status Indicator */}
            <span className="read-only-pill" title="Student accounts have strictly read and download privileges">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span>Read-Only</span>
            </span>

            {/* Organization Tag */}
            <span className="shift-badge" title={`Enrolled in ${companyName}`}>
              {companyName}
            </span>

            {/* Download Attendance Statement Action */}
            <button
              type="button"
              className="student-download-statement-btn"
              onClick={handleDownloadStatement}
              disabled={downloading}
              title="Download your full verified attendance statement as an Excel report"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>{downloading ? 'Exporting...' : 'Download Statement'}</span>
            </button>
          </div>
        </header>

        {/* LOADING & ERROR STATES */}
        {loading && (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: '#565479' }}>
            <div style={{
              width: '42px',
              height: '42px',
              border: '3px solid #EAEBF2',
              borderTopColor: '#7268EA',
              borderRadius: '50%',
              animation: 'spin 1s linear infinite',
              margin: '0 auto 16px auto'
            }} />
            <p style={{ fontSize: '0.94rem', fontWeight: 500 }}>Fetching real-time attendance data from organization server...</p>
          </div>
        )}

        {error && !loading && (
          <div className="student-alert-error" style={{ margin: '20px', padding: '16px 20px' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <div style={{ flex: 1 }}>
              <strong>Error Loading Portal:</strong> {error}
            </div>
            <button
              type="button"
              onClick={loadDashboard}
              style={{ padding: '6px 12px', background: '#EF4444', color: '#FFFFFF', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 }}
            >
              Retry
            </button>
          </div>
        )}

        {/* ==========================================================================
            TAB 1: OVERVIEW DASHBOARD
            ========================================================================== */}
        {!loading && !error && activeTab === 'overview' && (
          <div className="modern-content-wrapper">
            {/* Welcome Banner */}
            <div className="student-portal-banner">
              <div>
                <h2 className="student-banner-title">Welcome back, {studentName}!</h2>
                <p className="student-banner-desc">
                  Your personal attendance record in <strong>{companyName}</strong> is active and synchronized with the administration panel.
                </p>
              </div>
              <div className="student-banner-badge">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
                <span>Shift {company['Check In Time'] ? company['Check In Time'].slice(0, 5) : '09:00'} – {company['Check Out Time'] ? company['Check Out Time'].slice(0, 5) : '18:00'}</span>
              </div>
            </div>

            {/* Quick Metrics Grid */}
            <div className="dashboard-grid">
              {/* Card 1: Today's Status */}
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Today's Punch Status</span>
                  <div className={`status-pill ${todayPunch.status === 'Present' ? 'present' : 'absent'}`}>
                    {todayPunch.status === 'Present' ? 'Checked In' : 'Not Clocked In'}
                  </div>
                </div>
                <div className="stat-value" style={{ fontSize: '1.45rem', color: todayPunch.status === 'Present' ? '#10B981' : '#EF4444' }}>
                  {todayPunch.status === 'Present' ? 'Present' : 'Absent'}
                </div>
                <div className="stat-sub">
                  In: <strong>{todayPunch.in_time || '—'}</strong> | Out: <strong>{todayPunch.out_time || '—'}</strong>
                </div>
              </div>

              {/* Card 2: Days Present */}
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Days Present ({summary.month || 'This Month'})</span>
                  <div className="status-pill present">
                    {summary.on_time_percentage || 100}% On-Time
                  </div>
                </div>
                <div className="stat-value">
                  {summary.present_days || 0}
                  <span style={{ fontSize: '0.90rem', color: '#8E8CA8', fontWeight: 400, marginLeft: '6px' }}>
                    Days
                  </span>
                </div>
                <div className="stat-sub">
                  Half Days: <strong>{summary.half_days || 0}</strong> | Absent: <strong>{summary.absent_days || 0}</strong>
                </div>
              </div>

              {/* Card 3: Total Hours */}
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Total Hours Logged</span>
                  <div className="status-pill" style={{ background: '#F0EFFF', color: '#6857DF' }}>
                    Required: {company['Required Hours'] || '8.0'}h/day
                  </div>
                </div>
                <div className="stat-value">
                  {summary.total_hours || 0.0}
                  <span style={{ fontSize: '0.90rem', color: '#8E8CA8', fontWeight: 400, marginLeft: '6px' }}>
                    Hours
                  </span>
                </div>
                <div className="stat-sub">
                  Avg. {summary.present_days > 0 ? (summary.total_hours / summary.present_days).toFixed(1) : '0.0'} hrs/day
                </div>
              </div>

              {/* Card 4: Leave Balance */}
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Leave Balance</span>
                  <div className="status-pill" style={{ background: '#FFF9E6', color: '#B45309' }}>
                    {company['Leaves Per Month'] || 2} Allowed / Mo
                  </div>
                </div>
                <div className="stat-value" style={{ color: '#F59E0B' }}>
                  {summary.leave_balance || 0}
                  <span style={{ fontSize: '0.90rem', color: '#8E8CA8', fontWeight: 400, marginLeft: '6px' }}>
                    Days Available
                  </span>
                </div>
                <div className="stat-sub">
                  Monthly allocation managed by Admin
                </div>
              </div>
            </div>

            {/* Shift Rules Breakdown Cards */}
            <div className="student-shift-grid">
              <div className="student-shift-item">
                <div className="student-shift-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                </div>
                <div className="student-shift-meta">
                  <div className="label">Daily Shift Window</div>
                  <div className="val">{company['Check In Time'] ? company['Check In Time'].slice(0, 5) : '09:00'} – {company['Check Out Time'] ? company['Check Out Time'].slice(0, 5) : '18:00'}</div>
                </div>
              </div>

              <div className="student-shift-item">
                <div className="student-shift-icon" style={{ background: '#ECFDF5', color: '#10B981' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                    <polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                </div>
                <div className="student-shift-meta">
                  <div className="label">Office Geofencing</div>
                  <div className="val">{company['Geofence Enabled'] ? 'Enforced (Verified)' : 'Standard Location'}</div>
                </div>
              </div>

              <div className="student-shift-item">
                <div className="student-shift-icon" style={{ background: '#FFF7ED', color: '#EA580C' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                    <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                  </svg>
                </div>
                <div className="student-shift-meta">
                  <div className="label">Required Hours</div>
                  <div className="val">{company['Required Hours'] || '8.0'} hrs minimum</div>
                </div>
              </div>
            </div>

            {/* Recent Attendance Activity Card */}
            <div className="modern-card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Recent Attendance Activity (Past 14 Days)</h3>
                  <p className="card-subtitle">Real-time attendance logs synchronized with administration records.</p>
                </div>
                <button
                  type="button"
                  className="card-action-btn"
                  onClick={() => setActiveTab('attendance')}
                >
                  <span>View All Logs →</span>
                </button>
              </div>

              <div className="table-responsive">
                <table className="modern-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Check In</th>
                      <th>Check Out</th>
                      <th>Logged Hours</th>
                      <th>Status</th>
                      <th>Day Type</th>
                      <th>Location</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.slice(0, 8).map((row, idx) => (
                      <tr key={idx}>
                        <td style={{ fontWeight: 600, color: '#1E293B' }}>{row.date}</td>
                        <td>{row.in_time || '—'}</td>
                        <td>{row.out_time || '—'}</td>
                        <td>{row.hours ? `${parseFloat(row.hours).toFixed(2)} hrs` : '—'}</td>
                        <td>
                          <span className={`status-pill ${row.status === 'Present' ? 'present' : 'absent'}`}>
                            {row.status || 'Absent'}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.82rem', color: row.day_status === 'Full Day' ? '#10B981' : row.day_status === 'Half Day' ? '#F59E0B' : '#64748B' }}>
                            {row.day_status || 'Absent'}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.80rem', color: '#64748B' }}>
                            {row.location_status || 'Verified Office'}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {history.length === 0 && (
                      <tr>
                        <td colSpan="7" style={{ textAlign: 'center', padding: '36px', color: '#64748B' }}>
                          No past attendance records recorded yet. Your punches will appear here as soon as they are scanned or logged.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ==========================================================================
            TAB 2: FULL ATTENDANCE LOG (Search, Filter, Export)
            ========================================================================== */}
        {!loading && !error && activeTab === 'attendance' && (
          <div className="modern-content-wrapper">
            <div className="modern-card">
              <div className="card-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h3 className="card-title">Personal Attendance History</h3>
                  <p className="card-subtitle">Verified timestamps logged via face recognition or administration.</p>
                </div>

                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                  {/* Search Bar */}
                  <div className="table-search-box">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8E8CA8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                    <input
                      type="text"
                      placeholder="Search date (YYYY-MM-DD)..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="table-search-input"
                    />
                  </div>

                  {/* Filter Pills */}
                  <div className="filter-pill-group">
                    <button
                      type="button"
                      className={`filter-pill ${statusFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setStatusFilter('all')}
                    >
                      All ({history.length})
                    </button>
                    <button
                      type="button"
                      className={`filter-pill ${statusFilter === 'present' ? 'active' : ''}`}
                      onClick={() => setStatusFilter('present')}
                    >
                      Present
                    </button>
                    <button
                      type="button"
                      className={`filter-pill ${statusFilter === 'absent' ? 'active' : ''}`}
                      onClick={() => setStatusFilter('absent')}
                    >
                      Absent
                    </button>
                  </div>

                  {/* Download Statement */}
                  <button
                    type="button"
                    className="student-download-statement-btn"
                    onClick={handleDownloadStatement}
                    disabled={downloading}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    <span>{downloading ? 'Downloading...' : 'Export Excel (.xlsx)'}</span>
                  </button>
                </div>
              </div>

              <div className="table-responsive">
                <table className="modern-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Check In</th>
                      <th>Check Out</th>
                      <th>Logged Hours</th>
                      <th>Status</th>
                      <th>Day Classification</th>
                      <th>Verification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((row, idx) => (
                      <tr key={idx}>
                        <td style={{ fontWeight: 600, color: '#1E293B' }}>{row.date}</td>
                        <td>{row.in_time || '—'}</td>
                        <td>{row.out_time || '—'}</td>
                        <td>{row.hours ? `${parseFloat(row.hours).toFixed(2)} hrs` : '—'}</td>
                        <td>
                          <span className={`status-pill ${row.status === 'Present' ? 'present' : 'absent'}`}>
                            {row.status || 'Absent'}
                          </span>
                        </td>
                        <td>
                          <span style={{
                            fontSize: '0.82rem',
                            fontWeight: 600,
                            color: row.day_status === 'Full Day' ? '#10B981' : row.day_status === 'Half Day' ? '#F59E0B' : '#EF4444'
                          }}>
                            {row.day_status || 'Absent'}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.80rem', color: '#64748B' }}>
                            {row.location_status || 'Verified Office'}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredHistory.length === 0 && (
                      <tr>
                        <td colSpan="7" style={{ textAlign: 'center', padding: '40px', color: '#64748B' }}>
                          No matching attendance records found for this period.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ==========================================================================
            TAB 3: PAYSLIPS & COMPENSATION
            ========================================================================== */}
        {!loading && !error && activeTab === 'payslips' && (
          <div className="modern-content-wrapper">
            <div className="modern-card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">My Payslips</h3>
                  <p className="card-subtitle">Official monthly compensation summaries generated by your administration.</p>
                </div>
              </div>

              <div className="table-responsive">
                <table className="modern-table">
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Working Days</th>
                      <th>Present Days</th>
                      <th>Gross Pay</th>
                      <th>Deductions</th>
                      <th>Net Payout</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payslips.map((p, idx) => {
                      const totalDeductions = (parseFloat(p.lop_deduction || 0) + parseFloat(p.pf_deduction || 0) + parseFloat(p.tax_deduction || 0));
                      return (
                        <tr key={idx}>
                          <td style={{ fontWeight: 600, color: '#1E293B' }}>
                            {getMonthName(p.month)} {p.year}
                          </td>
                          <td>{p.working_days} days</td>
                          <td>{p.present_days} days</td>
                          <td>{formatCurrency(p.gross_pay)}</td>
                          <td style={{ color: '#EF4444' }}>- {formatCurrency(totalDeductions)}</td>
                          <td style={{ fontWeight: 700, color: '#10B981', fontSize: '0.94rem' }}>
                            {formatCurrency(p.net_pay)}
                          </td>
                          <td>
                            <span className="status-pill present">
                              {p.status || 'Finalized'}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="card-action-btn"
                              onClick={() => {
                                setSelectedPayslip({
                                  ...p,
                                  company_name: companyName,
                                  student_name: studentName
                                });
                                setShowPayslipModal(true);
                              }}
                            >
                              <span>View Payslip Receipt</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {payslips.length === 0 && (
                      <tr>
                        <td colSpan="8" style={{ textAlign: 'center', padding: '48px 20px', color: '#64748B' }}>
                          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#CBD5E1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ margin: '0 auto 12px auto', display: 'block' }}>
                            <rect x="2" y="4" width="20" height="16" rx="2" />
                            <line x1="12" y1="8" x2="12" y2="16" />
                            <line x1="8" y1="12" x2="16" y2="12" />
                          </svg>
                          <p style={{ margin: '0 0 4px 0', fontWeight: 600, color: '#3F3C64' }}>No Finalized Payslips Found</p>
                          <span style={{ fontSize: '0.82rem' }}>Monthly payroll receipts will be generated and made available here by your administration.</span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ==========================================================================
            TAB 4: SHIFT POLICY & RULES (Read-Only)
            ========================================================================== */}
        {!loading && !error && activeTab === 'policy' && (
          <div className="modern-content-wrapper">
            <div className="policy-card">
              <h2 className="policy-title">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="16" x2="12" y2="12" />
                  <line x1="12" y1="8" x2="12.01" y2="8" />
                </svg>
                <span>Organization Attendance Rules & Policy</span>
              </h2>

              <div className="policy-rules-list">
                <div className="policy-rule-row">
                  <span className="policy-rule-label">Official Check-In Time</span>
                  <span className="policy-rule-val">{company['Check In Time'] ? company['Check In Time'].slice(0, 5) : '09:00'} IST</span>
                </div>
                <div className="policy-rule-row">
                  <span className="policy-rule-label">Official Check-Out Time</span>
                  <span className="policy-rule-val">{company['Check Out Time'] ? company['Check Out Time'].slice(0, 5) : '18:00'} IST</span>
                </div>
                <div className="policy-rule-row">
                  <span className="policy-rule-label">Minimum Daily Required Hours</span>
                  <span className="policy-rule-val">{company['Required Hours'] || '8.0'} Hours / Day</span>
                </div>
                <div className="policy-rule-row">
                  <span className="policy-rule-label">Allowed Paid Leaves Per Month</span>
                  <span className="policy-rule-val">{company['Leaves Per Month'] || 2} Days / Month</span>
                </div>
                <div className="policy-rule-row">
                  <span className="policy-rule-label">Geofence Boundary Lock</span>
                  <span className="policy-rule-val" style={{ color: company['Geofence Enabled'] ? '#10B981' : '#64748B' }}>
                    {company['Geofence Enabled'] ? 'Enforced (Clock-in restricted to office GPS coordinates)' : 'Not Enforced'}
                  </span>
                </div>
                <div className="policy-rule-row">
                  <span className="policy-rule-label">Authorized Wi-Fi IP Lock</span>
                  <span className="policy-rule-val" style={{ color: company['Office IP'] ? '#10B981' : '#64748B' }}>
                    {company['Office IP'] ? `Active (${company['Office IP']})` : 'Any Network Allowed'}
                  </span>
                </div>
                <div className="policy-rule-row">
                  <span className="policy-rule-label">Organization Contact</span>
                  <span className="policy-rule-val">{company['Contact'] || company['Email'] || 'Contact your administrator'}</span>
                </div>
                <div className="policy-rule-row">
                  <span className="policy-rule-label">Campus / Office Address</span>
                  <span className="policy-rule-val">{company['Address'] || 'Main Campus'}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ==========================================================================
          PAYSLIP DETAIL MODAL (Matching UnifiedAdminPanel Receipt Modal)
          ========================================================================== */}
      {showPayslipModal && selectedPayslip && (
        <div className="modern-modal-overlay" onClick={() => setShowPayslipModal(false)}>
          <div className="modern-modal-container" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '580px' }}>
            <div className="modern-modal-header" style={{ borderBottom: '1px solid #EAEBF2', paddingBottom: '16px' }}>
              <div>
                <h3 className="modal-title" style={{ fontSize: '1.25rem', color: '#322B80' }}>
                  Salary Slip • {getMonthName(selectedPayslip.month)} {selectedPayslip.year}
                </h3>
                <span style={{ fontSize: '0.80rem', color: '#64748B' }}>
                  {companyName} • Confidential Statement
                </span>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setShowPayslipModal(false)}
              >
                &times;
              </button>
            </div>

            <div className="modal-body" style={{ padding: '20px 0' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '18px', background: '#F8FAFC', padding: '14px', borderRadius: '10px' }}>
                <div>
                  <div style={{ fontSize: '0.74rem', color: '#64748B', textTransform: 'uppercase' }}>Employee / Student</div>
                  <div style={{ fontWeight: 700, color: '#1E293B', fontSize: '0.96rem' }}>{studentName}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.74rem', color: '#64748B', textTransform: 'uppercase' }}>Attendance</div>
                  <div style={{ fontWeight: 700, color: '#1E293B', fontSize: '0.96rem' }}>
                    {selectedPayslip.present_days} / {selectedPayslip.working_days} Days
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed #E2E8F0' }}>
                  <span style={{ color: '#475569' }}>Gross Base Salary:</span>
                  <span style={{ fontWeight: 600 }}>{formatCurrency(selectedPayslip.gross_pay)}</span>
                </div>
                {parseFloat(selectedPayslip.lop_deduction || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed #E2E8F0' }}>
                    <span style={{ color: '#EF4444' }}>Loss of Pay (Absence Deduction):</span>
                    <span style={{ fontWeight: 600, color: '#EF4444' }}>- {formatCurrency(selectedPayslip.lop_deduction)}</span>
                  </div>
                )}
                {parseFloat(selectedPayslip.pf_deduction || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed #E2E8F0' }}>
                    <span style={{ color: '#EF4444' }}>Provident Fund (PF):</span>
                    <span style={{ fontWeight: 600, color: '#EF4444' }}>- {formatCurrency(selectedPayslip.pf_deduction)}</span>
                  </div>
                )}
                {parseFloat(selectedPayslip.tax_deduction || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed #E2E8F0' }}>
                    <span style={{ color: '#EF4444' }}>Taxes / Deductions:</span>
                    <span style={{ fontWeight: 600, color: '#EF4444' }}>- {formatCurrency(selectedPayslip.tax_deduction)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0 6px 0', borderTop: '2px solid #E2E8F0', marginTop: '6px' }}>
                  <span style={{ fontWeight: 700, fontSize: '1.05rem', color: '#1E293B' }}>Net Disbursed Pay:</span>
                  <span style={{ fontWeight: 800, fontSize: '1.25rem', color: '#10B981' }}>{formatCurrency(selectedPayslip.net_pay)}</span>
                </div>
              </div>
            </div>

            <div className="modal-footer" style={{ borderTop: '1px solid #EAEBF2', paddingTop: '16px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="card-action-btn"
                onClick={() => window.print()}
              >
                <span>Print Receipt</span>
              </button>
              <button
                type="button"
                className="student-download-statement-btn"
                onClick={() => setShowPayslipModal(false)}
              >
                <span>Close</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

