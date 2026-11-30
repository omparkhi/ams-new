import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Lottie } from 'lottie-react';
import loaderAnimation from '../../assets/Loader.json';
import api from '../../services/api';
import './StudentAuth.css';

export default function StudentAuth({ initialMode = 'signup' }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { studentLogin, studentRegister } = useAuth();

  const [mode, setMode] = useState(initialMode); // 'signup' or 'login'
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Form State
  const [studentName, setStudentName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Organization Code & Verification
  const urlCode = searchParams.get('code') || '';
  const urlSlug = searchParams.get('slug') || '';
  const [orgCode, setOrgCode] = useState(urlCode);
  const [orgSlug, setOrgSlug] = useState(urlSlug);
  const [verifiedOrg, setVerifiedOrg] = useState(null);
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [codeError, setCodeError] = useState('');

  // Auto-verify organization code on mount or when code/slug changes
  useEffect(() => {
    const codeToVerify = (orgCode || urlCode || '').trim();
    const slugToVerify = (orgSlug || urlSlug || '').trim();

    if (!codeToVerify && !slugToVerify) {
      setVerifiedOrg(null);
      setCodeError('');
      return;
    }

    let isMounted = true;
    setVerifyingCode(true);
    setCodeError('');

    const timer = setTimeout(async () => {
      try {
        const res = await api.verifyOrgCode(codeToVerify, slugToVerify);
        if (isMounted) {
          if (res && res.valid) {
            setVerifiedOrg(res);
            setCodeError('');
          } else {
            setVerifiedOrg(null);
            setCodeError('Invalid organization code');
          }
        }
      } catch (err) {
        if (isMounted) {
          setVerifiedOrg(null);
          setCodeError(err.message || 'Invalid organization code');
        }
      } finally {
        if (isMounted) setVerifyingCode(false);
      }
    }, 450);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [orgCode, orgSlug, urlCode, urlSlug]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (mode === 'signup') {
      if (!studentName.trim()) {
        setError('Please enter your full student name.');
        return;
      }
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError('Please enter a valid email address.');
        return;
      }
      if (!password || password.length < 6) {
        setError('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match. Please re-enter your password.');
        return;
      }
      if (!orgCode.trim() && !orgSlug.trim()) {
        setError('Please enter the organization access code provided by your institution.');
        return;
      }

      setSubmitting(true);
      try {
        await studentRegister({
          student_name: studentName.trim(),
          email: email.trim(),
          password: password,
          code: orgCode.trim(),
          slug: orgSlug.trim()
        });
        setSuccessMsg('Account created successfully! Loading your dashboard...');
        setTimeout(() => {
          navigate('/student/dashboard', { replace: true });
        }, 600);
      } catch (err) {
        setError(err.message || 'Registration failed. Please check your details and try again.');
        setSubmitting(false);
      }
    } else {
      // Login mode
      if (!email.trim()) {
        setError('Please enter your registered email address.');
        return;
      }
      if (!password) {
        setError('Please enter your password.');
        return;
      }

      setSubmitting(true);
      try {
        await studentLogin(email.trim(), password);
        setSuccessMsg('Sign in successful! Loading your dashboard...');
        setTimeout(() => {
          navigate('/student/dashboard', { replace: true });
        }, 500);
      } catch (err) {
        setError(err.message || 'Invalid email or password. Please verify your credentials.');
        setSubmitting(false);
      }
    }
  };

  return (
    <div className="student-auth-page">
      <div className="student-hero-container">
        {/* Background Texture matching Attendify theme */}
        <img
          src="/images/693f7a801b0f40ebff9c2e56_Mask%20group%20%284%29.png"
          alt=""
          className="student-hero-texture"
          loading="lazy"
        />
        <div className="student-hero-top-glow" />

        {/* Loader Overlay during API request */}
        {submitting && (
          <div className="student-loader-overlay">
            <div className="student-loader-container">
              <Lottie
                src={loaderAnimation}
                autoplay={true}
                loop={true}
                style={{ width: 140, height: 140 }}
              />
              <span>{successMsg || 'Connecting securely to Student Portal...'}</span>
            </div>
          </div>
        )}

        {/* Top Navbar */}
        <nav className="student-top-nav" aria-label="Student Navigation">
          <Link to="/" className="student-nav-logo" title="Attendify Home">
            <img src="/attendify-logo.png" alt="Attendify" />
          </Link>

          <div className="student-nav-badge">
            <span className="pulse-dot" />
            <span>Student Portal</span>
          </div>
        </nav>

        {/* Centered White Card */}
        <main className="student-card-container">
          <div className="student-card-header">
            <span className="student-card-badge">Student Attendance Portal</span>
            <h1 className="student-card-title">
              {mode === 'signup' ? 'Create Student Account' : 'Student Sign In'}
            </h1>
            <p className="student-card-desc">
              {mode === 'signup'
                ? 'Join your organization’s roster to monitor punches, leaves, and statements in real-time.'
                : 'Sign in to access your read-only personal attendance logs and statements.'}
            </p>
          </div>

          {/* Mode Switcher */}
          <div className="student-tab-switcher" role="tablist">
            <button
              type="button"
              className={`student-tab-btn ${mode === 'signup' ? 'active' : ''}`}
              onClick={() => { setMode('signup'); setError(''); }}
            >
              Sign Up
            </button>
            <button
              type="button"
              className={`student-tab-btn ${mode === 'login' ? 'active' : ''}`}
              onClick={() => { setMode('login'); setError(''); }}
            >
              Sign In
            </button>
          </div>

          {/* Error & Success Messages */}
          {error && (
            <div className="student-alert-error" role="alert" style={{ marginBottom: '14px' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>{error}</span>
            </div>
          )}

          {successMsg && !submitting && (
            <div className="student-alert-success" role="status" style={{ marginBottom: '14px' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="student-form" noValidate>
            {/* Student Full Name (Only in Signup) */}
            {mode === 'signup' && (
              <div className="student-form-group">
                <label className="student-form-label">
                  <span>Student Full Name</span>
                </label>
                <div className="student-input-wrap">
                  <span className="student-input-icon">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Rahul Sharma"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    className="student-input"
                  />
                </div>
              </div>
            )}

            {/* Email Address */}
            <div className="student-form-group">
              <label className="student-form-label">
                <span>Email Address</span>
              </label>
              <div className="student-input-wrap">
                <span className="student-input-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                    <polyline points="22,6 12,13 2,6" />
                  </svg>
                </span>
                <input
                  type="email"
                  required
                  placeholder="student@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="student-input"
                />
              </div>
            </div>

            {/* Organization Code (Only in Signup) */}
            {mode === 'signup' && (
              <div className="student-form-group">
                <label className="student-form-label">
                  <span>Organization Access Code</span>
                  {verifyingCode && <span style={{ fontSize: '0.74rem', color: '#6857DF' }}>Verifying...</span>}
                </label>
                <div className="student-input-wrap">
                  <span className="student-input-icon">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="6-digit organization code (e.g. 123456)"
                    value={orgCode}
                    onChange={(e) => setOrgCode(e.target.value)}
                    className="student-input"
                    style={{ letterSpacing: '1px', fontWeight: '600' }}
                  />
                </div>

                {/* Organization verified status pill */}
                {verifiedOrg && (
                  <div className="org-code-status-pill valid">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Verified: <strong>{verifiedOrg.company_name}</strong></span>
                  </div>
                )}
                {!verifiedOrg && orgCode && !verifyingCode && codeError && (
                  <div className="org-code-status-pill invalid">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="15" y1="9" x2="9" y2="15" />
                      <line x1="9" y1="9" x2="15" y2="15" />
                    </svg>
                    <span>Invalid code. Please check the code provided by your organization.</span>
                  </div>
                )}
              </div>
            )}

            {/* Password */}
            <div className="student-form-group">
              <label className="student-form-label">
                <span>Password</span>
              </label>
              <div className="student-input-wrap">
                <span className="student-input-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                </span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder={mode === 'signup' ? 'Min 6 characters' : 'Enter your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="student-input"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="student-input-toggle"
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {/* Confirm Password (Only in Signup) */}
            {mode === 'signup' && (
              <div className="student-form-group">
                <label className="student-form-label">
                  <span>Confirm Password</span>
                </label>
                <div className="student-input-wrap">
                  <span className="student-input-icon">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    placeholder="Repeat your password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="student-input"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="student-input-toggle"
                    title={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPassword ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={submitting}
              className="student-submit-btn"
            >
              <span>{mode === 'signup' ? 'Create Student Account →' : 'Sign In to Dashboard →'}</span>
            </button>
          </form>

          {/* Bottom Switcher */}
          <div className="student-footer-row">
            {mode === 'signup' ? (
              <>
                Already registered?
                <button
                  type="button"
                  className="student-footer-link"
                  onClick={() => { setMode('login'); setError(''); }}
                  style={{ background: 'none', border: 'none', padding: 0 }}
                >
                  Sign In
                </button>
              </>
            ) : (
              <>
                New student?
                <button
                  type="button"
                  className="student-footer-link"
                  onClick={() => { setMode('signup'); setError(''); }}
                  style={{ background: 'none', border: 'none', padding: 0 }}
                >
                  Register with Organization Code
                </button>
              </>
            )}
          </div>
        </main>

        {/* Link to Admin Login */}
        <div className="student-bottom-note">
          Are you an organization administrator?{' '}
          <Link to="/login">Sign In as Company Admin →</Link>
        </div>
      </div>
    </div>
  );
}

