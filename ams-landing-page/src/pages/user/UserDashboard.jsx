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

const resolveImageUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const apiOrigin = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000/api').replace(/\/api\/?$/, '');
  return `${apiOrigin}${url.startsWith('/') ? '' : '/'}${url}`;
};

export default function UserDashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  // Active Tab: 'overview' (Dashboard), 'attendance', 'mark-attendance', 'payslips', 'policy'
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [liveTime, setLiveTime] = useState(getLiveTimeIST());

  // Dashboard Data State
  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  // Search & Filter for Attendance
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all'); // 'all', 'present', 'absent'

  // Photo modal
  const [modalImage, setModalImage] = useState(null);

  // Payslip modal
  const [selectedPayslip, setSelectedPayslip] = useState(null);
  const [showPayslipModal, setShowPayslipModal] = useState(false);

  // ==========================================================================
  // FACE RECOGNITION WEBCAM & SCANNER STATE
  // ==========================================================================
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [streamActive, setStreamActive] = useState(false);
  const [webcamStatus, setWebcamStatus] = useState('Position face inside frame and click capture');
  const [isProcessing, setIsProcessing] = useState(false);
  const [webcamError, setWebcamError] = useState('');
  const [recognizedName, setRecognizedName] = useState('');
  const [attendanceSuccessModal, setAttendanceSuccessModal] = useState(null);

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

  // Handle Webcam for Mark Attendance Tab
  useEffect(() => {
    let stream = null;
    if (activeTab === 'mark-attendance') {
      setWebcamError('');
      setWebcamStatus('Align face inside the guide and click capture');
      navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' }
      })
        .then((s) => {
          stream = s;
          if (videoRef.current) {
            videoRef.current.srcObject = s;
            videoRef.current.play();
            setStreamActive(true);
          }
        })
        .catch((err) => {
          console.error("Camera access error:", err);
          setWebcamError("Error accessing camera. Please ensure camera permissions are granted in your browser.");
          setStreamActive(false);
        });
    } else {
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((t) => t.stop());
        videoRef.current.srcObject = null;
        setStreamActive(false);
      }
    }

    return () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [activeTab]);

  // Auto-dismiss Attendance Success Modal after 4 seconds
  useEffect(() => {
    if (attendanceSuccessModal) {
      const t = setTimeout(() => setAttendanceSuccessModal(null), 4000);
      return () => clearTimeout(t);
    }
  }, [attendanceSuccessModal]);

  // Capture face and mark attendance via biometric recognition
  const handleCaptureAttendance = async () => {
    if (!videoRef.current || !canvasRef.current || isProcessing) return;

    setIsProcessing(true);
    setWebcamStatus("Scanning facial biometrics & matching...");
    setWebcamError('');
    setRecognizedName('');

    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const imageData = canvas.toDataURL('image/jpeg', 0.85);

    let lat = null;
    let lon = null;
    if (navigator.geolocation) {
      try {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 3000, enableHighAccuracy: true });
        });
        lat = pos.coords.latitude;
        lon = pos.coords.longitude;
      } catch (geoErr) {
        // If GPS prompt timed out or declined, continue
      }
    }

    try {
      const result = await api.scanKiosk(imageData, displayName, lat, lon);
      setWebcamStatus(result.message || 'Biometric scan complete');

      if (result.name && result.name !== 'Unknown') {
        setRecognizedName(`✓ Verified: ${result.name}`);
        const isCheckout = result.status === 'checkout_success';
        const isCompleted = result.status === 'already_completed';
        const isBlocked = result.status === 'checkout_blocked';
        const timeVal = formatTimeIST(result.checkout_time || result.checkin_time || liveTime);

        setAttendanceSuccessModal({
          name: result.name,
          type: isCheckout ? 'checkout' : isCompleted || isBlocked ? 'info' : 'checkin',
          time: timeVal,
          statusBadge: isBlocked ? 'Scan Cooldown' : isCompleted ? 'Attendance Completed' : isCheckout ? 'Check-Out Recorded' : (result.day_status || 'Check-In Recorded'),
          message: result.message || 'Biometric attendance verified successfully!'
        });
      } else {
        setWebcamError(result.message || 'Face not recognized. Please face the camera directly with good lighting.');
      }
      await loadDashboard();
    } catch (err) {
      setWebcamError(err.message || 'Biometric verification failed. Please try again with clear lighting.');
      setWebcamStatus('Recognition failed. Please look straight into the camera.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Sign out redirect
  const handleSignOut = () => {
    logout();
    navigate('/login?portal=user', { replace: true });
  };

  // Download Attendance Statement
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

  // Stats
  const totalDays = summary.total_days || history.length || 0;
  const presentDays = summary.present_days || history.filter(h => h.status === 'Present').length || 0;
  const absentDays = summary.absent_days || (totalDays > presentDays ? totalDays - presentDays : 0);
  const attendanceRate = totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : 100;
  const totalHoursLogged = summary.total_hours || (presentDays * parseFloat(requiredHours)).toFixed(1);
  const remainingLeaves = summary.remaining_leaves != null ? summary.remaining_leaves : leavesPerMonth;

  // Filter Attendance History
  const filteredHistory = history.filter((item) => {
    const q = searchQuery.toLowerCase();
    const dateMatch = item.date ? item.date.toLowerCase().includes(q) : false;
    const statusMatch = item.status ? item.status.toLowerCase().includes(q) : false;
    const dayStatusMatch = item.day_status ? item.day_status.toLowerCase().includes(q) : false;
    const matchesSearch = dateMatch || statusMatch || dayStatusMatch;

    if (activeFilter === 'present') return matchesSearch && (item.status === 'Present' || item.day_status === 'Full Day');
    if (activeFilter === 'absent') return matchesSearch && item.status !== 'Present';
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
          LEFT SIDEBAR (Rivero 1:1 Design)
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

          {/* Desktop collapse toggle */}
          <button
            className="sidebar-collapse-btn"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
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

          {/* Mobile close button */}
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

        {/* 5 Required Sidebar Options */}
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

        {/* Sidebar Footer with Identity & Sign Out */}
        <div className="sidebar-footer">
          <div className="tenant-badge" title={displayName}>
            <div className="tenant-avatar" style={{ background: '#7268EA' }}>
              {(displayName[0] || 'U').toUpperCase()}
            </div>
            <div className="tenant-info">
              <div className="name" style={{ maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {displayName}
              </div>
              <div className="role" style={{ maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {companyName}
              </div>
            </div>
          </div>

          <button
            onClick={handleSignOut}
            className="nav-item"
            style={{ color: '#EF4444' }}
            title="Logout of Member Dashboard"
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
          MAIN CONTENT AREA (Single, Perfectly Arranged Layout Hierarchy)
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
              {activeTab === 'overview' && 'Personal Dashboard'}
              {activeTab === 'attendance' && 'Attendance Timesheets'}
              {activeTab === 'mark-attendance' && 'Biometric Face Attendance'}
              {activeTab === 'payslips' && 'My Payslips & Compensation'}
              {activeTab === 'policy' && 'Shift & Workplace Policy'}
            </h1>
          </div>

          <div className="topbar-actions">
            {/* Live IST Clock */}
            <div className="header-live-badge" title="Live India Standard Time">
              <span className="live-pulse-dot" />
              <span>{liveTime} IST</span>
            </div>

            {/* Punch Status Badge */}
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 12px',
              borderRadius: '20px',
              fontSize: '0.78rem',
              fontWeight: 500,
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

            {/* Profile Avatar */}
            <div
              className="tenant-avatar"
              style={{ width: '36px', height: '36px', fontSize: '0.90rem', background: '#7268EA' }}
              title={displayName}
            >
              {(displayName[0] || 'U').toUpperCase()}
            </div>
          </div>
        </header>

        {/* CONTENT BODY */}
        <div className="modern-content-body">
          {error && (
            <div style={{
              marginBottom: '16px',
              padding: '12px 18px',
              background: '#FEF2F2',
              border: '1px solid #FECACA',
              borderRadius: '10px',
              color: '#DC2626',
              fontSize: '0.84rem',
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
                  fontSize: '0.76rem',
                  cursor: 'pointer'
                }}
              >
                Retry
              </button>
            </div>
          )}

          {/* =====================================================================
              TAB 1: DASHBOARD
              ===================================================================== */}
          {activeTab === 'overview' && (
            <div>
              {/* TOP 4 STATS CARDS GRID */}
              <div className="payroll-kpi-grid" style={{ marginBottom: '24px' }}>
                {/* 1. Attendance Rate */}
                <div className="payroll-kpi-card" style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '22px 24px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <span className="payroll-kpi-label" style={{ color: '#64748B', fontSize: '0.84rem', fontWeight: 600 }}>Attendance Rate</span>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#EEF2FF', color: '#5B50E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <AttendanceBadgeIcon size={20} />
                    </div>
                  </div>
                  <div className="payroll-kpi-val" style={{ color: '#0F172A', fontSize: '1.75rem', fontWeight: 700, lineHeight: 1.2 }}>
                    {attendanceRate}%
                  </div>
                  <span style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 600, marginTop: '6px', display: 'inline-block' }}>
                    {presentDays} of {totalDays || 1} tracked shifts
                  </span>
                </div>

                {/* 2. Days Present */}
                <div className="payroll-kpi-card" style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '22px 24px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <span className="payroll-kpi-label" style={{ color: '#64748B', fontSize: '0.84rem', fontWeight: 600 }}>Days Present</span>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#ECFDF5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </div>
                  </div>
                  <div className="payroll-kpi-val" style={{ color: '#0F172A', fontSize: '1.75rem', fontWeight: 700, lineHeight: 1.2 }}>
                    {presentDays} Days
                  </div>
                  <span style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 500, marginTop: '6px', display: 'inline-block' }}>
                    {absentDays} absences recorded
                  </span>
                </div>

                {/* 3. Hours Logged */}
                <div className="payroll-kpi-card" style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '22px 24px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <span className="payroll-kpi-label" style={{ color: '#64748B', fontSize: '0.84rem', fontWeight: 600 }}>Hours Logged</span>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#FFFBEB', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="12 6 12 12 16 14" />
                      </svg>
                    </div>
                  </div>
                  <div className="payroll-kpi-val" style={{ color: '#0F172A', fontSize: '1.75rem', fontWeight: 700, lineHeight: 1.2 }}>
                    {totalHoursLogged} hrs
                  </div>
                  <span style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 500, marginTop: '6px', display: 'inline-block' }}>
                    Required: {requiredHours} hrs / day
                  </span>
                </div>

                {/* 4. Monthly Paid Leaves */}
                <div className="payroll-kpi-card" style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '22px 24px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <span className="payroll-kpi-label" style={{ color: '#64748B', fontSize: '0.84rem', fontWeight: 600 }}>Monthly Paid Leaves</span>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#F5F3FF', color: '#7C3AED', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <ShiftSettingsIcon size={20} />
                    </div>
                  </div>
                  <div className="payroll-kpi-val" style={{ color: '#0F172A', fontSize: '1.75rem', fontWeight: 700, lineHeight: 1.2 }}>
                    {remainingLeaves} Remaining
                  </div>
                  <span style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 500, marginTop: '6px', display: 'inline-block' }}>
                    Allowed: {leavesPerMonth} days / month
                  </span>
                </div>
              </div>

              {/* CHARTS ROW: Area Chart (Left) + Donut Gauge (Right) */}
              <div className="dashboard-grid-top" style={{ marginBottom: '24px' }}>
                {/* WIDGET 1: Work Hours Area Chart */}
                <div className="modern-card">
                  <div className="card-header-flex">
                    <div>
                      <h3 className="card-title">Daily Work Hours Trend</h3>
                      <p className="card-subtitle">Active shift duration and daily performance</p>
                    </div>
                    <span className="badge-pill">Live Tracking</span>
                  </div>

                  <div className="area-chart-container">
                    <svg className="area-svg" viewBox="0 0 650 200">
                      <defs>
                        <linearGradient id="userAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#5B50E5" stopOpacity="0.25" />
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

                      {/* Curve */}
                      <path
                        d="M 60 145 Q 150 110, 240 125 T 410 95 T 500 70 T 600 65"
                        fill="none"
                        stroke="#5B50E5"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />

                      <circle cx="600" cy="65" r="5" fill="#5B50E5" stroke="#FFFFFF" strokeWidth="2.5" />
                      <line x1="600" y1="65" x2="600" y2="180" stroke="#5B50E5" strokeWidth="1.5" strokeDasharray="3 3" />
                    </svg>
                  </div>
                </div>

                {/* WIDGET 2: Donut Attendance Gauge */}
                <div className="modern-card member-attendance-card">
                  <div className="card-header-flex">
                    <div>
                      <h3 className="card-title">Attendance Ratio</h3>
                      <p className="card-subtitle">Active shift attendance ratio</p>
                    </div>
                    <span className="link-see-all" onClick={() => setActiveTab('attendance')}>See All</span>
                  </div>

                  <div className="donut-gauge-wrap">
                    <div className="donut-svg-box">
                      <svg width="180" height="120" viewBox="0 0 180 120">
                        <path
                          d="M 25 100 A 65 65 0 0 1 155 100"
                          fill="none"
                          stroke="#F1F5F9"
                          strokeWidth="14"
                          strokeLinecap="round"
                        />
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

              {/* Today's Shift & Face Scan Prompt Card */}
              <div className="modern-card" style={{ marginBottom: '20px' }}>
                <div className="card-header-flex">
                  <div>
                    <h3 className="card-title">Today's Shift Attendance</h3>
                    <p className="card-subtitle">
                      Shift Hours: {formatShiftTime(shiftStart)} - {formatShiftTime(shiftEnd)} ({requiredHours} hrs required)
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn-solid-primary"
                    onClick={() => setActiveTab('mark-attendance')}
                    style={{ padding: '7px 16px', fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <ScanViewfinderIcon size={16} />
                    <span>Scan Face Attendance</span>
                  </button>
                </div>

                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: '12px',
                  marginTop: '12px'
                }}>
                  <div style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                    <span style={{ fontSize: '0.74rem', color: '#64748B', display: 'block' }}>Check-In Time</span>
                    <span style={{ fontSize: '1.05rem', fontWeight: 600, color: hasCheckedIn ? '#059669' : '#94A3B8' }}>
                      {formatTimeIST(todayPunch.in_time)}
                    </span>
                  </div>
                  <div style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                    <span style={{ fontSize: '0.74rem', color: '#64748B', display: 'block' }}>Check-Out Time</span>
                    <span style={{ fontSize: '1.05rem', fontWeight: 600, color: hasCheckedOut ? '#059669' : '#94A3B8' }}>
                      {formatTimeIST(todayPunch.out_time)}
                    </span>
                  </div>
                  <div style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                    <span style={{ fontSize: '0.74rem', color: '#64748B', display: 'block' }}>Hours Today</span>
                    <span style={{ fontSize: '1.05rem', fontWeight: 600, color: '#1E293B' }}>
                      {todayPunch.hours && todayPunch.hours !== '0.0' ? `${todayPunch.hours} hrs` : '—'}
                    </span>
                  </div>
                  <div style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                    <span style={{ fontSize: '0.74rem', color: '#64748B', display: 'block' }}>Shift Status</span>
                    <span style={{ fontSize: '1.05rem', fontWeight: 600, color: '#5B50E5' }}>
                      {todayPunch.day_status || (hasCheckedIn ? 'In Progress' : 'Not Clocked In')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Recent Attendance Activity */}
              <div className="modern-card roster-card">
                <div className="card-header-flex">
                  <div>
                    <h3 className="card-title">Recent Shift Activity</h3>
                    <p className="card-subtitle">Your latest 5 verified attendance logs</p>
                  </div>
                  <span className="link-see-all" onClick={() => setActiveTab('attendance')}>View Complete History →</span>
                </div>

                <div className="table-responsive">
                  <table className="roster-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Check-In</th>
                        <th>Check-Out</th>
                        <th>Status</th>
                        <th>Hours Worked</th>
                        <th>Shift Category</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.slice(0, 5).map((row, idx) => (
                        <tr key={idx}>
                          <td><strong>{row.date}</strong></td>
                          <td><strong>{row.in_time ? formatTimeIST(row.in_time) : '—'}</strong></td>
                          <td><strong>{row.out_time ? formatTimeIST(row.out_time) : '—'}</strong></td>
                          <td>
                            <span className={`status-chip ${row.status === 'Present' ? 'present' : 'absent'}`}>
                              {row.status || 'Present'}
                            </span>
                          </td>
                          <td>
                            <strong style={{ color: '#5B50E5' }}>
                              {row.hours && row.hours !== '0' ? `${parseFloat(row.hours).toFixed(2)} hrs` : '—'}
                            </strong>
                          </td>
                          <td>
                            <span className="dept-pill">{row.day_status || 'Full Day'}</span>
                          </td>
                        </tr>
                      ))}
                      {history.length === 0 && (
                        <tr>
                          <td colSpan="6" style={{ textAlign: 'center', padding: '30px', color: '#94A3B8' }}>
                            No attendance records recorded yet. Use the "Mark Attendance" tab to scan your face.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =====================================================================
              TAB 2: ATTENDANCE (History & Statements)
              ===================================================================== */}
          {activeTab === 'attendance' && (
            <div className="modern-card roster-card">
              <div className="card-header-flex">
                <div>
                  <h3 className="card-title">Attendance History & Timesheets</h3>
                  <p className="card-subtitle">Complete chronological record of all your verified shift punches</p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <button
                    className="btn-solid-primary"
                    onClick={handleDownloadStatement}
                    disabled={downloading}
                    style={{ padding: '7px 16px', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    <span>{downloading ? 'Downloading...' : 'Export Excel (.xlsx)'}</span>
                  </button>
                </div>
              </div>

              {/* Filters & Search Row */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
                margin: '16px 0',
                paddingBottom: '14px',
                borderBottom: '1px solid #F1F5F9'
              }}>
                <div className="member-search-wrap" style={{ margin: 0, width: '280px' }}>
                  <svg className="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                  <input
                    type="text"
                    placeholder="Search by date, day, or status..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="member-search-input"
                  />
                </div>

                <div className="filter-buttons-group">
                  <button
                    className={`btn-outline ${activeFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setActiveFilter('all')}
                  >
                    All ({history.length})
                  </button>
                  <button
                    className={`btn-outline ${activeFilter === 'present' ? 'active' : ''}`}
                    onClick={() => setActiveFilter('present')}
                    style={{ color: '#10B981' }}
                  >
                    Present ({presentDays})
                  </button>
                  <button
                    className={`btn-outline ${activeFilter === 'absent' ? 'active' : ''}`}
                    onClick={() => setActiveFilter('absent')}
                    style={{ color: '#EF4444' }}
                  >
                    Absent ({absentDays})
                  </button>
                </div>
              </div>

              <div className="table-responsive">
                <table className="roster-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Check-In</th>
                      <th>Check-Out</th>
                      <th>Status</th>
                      <th>Hours Worked</th>
                      <th>Photo Proof</th>
                      <th>Shift Category</th>
                      <th>Location Audit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((r, idx) => (
                      <tr key={idx}>
                        <td><strong>{r.date}</strong></td>
                        <td><strong>{r.in_time ? formatTimeIST(r.in_time) : '—'}</strong></td>
                        <td><strong>{r.out_time ? formatTimeIST(r.out_time) : '—'}</strong></td>
                        <td>
                          <span className={`status-chip ${r.status === 'Present' ? 'present' : 'absent'}`}>
                            {r.day_status || r.status || 'Present'}
                          </span>
                        </td>
                        <td>
                          <strong style={{ color: '#5B50E5' }}>
                            {r.hours && r.hours !== '0' ? `${parseFloat(r.hours).toFixed(2)} hrs` : '—'}
                          </strong>
                        </td>
                        <td>
                          {r.in_time && r.in_time !== '—' ? (
                            <button
                              className="btn-outline"
                              style={{ padding: '4px 10px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                              onClick={() => setModalImage(`/api/attendance/snapshot/${encodeURIComponent(`${company['Company ID'] || user?.company_id}_${displayName}_${(r.date || '').replace(/\//g, '-')}.jpg`)}`)}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                                <circle cx="12" cy="13" r="4" />
                              </svg>
                              View Photo
                            </button>
                          ) : (
                            <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}>No Photo</span>
                          )}
                        </td>
                        <td>
                          <span className="dept-pill">{r.day_status || 'Full Day'}</span>
                        </td>
                        <td>
                          <span style={{ color: '#16A34A', fontSize: '0.76rem', fontWeight: 600 }}>
                            📍 {r.location_status || 'In-Office Verified'}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredHistory.length === 0 && (
                      <tr>
                        <td colSpan="8" style={{ textAlign: 'center', padding: '36px', color: '#94A3B8' }}>
                          No attendance records matching your criteria.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* =====================================================================
              TAB 3: MARK ATTENDANCE (BIOMETRIC FACE RECOGNITION ONLY)
              ===================================================================== */}
          {activeTab === 'mark-attendance' && (
            <div className="modern-card kiosk-card-modern">
              <h3 className="card-title" style={{ fontSize: '1.25rem', marginBottom: '3px' }}>
                Biometric Face Attendance
              </h3>
              <p className="card-subtitle" style={{ maxWidth: '420px', margin: '0 auto 12px auto', fontSize: '0.82rem' }}>
                Look directly into the camera with clear lighting for instant contactless verification.
              </p>

              {/* Viewfinder with Face Target Guide */}
              <div className="video-view-wrap">
                <video ref={videoRef} width="640" height="480" autoPlay playsInline muted />
                <div className="face-target-guide"></div>
              </div>
              <canvas ref={canvasRef} style={{ display: 'none' }} />

              {/* Primary Biometric Capture Button */}
              <button
                className="btn-solid-primary"
                onClick={handleCaptureAttendance}
                disabled={isProcessing || !streamActive}
                style={{
                  margin: '12px auto 6px auto',
                  padding: '11px 32px',
                  fontSize: '0.94rem',
                  borderRadius: '12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  cursor: (isProcessing || !streamActive) ? 'not-allowed' : 'pointer'
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
                {isProcessing ? 'Verifying Facial Features...' : 'Capture Image & Mark Attendance'}
              </button>

              <p style={{ marginTop: '8px', fontSize: '0.82rem', color: '#64748B' }}>{webcamStatus}</p>

              {recognizedName && (
                <div style={{ marginTop: '6px', color: '#10B981', fontWeight: 600, fontSize: '0.94rem' }}>
                  {recognizedName}
                </div>
              )}

              {webcamError && (
                <div style={{
                  marginTop: '10px',
                  padding: '8px 14px',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: '8px',
                  color: '#DC2626',
                  fontSize: '0.80rem'
                }}>
                  {webcamError}
                </div>
              )}

              {/* Shift Details Summary Box Below Camera */}
              <div style={{
                marginTop: '20px',
                padding: '14px 18px',
                background: '#F8FAFC',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                textAlign: 'left'
              }}>
                <div style={{ fontSize: '0.80rem', fontWeight: 600, color: '#1E293B', marginBottom: '8px' }}>
                  Today's Punch Status
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '0.78rem' }}>
                  <div>
                    <span style={{ color: '#64748B' }}>Check-In: </span>
                    <strong style={{ color: hasCheckedIn ? '#059669' : '#94A3B8' }}>{formatTimeIST(todayPunch.in_time)}</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748B' }}>Check-Out: </span>
                    <strong style={{ color: hasCheckedOut ? '#059669' : '#94A3B8' }}>{formatTimeIST(todayPunch.out_time)}</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748B' }}>Shift Hours: </span>
                    <strong>{formatShiftTime(shiftStart)} - {formatShiftTime(shiftEnd)}</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748B' }}>Day Status: </span>
                    <strong style={{ color: '#5B50E5' }}>{todayPunch.day_status || (hasCheckedIn ? 'In Progress' : 'Not Clocked In')}</strong>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =====================================================================
              TAB 4: MY PAYSLIPS (Payroll & Payouts)
              ===================================================================== */}
          {activeTab === 'payslips' && (
            <div className="modern-card roster-card">
              <div className="card-header-flex">
                <div>
                  <h3 className="card-title">My Payslips & Compensation</h3>
                  <p className="card-subtitle">Monthly salary slips, working day computations, and deduction itemization</p>
                </div>
                <button
                  className="btn-solid-primary"
                  onClick={handleDownloadStatement}
                  style={{ padding: '7px 16px', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>Download Statement</span>
                </button>
              </div>

              <div className="table-responsive" style={{ marginTop: '16px' }}>
                <table className="roster-table">
                  <thead>
                    <tr>
                      <th>Pay Period</th>
                      <th>Working Days</th>
                      <th>Present Days</th>
                      <th>Gross Pay</th>
                      <th>Deductions</th>
                      <th>Net Payable</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payslips.map((slip, idx) => (
                      <tr key={idx}>
                        <td><strong>{getMonthName(slip.month)} {slip.year}</strong></td>
                        <td>{slip.working_days || 26} Days</td>
                        <td><strong style={{ color: '#10B981' }}>{slip.present_days || 0} Days</strong></td>
                        <td>{formatCurrency(slip.gross_pay || 0)}</td>
                        <td style={{ color: '#EF4444' }}>
                          {formatCurrency((slip.lop_deduction || 0) + (slip.pf_deduction || 0) + (slip.tax_deduction || 0))}
                        </td>
                        <td><strong style={{ color: '#1E293B', fontSize: '0.94rem' }}>{formatCurrency(slip.net_pay || 0)}</strong></td>
                        <td>
                          <span className="status-chip present">
                            {slip.status || 'Paid'}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn-outline"
                            onClick={() => { setSelectedPayslip(slip); setShowPayslipModal(true); }}
                            style={{ padding: '4px 12px', fontSize: '0.78rem' }}
                          >
                            View Slip
                          </button>
                        </td>
                      </tr>
                    ))}
                    {payslips.length === 0 && (
                      <tr>
                        <td colSpan="8" style={{ textAlign: 'center', padding: '40px 0', color: '#94A3B8' }}>
                          No finalized payslips available yet. Monthly slips will appear here once finalized by your organization administration.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* =====================================================================
              TAB 5: SHIFT POLICY (Guidelines & Rules)
              ===================================================================== */}
          {activeTab === 'policy' && (
            <div>
              <div className="modern-card" style={{ marginBottom: '20px' }}>
                <div className="card-header-flex">
                  <div>
                    <h3 className="card-title">Shift Policy & Attendance Rules</h3>
                    <p className="card-subtitle">Official shift schedule, grace periods, leave rules, and workplace policies for {companyName}</p>
                  </div>
                  <span className="badge-pill">Active Policy</span>
                </div>
              </div>

              {/* 6 Structured Cards */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: '16px'
              }}>
                {/* 1. Shift Schedule */}
                <div className="modern-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#EEF2FF', color: '#5B50E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="12 6 12 12 16 14" />
                      </svg>
                    </div>
                    <h4 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                      Assigned Shift Timings
                    </h4>
                  </div>
                  <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: '0 0 12px 0' }}>
                    Standard daily working schedule configured by your organization:
                  </p>
                  <div style={{ background: '#F8FAFC', padding: '10px 14px', borderRadius: '8px', fontSize: '0.80rem' }}>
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

                {/* 2. Grace Period */}
                <div className="modern-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                      </svg>
                    </div>
                    <h4 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                      Grace Period & Punctuality
                    </h4>
                  </div>
                  <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: 0 }}>
                    A <strong>15-minute grace window</strong> is permitted after the scheduled shift start ({formatShiftTime(shiftStart)}). Check-ins logged after the grace threshold are marked as <strong>Late Arrival</strong> in the administrative attendance log.
                  </p>
                </div>

                {/* 3. Half-Day Minimum */}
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
                    <h4 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                      Half-Day Minimum Hours
                    </h4>
                  </div>
                  <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: 0 }}>
                    A minimum of <strong>4.0 active working hours</strong> is mandatory to qualify for Half-Day attendance credit. Shifts logged with less than 4 hours without prior approval are marked as <strong>Absent</strong>.
                  </p>
                </div>

                {/* 4. Monthly Paid Leaves */}
                <div className="modern-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#F5F3FF', color: '#7C3AED', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <ShiftSettingsIcon size={20} />
                    </div>
                    <h4 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                      Monthly Paid Leaves
                    </h4>
                  </div>
                  <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: '0 0 10px 0' }}>
                    Your organization allocates <strong>{leavesPerMonth} paid leaves</strong> per calendar month.
                  </p>
                  <div style={{ background: '#F8FAFC', padding: '8px 12px', borderRadius: '8px', fontSize: '0.80rem', color: '#64748B' }}>
                    Unapproved absences exceeding the monthly quota reflect as Loss of Pay (LOP) deductions in monthly salary processing.
                  </div>
                </div>

                {/* 5. Geofencing & Security */}
                <div className="modern-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#EEF2FF', color: '#5B50E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 2a8 8 0 0 0-8 8c0 5.25 8 12 8 12s8-6.75 8-12a8 8 0 0 0-8-8z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                    </div>
                    <h4 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                      Geofencing & Security
                    </h4>
                  </div>
                  <p style={{ fontSize: '0.82rem', color: '#64748B', lineHeight: 1.5, margin: 0 }}>
                    Attendance punches must originate within the designated workspace geofence perimeter or authorized company network. Location tampering is strictly flagged.
                  </p>
                </div>

                {/* 6. HR & Support Helpdesk */}
                <div className="modern-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#F1F5F9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                        <polyline points="22,6 12,13 2,6" />
                      </svg>
                    </div>
                    <h4 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', margin: 0 }}>
                      HR & Support Desk
                    </h4>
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
            </div>
          )}
        </div>
      </main>

      {/* ==========================================================================
          MODAL: ATTENDANCE SUCCESS ANIMATED VERIFICATION POPUP
          ========================================================================== */}
      {attendanceSuccessModal && (
        <div className="attendance-popup-overlay" onClick={() => setAttendanceSuccessModal(null)}>
          <div className="attendance-popup-card" onClick={(e) => e.stopPropagation()}>
            <div className="attendance-tick-circle">
              <svg className="attendance-tick-svg" viewBox="0 0 52 52">
                <circle cx="26" cy="26" r="25" />
                <path d="M14 27l7 7 17-17" />
              </svg>
            </div>

            <div className={`attendance-popup-badge ${attendanceSuccessModal.type}`}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              {attendanceSuccessModal.type === 'checkout'
                ? 'Check-Out Verified'
                : attendanceSuccessModal.type === 'info'
                  ? 'Attendance Status'
                  : 'Check-In Verified'}
            </div>

            <h3 className="attendance-popup-name">{attendanceSuccessModal.name}</h3>

            {attendanceSuccessModal.time && (
              <div className="attendance-popup-time">
                Recorded at {attendanceSuccessModal.time}
              </div>
            )}

            {attendanceSuccessModal.statusBadge && (
              <div style={{ marginBottom: '10px' }}>
                <span className="badge-status present" style={{ fontSize: '0.78rem', padding: '3px 10px' }}>
                  {attendanceSuccessModal.statusBadge}
                </span>
              </div>
            )}

            <p className="attendance-popup-msg">
              {attendanceSuccessModal.message}
            </p>

            <button
              type="button"
              className="btn-solid-primary"
              onClick={() => setAttendanceSuccessModal(null)}
              style={{ width: '100%', padding: '10px 20px', borderRadius: '12px', fontSize: '0.92rem' }}
            >
              Continue
            </button>

            <div className="attendance-popup-progress" />
          </div>
        </div>
      )}

      {/* ==========================================================================
          MODAL: PHOTO PROOF POPUP
          ========================================================================== */}
      {modalImage && (
        <div className="modern-modal-overlay" onClick={() => setModalImage(null)}>
          <div className="modern-modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '440px', textAlign: 'center' }}>
            <h3 style={{ marginBottom: '12px', fontSize: '1.1rem' }}>Biometric Photo Proof</h3>
            <img
              src={resolveImageUrl(modalImage)}
              alt="Attendance Snapshot"
              style={{ width: '100%', borderRadius: '12px', marginBottom: '16px', objectFit: 'cover', maxHeight: '320px' }}
            />
            <button
              className="btn-solid-primary"
              onClick={() => setModalImage(null)}
              style={{ width: '100%', padding: '10px 20px' }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* ==========================================================================
          MODAL: DETAILED PAYSLIP
          ========================================================================== */}
      {showPayslipModal && selectedPayslip && (
        <div className="modern-modal-overlay" onClick={() => setShowPayslipModal(false)}>
          <div className="modern-modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '540px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid #E2E8F0', paddingBottom: '14px', marginBottom: '16px' }}>
              <div>
                <span style={{ fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '1px', color: '#5B50E5', fontWeight: 700 }}>
                  Official Salary Slip
                </span>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 700, color: '#1E1B4B', margin: '4px 0 0 0' }}>
                  {getMonthName(selectedPayslip.month)} {selectedPayslip.year}
                </h3>
                <span style={{ fontSize: '0.80rem', color: '#64748B' }}>{companyName}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPayslipModal(false)}
                style={{ background: 'none', border: 'none', fontSize: '1.4rem', cursor: 'pointer', color: '#94A3B8' }}
              >
                ×
              </button>
            </div>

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

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '16px' }}>
              <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#059669', display: 'block', marginBottom: '8px' }}>
                  EARNINGS
                </span>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.80rem', marginBottom: '4px' }}>
                  <span style={{ color: '#64748B' }}>Base Salary</span>
                  <span>{formatCurrency(selectedPayslip.base_salary || selectedPayslip.gross_pay)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.80rem', borderTop: '1px solid #E2E8F0', paddingTop: '6px', marginTop: '6px' }}>
                  <strong>Gross Pay</strong>
                  <strong style={{ color: '#1E293B' }}>{formatCurrency(selectedPayslip.gross_pay)}</strong>
                </div>
              </div>

              <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#DC2626', display: 'block', marginBottom: '8px' }}>
                  DEDUCTIONS
                </span>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.80rem', marginBottom: '4px' }}>
                  <span style={{ color: '#64748B' }}>Loss of Pay (LOP)</span>
                  <span>{formatCurrency(selectedPayslip.lop_deduction || 0)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.80rem', borderTop: '1px solid #E2E8F0', paddingTop: '6px', marginTop: '6px' }}>
                  <strong>Total Deductions</strong>
                  <strong style={{ color: '#DC2626' }}>
                    {formatCurrency((selectedPayslip.lop_deduction || 0) + (selectedPayslip.pf_deduction || 0) + (selectedPayslip.tax_deduction || 0))}
                  </strong>
                </div>
              </div>
            </div>

            <div style={{
              background: '#EEF2FF',
              border: '1px solid #C7D2FE',
              borderRadius: '10px',
              padding: '12px 16px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '18px'
            }}>
              <div>
                <span style={{ fontSize: '0.76rem', color: '#4338CA', display: 'block' }}>Net Salary Credited</span>
                <strong style={{ fontSize: '1.25rem', color: '#1E1B4B' }}>{formatCurrency(selectedPayslip.net_pay)}</strong>
              </div>
              <span style={{ padding: '3px 10px', background: '#10B981', color: '#FFF', borderRadius: '20px', fontSize: '0.74rem', fontWeight: 600 }}>
                Verified
              </span>
            </div>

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
