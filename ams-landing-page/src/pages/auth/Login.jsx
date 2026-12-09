import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Lottie } from 'lottie-react';
import loaderAnimation from '../../assets/Loader.json';
import './Login.css';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const from = location.state?.from?.pathname || '/app/dashboard';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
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
            <h1 className="login-card-title">Sign In</h1>
            <div className="login-footer-link-wrap">
              Don't have an account?
              <Link to="/signup" className="login-footer-link">
                Signup
              </Link>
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
                  <span>Sign In to Workspace</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                    <polyline points="12 5 19 12 12 19"></polyline>
                  </svg>
                </>
              )}
            </button>
          </form>
        </main>
      </div>
    </div>
  );
}
