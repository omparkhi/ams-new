import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import {
  DashboardHouseIcon,
  AttendanceBadgeIcon,
  ScanViewfinderIcon,
  PayrollWalletIcon
} from '../../components/CustomNavIcons';
import { formatTimeIST, getLiveTimeIST } from '../../utils/timeUtils';
import SidebarBrandHeader from '../../components/SidebarBrandHeader';
import SidebarProfileMenu from '../../components/SidebarProfileMenu';
import '../../styles/ams-modern.css';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const resolveImageUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const apiOrigin = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000/api').replace(/\/api\/?$/, '');
  const fullUrl = `${apiOrigin}${url.startsWith('/') ? '' : '/'}${url}`;
  if (url.includes('/api/attendance/snapshot/')) {
    const token = localStorage.getItem('ams_token');
    if (token) {
      const sep = fullUrl.includes('?') ? '&' : '?';
      return `${fullUrl}${sep}token=${encodeURIComponent(token)}`;
    }
  }
  return fullUrl;
};

const formatINR = (num) => {
  const n = Number(num || 0);
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export default function MemberDashboard() {
  const { user, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());

  const [loading, setLoading] = useState(true);
  const [dashData, setDashData] = useState(null);
  const [payslips, setPayslips] = useState([]);
  const [selectedPayslip, setSelectedPayslip] = useState(null);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [liveTime, setLiveTime] = useState(getLiveTimeIST());

  // Mark Attendance Webcam State
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [streamActive, setStreamActive] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [scanMsg, setScanMsg] = useState('Position your face inside the frame to punch attendance.');
  const [scanError, setScanError] = useState('');
  const [attendancePopup, setAttendancePopup] = useState(null);

  useEffect(() => {
    const timer = setInterval(() => setLiveTime(getLiveTimeIST()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadMemberData = async (m = selectedMonth, y = selectedYear) => {
    try {
      const [dashRes, slipRes] = await Promise.all([
        api.getMemberDashboard({ month: m, year: y }),
        api.getMemberPayslips().catch(() => ({ payslips: [] }))
      ]);
      setDashData(dashRes);
      setPayslips(slipRes?.payslips || []);
    } catch (err) {
      console.error('Failed to load member dashboard:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMemberData(selectedMonth, selectedYear);
  }, [selectedMonth, selectedYear]);

  // Manage webcam lifecycle for Mark Attendance tab
  useEffect(() => {
    let stream = null;
    if (activeTab === 'mark-attendance') {
      setScanError('');
      navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } })
        .then((s) => {
          stream = s;
          if (videoRef.current) {
            videoRef.current.srcObject = s;
            videoRef.current.play().catch(() => {});
            setStreamActive(true);
          }
        })
        .catch(() => {
          setScanError('Unable to access camera. Please allow webcam permissions.');
        });
    } else {
      setStreamActive(false);
    }
    return () => {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [activeTab]);

  useEffect(() => {
    if (attendancePopup) {
      const t = setTimeout(() => setAttendancePopup(null), 3800);
      return () => clearTimeout(t);
    }
  }, [attendancePopup]);

  const getCoordinates = () => new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({ latitude: null, longitude: null });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => resolve({ latitude: null, longitude: null }),
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 }
    );
  });

  const handleMarkAttendance = async () => {
    if (!videoRef.current || !canvasRef.current || !streamActive) return;
    setIsProcessing(true);
    setScanError('');
    setScanMsg('Verifying location & facial biometrics...');

    try {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = canvas.toDataURL('image/jpeg', 0.88);
      const coords = await getCoordinates();

      const res = await api.request('/kiosk/scan', {
        method: 'POST',
        body: {
          image: imageData,
          latitude: coords.latitude,
          longitude: coords.longitude
        }
      });

      if (res?.name && res.name !== 'Unknown') {
        const isCheckout = res.status === 'checkout_success';
        const isInfo = res.status === 'checkout_blocked' || res.status === 'already_completed';
        setAttendancePopup({
          name: res.name,
          type: isCheckout ? 'checkout' : isInfo ? 'info' : 'checkin',
          time: formatTimeIST(res.checkout_time || res.checkin_time || liveTime),
          message: res.message || 'Attendance recorded successfully!'
        });
        setScanMsg(res.message || 'Attendance recorded!');
        await loadMemberData();
      } else {
        setScanError(res?.message || 'Face not recognized. Please ensure clear lighting and face camera directly.');
        setScanMsg('Please try again.');
      }
    } catch (err) {
      setScanError(err.message || 'Could not record attendance.');
      setScanMsg('Verification blocked.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownloadMyExcel = async () => {
    setDownloadingExcel(true);
    try {
      await api.downloadMemberExcel(selectedMonth, selectedYear);
    } catch (err) {
      alert(err.message || 'Failed to download attendance sheet.');
    } finally {
      setDownloadingExcel(false);
    }
  };

  const memberName = dashData?.member?.name || user?.user_name || user?.username || 'Member';
  const memberEmail = dashData?.member?.email || user?.email || '';
  const orgInfo = dashData?.organization || {};
  const todayInfo = dashData?.today || {};
  const monthly = dashData?.monthly_summary || {};
  const records = dashData?.records || [];
  const missedCheckouts = dashData?.missed_checkouts || [];

  // Live remaining countdown for Check-Out cooldown / strict half-day lock
  const checkoutLockStatus = (() => {
    if (!todayInfo.allow_checkout || !todayInfo.raw_checkin) return null;
    const parts = String(todayInfo.raw_checkin).split(':').map(Number);
    if (parts.length < 2 || parts.some(Number.isNaN)) return null;

    const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
    const checkinSec = parts[0] * 3600 + parts[1] * 60 + (parts[2] || 0);
    const nowSec = istNow.getUTCHours() * 3600 + istNow.getUTCMinutes() * 60 + istNow.getUTCSeconds();
    const elapsedSec = nowSec >= checkinSec ? (nowSec - checkinSec) : (nowSec + 86400 - checkinSec);

    const requiredSec = orgInfo.strict_half_day_lock
      ? Math.round(Number(orgInfo.half_day_min_hours || 3.5) * 3600)
      : Math.round(Number(orgInfo.min_checkout_cooldown ?? 15) * 60);

    if (elapsedSec >= requiredSec) return null;
    const remSec = requiredSec - elapsedSec;
    const remMins = Math.ceil(remSec / 60);
    const hrs = Math.floor(remMins / 60);
    const mins = remMins % 60;
    return {
      isStrict: Boolean(orgInfo.strict_half_day_lock),
      remainingText: hrs > 0 ? `${hrs}h ${mins}m` : `${mins} min`
    };
  })();

  return (
    <div className="modern-layout">
      {mobileMenuOpen && (
        <div className="sidebar-backdrop" onClick={() => setMobileMenuOpen(false)} />
      )}

      {/* SIDEBAR */}
      <aside className={`modern-sidebar ${mobileMenuOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <SidebarBrandHeader
          sidebarCollapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
          onCloseMobile={() => setMobileMenuOpen(false)}
          href="#/member-dashboard"
        />

        <nav className="sidebar-nav">
          <button
            className={`nav-item ${activeTab === 'overview' ? 'active' : ''}`}
            onClick={() => { setActiveTab('overview'); setMobileMenuOpen(false); }}
            title="My Overview"
          >
            <DashboardHouseIcon size={20} />
            <span className="nav-label">My Overview</span>
          </button>

          <button
            className={`nav-item ${activeTab === 'mark-attendance' ? 'active' : ''}`}
            onClick={() => { setActiveTab('mark-attendance'); setMobileMenuOpen(false); }}
            title="Mark Attendance"
          >
            <ScanViewfinderIcon size={20} />
            <span className="nav-label">Mark Attendance</span>
          </button>

          <button
            className={`nav-item ${activeTab === 'attendance' ? 'active' : ''}`}
            onClick={() => { setActiveTab('attendance'); setMobileMenuOpen(false); }}
            title="My Attendance"
          >
            <AttendanceBadgeIcon size={20} />
            <span className="nav-label">My Attendance</span>
          </button>

          <button
            className={`nav-item ${activeTab === 'payslips' ? 'active' : ''}`}
            onClick={() => { setActiveTab('payslips'); setMobileMenuOpen(false); }}
            title="Payslip"
          >
            <PayrollWalletIcon size={20} />
            <span className="nav-label">Payslip</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <SidebarProfileMenu
            name={memberName}
            email={memberEmail || memberName}
            avatarUrl={dashData?.member?.avatar_url ? resolveImageUrl(dashData.member.avatar_url) : ''}
            onLogout={() => { logout(); setMobileMenuOpen(false); }}
          />
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main className={`modern-main ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <header className="modern-topbar">
          <div className="topbar-left">
            <button className="mobile-menu-btn" onClick={() => setMobileMenuOpen(true)} aria-label="Open Navigation Menu">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="12" x2="21" y2="12"></line>
                <line x1="3" y1="6" x2="21" y2="6"></line>
                <line x1="3" y1="18" x2="21" y2="18"></line>
              </svg>
            </button>
            <h1 className="topbar-title">
              {activeTab === 'overview' && 'My Overview'}
              {activeTab === 'mark-attendance' && 'Mark Biometric Attendance'}
              {activeTab === 'attendance' && 'My Attendance History'}
              {activeTab === 'payslips' && 'My Approved Payslips'}
            </h1>
          </div>

          <div className="topbar-actions">
            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#6857DF', background: '#EEF2FF', padding: '6px 12px', borderRadius: '999px' }}>
              {liveTime} IST
            </span>
          </div>
        </header>

        <div className="modern-content-body">
          {loading ? (
            <div className="modern-card" style={{ textAlign: 'center', padding: '48px 20px', color: '#64748B' }}>
              Loading your personal dashboard...
            </div>
          ) : (
            <>
              {/* ================================================================
                  TAB 1: MY OVERVIEW
                  ================================================================ */}
              {activeTab === 'overview' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  {/* Welcome / Shift Banner */}
                  <div className="mb-hub-header">
                    <div className="mb-hub-header-left">
                      <h2>Welcome, {memberName}</h2>
                      <p>
                        {orgInfo.company_name || user?.company_name}
                        {orgInfo.branch_name ? ` • ${orgInfo.branch_name}` : ''} • Shift: {orgInfo.check_in_time || '09:00 AM'} – {orgInfo.check_out_time || '06:00 PM'}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="mb-btn-primary"
                      onClick={() => setActiveTab('mark-attendance')}
                    >
                      <ScanViewfinderIcon size={18} />
                      <span>{todayInfo.allow_checkout ? 'Face Check-Out Now' : 'Mark Attendance'}</span>
                    </button>
                  </div>

                  {/* Missed Check-Out Warning Banner */}
                  {missedCheckouts.length > 0 && (
                    <div style={{
                      background: '#FEF3C7',
                      border: '1px solid #F59E0B',
                      color: '#92400E',
                      borderRadius: '12px',
                      padding: '12px 16px',
                      fontSize: '0.86rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      flexWrap: 'wrap'
                    }}>
                      <div>
                        <strong>Missed Check-Out Alert:</strong> Check-out was not recorded on{' '}
                        <strong>{missedCheckouts.map((m) => m.date).slice(0, 3).join(', ')}</strong>{' '}
                        ({missedCheckouts[0]?.day_status || 'Half Day'}). Please contact your administrator if this needs regularization.
                      </div>
                    </div>
                  )}

                  {/* Personal KPI Grid (Clean Payroll Style) */}
                  <div className="payroll-kpi-grid">
                    <div className="payroll-kpi-card">
                      <div className="payroll-kpi-info">
                        <span className="payroll-kpi-label">Today's Status</span>
                        <span className="payroll-kpi-val" style={{ fontSize: '1.25rem' }}>
                          {todayInfo.checkin ? (todayInfo.checkout ? 'Completed' : 'Checked In') : 'Not Checked In'}
                        </span>
                        <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                          {todayInfo.checkin ? `In: ${todayInfo.checkin}${todayInfo.checkout ? ` • Out: ${todayInfo.checkout}` : ''}` : 'Punch pending for today'}
                        </span>
                      </div>
                    </div>

                    <div className="payroll-kpi-card">
                      <div className="payroll-kpi-info">
                        <span className="payroll-kpi-label">Today's Hours</span>
                        <span className="payroll-kpi-val">{todayInfo.hours || '0'} hrs</span>
                        <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                          Target: {orgInfo.required_hours || '8.0'} hrs/day
                        </span>
                      </div>
                    </div>

                    <div className="payroll-kpi-card">
                      <div className="payroll-kpi-info">
                        <span className="payroll-kpi-label">{MONTHS[selectedMonth - 1]} Attendance</span>
                        <span className="payroll-kpi-val">
                          {monthly.effective_days ?? 0} / {monthly.working_days ?? 0}
                        </span>
                        <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                          {monthly.present_days ?? 0} Full • {monthly.half_days ?? 0} Half • {monthly.absent_days ?? 0} Absent
                        </span>
                      </div>
                    </div>

                    <div className="payroll-kpi-card">
                      <div className="payroll-kpi-info">
                        <span className="payroll-kpi-label">Approved Payslips</span>
                        <span className="payroll-kpi-val">{payslips.length}</span>
                        <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                          {payslips.length > 0 ? `Latest: ${MONTHS[(payslips[0].month || 1) - 1]} ${payslips[0].year}` : 'Awaiting payroll run'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Recent Logs */}
                  <div className="modern-card">
                    <div className="card-header-flex">
                      <div>
                        <h3 className="card-title">Recent Activity</h3>
                        <p className="card-subtitle">Your latest verified attendance entries</p>
                      </div>
                      <span className="link-see-all" onClick={() => setActiveTab('attendance')}>View All →</span>
                    </div>

                    <div className="table-responsive">
                      <table className="roster-table">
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
                          {records.slice(0, 5).map((r, i) => (
                            <tr key={`${r.date}_${i}`}>
                              <td><strong>{r.date}</strong></td>
                              <td>{r.checkin || '—'}</td>
                              <td>{r.checkout || '—'}</td>
                              <td>{r.hours || '0'} hrs</td>
                              <td>
                                <span className={`status-chip ${r.checkin ? (r.day_status === 'Half Day' ? 'late' : 'present') : 'absent'}`}>
                                  {r.day_status || r.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                          {records.length === 0 && (
                            <tr>
                              <td colSpan="5" style={{ textAlign: 'center', padding: '28px 0', color: '#94A3B8' }}>
                                No attendance punches recorded yet. Click "Mark Attendance" to check in!
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* ================================================================
                  TAB 2: MARK ATTENDANCE (BIOMETRIC CAMERA)
                  ================================================================ */}
              {activeTab === 'mark-attendance' && (
                <div className="modern-card kiosk-card-modern">
                  <h3 className="card-title" style={{ fontSize: '1.25rem', marginBottom: '4px' }}>Personal Face Check-In / Check-Out</h3>
                  <p className="card-subtitle" style={{ maxWidth: '460px', margin: '0 auto 12px auto', fontSize: '0.84rem' }}>
                    Look directly into your camera. Organization geofencing and Wi-Fi policies are verified automatically.
                  </p>

                  {checkoutLockStatus && (
                    <div style={{
                      maxWidth: '460px',
                      margin: '0 auto 14px auto',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      background: '#EEF2FF',
                      border: '1px solid #C7D2FE',
                      color: '#4338CA',
                      fontSize: '0.82rem',
                      fontWeight: 600
                    }}>
                      ⏳ Check-Out unlocks in <strong>{checkoutLockStatus.remainingText}</strong>{' '}
                      ({checkoutLockStatus.isStrict
                        ? `Minimum ${orgInfo.half_day_min_hours || 3.5} hrs half-day lock`
                        : `${orgInfo.min_checkout_cooldown ?? 15}-min double-scan protection`})
                    </div>
                  )}

                  <div className="video-view-wrap">
                    <video ref={videoRef} width="640" height="480" autoPlay playsInline muted />
                    <div className="face-target-guide"></div>
                  </div>
                  <canvas ref={canvasRef} style={{ display: 'none' }} />

                  <button
                    type="button"
                    className="btn-solid-primary"
                    disabled={isProcessing || !streamActive}
                    onClick={handleMarkAttendance}
                    style={{ margin: '12px auto 0', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                  >
                    <ScanViewfinderIcon size={17} />
                    <span>{isProcessing ? 'Verifying Biometrics...' : 'Capture Face & Mark Attendance'}</span>
                  </button>

                  <p style={{ marginTop: '10px', fontSize: '0.84rem', color: '#64748B' }}>{scanMsg}</p>
                  {scanError && (
                    <div style={{ marginTop: '6px', color: '#EF4444', fontSize: '0.85rem', fontWeight: 500 }}>
                      {scanError}
                    </div>
                  )}
                </div>
              )}

              {/* ================================================================
                  TAB 3: MY ATTENDANCE & PERSONAL EXCEL DOWNLOAD
                  ================================================================ */}
              {activeTab === 'attendance' && (
                <div className="modern-card">
                  <div className="card-header-flex" style={{ flexWrap: 'wrap', gap: '12px' }}>
                    <div>
                      <h3 className="card-title">My Attendance Log ({MONTHS[selectedMonth - 1]} {selectedYear})</h3>
                      <p className="card-subtitle">
                        Present: <strong>{monthly.present_days ?? 0}</strong> • Half Day: <strong>{monthly.half_days ?? 0}</strong> • Absent: <strong>{monthly.absent_days ?? 0}</strong>
                      </p>
                    </div>

                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <select
                        value={selectedMonth}
                        onChange={(e) => setSelectedMonth(Number(e.target.value))}
                        className="btn-outline"
                        style={{ padding: '8px 12px' }}
                      >
                        {MONTHS.map((mName, idx) => (
                          <option key={mName} value={idx + 1}>{mName}</option>
                        ))}
                      </select>

                      <select
                        value={selectedYear}
                        onChange={(e) => setSelectedYear(Number(e.target.value))}
                        className="btn-outline"
                        style={{ padding: '8px 12px' }}
                      >
                        {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((yr) => (
                          <option key={yr} value={yr}>{yr}</option>
                        ))}
                      </select>

                      <button
                        type="button"
                        className="btn-solid-primary"
                        disabled={downloadingExcel}
                        onClick={handleDownloadMyExcel}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="7 10 12 15 17 10" />
                          <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        <span>{downloadingExcel ? 'Exporting...' : 'Download My Excel'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="table-responsive">
                    <table className="roster-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Check In</th>
                          <th>Check Out</th>
                          <th>Worked Hours</th>
                          <th>Verification</th>
                          <th>Day Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {records.map((r, i) => (
                          <tr key={`${r.date}_${i}`}>
                            <td><strong>{r.date}</strong></td>
                            <td>{r.checkin || '—'}</td>
                            <td>{r.checkout || '—'}</td>
                            <td>{r.hours || '0'} hrs</td>
                            <td>
                              <span className="dept-pill">{r.location_status || 'Verified'}</span>
                            </td>
                            <td>
                              <span className={`status-chip ${r.checkin ? (r.day_status === 'Half Day' ? 'late' : 'present') : 'absent'}`}>
                                {r.day_status || r.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                        {records.length === 0 && (
                          <tr>
                            <td colSpan="6" style={{ textAlign: 'center', padding: '32px 0', color: '#94A3B8' }}>
                              No attendance history available yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ================================================================
                  TAB 4: APPROVED PAYSLIPS
                  ================================================================ */}
              {activeTab === 'payslips' && (
                <div className="modern-card">
                  <div className="card-header-flex">
                    <div>
                      <h3 className="card-title">My Approved Payslips</h3>
                      <p className="card-subtitle">Official monthly salary statements approved by your administrator</p>
                    </div>
                  </div>

                  {payslips.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '48px 20px', color: '#64748B' }}>
                      <p style={{ fontWeight: 600, color: '#1E293B', marginBottom: '6px' }}>No Approved Payslips Yet</p>
                      <p style={{ fontSize: '0.86rem', maxWidth: '420px', margin: '0 auto' }}>
                        Once your administrator finalizes and approves a monthly payroll run, your transparent itemized payslip will appear here.
                      </p>
                    </div>
                  ) : (
                    <div className="table-responsive">
                      <table className="roster-table">
                        <thead>
                          <tr>
                            <th>Month / Year</th>
                            <th>Payable / Working</th>
                            <th>Base Salary</th>
                            <th>LOP Deduction</th>
                            <th>Net Pay</th>
                            <th>Status</th>
                            <th style={{ textAlign: 'right' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {payslips.map((slip) => (
                            <tr key={slip.id}>
                              <td><strong>{MONTHS[(slip.month || 1) - 1]} {slip.year}</strong></td>
                              <td>{slip.present_days + (slip.half_days * 0.5)} / {slip.working_days} days</td>
                              <td>{formatINR(slip.base_salary)}</td>
                              <td style={{ color: '#EF4444' }}>-{formatINR(slip.lop_deduction)}</td>
                              <td><strong style={{ color: '#059669' }}>{formatINR(slip.net_pay)}</strong></td>
                              <td><span className="status-chip present">✓ {slip.status}</span></td>
                              <td style={{ textAlign: 'right' }}>
                                <button
                                  type="button"
                                  className="btn-solid-primary"
                                  style={{ padding: '6px 14px', fontSize: '0.82rem' }}
                                  onClick={() => setSelectedPayslip(slip)}
                                >
                                  View / Print Payslip
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Attendance Verified Popup */}
      {attendancePopup && (
        <div className="attendance-popup-overlay" onClick={() => setAttendancePopup(null)}>
          <div className="attendance-popup-card" onClick={(e) => e.stopPropagation()}>
            <div className="attendance-tick-circle">
              <svg className="attendance-tick-svg" viewBox="0 0 52 52">
                <circle cx="26" cy="26" r="25" />
                <path d="M14 27l7 7 17-17" />
              </svg>
            </div>
            <div className={`attendance-popup-badge ${attendancePopup.type}`}>
              {attendancePopup.type === 'checkout' ? 'Check-Out Verified' : attendancePopup.type === 'info' ? 'Attendance Status' : 'Check-In Verified'}
            </div>
            <h3 className="attendance-popup-name">{attendancePopup.name}</h3>
            {attendancePopup.time && <div className="attendance-popup-time">Recorded at {attendancePopup.time}</div>}
            <p className="attendance-popup-msg">{attendancePopup.message}</p>
            <button type="button" className="btn-solid-primary" onClick={() => setAttendancePopup(null)} style={{ width: '100%' }}>
              Done
            </button>
          </div>
        </div>
      )}

      {/* Printable Payslip Modal */}
      {selectedPayslip && (
        <div className="attendance-popup-overlay" onClick={() => setSelectedPayslip(null)}>
          <div
            className="modern-card"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '560px', width: '92%', padding: '28px', textAlign: 'left' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid #E2E8F0', paddingBottom: '14px', marginBottom: '16px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.2rem', color: '#0F172A' }}>
                  {selectedPayslip.company_name || orgInfo.company_name}
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: '#64748B' }}>
                  Payslip for {MONTHS[(selectedPayslip.month || 1) - 1]} {selectedPayslip.year}
                  {selectedPayslip.branch_name ? ` • ${selectedPayslip.branch_name}` : ''}
                </p>
              </div>
              <span className="status-chip present">✓ Approved</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '16px', fontSize: '0.86rem' }}>
              <div><span style={{ color: '#64748B' }}>Employee:</span> <strong>{memberName}</strong></div>
              <div><span style={{ color: '#64748B' }}>Role:</span> <strong>{selectedPayslip.designation}</strong></div>
              <div><span style={{ color: '#64748B' }}>Working Days:</span> <strong>{selectedPayslip.working_days}</strong></div>
              <div><span style={{ color: '#64748B' }}>Present / Half / Absent:</span> <strong>{selectedPayslip.present_days} / {selectedPayslip.half_days} / {selectedPayslip.absent_days}</strong></div>
            </div>

            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '14px', fontSize: '0.88rem', display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Base Monthly Salary</span>
                <strong>{formatINR(selectedPayslip.base_salary)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Allowances / HRA</span>
                <strong>{formatINR((selectedPayslip.hra || 0) + (selectedPayslip.allowances || 0))}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#EF4444' }}>
                <span>Loss of Pay (LOP) & Deductions</span>
                <strong>-{formatINR((selectedPayslip.lop_deduction || 0) + (selectedPayslip.pf_deduction || 0) + (selectedPayslip.tax_deduction || 0))}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #CBD5E1', paddingTop: '8px', fontSize: '1rem', color: '#059669' }}>
                <strong>Net Payable Amount</strong>
                <strong>{formatINR(selectedPayslip.net_pay)}</strong>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-outline" onClick={() => setSelectedPayslip(null)}>
                Close
              </button>
              <button type="button" className="btn-solid-primary" onClick={() => window.print()}>
                Print / Save PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
