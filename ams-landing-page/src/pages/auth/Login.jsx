import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Lottie } from 'lottie-react';
import loaderAnimation from '../../assets/Loader.json';
import './Login.css';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, userLogin } = useAuth();

  const queryParams = new URLSearchParams(location.search);
  const initialPortal = queryParams.get('portal') === 'user' ? 'user' : 'admin';
  const [portalType, setPortalType] = useState(initialPortal);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const from = location.state?.from?.pathname || (portalType === 'user' ? '/user/dashboard' : '/app/dashboard');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      let loggedInUser = null;
      if (portalType === 'user') {
        try {
          loggedInUser = await userLogin(username.trim(), password);
        } catch (uErr) {
          loggedInUser = await login(username.trim(), password);
        }
      } else {
        loggedInUser = await login(username.trim(), password);
      }

      if (loggedInUser?.role === 'student' || loggedInUser?.role === 'user') {
        navigate('/user/dashboard', { replace: true });
      } else {
        navigate(from, { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Invalid username or password. Please verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="attendify-login-page">
      <div className="login-hero-container">
        {/* Exact Hero Texture */}
        <img
          src="/images/693f7a801b0f40ebff9c2e56_Mask%20group%20%284%29.png"
          alt=""
          className="login-hero-texture"
          loading="lazy"
        />
        <div className="login-hero-top-glow" />

        {/* Centered Lottie Loader Overlay */}
        {submitting && (
          <div className="login-loader-overlay">
            <div className="login-loader-container">
              <Lottie
                src={loaderAnimation}
                autoplay={true}
                loop={true}
                style={{ width: 140, height: 140 }}
              />
            </div>
          </div>
        )}

        {/* Top Navbar */}
        <nav className="login-top-nav" aria-label="Main Navigation">
          <Link to="/" className="login-nav-logo" title="Attendify Home">
            <img src="/attendify-logo.png" alt="Attendify" />
          </Link>
          <div className="login-nav-right">
            <Link to="/" className="login-nav-link">
              <span>Home</span>
            </Link>
            <Link to="/signup" className="login-nav-pill-btn">
              <span>Create Account →</span>
            </Link>
          </div>
        </nav>

        {/* Main Compact Login Card */}
        <main className="login-card-container">
          {/* Dual Portal Switcher Tabs */}
          <div style={{
            display: 'flex',
            background: 'rgba(0, 0, 0, 0.20)',
            padding: '4px',
            borderRadius: '12px',
            marginBottom: '16px',
            border: '1px solid rgba(255, 255, 255, 0.18)'
          }}>
            <button
              type="button"
              onClick={() => { setPortalType('admin'); setError(''); }}
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: '9px',
                border: 'none',
                background: portalType === 'admin' ? '#FFFFFF' : 'transparent',
                color: portalType === 'admin' ? '#5B50E5' : 'rgba(255, 255, 255, 0.85)',
                fontWeight: 600,
                fontSize: '0.82rem',
                cursor: 'pointer',
                transition: 'all 0.18s ease',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21h18" />
                <path d="M5 21V7l8-4v18" />
                <path d="M19 21V11l-6-3" />
              </svg>
              <span>Admin Portal</span>
            </button>
            <button
              type="button"
              onClick={() => { setPortalType('user'); setError(''); }}
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: '9px',
                border: 'none',
                background: portalType === 'user' ? '#FFFFFF' : 'transparent',
                color: portalType === 'user' ? '#5B50E5' : 'rgba(255, 255, 255, 0.85)',
                fontWeight: 600,
                fontSize: '0.82rem',
                cursor: 'pointer',
                transition: 'all 0.18s ease',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span>Member / User</span>
            </button>
          </div>

          {/* Card Header inside the Box */}
          <div className="login-card-header">
            <h1 className="login-card-title">
              {portalType === 'admin' ? 'Admin Sign In' : 'Member Sign In'}
            </h1>
            <div className="login-footer-link-wrap">
              {portalType === 'admin' ? (
                <>
                  Don't have an account?{' '}
                  <Link to="/signup" className="login-footer-link">
                    Signup
                  </Link>
                </>
              ) : (
                <>
                  Sign in to view attendance, punches & payslips
                </>
              )}
            </div>
          </div>

          {/* Error Alert if any */}
          {error && (
            <div className="login-alert-error" role="alert">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: '1px' }}>
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
              </svg>
              <div>{error}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate>
            {/* Username or Email */}
            <div className="login-form-group">
              <label className="login-form-label" htmlFor="username">
                {portalType === 'admin' ? 'Admin Username or Email' : 'Member Email or Username'} <span className="required-star">*</span>
              </label>
              <div className="login-input-box">
                <span className="login-input-icon">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                  </svg>
                </span>
                <input
                  id="username"
                  type="text"
                  name="username"
                  required
                  placeholder={portalType === 'admin' ? 'Enter admin username or email' : 'Enter your registered email or username'}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="login-text-input"
                  autoComplete="username"
                />
              </div>
            </div>

            {/* Password */}
            <div className="login-form-group" style={{ marginBottom: '14px' }}>
              <label className="login-form-label" htmlFor="password">
                Password <span className="required-star">*</span>
              </label>
              <div className="login-input-box">
                <span className="login-input-icon">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                    <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                  </svg>
                </span>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  required
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="login-text-input"
                  autoComplete="current-password"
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
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
                      <line x1="1" y1="1" x2="23" y2="23"></line>
                    </svg>
                  ) : (
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                      <circle cx="12" cy="13" r="3"></circle>
                    </svg>
                  )}
                </button>
              </div>
            </div>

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
                    <path d="M21 12a9 9 0 1 1-6.219-8.56"></path>
                  </svg>
                  <span>Authenticating...</span>
                </>
              ) : (
                <>
                  <span>{portalType === 'admin' ? 'Sign In to Workspace' : 'Sign In as Member'}</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                    <polyline points="12 5 19 12 12 19"></polyline>
                  </svg>
                </>
              )}
            </button>
          </form>

          {/* User Portal Helper Footer */}
          {portalType === 'user' && (
            <div style={{ marginTop: '14px', textAlign: 'center', fontSize: '0.78rem', color: 'rgba(255, 255, 255, 0.76)' }}>
              Need to register as a new member? Use the organization link provided by your admin.
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
