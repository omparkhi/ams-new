import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import EmailOtpVerification from './EmailOtpVerification';
import PrivacyConsentCheckbox from './PrivacyConsentCheckbox';

function EyeToggleButton({ visible, onToggle }) {
  return (
    <button
      type="button"
      className="signup-eye-toggle-btn"
      onClick={onToggle}
      tabIndex="-1"
      title={visible ? 'Hide password' : 'Show password'}
      aria-label={visible ? 'Hide password' : 'Show password'}
    >
      {visible ? (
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
  );
}

/**
 * Reusable Employee / Student Sign Up (with Kiosk PIN + 20-frame Biometrics)
 * and Sign In component shared by Signup.jsx and OrgKioskPortal.jsx.
 */
export default function MemberAuthCard({
  kioskOrg = null,
  initialKioskLink = '',
  showSignInOption = false,
  onStepChange,
  onError
}) {
  const navigate = useNavigate();
  const { login, setSessionFromResponse } = useAuth();

  const [authTab, setAuthTab] = useState('signup'); // 'signup' | 'signin'
  const [memberStep, setMemberStep] = useState('form'); // 'form' | 'otp' | 'biometrics'
  const [verifiedOrg, setVerifiedOrg] = useState(kioskOrg);
  const [otpVerificationToken, setOtpVerificationToken] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(45);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [memberConsentAccepted, setMemberConsentAccepted] = useState(false);
  const [memberData, setMemberData] = useState({
    full_name: '',
    email: '',
    password: '',
    confirm_password: '',
    kiosk_link: kioskOrg?.slug || initialKioskLink || '',
    kiosk_pin: ''
  });

  // Sign-In state (when used directly from /kiosk/:orgSlug)
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);

  // Webcam state for Biometrics step
  const bioVideoRef = useRef(null);
  const bioCanvasRef = useRef(null);
  const [bioStreamActive, setBioStreamActive] = useState(false);
  const [bioCapturing, setBioCapturing] = useState(false);
  const [bioProgress, setBioProgress] = useState(0);
  const [bioStatusMsg, setBioStatusMsg] = useState('Align your face inside the frame and click below to enroll.');

  const reportError = (msg) => {
    setLocalError(msg);
    if (onError) onError(msg);
  };

  useEffect(() => {
    if (kioskOrg?.slug) {
      setVerifiedOrg(kioskOrg);
      setMemberData((prev) => ({ ...prev, kiosk_link: kioskOrg.slug }));
    } else if (initialKioskLink) {
      setMemberData((prev) => ({ ...prev, kiosk_link: prev.kiosk_link || initialKioskLink }));
    }
  }, [kioskOrg, initialKioskLink]);

  useEffect(() => {
    if (onStepChange) {
      onStepChange({ authTab, memberStep });
    }
  }, [authTab, memberStep, onStepChange]);

  useEffect(() => {
    if (authTab !== 'signup' || memberStep !== 'biometrics') {
      return;
    }
    let stream = null;
    navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: 'user' }
    })
      .then((s) => {
        stream = s;
        if (bioVideoRef.current) {
          bioVideoRef.current.srcObject = s;
          setBioStreamActive(true);
        }
      })
      .catch((err) => {
        console.error('Biometric camera error:', err);
        reportError('Unable to access camera. Please allow webcam permissions to complete biometric setup.');
      });

    return () => {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      setBioStreamActive(false);
    };
  }, [authTab, memberStep]);

  const handleVerifySubmit = async (e) => {
    e.preventDefault();
    reportError('');

    if (!memberData.full_name.trim()) {
      reportError('Full Name is required.');
      return;
    }
    const emailTrimmed = memberData.email.trim();
    if (!emailTrimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      reportError('Please enter a valid email address.');
      return;
    }
    if (memberData.password.length < 6) {
      reportError('Password must be at least 6 characters long.');
      return;
    }
    if (memberData.password !== memberData.confirm_password) {
      reportError('Passwords do not match.');
      return;
    }
    const effectiveKioskLink = (kioskOrg?.slug || memberData.kiosk_link || '').trim();
    if (!effectiveKioskLink || !memberData.kiosk_pin.trim()) {
      reportError('Kiosk Link / Code and Kiosk Security PIN are required.');
      return;
    }
    if (!memberConsentAccepted) {
      reportError('Please accept the Privacy Policy (DPDP Act, 2023) before continuing.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.verifyMemberKiosk({
        full_name: memberData.full_name.trim(),
        email: emailTrimmed,
        password: memberData.password,
        kiosk_link: effectiveKioskLink,
        kiosk_pin: memberData.kiosk_pin.trim()
      });
      setVerifiedOrg(res);
      const otpRes = await api.sendEmailOtp({
        email: emailTrimmed,
        purpose: 'member_signup',
        name: memberData.full_name.trim()
      });
      setOtpCooldown(otpRes?.resend_cooldown || 45);
      setOtpVerificationToken('');
      setMemberStep('otp');
    } catch (err) {
      reportError(err.message || 'Invalid Kiosk Link or PIN. Please check details shared by your admin.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometricEnroll = async () => {
    if (!bioVideoRef.current || !bioCanvasRef.current || !bioStreamActive) {
      reportError('Webcam is not active yet. Please allow camera permission.');
      return;
    }

    reportError('');
    setBioCapturing(true);
    setBioProgress(0);
    setBioStatusMsg('Hold steady — capturing 20 facial biometric frames...');

    const canvas = bioCanvasRef.current;
    const video = bioVideoRef.current;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');

    const frames = [];
    const totalFrames = 20;

    for (let i = 0; i < totalFrames; i++) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL('image/jpeg', 0.85));
      setBioProgress(Math.round(((i + 1) / totalFrames) * 100));
      await new Promise((r) => setTimeout(r, 140));
    }

    setBioStatusMsg('Verifying face vectors & activating your portal...');
    try {
      const effectiveKioskLink = (kioskOrg?.slug || memberData.kiosk_link || '').trim();
      const res = await api.registerMember({
        full_name: memberData.full_name.trim(),
        email: memberData.email.trim(),
        password: memberData.password,
        kiosk_link: effectiveKioskLink,
        kiosk_pin: memberData.kiosk_pin.trim(),
        otp_verification_token: otpVerificationToken,
        consent_accepted: memberConsentAccepted,
        images: frames
      });

      setSessionFromResponse(res);
      navigate('/app/dashboard', { replace: true });
    } catch (err) {
      reportError(err.message || 'Biometric verification failed. Please ensure good lighting and retry.');
      setBioStatusMsg('Align your face inside the square and try again.');
    } finally {
      setBioCapturing(false);
      setBioProgress(0);
    }
  };

  const handleMemberSignIn = async (e) => {
    e.preventDefault();
    reportError('');
    if (!loginUsername.trim() || !loginPassword) {
      reportError('Please enter your Email / Full Name and Password.');
      return;
    }
    setSubmitting(true);
    try {
      await login(loginUsername.trim(), loginPassword);
      navigate('/app/dashboard', { replace: true });
    } catch (err) {
      reportError(err.message || 'Invalid email/name or password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      {showSignInOption && memberStep === 'form' && (
        <div className="signup-mode-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={authTab === 'signup'}
            className={`signup-mode-tab ${authTab === 'signup' ? 'active' : ''}`}
            onClick={() => { setAuthTab('signup'); reportError(''); }}
          >
            Sign Up
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={authTab === 'signin'}
            className={`signup-mode-tab ${authTab === 'signin' ? 'active' : ''}`}
            onClick={() => { setAuthTab('signin'); reportError(''); }}
          >
            Sign In
          </button>
        </div>
      )}

      {/* Optional inline error banner when parent doesn't render one */}
      {!onError && localError && (
        <div className="signup-alert-error" role="alert">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          </svg>
          <div style={{ flex: 1 }}>{localError}</div>
        </div>
      )}

      {authTab === 'signin' ? (
        <form onSubmit={handleMemberSignIn} noValidate>
          <div className="signup-form-group">
            <label className="signup-form-label" htmlFor="kiosk_login_user">
              Email or Full Name <span className="required-star">*</span>
            </label>
            <div className="signup-input-box">
              <span className="signup-input-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
              </span>
              <input
                type="text"
                id="kiosk_login_user"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                placeholder="you@email.com or Full Name"
                className="signup-text-input"
                autoFocus
                required
              />
            </div>
          </div>

          <div className="signup-form-group" style={{ marginBottom: '14px' }}>
            <label className="signup-form-label" htmlFor="kiosk_login_pass">
              Password <span className="required-star">*</span>
            </label>
            <div className="signup-input-box">
              <span className="signup-input-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                </svg>
              </span>
              <input
                type={showLoginPass ? 'text' : 'password'}
                id="kiosk_login_pass"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter your password"
                className="signup-text-input"
                required
              />
              <EyeToggleButton visible={showLoginPass} onToggle={() => setShowLoginPass(!showLoginPass)} />
            </div>
          </div>

          <button type="submit" disabled={submitting} className="signup-submit-btn">
            {submitting ? 'Signing In...' : 'Sign In to My Dashboard →'}
          </button>
        </form>
      ) : memberStep === 'form' ? (
        <form onSubmit={handleVerifySubmit} noValidate>
          <div className="signup-grid-2">
            <div className="signup-form-group">
              <label className="signup-form-label" htmlFor="member_full_name">
                Full Name <span className="required-star">*</span>
              </label>
              <div className="signup-input-box">
                <span className="signup-input-icon">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                  </svg>
                </span>
                <input
                  type="text"
                  id="member_full_name"
                  value={memberData.full_name}
                  onChange={(e) => setMemberData({ ...memberData, full_name: e.target.value })}
                  placeholder="e.g. Aarav Sharma"
                  className="signup-text-input"
                  autoFocus
                  required
                />
              </div>
            </div>

            <div className="signup-form-group">
              <label className="signup-form-label" htmlFor="member_email">
                Email Address <span className="required-star">*</span>
              </label>
              <div className="signup-input-box">
                <span className="signup-input-icon">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                    <polyline points="22,6 12,13 2,6"></polyline>
                  </svg>
                </span>
                <input
                  type="email"
                  id="member_email"
                  name="member_email"
                  autoComplete="email"
                  value={memberData.email}
                  onChange={(e) => setMemberData({ ...memberData, email: e.target.value })}
                  placeholder="you@email.com"
                  className="signup-text-input"
                  required
                />
              </div>
            </div>
          </div>

          <div className={kioskOrg ? 'signup-form-group' : 'signup-grid-2'}>
            {!kioskOrg && (
              <div className="signup-form-group">
                <label className="signup-form-label" htmlFor="member_kiosk_link">
                  Kiosk Link / Code <span className="required-star">*</span>
                </label>
                <div className="signup-input-box">
                  <span className="signup-input-icon">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                    </svg>
                  </span>
                  <input
                    type="text"
                    id="member_kiosk_link"
                    value={memberData.kiosk_link}
                    onChange={(e) => setMemberData({ ...memberData, kiosk_link: e.target.value })}
                    placeholder="Kiosk link or code"
                    className="signup-text-input"
                    required
                  />
                </div>
              </div>
            )}

            <div className="signup-form-group">
              <label className="signup-form-label" htmlFor="member_kiosk_pin">
                Kiosk Security PIN <span className="required-star">*</span>
              </label>
              <div className="signup-input-box">
                <span className="signup-input-icon">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                    <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                  </svg>
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  id="member_kiosk_pin"
                  maxLength={8}
                  value={memberData.kiosk_pin}
                  onChange={(e) => setMemberData({ ...memberData, kiosk_pin: e.target.value.replace(/\D/g, '') })}
                  placeholder={kioskOrg ? 'Enter 6-digit Kiosk PIN' : '6-digit PIN'}
                  className="signup-text-input"
                  required
                />
              </div>
            </div>
          </div>

          <div className="signup-grid-2">
            <div className="signup-form-group">
              <label className="signup-form-label" htmlFor="member_password">
                Password <span className="required-star">*</span>
              </label>
              <div className="signup-input-box">
                <span className="signup-input-icon">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                    <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                  </svg>
                </span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  id="member_password"
                  name="member_password"
                  autoComplete="new-password"
                  value={memberData.password}
                  onChange={(e) => setMemberData({ ...memberData, password: e.target.value })}
                  placeholder="Min. 6 chars"
                  className="signup-text-input"
                  required
                />
                <EyeToggleButton visible={showPassword} onToggle={() => setShowPassword(!showPassword)} />
              </div>
            </div>

            <div className="signup-form-group">
              <label className="signup-form-label" htmlFor="member_confirm_password">
                Confirm Password <span className="required-star">*</span>
              </label>
              <div className="signup-input-box">
                <span className="signup-input-icon">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                  </svg>
                </span>
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  id="member_confirm_password"
                  name="member_confirm_password"
                  autoComplete="new-password"
                  value={memberData.confirm_password}
                  onChange={(e) => setMemberData({ ...memberData, confirm_password: e.target.value })}
                  placeholder="Re-enter password"
                  className="signup-text-input"
                  required
                />
                <EyeToggleButton visible={showConfirmPassword} onToggle={() => setShowConfirmPassword(!showConfirmPassword)} />
              </div>
            </div>
          </div>

          <PrivacyConsentCheckbox
            id="member_privacy_consent"
            checked={memberConsentAccepted}
            onChange={setMemberConsentAccepted}
            mode="member"
            organizationType={verifiedOrg?.organization_type || kioskOrg?.organization_type || 'corporate'}
          />

          <button type="submit" disabled={submitting} className="signup-submit-btn">
            {submitting ? 'Sending Verification Code...' : 'Verify Email & Continue →'}
          </button>
        </form>
      ) : memberStep === 'otp' ? (
        <EmailOtpVerification
          email={memberData.email.trim()}
          purpose="member_signup"
          recipientName={memberData.full_name.trim()}
          submitLabel="Verify Email & Continue to Face Setup →"
          initialCooldown={otpCooldown}
          onVerified={(token) => {
            setOtpVerificationToken(token);
            setMemberStep('biometrics');
          }}
          onEditEmail={() => { setMemberStep('form'); reportError(''); }}
          onError={reportError}
          variant="glass"
        />
      ) : (
        <div>
          <p style={{ fontSize: '0.84rem', color: 'rgba(255,255,255,0.9)', margin: '0 0 10px 0' }}>
            Verified for <strong>{verifiedOrg?.branch_name || verifiedOrg?.company_name}</strong>. Complete your one-time biometric scan to activate your personal dashboard.
          </p>

          <div className="member-bio-camera-box">
            <video ref={bioVideoRef} autoPlay playsInline muted />
            <canvas ref={bioCanvasRef} style={{ display: 'none' }} />
            <div className="member-bio-guide" />
          </div>

          {bioCapturing && (
            <div style={{ marginBottom: '10px' }}>
              <div className="member-bio-progress-track">
                <div className="member-bio-progress-fill" style={{ width: `${bioProgress}%` }} />
              </div>
              <div style={{ fontSize: '0.78rem', color: '#FFFFFF', textAlign: 'center' }}>
                Capturing face vectors: {bioProgress}%
              </div>
            </div>
          )}

          <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.85)', textAlign: 'center', marginBottom: '12px' }}>
            {bioStatusMsg}
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              disabled={bioCapturing}
              onClick={() => { setMemberStep('form'); reportError(''); }}
              className="signup-submit-btn"
              style={{ width: '32%', background: 'rgba(255,255,255,0.18)', color: '#FFFFFF' }}
            >
              ← Back
            </button>
            <button
              type="button"
              disabled={bioCapturing || !bioStreamActive}
              onClick={handleBiometricEnroll}
              className="signup-submit-btn"
              style={{ flex: 1 }}
            >
              {bioCapturing ? 'Enrolling Face...' : 'Scan Face & Enter Dashboard →'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
