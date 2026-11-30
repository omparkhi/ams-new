import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Lottie } from 'lottie-react';
import loaderAnimation from '../../assets/Loader.json';
import api from '../../services/api';
import { formatTimeIST, getLiveTimeIST } from '../../utils/timeUtils';
import '../auth/Login.css';
import './OrgKioskPortal.css';

export default function OrgKioskPortal() {
  const { orgSlug } = useParams();
  const slug = (orgSlug || '').trim().toLowerCase();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { userLogin, userRegister } = useAuth();

  // Organization data state
  const [orgData, setOrgData] = useState(null);
  const [loadingOrg, setLoadingOrg] = useState(true);
  const [orgError, setOrgError] = useState('');

  // Primary view: 'auth' (Sign In / Sign Up) or 'camera' (Front-Desk Face Scanner)
  const initialView = searchParams.get('mode') === 'camera' ? 'camera' : 'auth';
  const [view, setView] = useState(initialView);

  // Auth Mode: 'signin' or 'signup'
  const initialAuthMode = searchParams.get('signup') === 'true' ? 'signup' : 'signin';
  const [authMode, setAuthMode] = useState(initialAuthMode);

  // Auth Form Fields
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [orgPin, setOrgPin] = useState(searchParams.get('code') || '');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Form Submitting & Alerts
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Live IST Clock
  const [liveTime, setLiveTime] = useState(getLiveTimeIST());
  useEffect(() => {
    const timer = setInterval(() => setLiveTime(getLiveTimeIST()), 1000);
    return () => clearInterval(timer);
  }, []);

  // 1. Fetch Public Organization Data
  useEffect(() => {
    if (!slug) {
      setOrgError('No organization identifier provided in terminal URL.');
      setLoadingOrg(false);
      return;
    }

    const fetchOrg = async () => {
      setLoadingOrg(true);
      setOrgError('');
      try {
        const res = await api.request(`/kiosk/org/${slug}`);
        setOrgData(res);
        // Pre-fill PIN if available and not yet set
        if (res.kiosk_pin && !orgPin) {
          setOrgPin(res.kiosk_pin);
        }
      } catch (err) {
        setOrgError(err.message || 'Organization not found. Please verify your terminal link.');
      } finally {
        setLoadingOrg(false);
      }
    };

    fetchOrg();
  }, [slug]);

  // --------------------------------------------------------------------------
  // AUTHENTICATION: Sign In & Create Account Handlers
  // --------------------------------------------------------------------------
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    setSuccessMsg('');

    if (authMode === 'signin') {
      if (!loginIdentifier.trim()) {
        setAuthError('Please enter your email address or username.');
        return;
      }
      if (!password) {
        setAuthError('Please enter your password.');
        return;
      }

      setSubmitting(true);
      try {
        await userLogin(loginIdentifier.trim(), password);
        setSuccessMsg('Sign in successful! Entering dashboard...');
        setTimeout(() => {
          navigate('/user/dashboard', { replace: true });
        }, 500);
      } catch (err) {
        setAuthError(err.message || 'Invalid credentials. Please verify your email/username and password.');
        setSubmitting(false);
      }
    } else {
      // Sign Up (Create Account)
      if (!fullName.trim()) {
        setAuthError('Please provide your full name.');
        return;
      }
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setAuthError('Please provide a valid work or personal email address.');
        return;
      }
      if (!password || password.length < 6) {
        setAuthError('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setAuthError('Passwords do not match. Please re-enter your password.');
        return;
      }

      const effectivePin = (orgPin || orgData?.kiosk_pin || '').trim();
      if (!effectivePin && !slug) {
        setAuthError('Organization access code or PIN is required.');
        return;
      }

      setSubmitting(true);
      try {
        await userRegister({
          name: fullName.trim(),
          email: email.trim(),
          password: password,
          code: effectivePin,
          slug: slug
        });
        setSuccessMsg('Account created successfully! Loading your dashboard...');
        setTimeout(() => {
          navigate('/user/dashboard', { replace: true });
        }, 600);
      } catch (err) {
        setAuthError(err.message || 'Account registration failed. Please try again.');
        setSubmitting(false);
      }
    }
  };

  // --------------------------------------------------------------------------
  // CAMERA SCANNER: Hardware Webcam & Attendance Capture Logic
  // --------------------------------------------------------------------------
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [streamActive, setStreamActive] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [scanMessage, setScanMessage] = useState('');
  const [scanError, setScanError] = useState('');
  const [successModal, setSuccessModal] = useState(null);

  useEffect(() => {
    if (successModal) {
      const t = setTimeout(() => setSuccessModal(null), 3800);
      return () => clearTimeout(t);
    }
  }, [successModal]);

  useEffect(() => {
    if (view !== 'camera') {
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((t) => t.stop());
        videoRef.current.srcObject = null;
      }
      setStreamActive(false);
      return;
    }

    let stream = null;
    navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: 'user' }
    })
      .then((s) => {
        stream = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          setStreamActive(true);
        }
      })
      .catch((err) => {
        console.error('Camera access error:', err);
        setScanError('Unable to access webcam. Please ensure camera permissions are allowed in your browser.');
      });

    return () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      setStreamActive(false);
    };
  }, [view]);

  const handleCaptureAttendance = async () => {
    if (!videoRef.current || !canvasRef.current || !streamActive || isProcessing) return;

    setIsProcessing(true);
    setScanError('');
    setScanMessage('Verifying biometric facial features & shift rules...');

    try {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;

      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = canvas.toDataURL('image/jpeg', 0.88);

      const result = await api.request('/kiosk/scan', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem(`ams_kiosk_token_${slug}`) || ''}`
        },
        body: {
          image: imageData,
          slug: slug
        }
      });

      setScanMessage(result.message || 'Attendance scan complete');

      if (result.name && result.name !== 'Unknown') {
        const isCheckout = result.status === 'checkout_success';
        const isBlocked = result.status === 'checkout_blocked';
        const isCompleted = result.status === 'already_completed';
        const timeVal = formatTimeIST(result.checkout_time || result.checkin_time || liveTime);

        setSuccessModal({
          name: result.name,
          type: isCheckout ? 'checkout' : isBlocked || isCompleted ? 'info' : 'checkin',
          time: timeVal,
          statusBadge: isBlocked ? 'Scan Cooldown' : isCompleted ? 'Attendance Completed' : isCheckout ? 'Check-Out Recorded' : (result.day_status || 'Check-In Recorded'),
          message: result.message || 'Attendance verified successfully!'
        });
      } else {
        setScanError(result.message || 'Face not recognized. If you are new, please create an account using the Sign Up form.');
      }
    } catch (err) {
      setScanError(err.message || 'Verification error. Please retry or sign in manually.');
      setScanMessage('');
    } finally {
      setIsProcessing(false);
    }
  };

  // --------------------------------------------------------------------------
  // RENDER: Loading & Error States
  // --------------------------------------------------------------------------
  if (loadingOrg) {
    return (
      <div className="attendify-login-page">
        <div className="login-hero-container">
          <img src="/images/693f7a801b0f40ebff9c2e56_Mask%20group%20%284%29.png" alt="" className="login-hero-texture" />
          <div className="login-hero-top-glow" />
          <div style={{ textAlign: 'center', color: '#FFFFFF', zIndex: 10 }}>
            <div style={{
              width: '42px',
              height: '42px',
              border: '3px solid rgba(255,255,255,0.25)',
              borderTopColor: '#FFFFFF',
              borderRadius: '50%',
              animation: 'spin 1s linear infinite',
              margin: '0 auto 16px auto'
            }} />
            <p style={{ fontSize: '0.96rem', fontWeight: 600 }}>Connecting to Organization Terminal...</p>
          </div>
        </div>
      </div>
    );
  }

  if (orgError) {
    return (
      <div className="attendify-login-page">
        <div className="login-hero-container">
          <img src="/images/693f7a801b0f40ebff9c2e56_Mask%20group%20%284%29.png" alt="" className="login-hero-texture" />
          <div className="login-hero-top-glow" />
          <div className="login-card-container" style={{ textAlign: 'center', zIndex: 10 }}>
            <div style={{ width: '48px', height: '48px', margin: '0 auto 12px auto', borderRadius: '50%', background: '#FEF2F2', color: '#EF4444', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <h2 className="login-card-title">Terminal Link Not Found</h2>
            <p style={{ fontSize: '0.86rem', color: '#565479', margin: '8px 0 20px 0' }}>{orgError}</p>
            <Link to="/login" className="login-submit-btn" style={{ textDecoration: 'none' }}>
              <span>Go to Main Sign In</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // MAIN RENDER: EXACTLY SIMILAR SIGN IN & SIGN UP PAGE (Matching Main Site)
  // --------------------------------------------------------------------------
  return (
    <div className="attendify-login-page">
      <div className="login-hero-container">
        {/* Exact Hero Texture - Smoothly masked matching Home & Login */}
        <img
          src="/images/693f7a801b0f40ebff9c2e56_Mask%20group%20%284%29.png"
          alt=""
          className="login-hero-texture"
          loading="lazy"
        />
        <div className="login-hero-top-glow" />

        {/* Centered Lottie Loader Overlay during Submit */}
        {submitting && (
          <div className="login-loader-overlay">
            <div className="login-loader-container">
              <Lottie
                src={loaderAnimation}
                autoplay={true}
                loop={true}
                style={{ width: 140, height: 140 }}
              />
              <span>{successMsg || 'Authenticating with Workspace...'}</span>
            </div>
          </div>
        )}

        {/* Top Navbar matching Main Site */}
        <nav className="login-top-nav" aria-label="Terminal Navigation">
          <Link to="/" className="login-nav-logo" title="Attendify Home">
            <img src="/attendify-logo.png" alt="Attendify" />
          </Link>

          <div className="login-nav-right">
            {/* Live IST Clock */}
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 14px',
              background: 'rgba(255, 255, 255, 0.22)',
              border: '1px solid rgba(255, 255, 255, 0.35)',
              borderRadius: '20px',
              color: '#FFFFFF',
              fontSize: '0.82rem',
              fontWeight: 600,
              backdropFilter: 'blur(4px)'
            }}>
              <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#10B981', boxShadow: '0 0 8px #10B981' }} />
              <span>{liveTime} IST</span>
            </span>

            {/* Organization Tag */}
            <span style={{
              padding: '6px 14px',
              background: 'rgba(255, 255, 255, 0.22)',
              border: '1px solid rgba(255, 255, 255, 0.35)',
              borderRadius: '20px',
              color: '#FFFFFF',
              fontSize: '0.84rem',
              fontWeight: 600,
              backdropFilter: 'blur(4px)'
            }}>
              {orgData?.company_name || 'Organization Workspace'}
            </span>

            {/* Toggle between User Portal & Face Camera Scanner */}
            <button
              type="button"
              onClick={() => { setView(view === 'camera' ? 'auth' : 'camera'); setScanError(''); setScanMessage(''); }}
              className="login-nav-pill-btn"
              style={{
                cursor: 'pointer',
                background: view === 'camera' ? '#FFFFFF' : 'rgba(255, 255, 255, 0.18)',
                color: view === 'camera' ? '#6857DF' : '#FFFFFF',
                border: '1px solid rgba(255, 255, 255, 0.40)'
              }}
            >
              <span>{view === 'camera' ? '← Member Portal' : '📷 Camera Scanner'}</span>
            </button>
          </div>
        </nav>

        {/* =====================================================================
            VIEW 1: SIGN IN / SIGN UP AUTHENTICATION CARD
            ===================================================================== */}
        {view === 'auth' && (
          <main className="login-card-container" style={{ maxHeight: authMode === 'signup' ? '92vh' : 'auto', overflowY: 'auto' }}>
            {/* Card Header inside the Box */}
            <div className="login-card-header">
              <h1 className="login-card-title">
                {authMode === 'signin' ? 'Sign In' : 'Create Account'}
              </h1>
              <div className="login-footer-link-wrap">
                {authMode === 'signin' ? (
                  <>
                    Don't have an account?{' '}
                    <button
                      type="button"
                      className="login-footer-link"
                      onClick={() => { setAuthMode('signup'); setAuthError(''); setSuccessMsg(''); }}
                      style={{ background: 'none', border: 'none', padding: 0 }}
                    >
                      Sign Up
                    </button>
                  </>
                ) : (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      className="login-footer-link"
                      onClick={() => { setAuthMode('signin'); setAuthError(''); setSuccessMsg(''); }}
                      style={{ background: 'none', border: 'none', padding: 0 }}
                    >
                      Sign In
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Error Alert */}
            {authError && (
              <div className="login-alert-error" role="alert" style={{ marginBottom: '14px' }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: '1px' }}>
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <div>{authError}</div>
              </div>
            )}

            {/* Success Alert */}
            {successMsg && !submitting && (
              <div style={{ padding: '10px 14px', background: '#ECFDF5', border: '1px solid #86EFAC', borderRadius: '10px', color: '#047857', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
                <span>{successMsg}</span>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} noValidate>
              {/* ----------------- SIGN UP MODE EXTRA FIELDS ----------------- */}
              {authMode === 'signup' && (
                <div className="login-form-group">
                  <label className="login-form-label" htmlFor="fullName">
                    Full Name <span className="required-star">*</span>
                  </label>
                  <div className="login-input-box">
                    <span className="login-input-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                    </span>
                    <input
                      id="fullName"
                      type="text"
                      required
                      placeholder="e.g. Alex Johnson"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="login-text-input"
                    />
                  </div>
                </div>
              )}

              {/* ----------------- EMAIL ADDRESS ----------------- */}
              <div className="login-form-group">
                <label className="login-form-label" htmlFor="emailOrUser">
                  {authMode === 'signup' ? 'Work / Personal Email' : 'Email Address or Username'} <span className="required-star">*</span>
                </label>
                <div className="login-input-box">
                  <span className="login-input-icon">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                      <polyline points="22,6 12,13 2,6" />
                    </svg>
                  </span>
                  <input
                    id="emailOrUser"
                    type={authMode === 'signup' ? 'email' : 'text'}
                    required
                    placeholder={authMode === 'signup' ? 'e.g. alex@example.com' : 'Enter username or email'}
                    value={authMode === 'signup' ? email : loginIdentifier}
                    onChange={(e) => authMode === 'signup' ? setEmail(e.target.value) : setLoginIdentifier(e.target.value)}
                    className="login-text-input"
                    autoComplete={authMode === 'signup' ? 'email' : 'username'}
                  />
                </div>
              </div>

              {/* ----------------- ACCESS PIN (Only in Signup) ----------------- */}
              {authMode === 'signup' && (
                <div className="login-form-group">
                  <label className="login-form-label" htmlFor="kioskPin">
                    Organization PIN / Access Code <span className="required-star">*</span>
                  </label>
                  <div className="login-input-box">
                    <span className="login-input-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      id="kioskPin"
                      type="text"
                      required
                      placeholder="e.g. 385577"
                      value={orgPin}
                      onChange={(e) => setOrgPin(e.target.value)}
                      className="login-text-input"
                      style={{ letterSpacing: '1px', fontWeight: '600' }}
                    />
                  </div>
                  {orgData?.company_name && (
                    <div style={{ fontSize: '0.74rem', color: '#10B981', marginTop: '4px', fontWeight: 600 }}>
                      ✓ Verified Organization: <strong>{orgData.company_name}</strong>
                    </div>
                  )}
                </div>
              )}

              {/* ----------------- PASSWORD ----------------- */}
              <div className="login-form-group" style={{ marginBottom: authMode === 'signup' ? '12px' : '14px' }}>
                <label className="login-form-label" htmlFor="authPassword">
                  Password <span className="required-star">*</span>
                </label>
                <div className="login-input-box">
                  <span className="login-input-icon">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <input
                    id="authPassword"
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder={authMode === 'signup' ? 'Min 6 characters' : 'Enter your password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="login-text-input"
                    autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="login-eye-toggle-btn"
                    title={showPassword ? 'Hide password' : 'Show password'}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="13" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              {/* ----------------- CONFIRM PASSWORD (Only in Signup) ----------------- */}
              {authMode === 'signup' && (
                <div className="login-form-group" style={{ marginBottom: '14px' }}>
                  <label className="login-form-label" htmlFor="confirmAuthPassword">
                    Confirm Password <span className="required-star">*</span>
                  </label>
                  <div className="login-input-box">
                    <span className="login-input-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      id="confirmAuthPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      placeholder="Repeat your password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="login-text-input"
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="login-eye-toggle-btn"
                      title={showConfirmPassword ? 'Hide password' : 'Show password'}
                      aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    >
                      {showConfirmPassword ? (
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                          <line x1="1" y1="1" x2="23" y2="23" />
                        </svg>
                      ) : (
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                          <circle cx="12" cy="13" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Primary CTA Submit Button */}
              <button
                type="submit"
                disabled={submitting}
                className="login-submit-btn"
                style={{ marginTop: '16px' }}
              >
                {submitting ? (
                  <>
                    <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ animation: 'spin 1s linear infinite' }}>
                      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                    </svg>
                    <span>{authMode === 'signup' ? 'Creating Account...' : 'Authenticating...'}</span>
                  </>
                ) : (
                  <>
                    <span>{authMode === 'signup' ? 'Create Account & Enter' : 'Sign In to Workspace'}</span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </>
                )}
              </button>
            </form>

            {/* Quick Switch to Camera Scanner */}
            <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid #EAEBF2', textAlign: 'center' }}>
              <span style={{ fontSize: '0.84rem', color: '#565479' }}>
                Need contactless attendance scanning?{' '}
              </span>
              <button
                type="button"
                onClick={() => { setView('camera'); setScanError(''); setScanMessage(''); }}
                style={{ background: 'none', border: 'none', color: '#6857DF', fontWeight: 600, fontSize: '0.84rem', cursor: 'pointer', padding: 0 }}
              >
                Open Camera Scanner 📷
              </button>
            </div>
          </main>
        )}

        {/* =====================================================================
            VIEW 2: CONTACTLESS ATTENDANCE SCANNER (Webcam Biometric Terminal)
            ===================================================================== */}
        {view === 'camera' && (
          <main className="login-card-container" style={{ maxWidth: '640px' }}>
            <div className="login-card-header" style={{ marginBottom: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                <h1 className="login-card-title" style={{ fontSize: '1.25rem' }}>
                  Front-Desk Attendance Scanner
                </h1>
                <button
                  type="button"
                  onClick={() => setView('auth')}
                  className="login-footer-link"
                  style={{ background: 'none', border: 'none', padding: 0, fontWeight: 600 }}
                >
                  ← Back to Sign In
                </button>
              </div>
              <p style={{ fontSize: '0.82rem', color: '#565479', margin: '4px 0 0 0' }}>
                Align your face inside the viewfinder to mark check-in or check-out automatically.
              </p>
            </div>

            {/* Scanner Webcam Viewport */}
            <div className="kiosk-camera-viewport" style={{ position: 'relative', width: '100%', height: '340px', background: '#0F172A', borderRadius: '14px', overflow: 'hidden' }}>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
              <canvas ref={canvasRef} style={{ display: 'none' }} />

              {/* Viewfinder Target Overlay */}
              <div className="kiosk-target-reticle" style={{ pointerEvents: 'none' }}>
                <div className="reticle-corner top-left" />
                <div className="reticle-corner top-right" />
                <div className="reticle-corner bottom-left" />
                <div className="reticle-corner bottom-right" />
              </div>

              {!streamActive && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', fontSize: '0.90rem', padding: '20px', textAlign: 'center' }}>
                  Starting webcam stream... Please ensure camera permission is allowed.
                </div>
              )}
            </div>

            {/* Status & Messages */}
            {scanMessage && !scanError && (
              <div style={{ marginTop: '10px', padding: '8px 12px', background: '#F0EFFF', color: '#6857DF', borderRadius: '8px', fontSize: '0.84rem', textAlign: 'center', fontWeight: 600 }}>
                {scanMessage}
              </div>
            )}
            {scanError && (
              <div className="login-alert-error" style={{ marginTop: '10px' }}>
                <span>{scanError}</span>
              </div>
            )}

            {/* Trigger Capture Button */}
            <button
              type="button"
              onClick={handleCaptureAttendance}
              disabled={isProcessing || !streamActive}
              className="login-submit-btn"
              style={{ marginTop: '14px' }}
            >
              <span>{isProcessing ? 'Verifying Face Biometrics...' : 'Scan & Mark Attendance Now'}</span>
            </button>
          </main>
        )}

        {/* Success Modal Popup for Scanner */}
        {successModal && (
          <div className="kiosk-success-overlay">
            <div className="kiosk-success-card">
              <div className="success-icon-wrap" style={{ background: '#ECFDF5', color: '#10B981' }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <h3 style={{ fontSize: '1.25rem', color: '#1E293B', margin: '8px 0 4px 0' }}>{successModal.name}</h3>
              <div className="status-badge" style={{ display: 'inline-block', padding: '4px 12px', background: '#ECFDF5', color: '#065F46', borderRadius: '12px', fontWeight: 700, fontSize: '0.82rem', marginBottom: '8px' }}>
                {successModal.statusBadge}
              </div>
              <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#322B80', marginBottom: '4px' }}>
                {successModal.time}
              </div>
              <p style={{ fontSize: '0.84rem', color: '#64748B', margin: 0 }}>{successModal.message}</p>
            </div>
          </div>
        )}

        {/* Link to Admin Login */}
        <div style={{ position: 'relative', zIndex: 10, textAlign: 'center', marginTop: '16px', fontSize: '0.80rem', color: 'rgba(255, 255, 255, 0.85)' }}>
          Are you an organization administrator?{' '}
          <Link to="/login" style={{ color: '#FFFFFF', fontWeight: 600, textDecoration: 'underline' }}>
            Sign In as Admin →
          </Link>
        </div>
      </div>
    </div>
  );
}
