import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import api from '../../services/api';
import {
  DashboardHouseIcon,
  AttendanceBadgeIcon,
  ScanViewfinderIcon,
  PayrollWalletIcon,
  ShiftSettingsIcon
} from '../../components/CustomNavIcons';
import '../../styles/ams-modern.css';
import AMS from '../../assets/ams2.png';
import { formatTimeIST, formatShiftTime, getLiveTimeIST } from '../../utils/timeUtils';

export default function UserDashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  // Active Sidebar Tab: 'overview' (Dashboard), 'attendance', 'mark-attendance', 'payslips', 'policy'
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [liveTime, setLiveTime] = useState(getLiveTimeIST());

  // Data States
  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  // Search & Filter for Attendance tab
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all', 'present', 'late', 'absent'

  // Mark Attendance Punch States
  const [punching, setPunching] = useState(false);
  const [punchAlert, setPunchAlert] = useState({ text: '', type: '' });
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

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

  // Fetch Dashboard Data
  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.getUserDashboard();
      setDashboardData(data);
    } catch (err) {
      console.error('Failed to load user dashboard:', err);
      setError(err.message || 'Could not fetch your attendance data. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  // Handle Camera for Mark Attendance Tab (only when user opts to open webcam)
  useEffect(() => {
    let stream = null;
    if (cameraActive) {
      navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } })
        .then((s) => {
          stream = s;
          if (videoRef.current) {
            videoRef.current.srcObject = s;
            videoRef.current.play();
          }
        })
        .catch((err) => {
          console.error("Camera access error:", err);
          setPunchAlert({ text: 'Unable to access camera. Please allow camera permissions.', type: 'error' });
          setCameraActive(false);
        });
    } else {
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((t) => t.stop());
        videoRef.current.srcObject = null;
      }
    }

    return () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [cameraActive]);

  // Turn off camera when switching away from mark-attendance tab
  useEffect(() => {
    if (activeTab !== 'mark-attendance') {
      setCameraActive(false);
    }
  }, [activeTab]);

  // Handle Sign Out -> redirect to login with user portal active
  const handleSignOut = () => {
    logout();
    const lastSlug = localStorage.getItem('ams_last_kiosk_slug');
    if (lastSlug) {
      navigate(`/login?portal=user&org=${encodeURIComponent(lastSlug)}`, { replace: true });
    } else {
      navigate('/login?portal=user', { replace: true });
    }
  };

  // Perform Self Punch (Clock In / Clock Out)
  const handlePerformPunch = async (actionType = 'auto') => {
    setPunching(true);
    setPunchAlert({ text: '', type: '' });

    let selfieImage = null;
    if (cameraActive && videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      canvas.getContext('2d').drawImage(video, 0, 0);
      selfieImage = canvas.toDataURL('image/jpeg', 0.85);
    }

    try {
      const res = await api.userPunch(actionType, selfieImage);
      setPunchAlert({
        text: res.message || 'Attendance punch recorded successfully!',
        type: 'success'
      });
      // Refresh real-time dashboard data
      await loadDashboard();
    } catch (err) {
      setPunchAlert({
        text: err.message || 'Failed to record attendance punch. Please retry.',
        type: 'error'
      });
    } finally {
      setPunching(false);
    }
  };

  // Download Attendance Statement (.xlsx)
  const handleDownloadStatement = async () => {
    setDownloading(true);
    try {
      await api.downloadUserAttendance();
    } catch (err) {
      alert(err.message || 'Failed to download attendance statement.');
    } finally {
      setDownloading(false);
    }
  };

  const displayName = dashboardData?.student_name || user?.student_name || user?.name || user?.username || 'Team Member';
  const company = dashboardData?.company || {};
  const companyName = company['Company Name'] || user?.company_name || 'Organization Workspace';
  const todayPunch = dashboardData?.today || {};
  const summary = dashboardData?.summary || {};
  const history = dashboardData?.history || [];
  const payslips = dashboardData?.payslips || [];

  const shiftStart = (company['Check In Time'] || '10:00:00').substring(0, 5);
  const shiftEnd = (company['Check Out Time'] || '18:30:00').substring(0, 5);
  const requiredHours = company['Required Hours'] || '7.0';
  const leavesPerMonth = company['Leaves Per Month'] || '2';

  const hasCheckedIn = todayPunch.in_time && todayPunch.in_time !== '—';
  const hasCheckedOut = todayPunch.out_time && todayPunch.out_time !== '—';

  // Filter Attendance History
  const filteredHistory = history.filter((item) => {
    const dateMatch = item.date ? item.date.toLowerCase().includes(searchQuery.toLowerCase()) : false;
    const statusMatch = item.status ? item.status.toLowerCase().includes(searchQuery.toLowerCase()) : false;
    const dayStatusMatch = item.day_status ? item.day_status.toLowerCase().includes(searchQuery.toLowerCase()) : false;
    const matchesSearch = dateMatch || statusMatch || dayStatusMatch;

    if (statusFilter === 'present') return matchesSearch && (item.status === 'Present' || item.day_status === 'Full Day');
    if (statusFilter === 'late') return matchesSearch && (item.day_status === 'Half Day' || item.day_status === 'Late' || item.status === 'Late');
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

  // Calculate stats
  const totalDays = summary.total_days || history.length || 0;
  const presentDays = summary.present_days || history.filter(h => h.status === 'Present').length || 0;
  const absentDays = summary.absent_days || (totalDays > presentDays ? totalDays - presentDays : 0);
  const attendanceRate = totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : 100;
  const totalHoursLogged = summary.total_hours || (presentDays * parseFloat(requiredHours)).toFixed(1);
  const remainingLeaves = summary.remaining_leaves != null ? summary.remaining_leaves : leavesPerMonth;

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
          <Link
            to="/user/dashboard"
            className="sidebar-brand-link"
            onClick={() => setMobileMenuOpen(false)}
            title="Attendify Portal"
          >
            <img
              src={AMS}
              alt="Attendify"
              className="sidebar-brand-logo"
              style={{ maxHeight: '30px', width: 'auto', objectFit: 'contain' }}
            />
          </Link>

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

        {/* The Exact 5 Required Options on Left */}
        <nav className="sidebar-nav">
          {/* 1. Dashboard */}
          <button
            className={`nav-item ${activeTab === 'overview' ? 'active' : ''}`}
            onClick={() => { setActiveTab('overview'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title="Dashboard"
          >
            <DashboardHouseIcon size={20} />
            <span className="nav-label">Dashboard</span>
          </button>

          {/* 2. Attendance */}
          <button
            className={`nav-item ${activeTab === 'attendance' ? 'active' : ''}`}
            onClick={() => { setActiveTab('attendance'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title="Attendance"
          >
            <AttendanceBadgeIcon size={20} />
            <span className="nav-label">Attendance</span>
          </button>

          {/* 3. Mark Attendance */}
          <button
            className={`nav-item ${activeTab === 'mark-attendance' ? 'active' : ''}`}
            onClick={() => { setActiveTab('mark-attendance'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title="Mark Attendance"
          >
            <ScanViewfinderIcon size={20} />
            <span className="nav-label">Mark Attendance</span>
          </button>

          {/* 4. My Payslips */}
          <button
            className={`nav-item ${activeTab === 'payslips' ? 'active' : ''}`}
            onClick={() => { setActiveTab('payslips'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title="My Payslips"
          >
            <PayrollWalletIcon size={20} />
            <span className="nav-label">My Payslips</span>
          </button>

          {/* 5. Shift Policy */}
          <button
            className={`nav-item ${activeTab === 'policy' ? 'active' : ''}`}
            onClick={() => { setActiveTab('policy'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title="Shift Policy"
          >
            <ShiftSettingsIcon size={20} />
            <span className="nav-label">Shift Policy</span>
          </button>
        </nav>

        {/* Sidebar Footer with Member Identity */}
        <div className="sidebar-footer">
          <div className="tenant-badge" title={displayName}>
            <div className="tenant-avatar" style={{ background: '#7268EA' }}>
              {(displayName[0] || 'U').toUpperCase()}
            </div>
            <div className="tenant-info">
              <div className="name" style={{ maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {displayName}
              </div>
              <div className="slug" style={{ maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {companyName}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* ==========================================================================
          MAIN CONTENT AREA
          ========================================================================== */}
      <div className="modern-main-content">
        {/* Top Header matching Admin Panel */}
        <header className="modern-top-header">
          <div className="header-left">
            <button
              className="mobile-hamburger-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>

            <div className="header-breadcrumb">
              <span className="crumb-root">{companyName}</span>
              <span className="crumb-separator">/</span>
              <span className="crumb-current">
                {activeTab === 'overview' && 'Dashboard'}
                {activeTab === 'attendance' && 'Attendance'}
                {activeTab === 'mark-attendance' && 'Mark Attendance'}
                {activeTab === 'payslips' && 'My Payslips'}
                {activeTab === 'policy' && 'Shift Policy'}
              </span>
            </div>
          </div>

          <div className="header-right">
            {/* Live Clock Badge */}
            <div className="header-live-badge" title="Live India Standard Time">
              <span className="live-pulse-dot" />
              <span>{liveTime} IST</span>
            </div>

            {/* Shift Timings Pill */}
            <div className="header-badge-pill" style={{ display: 'none', mdDisplay: 'flex' }}>
              <span>Shift: {formatShiftTime(shiftStart)} - {formatShiftTime(shiftEnd)}</span>
            </div>

            {/* Punch Status Badge */}
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 14px',
              borderRadius: '20px',
              fontSize: '0.80rem',
              fontWeight: 600,
              background: hasCheckedIn ? '#ECFDF5' : '#FEF2F2',
              color: hasCheckedIn ? '#059669' : '#DC2626',
              border: `1px solid ${hasCheckedIn ? '#A7F3D0' : '#FECACA'}`
            }}>
              <span style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                background: hasCheckedIn ? '#10B981' : '#EF4444'
              }} />
              <span>{hasCheckedIn ? `Clocked In (${formatTimeIST(todayPunch.in_time)})` : 'Not Clocked In'}</span>
            </div>

            {/* Profile & Sign Out Dropdown */}
            <div className="header-user-badge">
              <div className="header-avatar" style={{ background: '#5B50E5' }}>
                {(displayName[0] || 'U').toUpperCase()}
              </div>
              <div className="header-user-info" style={{ display: 'flex', flexDirection: 'column' }}>
                <span className="header-user-name" style={{ fontWeight: 600, fontSize: '0.84rem' }}>{displayName}</span>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Member Portal</span>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="btn-outline"
                style={{
                  padding: '5px 12px',
                  fontSize: '0.78rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  borderRadius: '8px'
                }}
                title="Sign out of Member Dashboard"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" />
                  <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </header>

        {/* Global Error Banner */}
        {error && (
          <div style={{
            margin: '16px 24px 0 24px',
            padding: '12px 18px',
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            borderRadius: '10px',
            color: '#DC2626',
            fontSize: '0.86rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}>
            <span>{error}</span>
            <button
              onClick={loadDashboard}
              style={{
                background: '#DC2626',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '6px',
                padding: '4px 10px',
                fontSize: '0.78rem',
                cursor: 'pointer'
              }}
            >
              Retry
            </button>
          </div>
        )}

        {/* =====================================================================
            TAB 1: DASHBOARD (Overview)
            ===================================================================== */}
        {activeTab === 'overview' && (
          <main className="modern-main">
            {/* Welcome Banner */}
            <div className="dashboard-banner" style={{ marginBottom: '20px' }}>
              <div className="banner-content">
                <span className="banner-badge">Personal Workspace Dashboard</span>
                <h1 className="banner-title">Welcome back, {displayName} 👋</h1>
                <p className="banner-subtitle">
                  Here is your attendance summary, active shift hours, and leave balance for {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}.
                </p>
              </div>
              <div className="banner-action-wrap" style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn-solid-primary"
                  onClick={() => setActiveTab('mark-attendance')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <ScanViewfinderIcon size={16} />
                  <span>Mark Attendance</span>
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={handleDownloadStatement}
                  disabled={downloading}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>{downloading ? 'Downloading...' : 'Export Statement'}</span>
                </button>
              </div>
            </div>

            {/* Top 4 Stat Metric Cards (Exact Admin Grid) */}
            <div className="stats-grid" style={{ marginBottom: '20px' }}>
              {/* Card 1: Attendance Rate */}
              <div className="stat-card">
                <div className="stat-icon-wrap" style={{ background: '#EEF2FF', color: '#5B50E5' }}>
                  <AttendanceBadgeIcon size={22} />
                </div>
                <div className="stat-info">
                  <span className="stat-label">Monthly Attendance Rate</span>
                  <div className="stat-value">{attendanceRate}%</div>
                  <span className="stat-subtext" style={{ color: '#059669' }}>
                    {presentDays} of {totalDays || 1} tracked shifts
                  </span>
                </div>
              </div>

              {/* Card 2: Present Days */}
              <div className="stat-card">
                <div className="stat-icon-wrap" style={{ background: '#ECFDF5', color: '#059669' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                    <polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                </div>
                <div className="stat-info">
                  <span className="stat-label">Days Present</span>
                  <div className="stat-value">{presentDays} Days</div>
                  <span className="stat-subtext" style={{ color: '#64748B' }}>
                    {absentDays} absences recorded
                  </span>
                </div>
              </div>

              {/* Card 3: Total Hours Logged */}
              <div className="stat-card">
                <div className="stat-icon-wrap" style={{ background: '#FFFBEB', color: '#D97706' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                </div>
                <div className="stat-info">
                  <span className="stat-label">Hours Logged</span>
                  <div className="stat-value">{totalHoursLogged} hrs</div>
                  <span className="stat-subtext" style={{ color: '#64748B' }}>
                    Target: {requiredHours} hrs / day
                  </span>
                </div>
              </div>

              {/* Card 4: Leave Balance */}
              <div className="stat-card">
                <div className="stat-icon-wrap" style={{ background: '#F5F3FF', color: '#7C3AED' }}>
                  <ShiftSettingsIcon size={22} />
                </div>
                <div className="stat-info">
                  <span className="stat-label">Monthly Paid Leaves</span>
                  <div className="stat-value">{remainingLeaves} Remaining</div>
                  <span className="stat-subtext" style={{ color: '#64748B' }}>
                    Allowed: {leavesPerMonth} days / month
                  </span>
                </div>
              </div>
            </div>

            {/* Top Row: Attendance Hours Area Chart + Attendance Ratio Donut Gauge */}
            <div className="dashboard-grid-top" style={{ marginBottom: '20px' }}>
              {/* WIDGET 1: Work Hours Trend SVG Chart */}
              <div className="modern-card">
                <div className="card-header-flex">
                  <div>
                    <h3 className="card-title">Daily Work Hours Trend</h3>
                    <p className="card-subtitle">Active logged duration across recent shifts</p>
                  </div>
                  <span className="badge-pill">Shift Performance</span>
                </div>

                <div className="area-chart-container">
                  <svg className="area-svg" viewBox="0 0 650 200">
                    <defs>
                      <linearGradient id="userAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#5B50E5" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="#5B50E5" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    {/* Horizontal Grid lines */}
                    <line x1="40" y1="20" x2="630" y2="20" stroke="#F1F5F9" strokeWidth="1" />
                    <text x="15" y="24" fill="#94A3B8" fontSize="11" fontWeight="500">8h</text>

                    <line x1="40" y1="65" x2="630" y2="65" stroke="#F1F5F9" strokeWidth="1" />
                    <text x="15" y="69" fill="#94A3B8" fontSize="11" fontWeight="500">6h</text>

                    <line x1="40" y1="110" x2="630" y2="110" stroke="#F1F5F9" strokeWidth="1" />
                    <text x="15" y="114" fill="#94A3B8" fontSize="11" fontWeight="500">4h</text>

                    <line x1="40" y1="155" x2="630" y2="155" stroke="#F1F5F9" strokeWidth="1" />
                    <text x="15" y="159" fill="#94A3B8" fontSize="11" fontWeight="500">2h</text>

                    <line x1="40" y1="180" x2="630" y2="180" stroke="#E2E8F0" strokeWidth="1" />
                    <text x="20" y="184" fill="#94A3B8" fontSize="11" fontWeight="500">0</text>

                    {/* Area Fill */}
                    <path
                      d="M 60 145 Q 150 110, 240 125 T 410 95 T 500 70 T 600 65 L 600 180 L 60 180 Z"
                      fill="url(#userAreaGrad)"
                    />

                    {/* Stroke Line Curve */}
                    <path
                      d="M 60 145 Q 150 110, 240 125 T 410 95 T 500 70 T 600 65"
                      fill="none"
                      stroke="#5B50E5"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />

                    {/* Today's Point */}
                    <circle cx="600" cy="65" r="5" fill="#5B50E5" stroke="#FFFFFF" strokeWidth="2.5" />
                    <line x1="600" y1="65" x2="600" y2="180" stroke="#5B50E5" strokeWidth="1.5" strokeDasharray="3 3" />
                  </svg>
                </div>
              </div>

              {/* WIDGET 2: Donut Gauge for Attendance Ratio */}
              <div className="modern-card member-attendance-card">
                <div className="card-header-flex">
                  <div>
                    <h3 className="card-title">Attendance Ratio</h3>
                    <p className="card-subtitle">Month-to-date present vs absent</p>
                  </div>
                  <span className="link-see-all" onClick={() => setActiveTab('attendance')}>View Log</span>
                </div>

                <div className="donut-gauge-wrap">
                  <div className="donut-svg-box">
                    <svg width="180" height="120" viewBox="0 0 180 120">
                      {/* Background track */}
                      <path
                        d="M 25 100 A 65 65 0 0 1 155 100"
                        fill="none"
                        stroke="#F1F5F9"
                        strokeWidth="14"
                        strokeLinecap="round"
                      />
                      {/* Purple Arc (Present) */}
                      {totalDays > 0 && presentDays > 0 && (
                        <path
                          d={presentDays === totalDays
                            ? "M 25 100 A 65 65 0 0 1 155 100"
                            : "M 25 100 A 65 65 0 0 1 130 45"}
                          fill="none"
                          stroke="#5B50E5"
                          strokeWidth="14"
                          strokeLinecap="round"
                        />
                      )}
                      {/* Yellow Arc (Absent) */}
                      {totalDays > 0 && absentDays > 0 && (
                        <path
                          d={presentDays === 0
                            ? "M 25 100 A 65 65 0 0 1 155 100"
                            : "M 136 50 A 65 65 0 0 1 155 100"}
                          fill="none"
                          stroke="#FFB800"
                          strokeWidth="14"
                          strokeLinecap="round"
                        />
                      )}
                    </svg>

                    <div className="donut-center-text">
                      <span className="label">Rate</span>
                      <span className="number">{attendanceRate}%</span>
                    </div>
                  </div>

                  <div className="donut-legend-flex">
                    <div className="legend-item">
                      <span className="dot-indicator" style={{ backgroundColor: '#5B50E5' }}></span>
                      <div>
                        <div className="main">{presentDays} Present</div>
                        <div className="sub">On-time shifts</div>
                      </div>
                    </div>
                    <div className="legend-item">
                      <span className="dot-indicator" style={{ backgroundColor: '#FFB800' }}></span>
                      <div>
                        <div className="main">{absentDays} Absent</div>
                        <div className="sub">Leave / Off</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Today's Punch & Timeline Card */}
            <div className="modern-card" style={{ marginBottom: '20px' }}>
              <div className="card-header-flex">
                <div>
                  <h3 className="card-title">Today's Shift Attendance</h3>
                  <p className="card-subtitle">Assigned Hours: {formatShiftTime(shiftStart)} - {formatShiftTime(shiftEnd)} ({requiredHours} hrs required)</p>
                </div>
                <button
                  type="button"
                  className="btn-solid-primary"
                  onClick={() => setActiveTab('mark-attendance')}
                  style={{ padding: '6px 14px', fontSize: '0.80rem' }}
                >
                  {hasCheckedIn ? (hasCheckedOut ? 'View Punch Details' : 'Clock Out Now') : 'Clock In Now'}
                </button>
              </div>

              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '16px',
                padding: '16px',
                background: '#F8FAFC',
                borderRadius: '12px',
                border: '1px solid #E2E8F0'
              }}>
                <div>
                  <span style={{ fontSize: '0.78rem', color: '#64748B', display: 'block', marginBottom: '4px' }}>Check In</span>
                  <div style={{ fontSize: '1.15rem', fontWeight: 600, color: hasCheckedIn ? '#059669' : '#94A3B8' }}>
                    {formatTimeIST(todayPunch.in_time)}
                  </div>
                  <span style={{ fontSize: '0.74rem', color: '#64748B' }}>
                    {hasCheckedIn ? '✓ Recorded' : 'Pending check-in'}
                  </span>
                </div>

                <div>
                  <span style={{ fontSize: '0.78rem', color: '#64748B', display: 'block', marginBottom: '4px' }}>Check Out</span>
                  <div style={{ fontSize: '1.15rem', fontWeight: 600, color: hasCheckedOut ? '#059669' : '#94A3B8' }}>
                    {formatTimeIST(todayPunch.out_time)}
                  </div>
                  <span style={{ fontSize: '0.74rem', color: '#64748B' }}>
                    {hasCheckedOut ? '✓ Completed' : 'Pending check-out'}
                  </span>
                </div>

                <div>
                  <span style={{ fontSize: '0.78rem', color: '#64748B', display: 'block', marginBottom: '4px' }}>Hours Logged</span>
                  <div style={{ fontSize: '1.15rem', fontWeight: 600, color: '#1E293B' }}>
                    {todayPunch.hours && todayPunch.hours !== '0.0' ? `${todayPunch.hours} hrs` : '—'}
                  </div>
                  <span style={{ fontSize: '0.74rem', color: '#64748B' }}>
                    Target: {requiredHours} hrs
                  </span>
                </div>

                <div>
                  <span style={{ fontSize: '0.78rem', color: '#64748B', display: 'block', marginBottom: '4px' }}>Status</span>
                  <div>
                    <span style={{
                      display: 'inline-block',
                      padding: '4px 10px',
                      borderRadius: '12px',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      background: hasCheckedIn ? '#DCFCE7' : '#F1F5F9',
                      color: hasCheckedIn ? '#166534' : '#64748B'
                    }}>
                      {todayPunch.day_status || (hasCheckedIn ? 'In Progress' : 'Not Punched')}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Recent Attendance Activity Table */}
            <div className="modern-card">
              <div className="card-header-flex">
                <div>
                  <h3 className="card-title">Recent Attendance Activity</h3>
                  <p className="card-subtitle">Your last 5 recorded attendance logs</p>
                </div>
                <span className="link-see-all" onClick={() => setActiveTab('attendance')}>View Complete History →</span>
              </div>

              <div className="modern-table-container">
                <table className="modern-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Check In</th>
                      <th>Check Out</th>
                      <th>Hours</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: 'center', padding: '32px', color: '#64748B' }}>
                          No attendance records found yet. Use "Mark Attendance" to record your first shift punch.
                        </td>
                      </tr>
                    ) : (
                      history.slice(0, 5).map((row, idx) => (
                        <tr key={idx}>
                          <td style={{ fontWeight: 500, color: '#1E293B' }}>{row.date}</td>
                          <td>{formatTimeIST(row.in_time)}</td>
                          <td>{formatTimeIST(row.out_time)}</td>
                          <td>{row.hours ? `${parseFloat(row.hours).toFixed(2)} hrs` : '—'}</td>
                          <td>
                            <span className={`status-pill ${row.status === 'Present' ? 'present' : 'absent'}`}>
                              {row.day_status || row.status || 'Present'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </main>
        )}

        {/* =====================================================================
            TAB 2: ATTENDANCE (History & Statements)
            ===================================================================== */}
        {activeTab === 'attendance' && (
          <main className="modern-main">
            {/* Header Flex */}
            <div className="modern-card" style={{ marginBottom: '20px' }}>
              <div className="card-header-flex">
                <div>
                  <h2 className="card-title" style={{ fontSize: '1.25rem' }}>Attendance History & Timesheets</h2>
                  <p className="card-subtitle">Complete chronological record of your daily check-in, check-out, and active hours.</p>
                </div>
                <button
                  type="button"
                  className="btn-solid-primary"
                  onClick={handleDownloadStatement}
                  disabled={downloading}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>{downloading ? 'Generating Statement...' : 'Download Statement (.xlsx)'}</span>
                </button>
              </div>

              {/* Filters & Search Row */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
                marginTop: '16px',
                paddingTop: '16px',
                borderTop: '1px solid #F1F5F9'
              }}>
                {/* Search Box */}
                <div style={{ position: 'relative', width: '280px', maxWidth: '100%' }}>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#94A3B8"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }}
                  >
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                  <input
                    type="text"
                    placeholder="Search by date or status..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px 8px 36px',
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      fontSize: '0.82rem',
                      outline: 'none',
                      background: '#FFFFFF'
                    }}
                  />
                </div>

                {/* Filter Pills */}
                <div style={{ display: 'flex', gap: '8px' }}>
                  {[
                    { id: 'all', label: 'All Records' },
                    { id: 'present', label: 'Present' },
                    { id: 'late', label: 'Late / Half Day' },
                    { id: 'absent', label: 'Absent' }
                  ].map((filter) => (
                    <button
                      key={filter.id}
                      type="button"
                      onClick={() => setStatusFilter(filter.id)}
                      style={{
                        padding: '6px 14px',
                        borderRadius: '20px',
                        border: '1px solid',
                        borderColor: statusFilter === filter.id ? '#5B50E5' : '#E2E8F0',
                        background: statusFilter === filter.id ? '#5B50E5' : '#FFFFFF',
                        color: statusFilter === filter.id ? '#FFFFFF' : '#64748B',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Attendance Table Card */}
            <div className="modern-card">
              <div className="modern-table-container">
                <table className="modern-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Punch In (IST)</th>
                      <th>Punch Out (IST)</th>
                      <th>Hours Worked</th>
                      <th>Shift Status</th>
                      <th>Compliance / Location</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.length === 0 ? (
                      <tr>
                        <td colSpan="6" style={{ textAlign: 'center', padding: '40px', color: '#64748B' }}>
                          No attendance records matching your search or filter.
                        </td>
                      </tr>
                    ) : (
                      filteredHistory.map((item, idx) => (
                        <tr key={idx}>
                          <td style={{ fontWeight: 600, color: '#1E293B' }}>{item.date}</td>
                          <td>{formatTimeIST(item.in_time)}</td>
                          <td>{formatTimeIST(item.out_time)}</td>
                          <td style={{ fontWeight: 500 }}>
                            {item.hours ? `${parseFloat(item.hours).toFixed(2)} hrs` : '—'}
                          </td>
                          <td>
                            <span className={`status-pill ${item.status === 'Present' ? 'present' : 'absent'}`}>
                              {item.day_status || item.status || 'Present'}
                            </span>
                          </td>
                          <td>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '0.76rem',
                              color: '#059669',
                              fontWeight: 500
                            }}>
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                              <span>{item.location_status || 'Verified'}</span>
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </main>
        )}

        {/* =====================================================================
            TAB 3: MARK ATTENDANCE (Clock In / Clock Out Station)
            ===================================================================== */}
        {activeTab === 'mark-attendance' && (
          <main className="modern-main">
            {/* Station Header */}
            <div className="modern-card" style={{ marginBottom: '20px', textAlign: 'center', padding: '30px 20px' }}>
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 16px',
                background: '#EEF2FF',
                color: '#5B50E5',
                borderRadius: '20px',
                fontSize: '0.82rem',
                fontWeight: 600,
                marginBottom: '12px'
              }}>
                <ScanViewfinderIcon size={16} />
                <span>Contactless Self-Service Punch Terminal</span>
              </div>

              <h1 style={{ fontSize: '1.6rem', fontWeight: 700, color: '#1E1B4B', margin: '0 0 6px 0' }}>
                Mark Daily Attendance
              </h1>
              <p style={{ fontSize: '0.86rem', color: '#64748B', maxWidth: '540px', margin: '0 auto 20px auto' }}>
                Record your official check-in and check-out punches. Attendance timestamps are synchronized with Indian Standard Time (IST).
              </p>

              {/* Big Digital Clock Display */}
              <div style={{
                display: 'inline-block',
                background: '#1E1B4B',
                color: '#FFFFFF',
                padding: '16px 36px',
                borderRadius: '16px',
                boxShadow: '0 8px 24px rgba(30, 27, 75, 0.12)',
                marginBottom: '24px'
              }}>
                <div style={{
                  fontSize: '2.4rem',
                  fontFamily: 'monospace',
                  fontWeight: 700,
                  letterSpacing: '2px',
                  color: '#60A5FA'
                }}>
                  {liveTime}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'rgba(255, 255, 255, 0.72)', marginTop: '4px' }}>
                  {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                </div>
              </div>

              {/* Feedback Alert */}
              {punchAlert.text && (
                <div style={{
                  maxWidth: '500px',
                  margin: '0 auto 20px auto',
                  padding: '12px 18px',
                  borderRadius: '10px',
                  background: punchAlert.type === 'success' ? '#ECFDF5' : '#FEF2F2',
                  border: `1px solid ${punchAlert.type === 'success' ? '#86EFAC' : '#FECACA'}`,
                  color: punchAlert.type === 'success' ? '#047857' : '#DC2626',
                  fontSize: '0.86rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px'
                }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    {punchAlert.type === 'success' ? (
                      <polyline points="20 6 9 17 4 12" />
                    ) : (
                      <>
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </>
                    )}
                  </svg>
                  <span>{punchAlert.text}</span>
                </div>
              )}

              {/* Main Punch Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', flexWrap: 'wrap', marginBottom: '20px' }}>
                {/* Clock In Button */}
                <button
                  type="button"
                  disabled={punching || hasCheckedIn}
                  onClick={() => handlePerformPunch('checkin')}
                  style={{
                    padding: '14px 28px',
                    borderRadius: '12px',
                    border: 'none',
                    background: hasCheckedIn ? '#E2E8F0' : '#10B981',
                    color: hasCheckedIn ? '#94A3B8' : '#FFFFFF',
                    fontSize: '0.96rem',
                    fontWeight: 600,
                    cursor: hasCheckedIn ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '10px',
                    boxShadow: hasCheckedIn ? 'none' : '0 4px 14px rgba(16, 185, 129, 0.35)',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                    <polyline points="10 17 15 12 10 7" />
                    <line x1="15" y1="12" x2="3" y2="12" />
                  </svg>
                  <span>{hasCheckedIn ? 'Clocked In' : (punching ? 'Recording Punch...' : 'Clock In Now')}</span>
                </button>

                {/* Clock Out Button */}
                <button
                  type="button"
                  disabled={punching || !hasCheckedIn || hasCheckedOut}
                  onClick={() => handlePerformPunch('checkout')}
                  style={{
                    padding: '14px 28px',
                    borderRadius: '12px',
                    border: 'none',
                    background: !hasCheckedIn || hasCheckedOut ? '#E2E8F0' : '#5B50E5',
                    color: !hasCheckedIn || hasCheckedOut ? '#94A3B8' : '#FFFFFF',
                    fontSize: '0.96rem',
                    fontWeight: 600,
                    cursor: !hasCheckedIn || hasCheckedOut ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '10px',
                    boxShadow: !hasCheckedIn || hasCheckedOut ? 'none' : '0 4px 14px rgba(91, 80, 229, 0.35)',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  <span>{hasCheckedOut ? 'Clocked Out' : (punching ? 'Recording Punch...' : 'Clock Out Now')}</span>
                </button>
              </div>

              {/* Optional Camera Selfie Verification */}
              <div style={{ marginTop: '20px', borderTop: '1px solid #F1F5F9', paddingTop: '18px' }}>
                <button
                  type="button"
                  onClick={() => setCameraActive(!cameraActive)}
                  style={{
                    background: 'none',
                    border: '1px solid #E2E8F0',
                    borderRadius: '8px',
                    padding: '6px 14px',
                    color: '#64748B',
                    fontSize: '0.80rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                    <circle cx="12" cy="13" r="4" />
                  </svg>
                  <span>{cameraActive ? 'Hide Selfie Verification Camera' : 'Attach Biometric Selfie Snapshot'}</span>
                </button>

                {cameraActive && (
                  <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <div style={{
                      position: 'relative',
                      width: '320px',
                      height: '240px',
                      background: '#000',
                      borderRadius: '12px',
                      overflow: 'hidden',
                      border: '2px solid #5B50E5'
                    }}>
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                      <canvas ref={canvasRef} style={{ display: 'none' }} />
                      <div style={{
                        position: 'absolute',
                        top: '10px',
                        left: '10px',
                        padding: '4px 10px',
                        background: 'rgba(0,0,0,0.6)',
                        color: '#FFF',
                        borderRadius: '12px',
                        fontSize: '0.72rem'
                      }}>
                        Live Camera
                      </div>
                    </div>
                    <span style={{ fontSize: '0.76rem', color: '#64748B', marginTop: '8px' }}>
                      Position face inside view. Clicking Clock In/Out will snapshot this selfie for supervisor review.
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Today's Punch Information Grid */}
            <div className="modern-card">
              <h3 className="card-title" style={{ marginBottom: '14px' }}>Shift Details & Today's Punch Log</h3>
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '16px'
              }}>
                <div style={{ padding: '14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                  <span style={{ fontSize: '0.74rem', color: '#64748B', display: 'block' }}>Date</span>
                  <span style={{ fontSize: '0.94rem', fontWeight: 600, color: '#1E293B' }}>{todayPunch.date || liveTime.split(' ')[0]}</span>
                </div>
                <div style={{ padding: '14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                  <span style={{ fontSize: '0.74rem', color: '#64748B', display: 'block' }}>Assigned Shift Hours</span>
                  <span style={{ fontSize: '0.94rem', fontWeight: 600, color: '#1E293B' }}>{formatShiftTime(shiftStart)} - {formatShiftTime(shiftEnd)}</span>
                </div>
                <div style={{ padding: '14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                  <span style={{ fontSize: '0.74rem', color: '#64748B', display: 'block' }}>Check In Timestamp</span>
                  <span style={{ fontSize: '0.94rem', fontWeight: 600, color: hasCheckedIn ? '#059669' : '#94A3B8' }}>{formatTimeIST(todayPunch.in_time)}</span>
                </div>
                <div style={{ padding: '14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                  <span style={{ fontSize: '0.74rem', color: '#64748B', display: 'block' }}>Check Out Timestamp</span>
                  <span style={{ fontSize: '0.94rem', fontWeight: 600, color: hasCheckedOut ? '#059669' : '#94A3B8' }}>{formatTimeIST(todayPunch.out_time)}</span>
                </div>
                <div style={{ padding: '14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                  <span style={{ fontSize: '0.74rem', color: '#64748B', display: 'block' }}>Day Status</span>
                  <span style={{ fontSize: '0.94rem', fontWeight: 600, color: '#5B50E5' }}>{todayPunch.day_status || (hasCheckedIn ? 'Full Day' : 'Absent')}</span>
                </div>
              </div>
            </div>
          </main>
        )}

        {/* =====================================================================
            TAB 4: MY PAYSLIPS (Compensation & Statements)
            ===================================================================== */}
        {activeTab === 'payslips' && (
          <main className="modern-main">
            <div className="modern-card" style={{ marginBottom: '20px' }}>
              <div className="card-header-flex">
                <div>
                  <h2 className="card-title" style={{ fontSize: '1.25rem' }}>My Payslips & Compensation</h2>
                  <p className="card-subtitle">Monthly salary slips, working day computations, and deduction itemization.</p>
                </div>
                <button
                  type="button"
                  className="btn-solid-primary"
                  onClick={handleDownloadStatement}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>Download Annual Statement</span>
                </button>
              </div>
            </div>

            {/* Payslips Table Card */}
            <div className="modern-card">
              <div className="modern-table-container">
                <table className="modern-table">
                  <thead>
                    <tr>
                      <th>Pay Period</th>
                      <th>Working Days</th>
                      <th>Present Days</th>
                      <th>Gross Pay</th>
                      <th>Deductions</th>
                      <th>Net Payable</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payslips.length === 0 ? (
                      <tr>
                        <td colSpan="8" style={{ textAlign: 'center', padding: '40px', color: '#64748B' }}>
                          <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: '#EEF2FF', color: '#5B50E5', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: '12px' }}>
                            <PayrollWalletIcon size={24} />
                          </div>
                          <h4 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', marginBottom: '4px' }}>
                            No Payslips Finalized Yet
                          </h4>
                          <p style={{ fontSize: '0.82rem', color: '#64748B', maxWidth: '380px', margin: '0 auto' }}>
                            Monthly compensation slips will appear here once payroll is finalized by your organization administrator.
                          </p>
                        </td>
                      </tr>
                    ) : (
                      payslips.map((slip, idx) => (
                        <tr key={idx}>
                          <td style={{ fontWeight: 600, color: '#1E293B' }}>
                            {getMonthName(slip.month)} {slip.year}
                          </td>
                          <td>{slip.working_days || 26} Days</td>
                          <td style={{ color: '#059669', fontWeight: 500 }}>{slip.present_days || 0} Days</td>
                          <td>{formatCurrency(slip.gross_pay || 0)}</td>
                          <td style={{ color: '#DC2626' }}>
                            {formatCurrency((slip.lop_deduction || 0) + (slip.pf_deduction || 0) + (slip.tax_deduction || 0))}
                          </td>
                          <td style={{ fontWeight: 700, color: '#1E293B' }}>
                            {formatCurrency(slip.net_pay || 0)}
                          </td>
                          <td>
                            <span style={{
                              display: 'inline-block',
                              padding: '3px 8px',
                              borderRadius: '12px',
                              fontSize: '0.74rem',
                              fontWeight: 600,
                              background: '#ECFDF5',
                              color: '#059669'
                            }}>
                              {slip.status || 'Paid'}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn-outline"
                              onClick={() => { setSelectedPayslip(slip); setShowPayslipModal(true); }}
                              style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                            >
                              View Slip
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </main>
        )}

        {/* =====================================================================
            TAB 5: SHIFT POLICY (Guidelines & Entitlements)
            ===================================================================== */}
        {activeTab === 'policy' && (
          <main className="modern-main">
            <div className="modern-card" style={{ marginBottom: '20px' }}>
              <div className="card-header-flex">
                <div>
                  <h2 className="card-title" style={{ fontSize: '1.25rem' }}>Shift Policy & Attendance Rules</h2>
                  <p className="card-subtitle">Official shift timings, grace periods, leave quotas, and work standards configured for {companyName}.</p>
                </div>
                <div style={{
                  padding: '6px 14px',
                  borderRadius: '20px',
                  background: '#EEF2FF',
                  color: '#5B50E5',
                  fontSize: '0.80rem',
                  fontWeight: 600
                }}>
                  Active Organization Policy
                </div>
              </div>
            </div>

            {/* Policy Grid of 6 Modern Cards */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '16px'
            }}>
              {/* Policy 1: Shift Timings */}
              <div className="modern-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#EEF2FF', color: '#5B50E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                  </div>
                  <h3 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                    Assigned Shift Timings
                  </h3>
                </div>
                <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: '0 0 12px 0' }}>
                  Standard daily working schedule configured by your organization:
                </p>
                <div style={{ background: '#F8FAFC', padding: '10px 14px', borderRadius: '8px', fontSize: '0.82rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ color: '#64748B' }}>Shift Start (Check In):</span>
                    <strong style={{ color: '#1E293B' }}>{formatShiftTime(shiftStart)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ color: '#64748B' }}>Shift End (Check Out):</span>
                    <strong style={{ color: '#1E293B' }}>{formatShiftTime(shiftEnd)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#64748B' }}>Required Active Hours:</span>
                    <strong style={{ color: '#5B50E5' }}>{requiredHours} Hours / Day</strong>
                  </div>
                </div>
              </div>

              {/* Policy 2: Grace Period */}
              <div className="modern-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                    </svg>
                  </div>
                  <h3 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                    Grace Period & Punctuality
                  </h3>
                </div>
                <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: 0 }}>
                  A <strong>15-minute grace window</strong> is permitted after the scheduled shift start ({formatShiftTime(shiftStart)}). Check-ins logged after the grace threshold are marked as <strong>Late Arrival</strong> in the administrative attendance log.
                </p>
              </div>

              {/* Policy 3: Half-Day Rule */}
              <div className="modern-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#ECFDF5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                      <line x1="16" y1="2" x2="16" y2="6" />
                      <line x1="8" y1="2" x2="8" y2="6" />
                      <line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                  </div>
                  <h3 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                    Half-Day Minimum Hours
                  </h3>
                </div>
                <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: 0 }}>
                  A minimum of <strong>4.0 active working hours</strong> is mandatory to qualify for Half-Day attendance credit. Shifts logged with less than 4 hours without prior approval are considered <strong>Absent</strong>.
                </p>
              </div>

              {/* Policy 4: Leave Quota */}
              <div className="modern-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#F5F3FF', color: '#7C3AED', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <ShiftSettingsIcon size={20} />
                  </div>
                  <h3 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                    Monthly Paid Leaves
                  </h3>
                </div>
                <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: '0 0 10px 0' }}>
                  Your organization allocates <strong>{leavesPerMonth} paid leaves</strong> per calendar month.
                </p>
                <div style={{ background: '#F8FAFC', padding: '8px 12px', borderRadius: '8px', fontSize: '0.80rem', color: '#64748B' }}>
                  Unapproved absences exceeding the monthly quota reflect as Loss of Pay (LOP) deductions in monthly salary processing.
                </div>
              </div>

              {/* Policy 5: Geofencing & Location Verification */}
              <div className="modern-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#EEF2FF', color: '#5B50E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 2a8 8 0 0 0-8 8c0 5.25 8 12 8 12s8-6.75 8-12a8 8 0 0 0-8-8z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                  </div>
                  <h3 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                    Geofencing & Security
                  </h3>
                </div>
                <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: 0 }}>
                  Attendance punches must originate within the designated workspace geofence perimeter or authorized company network. Tampering or spoofing locations is strictly flagged.
                </p>
              </div>

              {/* Policy 6: HR & Support Helpdesk */}
              <div className="modern-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#F1F5F9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                      <polyline points="22,6 12,13 2,6" />
                    </svg>
                  </div>
                  <h3 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                    HR & Support Desk
                  </h3>
                </div>
                <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: '0 0 10px 0' }}>
                  Need shifts adjusted or have payroll queries? Contact your workspace administration:
                </p>
                <div style={{ background: '#F8FAFC', padding: '10px 14px', borderRadius: '8px', fontSize: '0.80rem' }}>
                  <div style={{ marginBottom: '4px' }}>
                    <span style={{ color: '#64748B' }}>Email: </span>
                    <strong style={{ color: '#1E293B' }}>{company.Email || 'hr@attendify.local'}</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748B' }}>Contact: </span>
                    <strong style={{ color: '#1E293B' }}>{company.Contact || '+91 (0) 98765 43210'}</strong>
                  </div>
                </div>
              </div>
            </div>
          </main>
        )}
      </div>

      {/* =====================================================================
          DETAILED PAYSLIP MODAL
          ===================================================================== */}
      {showPayslipModal && selectedPayslip && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '16px'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            maxWidth: '560px',
            width: '100%',
            padding: '24px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
            maxHeight: '90vh',
            overflowY: 'auto'
          }}>
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid #E2E8F0', paddingBottom: '16px', marginBottom: '16px' }}>
              <div>
                <span style={{ fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '1px', color: '#5B50E5', fontWeight: 700 }}>
                  Official Salary Slip
                </span>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#1E1B4B', margin: '4px 0 0 0' }}>
                  {getMonthName(selectedPayslip.month)} {selectedPayslip.year}
                </h3>
                <span style={{ fontSize: '0.82rem', color: '#64748B' }}>{companyName}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPayslipModal(false)}
                style={{ background: 'none', border: 'none', fontSize: '1.4rem', cursor: 'pointer', color: '#94A3B8' }}
              >
                ×
              </button>
            </div>

            {/* Member Details */}
            <div style={{ background: '#F8FAFC', padding: '12px 16px', borderRadius: '10px', marginBottom: '16px', fontSize: '0.82rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ color: '#64748B' }}>Member Name:</span>
                <strong style={{ color: '#1E293B' }}>{displayName}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ color: '#64748B' }}>Present Days:</span>
                <strong style={{ color: '#059669' }}>{selectedPayslip.present_days} of {selectedPayslip.working_days} Days</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748B' }}>Status:</span>
                <strong style={{ color: '#059669' }}>{selectedPayslip.status || 'Paid'}</strong>
              </div>
            </div>

            {/* Earnings & Deductions Breakdown */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
              {/* Earnings */}
              <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#059669', display: 'block', marginBottom: '8px' }}>
                  EARNINGS
                </span>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.80rem', marginBottom: '4px' }}>
                  <span style={{ color: '#64748B' }}>Base Salary</span>
                  <span>{formatCurrency(selectedPayslip.base_salary || selectedPayslip.gross_pay)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.80rem', marginBottom: '4px' }}>
                  <span style={{ color: '#64748B' }}>HRA</span>
                  <span>{formatCurrency(selectedPayslip.hra || 0)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.80rem', borderTop: '1px solid #E2E8F0', paddingTop: '6px', marginTop: '6px' }}>
                  <strong>Gross Pay</strong>
                  <strong style={{ color: '#1E293B' }}>{formatCurrency(selectedPayslip.gross_pay)}</strong>
                </div>
              </div>

              {/* Deductions */}
              <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#DC2626', display: 'block', marginBottom: '8px' }}>
                  DEDUCTIONS
                </span>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.80rem', marginBottom: '4px' }}>
                  <span style={{ color: '#64748B' }}>Loss of Pay (LOP)</span>
                  <span>{formatCurrency(selectedPayslip.lop_deduction || 0)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.80rem', marginBottom: '4px' }}>
                  <span style={{ color: '#64748B' }}>Provident Fund / Tax</span>
                  <span>{formatCurrency((selectedPayslip.pf_deduction || 0) + (selectedPayslip.tax_deduction || 0))}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.80rem', borderTop: '1px solid #E2E8F0', paddingTop: '6px', marginTop: '6px' }}>
                  <strong>Total Deductions</strong>
                  <strong style={{ color: '#DC2626' }}>
                    {formatCurrency((selectedPayslip.lop_deduction || 0) + (selectedPayslip.pf_deduction || 0) + (selectedPayslip.tax_deduction || 0))}
                  </strong>
                </div>
              </div>
            </div>

            {/* Net Salary Row */}
            <div style={{
              background: '#EEF2FF',
              border: '1px solid #C7D2FE',
              borderRadius: '10px',
              padding: '14px 18px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '20px'
            }}>
              <div>
                <span style={{ fontSize: '0.78rem', color: '#4338CA', display: 'block' }}>Net Salary Credited</span>
                <strong style={{ fontSize: '1.35rem', color: '#1E1B4B' }}>{formatCurrency(selectedPayslip.net_pay)}</strong>
              </div>
              <span style={{ padding: '4px 12px', background: '#10B981', color: '#FFF', borderRadius: '20px', fontSize: '0.76rem', fontWeight: 600 }}>
                Verified
              </span>
            </div>

            {/* Modal Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn-outline"
                onClick={() => window.print()}
              >
                Print Slip
              </button>
              <button
                type="button"
                className="btn-solid-primary"
                onClick={() => setShowPayslipModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
