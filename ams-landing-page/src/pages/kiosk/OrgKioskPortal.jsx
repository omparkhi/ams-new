import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Lottie } from 'lottie-react';
import loaderAnimation from '../../assets/Loader.json';
import api from '../../services/api';
import { getLiveTimeIST } from '../../utils/timeUtils';
import '../auth/Login.css';

export default function OrgKioskPortal({ defaultMode }) {
  const { orgSlug } = useParams();
  const slug = (orgSlug || '').trim().toLowerCase();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { userLogin, userRegister } = useAuth();

  // Organization data state
  const [orgData, setOrgData] = useState(null);
  const [loadingOrg, setLoadingOrg] = useState(Boolean(slug));
  const [orgError, setOrgError] = useState('');

  // Mode: 'signin' or 'signup'
  const initialMode = defaultMode || (searchParams.get('signup') === 'true' ? 'signup' : 'signin');
  const [mode, setMode] = useState(initialMode);

  // Form Fields
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [orgPin, setOrgPin] = useState(searchParams.get('code') || '');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Submitting & Feedback
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Live IST Clock
  const [liveTime, setLiveTime] = useState(getLiveTimeIST());
  useEffect(() => {
    const timer = setInterval(() => setLiveTime(getLiveTimeIST()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch Public Organization Data
  useEffect(() => {
    if (!slug) {
      setLoadingOrg(false);
      return;
    }

    const fetchOrg = async () => {
      setLoadingOrg(true);
      setOrgError('');
      try {
        const res = await api.request(`/kiosk/org/${slug}`);
        setOrgData(res);
        if (res.kiosk_pin && !orgPin) {
          setOrgPin(res.kiosk_pin);
        }
        // Remember slug for smooth return upon sign out
        localStorage.setItem('ams_last_kiosk_slug', slug);
      } catch (err) {
        setOrgError(err.message || 'Organization workspace not found. Please verify your terminal link.');
      } finally {
        setLoadingOrg(false);
      }
    };

    fetchOrg();
  }, [slug]);

  // Form Submit Handler
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    setSuccessMsg('');

    if (mode === 'signin') {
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
      // Create Account (Sign Up)
      if (!fullName.trim()) {
        setAuthError('Please enter your full name.');
        return;
      }
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setAuthError('Please enter a valid work or personal email address.');
        return;
      }
      if (!password || password.length < 6) {
        setAuthError('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setAuthError('Passwords do not match. Please verify both password fields.');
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

  const orgName = orgData?.company_name || (slug ? slug.toUpperCase() : 'Workspace Terminal');

  // Loading Screen
  if (loadingOrg) {
    return (
      <div style={{
        minHeight: '100vh',
        width: '100%',
        backgroundColor: '#FFFFFF',
        padding: '12px',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: "'Inter', sans-serif"
      }}>
        <div style={{
          minHeight: 'calc(100vh - 24px)',
          width: '100%',
          backgroundColor: '#8E84EE',
          backgroundImage: 'linear-gradient(180deg, #7167E8 0%, #8278EB 20%, #9389EE 45%, #8E84EE 72%, #8278EB 100%)',
          borderRadius: '16px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#FFFFFF'
        }}>
          <div style={{
            width: '42px',
            height: '42px',
            border: '3px solid rgba(255,255,255,0.25)',
            borderTopColor: '#FFFFFF',
            borderRadius: '50%',
            animation: 'spin 1s linear infinite',
            marginBottom: '16px'
          }} />
          <p style={{ fontSize: '0.96rem', fontWeight: 600 }}>Connecting to Organization Workspace...</p>
        </div>
      </div>
    );
  }

  // Error Screen
  if (orgError) {
    return (
      <div style={{
        minHeight: '100vh',
        width: '100%',
        backgroundColor: '#FFFFFF',
        padding: '12px',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: "'Inter', sans-serif"
      }}>
        <div style={{
          minHeight: 'calc(100vh - 24px)',
          width: '100%',
          backgroundColor: '#8E84EE',
          backgroundImage: 'linear-gradient(180deg, #7167E8 0%, #8278EB 20%, #9389EE 45%, #8E84EE 72%, #8278EB 100%)',
          borderRadius: '16px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px'
        }}>
          <div className="login-card-container" style={{ textAlign: 'center', maxWidth: '440px' }}>
            <div style={{
              width: '48px',
              height: '48px',
              margin: '0 auto 14px auto',
              borderRadius: '50%',
              background: '#FEF2F2',
              color: '#EF4444',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <h2 className="login-card-title" style={{ fontSize: '1.25rem', marginBottom: '8px' }}>Terminal Not Found</h2>
            <p style={{ fontSize: '0.86rem', color: 'rgba(255,255,255,0.85)', margin: '0 0 20px 0' }}>{orgError}</p>
            <Link to="/login" className="login-submit-btn" style={{ textDecoration: 'none' }}>
              <span>Go to Main Sign In</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{
      minHeight: '100vh',
      width: '100%',
      backgroundColor: '#FFFFFF',
      padding: '10px 14px',
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
      alignItems: 'center',
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    }}>
      <div style={{
        minHeight: 'calc(100vh - 20px)',
        width: '100%',
        backgroundColor: '#8E84EE',
        backgroundImage: 'linear-gradient(180deg, #7167E8 0%, #8278EB 20%, #9389EE 45%, #8E84EE 72%, #8278EB 100%)',
        borderRadius: '16px',
        position: 'relative',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '20px 16px',
        boxSizing: 'border-box'
      }}>
        {/* Background Texture */}
        <img
          src="/images/693f7a801b0f40ebff9c2e56_Mask%20group%20%284%29.png"
          alt=""
          className="login-hero-texture"
          loading="lazy"
        />
        <div className="login-hero-top-glow" />

        {/* Loader Overlay */}
        {submitting && (
          <div className="login-loader-overlay">
            <div className="login-loader-container">
              <Lottie
                src={loaderAnimation}
                autoplay={true}
                loop={true}
                style={{ width: 140, height: 140 }}
              />
              <span>{successMsg || 'Connecting to Workspace...'}</span>
            </div>
          </div>
        )}

        {/* Top Navbar */}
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

            {/* Organization Badge */}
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
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21h18" />
                <path d="M5 21V7l8-4v18" />
                <path d="M19 21V11l-6-3" />
              </svg>
              <span>{orgName}</span>
            </span>
          </div>
        </nav>

        {/* Main Authentication Card */}
        <main className="login-card-container" style={{
          marginTop: '60px',
          marginBottom: '20px',
          maxWidth: '480px',
          width: '100%'
        }}>
          {/* Segmented Mode Selector Tabs */}
          <div style={{
            display: 'flex',
            background: 'rgba(0, 0, 0, 0.22)',
            padding: '4px',
            borderRadius: '12px',
            marginBottom: '16px',
            border: '1px solid rgba(255, 255, 255, 0.18)'
          }}>
            <button
              type="button"
              onClick={() => { setMode('signin'); setAuthError(''); setSuccessMsg(''); }}
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: '9px',
                border: 'none',
                background: mode === 'signin' ? '#FFFFFF' : 'transparent',
                color: mode === 'signin' ? '#5B50E5' : 'rgba(255, 255, 255, 0.85)',
                fontWeight: 600,
                fontSize: '0.84rem',
                cursor: 'pointer',
                transition: 'all 0.18s ease',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                <polyline points="10 17 15 12 10 7" />
                <line x1="15" y1="12" x2="3" y2="12" />
              </svg>
              <span>Sign In</span>
            </button>

            <button
              type="button"
              onClick={() => { setMode('signup'); setAuthError(''); setSuccessMsg(''); }}
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: '9px',
                border: 'none',
                background: mode === 'signup' ? '#FFFFFF' : 'transparent',
                color: mode === 'signup' ? '#5B50E5' : 'rgba(255, 255, 255, 0.85)',
                fontWeight: 600,
                fontSize: '0.84rem',
                cursor: 'pointer',
                transition: 'all 0.18s ease',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="8.5" cy="7" r="4" />
                <line x1="20" y1="8" x2="20" y2="14" />
                <line x1="23" y1="11" x2="17" y2="11" />
              </svg>
              <span>Create Account</span>
            </button>
          </div>

          {/* Header */}
          <div className="login-card-header">
            <h1 className="login-card-title">
              {mode === 'signin' ? 'Member Sign In' : 'Create Account'}
            </h1>
            <div className="login-footer-link-wrap">
              {mode === 'signin' ? (
                <>
                  Don't have an account?{' '}
                  <button
                    type="button"
                    className="login-footer-link"
                    onClick={() => { setMode('signup'); setAuthError(''); setSuccessMsg(''); }}
                    style={{ background: 'none', border: 'none', padding: 0 }}
                  >
                    Create Account
                  </button>
                </>
              ) : (
                <>
                  Already registered?{' '}
                  <button
                    type="button"
                    className="login-footer-link"
                    onClick={() => { setMode('signin'); setAuthError(''); setSuccessMsg(''); }}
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
            <div style={{
              padding: '10px 14px',
              background: '#ECFDF5',
              border: '1px solid #86EFAC',
              borderRadius: '10px',
              color: '#047857',
              fontSize: '0.84rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: '14px'
            }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleAuthSubmit} noValidate>
            {/* SIGN UP: Full Name */}
            {mode === 'signup' && (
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
                    placeholder="Enter your full legal name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="login-text-input"
                    autoComplete="name"
                  />
                </div>
              </div>
            )}

            {/* Email / Username Field */}
            <div className="login-form-group">
              <label className="login-form-label" htmlFor="emailOrUser">
                {mode === 'signin' ? 'Email Address or Username' : 'Work or Personal Email'} <span className="required-star">*</span>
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
                  type={mode === 'signin' ? 'text' : 'email'}
                  required
                  placeholder={mode === 'signin' ? 'Enter email address or username' : 'e.g. member@organization.com'}
                  value={mode === 'signin' ? loginIdentifier : email}
                  onChange={(e) => mode === 'signin' ? setLoginIdentifier(e.target.value) : setEmail(e.target.value)}
                  className="login-text-input"
                  autoComplete={mode === 'signin' ? 'username' : 'email'}
                />
              </div>
            </div>

            {/* SIGN UP: Organization Access PIN / Code */}
            {mode === 'signup' && (
              <div className="login-form-group">
                <label className="login-form-label" htmlFor="orgPin">
                  Organization Access PIN / Code <span className="required-star">*</span>
                </label>
                <div className="login-input-box">
                  <span className="login-input-icon">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <input
                    id="orgPin"
                    type="text"
                    required
                    placeholder="e.g. 385577"
                    value={orgPin}
                    onChange={(e) => setOrgPin(e.target.value)}
                    className="login-text-input"
                  />
                  {orgPin && (
                    <span style={{
                      marginRight: '8px',
                      padding: '2px 8px',
                      background: 'rgba(16, 185, 129, 0.2)',
                      color: '#10B981',
                      borderRadius: '12px',
                      fontSize: '0.74rem',
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}>
                      ✓ Verified
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Password */}
            <div className="login-form-group">
              <label className="login-form-label" htmlFor="password">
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
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder={mode === 'signup' ? 'Create a secure password (min 6 chars)' : 'Enter your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="login-text-input"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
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

            {/* SIGN UP: Confirm Password */}
            {mode === 'signup' && (
              <div className="login-form-group">
                <label className="login-form-label" htmlFor="confirmPassword">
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
                    id="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    placeholder="Re-enter your password"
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

            {/* Primary Submit Button */}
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
                  <span>{mode === 'signin' ? 'Signing In...' : 'Registering...'}</span>
                </>
              ) : (
                <>
                  <span>{mode === 'signin' ? 'Sign In to Member Portal' : 'Create Account & Enter Dashboard'}</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12" />
                    <polyline points="12 5 19 12 12 19" />
                  </svg>
                </>
              )}
            </button>
          </form>

          {/* Switch Footer */}
          <div style={{ marginTop: '16px', textAlign: 'center', fontSize: '0.82rem', color: 'rgba(255, 255, 255, 0.85)' }}>
            {mode === 'signin' ? (
              <>
                New member?{' '}
                <button
                  type="button"
                  onClick={() => { setMode('signup'); setAuthError(''); setSuccessMsg(''); }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#FFFFFF',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => { setMode('signin'); setAuthError(''); setSuccessMsg(''); }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#FFFFFF',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  Sign in here
                </button>
              </>
            )}
          </div>
        </main>

        {/* Footer Note */}
        <div style={{
          textAlign: 'center',
          color: 'rgba(255, 255, 255, 0.72)',
          fontSize: '0.78rem',
          zIndex: 10
        }}>
          Attendify Contactless Attendance & Shift Management • Dedicated Organization Portal
        </div>
      </div>
    </div>
  );
}
