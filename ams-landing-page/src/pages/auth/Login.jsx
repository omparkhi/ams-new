import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import { Lottie } from 'lottie-react';
import loaderAnimation from '../../assets/Loader.json';
import './Login.css';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();

  const initialMode = new URLSearchParams(location.search).get('mode') === 'forgot' ? 'forgot_send' : 'signin';
  const [viewMode, setViewMode] = useState(initialMode); // 'signin' | 'forgot_send' | 'forgot_reset'

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Forgot Password state
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetEmailHint, setResetEmailHint] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetCooldown, setResetCooldown] = useState(0);

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const t = setInterval(() => setResetCooldown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [resetCooldown]);

  const from = location.state?.from?.pathname || '/app/dashboard';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setSubmitting(true);

    try {
      const loggedInUser = await login(username, password);
      if (loggedInUser?.is_first_login) {
        const orgData = {
          company_id: loggedInUser.company_id || '',
          company_name: loggedInUser.company_name || '',
          branch_name: loggedInUser.branch_name || '',
          username: loggedInUser.username || '',
          organization_type: loggedInUser.organization_type || 'corporate',
          attendance_mode: loggedInUser.attendance_mode || 'daily_shift',
          slug: loggedInUser.slug || '',
          kiosk_pin: loggedInUser.kiosk_pin || '123456',
          is_branch_onboarding: true
        };
        localStorage.removeItem('ams_onboarding_structure');
        localStorage.removeItem('ams_onboarding_shift');
        localStorage.removeItem('ams_onboarding_geo');
        localStorage.removeItem('ams_onboarding_network');
        localStorage.setItem('ams_onboarding_org', JSON.stringify(orgData));
        localStorage.setItem('ams_onboarding_step', '1');
        navigate('/signup/onboard', { replace: true });
      } else {
        navigate(from, { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Invalid username or password. Please verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResetOtp = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    if (!resetIdentifier.trim()) {
      setError('Please enter your registered email or username.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.sendForgotPasswordOtp({ identifier: resetIdentifier.trim() });
      setResetEmailHint(res?.email_hint || '');
      setResetCooldown(res?.resend_cooldown || 45);
      setResetOtp('');
      setNewPassword('');
      setConfirmNewPassword('');
      setViewMode('forgot_reset');
    } catch (err) {
      setError(err.message || 'Could not send password reset code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    const cleanOtp = resetOtp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Please enter the 6-digit verification code sent to your email.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.resetPasswordWithOtp({
        identifier: resetIdentifier.trim(),
        otp: cleanOtp,
        new_password: newPassword
      });
      setInfoMsg(res?.message || 'Password updated successfully! Sign in with your new password.');
      setPassword('');
      setViewMode('signin');
    } catch (err) {
      setError(err.message || 'Failed to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendResetOtp = async () => {
    if (resetCooldown > 0 || submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await api.sendForgotPasswordOtp({ identifier: resetIdentifier.trim() });
      setResetEmailHint(res?.email_hint || resetEmailHint);
      setResetCooldown(res?.resend_cooldown || 45);
      setInfoMsg('A fresh 6-digit reset code has been sent.');
    } catch (err) {
      setError(err.message || 'Could not resend reset code.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="attendify-login-page">
      <div className="login-hero-container">
        {/* Exact Hero Texture - Smoothly masked matching Home Page */}
        <img
          src="/images/693f7a801b0f40ebff9c2e56_Mask%20group%20%284%29.png"
          alt=""
          className="login-hero-texture"
          loading="lazy"
        />
        <div className="login-hero-top-glow" />
        <img
          src="/images/693f6993aff3e20a61a64fc3_Background%20Container.avif"
          alt=""
          className="login-hero-white-shape"
          loading="lazy"
        />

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

        {/* Top Navbar matching Home page navbar position */}
        <nav className="login-top-nav" aria-label="Main Navigation">
          <Link to="/" className="login-nav-logo" title="Attendify Home">
            <img
              src="/attendify-logo.png"
              alt="Attendify"
            />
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
          {/* Card Header inside the Box */}
          <div className="login-card-header">
            <h1 className="login-card-title">
              {viewMode === 'signin' ? 'Sign In' : 'Reset Password'}
            </h1>
            <div className="login-footer-link-wrap">
              {viewMode === 'signin' ? (
                <>
                  Don&apos;t have an account?
                  <Link to="/signup" className="login-footer-link">
                    Signup
                  </Link>
                </>
              ) : (
                <>
                  Remembered password?
                  <button
                    type="button"
                    onClick={() => { setViewMode('signin'); setError(''); setInfoMsg(''); }}
                    className="login-footer-link"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, font: 'inherit' }}
                  >
                    Sign In
                  </button>
                </>
              )}
            </div>
          </div>

          {infoMsg && (
            <div
              role="status"
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'rgba(16, 185, 129, 0.18)',
                border: '1px solid rgba(16, 185, 129, 0.45)',
                color: '#ECFDF5',
                fontSize: '0.83rem',
                fontWeight: 500,
                marginBottom: '12px'
              }}
            >
              {infoMsg}
            </div>
          )}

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

          {viewMode === 'signin' ? (
          <form onSubmit={handleSubmit} noValidate>
            {/* Username or Work Email */}
            <div className="login-form-group">
              <label className="login-form-label" htmlFor="username">
                Username or Work Email <span className="required-star">*</span>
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
                  placeholder="Enter username or email"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="login-text-input"
                  autoComplete="username"
                />
              </div>
            </div>

            {/* Password */}
            <div className="login-form-group" style={{ marginBottom: '8px' }}>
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

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '10px' }}>
              <button
                type="button"
                onClick={() => {
                  setResetIdentifier(username.trim());
                  setError('');
                  setInfoMsg('');
                  setViewMode('forgot_send');
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'rgba(255, 255, 255, 0.9)',
                  fontSize: '0.8rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                  padding: '2px 0',
                  textDecoration: 'underline'
                }}
              >
                Forgot password?
              </button>
            </div>

            {/* Primary CTA Submit Button */}
            <button
              type="submit"
              disabled={submitting}
              className="login-submit-btn"
              style={{ marginTop: '6px' }}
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
                  <span>Sign In to Workspace</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                    <polyline points="12 5 19 12 12 19"></polyline>
                  </svg>
                </>
              )}
            </button>
          </form>
          ) : viewMode === 'forgot_send' ? (
          <form onSubmit={handleSendResetOtp} noValidate>
            <p style={{ fontSize: '0.84rem', color: 'rgba(255,255,255,0.88)', margin: '0 0 14px 0', lineHeight: 1.45 }}>
              Enter your registered email or admin username. We will send a 6-digit reset code to your account&apos;s recovery email.
            </p>
            <div className="login-form-group" style={{ marginBottom: '14px' }}>
              <label className="login-form-label" htmlFor="reset_identifier">
                Email or Username <span className="required-star">*</span>
              </label>
              <div className="login-input-box">
                <span className="login-input-icon">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                    <polyline points="22,6 12,13 2,6"></polyline>
                  </svg>
                </span>
                <input
                  id="reset_identifier"
                  type="text"
                  required
                  placeholder="Enter registered email or username"
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  className="login-text-input"
                  autoFocus
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="login-submit-btn"
              style={{ marginTop: '6px' }}
            >
              {submitting ? 'Sending Code...' : 'Send 6-Digit Reset Code →'}
            </button>
          </form>
          ) : (
          <form onSubmit={handleResetPassword} noValidate>
            <p style={{ fontSize: '0.83rem', color: 'rgba(255,255,255,0.9)', margin: '0 0 12px 0', lineHeight: 1.45 }}>
              Enter the 6-digit code sent to <strong>{resetEmailHint || 'your email'}</strong> and choose a new password.
            </p>

            <div className="login-form-group" style={{ marginBottom: '10px' }}>
              <label className="login-form-label" htmlFor="reset_otp">
                6-Digit Reset Code <span className="required-star">*</span>
              </label>
              <div className="login-input-box">
                <input
                  id="reset_otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  placeholder="Enter 6-digit OTP"
                  value={resetOtp}
                  onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="login-text-input"
                  style={{ letterSpacing: '0.2em', fontWeight: 600, textAlign: 'center' }}
                  autoFocus
                />
              </div>
            </div>

            <div className="login-form-group" style={{ marginBottom: '10px' }}>
              <label className="login-form-label" htmlFor="reset_new_password">
                New Password <span className="required-star">*</span>
              </label>
              <div className="login-input-box">
                <input
                  id="reset_new_password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  placeholder="Min. 6 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="login-text-input"
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((p) => !p)}
                  className="login-eye-toggle-btn"
                  title={showNewPassword ? 'Hide password' : 'Show password'}
                >
                  {showNewPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <div className="login-form-group" style={{ marginBottom: '12px' }}>
              <label className="login-form-label" htmlFor="reset_confirm_password">
                Confirm New Password <span className="required-star">*</span>
              </label>
              <div className="login-input-box">
                <input
                  id="reset_confirm_password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  placeholder="Re-enter new password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="login-text-input"
                  autoComplete="new-password"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="login-submit-btn"
              style={{ marginTop: '4px' }}
            >
              {submitting ? 'Updating Password...' : 'Reset Password →'}
            </button>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', fontSize: '0.8rem', color: 'rgba(255,255,255,0.86)' }}>
              <button
                type="button"
                onClick={() => { setViewMode('forgot_send'); setError(''); setInfoMsg(''); }}
                style={{ background: 'none', border: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
              >
                ← Change email / username
              </button>
              <button
                type="button"
                disabled={resetCooldown > 0 || submitting}
                onClick={handleResendResetOtp}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'inherit',
                  textDecoration: resetCooldown > 0 ? 'none' : 'underline',
                  opacity: resetCooldown > 0 ? 0.65 : 1,
                  cursor: resetCooldown > 0 ? 'default' : 'pointer',
                  padding: 0
                }}
              >
                {resetCooldown > 0 ? `Resend in ${resetCooldown}s` : 'Resend Code'}
              </button>
            </div>
          </form>
          )}
        </main>
      </div>
    </div>
  );
}
