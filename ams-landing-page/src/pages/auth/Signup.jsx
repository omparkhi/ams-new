import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Lottie } from 'lottie-react';
import loaderAnimation from '../../assets/Loader.json';
import OnboardingModal from './OnboardingModal';
import MemberAuthCard from '../../components/MemberAuthCard';
import EmailOtpVerification from '../../components/EmailOtpVerification';
import PrivacyConsentCheckbox from '../../components/PrivacyConsentCheckbox';
import api from '../../services/api';
import './Signup.css';

export default function Signup() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, register } = useAuth();

  const isOnboardRoute = location.pathname === '/signup/onboard';
  const searchParams = new URLSearchParams(location.search);
  const queryMode = searchParams.get('mode');
  const queryKiosk = searchParams.get('kiosk') || '';

  const [signupMode, setSignupMode] = useState(() => (
    queryMode === 'member' || queryKiosk ? 'member' : 'organization'
  ));
  const [orgStep, setOrgStep] = useState('form'); // 'form' | 'otp'
  const [orgOtpCooldown, setOrgOtpCooldown] = useState(45);
  const [memberStep, setMemberStep] = useState('form');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (queryKiosk || queryMode === 'member') {
      setSignupMode('member');
    }
  }, [queryMode, queryKiosk]);

  // Registered Organization data (restores from localStorage if page refreshed on /signup/onboard)
  const [registeredOrg, setRegisteredOrg] = useState(() => {
    try {
      const saved = localStorage.getItem('ams_onboarding_org');
      return saved ? JSON.parse(saved) : {
        company_id: '',
        company_name: '',
        username: '',
        slug: '',
        kiosk_pin: '123456'
      };
    } catch {
      return {
        company_id: '',
        company_name: '',
        username: '',
        slug: '',
        kiosk_pin: '123456'
      };
    }
  });

  // If user visits /signup but onboarding is already in progress, redirect to /signup/onboard
  useEffect(() => {
    if (!isOnboardRoute) {
      const savedOrg = localStorage.getItem('ams_onboarding_org');
      const token = localStorage.getItem('ams_token');
      if ((savedOrg && token) || (user && user.is_first_login)) {
        navigate('/signup/onboard', { replace: true });
      }
    } else if (user && !user.is_first_login && !localStorage.getItem('ams_onboarding_org')) {
      navigate('/app/dashboard', { replace: true });
    }
  }, [isOnboardRoute, user, navigate]);

  // Restore org data from auth user if available
  useEffect(() => {
    if (user && isOnboardRoute) {
      setRegisteredOrg((prev) => ({
        company_id: user.company_id || prev.company_id,
        company_name: user.company_name || prev.company_name,
        branch_name: user.branch_name || prev.branch_name || '',
        organization_type: user.organization_type || user.details?.['Organization Type'] || prev.organization_type || 'corporate',
        username: user.username || prev.username,
        slug: user.slug || user.details?.Slug || user.details?.slug || prev.slug,
        kiosk_pin: user.kiosk_pin || user.details?.['Kiosk PIN'] || user.details?.kiosk_pin || prev.kiosk_pin,
        is_branch_onboarding: Boolean(user.is_first_login && user.parent_company_id) || Boolean(prev.is_branch_onboarding)
      }));
    }
  }, [user, isOnboardRoute]);

  // Account Details Form State
  const [accountData, setAccountData] = useState({
    company_name: '',
    username: '',
    email: '',
    password: '',
    confirm_password: ''
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [orgConsentAccepted, setOrgConsentAccepted] = useState(false);

  // --------------------------------------------------------------------------
  // Step 1: Validate Org Form & Send Brevo OTP; Step 2: Register Workspace
  // --------------------------------------------------------------------------
  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!accountData.company_name.trim()) {
      setError('Organization or company name is required.');
      return;
    }
    if (!accountData.username.trim()) {
      setError('Admin username is required.');
      return;
    }
    const emailTrimmed = accountData.email.trim();
    if (!emailTrimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      setError('Please enter a valid work email address (e.g. admin@company.com).');
      return;
    }
    if (accountData.password !== accountData.confirm_password) {
      setError('Passwords do not match. Please verify both password fields.');
      return;
    }
    if (accountData.password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (!orgConsentAccepted) {
      setError('Please accept the Privacy Policy (DPDP Act, 2023) to continue.');
      return;
    }

    setSubmitting(true);
    try {
      const otpRes = await api.sendEmailOtp({
        email: emailTrimmed,
        purpose: 'org_signup',
        name: accountData.username.trim(),
        username: accountData.username.trim(),
        company_name: accountData.company_name.trim()
      });
      setOrgOtpCooldown(otpRes?.resend_cooldown || 45);
      setOrgStep('otp');
    } catch (err) {
      setError(err.message || 'Could not send verification code. Please check your email and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOrgOtpVerified = async (otpVerificationToken) => {
    setError('');
    setSubmitting(true);
    try {
      const registeredUser = await register({
        company_name: accountData.company_name.trim(),
        username: accountData.username.trim(),
        email: accountData.email.trim(),
        password: accountData.password,
        otp_verification_token: otpVerificationToken,
        consent_accepted: orgConsentAccepted,
        check_in_time: '09:00',
        check_out_time: '18:00',
        required_hours: '8.0',
        leaves_per_month: '2'
      });

      const orgData = {
        company_id: registeredUser.company_id || '',
        company_name: registeredUser.company_name || accountData.company_name,
        username: registeredUser.username || accountData.username,
        slug: registeredUser.slug || registeredUser.details?.slug || accountData.company_name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-') || 'demo',
        kiosk_pin: registeredUser.kiosk_pin || registeredUser.details?.kiosk_pin || '123456'
      };

      setRegisteredOrg(orgData);
      localStorage.setItem('ams_onboarding_org', JSON.stringify(orgData));
      localStorage.setItem('ams_onboarding_step', '0');

      navigate('/signup/onboard');
    } catch (err) {
      setError(err.message || 'Failed to create organization. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="attendify-signup-page">
      <div className="signup-hero-container">
        {/* Exact Hero Texture Mask */}
        <img
          src="/images/693f7a801b0f40ebff9c2e56_Mask%20group%20%284%29.png"
          alt=""
          className="signup-hero-texture"
          loading="lazy"
        />
        <div className="signup-hero-top-glow" />

        {/* Centered Lottie Loader Overlay */}
        {submitting && (
          <div className="auth-loader-overlay">
            <div className="auth-loader-container">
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
        <nav className="signup-top-nav" aria-label="Main Navigation">
          <Link to="/" className="signup-nav-logo" title="Attendify Home">
            <img src="/attendify-logo.png" alt="Attendify" />
          </Link>
          <div className="signup-nav-right">
            <Link to="/" className="signup-nav-link">
              <span>Home</span>
            </Link>
            {!isOnboardRoute ? (
              <Link to="/login" className="signup-nav-pill-btn">
                <span>Sign In →</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem('ams_onboarding_step');
                  localStorage.removeItem('ams_onboarding_org');
                  localStorage.removeItem('ams_onboarding_shift');
                  localStorage.removeItem('ams_onboarding_geo');
                  localStorage.removeItem('ams_onboarding_network');
                  navigate('/app/dashboard');
                }}
                className="signup-nav-pill-btn"
                style={{ cursor: 'pointer', border: 'none' }}
              >
                <span>Dashboard →</span>
              </button>
            )}
          </div>
        </nav>

        {/* Center Dynamic Content: Register Card OR Onboarding Modal */}
        {!isOnboardRoute ? (
          <main className="signup-card-container">
            {/* Card Header inside the White Box */}
            <div className="card-inner-header">
              <h1 className="card-inner-title">
                {signupMode === 'member'
                  ? (memberStep === 'biometrics' ? 'Face Setup' : memberStep === 'otp' ? 'Verify Email' : 'Member Join')
                  : (orgStep === 'otp' ? 'Verify Email' : 'Register')}
              </h1>
              <div className="signup-signin-footer">
                Already registered? <Link to="/login" className="signup-signin-link">Sign In</Link>
              </div>
            </div>

            {memberStep === 'form' && orgStep === 'form' && (
              <div className="signup-mode-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={signupMode === 'organization'}
                  className={`signup-mode-tab ${signupMode === 'organization' ? 'active' : ''}`}
                  onClick={() => { setSignupMode('organization'); setError(''); }}
                >
                  Organization
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={signupMode === 'member'}
                  className={`signup-mode-tab ${signupMode === 'member' ? 'active' : ''}`}
                  onClick={() => { setSignupMode('member'); setError(''); }}
                >
                  Employee / Student
                </button>
              </div>
            )}

            {/* Error Notification */}
            {error && (
              <div className="signup-alert-error" role="alert">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                  <circle cx="12" cy="12" r="10"></circle>
                  <line x1="12" y1="8" x2="12" y2="12"></line>
                  <line x1="12" y1="16" x2="12.01" y2="16"></line>
                </svg>
                <div style={{ flex: 1 }}>{error}</div>
              </div>
            )}

            {signupMode === 'member' ? (
              <MemberAuthCard
                initialKioskLink={queryKiosk}
                showSignInOption={false}
                onStepChange={({ memberStep: st }) => setMemberStep(st)}
                onError={setError}
              />
            ) : orgStep === 'otp' ? (
              <EmailOtpVerification
                email={accountData.email.trim()}
                purpose="org_signup"
                recipientName={accountData.username.trim()}
                submitLabel="Verify Email & Continue →"
                initialCooldown={orgOtpCooldown}
                onVerified={handleOrgOtpVerified}
                onEditEmail={() => { setOrgStep('form'); setError(''); }}
                onError={setError}
                variant="glass"
              />
            ) : (
              /* Account Creation Form */
              <form onSubmit={handleRegisterSubmit} noValidate>
              <div className="signup-form-group">
                <label className="signup-form-label" htmlFor="company_name">
                  Organization / College Name <span className="required-star">*</span>
                </label>
                <div className="signup-input-box">
                  <span className="signup-input-icon">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="21" width="18" height="2" rx="1"></rect>
                      <path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16"></path>
                      <line x1="9" y1="7" x2="15" y2="7"></line>
                      <line x1="9" y1="11" x2="15" y2="11"></line>
                      <line x1="9" y1="15" x2="15" y2="15"></line>
                    </svg>
                  </span>
                  <input
                    type="text"
                    id="company_name"
                    value={accountData.company_name}
                    onChange={(e) => setAccountData({ ...accountData, company_name: e.target.value })}
                    placeholder="e.g. St. Xavier's College or Acme Corp"
                    className="signup-text-input"
                    autoFocus
                    required
                  />
                </div>
              </div>

              <div className="signup-grid-2">
                <div className="signup-form-group">
                  <label className="signup-form-label" htmlFor="username">
                    Admin Name <span className="required-star">*</span>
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
                      id="username"
                      value={accountData.username}
                      onChange={(e) => setAccountData({ ...accountData, username: e.target.value })}
                      placeholder="e.g. Alex Morgan"
                      className="signup-text-input"
                      required
                    />
                  </div>
                </div>

                <div className="signup-form-group">
                  <label className="signup-form-label" htmlFor="email">
                    Official / Work Email <span className="required-star">*</span>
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
                      id="email"
                      value={accountData.email}
                      onChange={(e) => setAccountData({ ...accountData, email: e.target.value })}
                      placeholder="admin@organization.edu"
                      className="signup-text-input"
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="signup-grid-2">
                <div className="signup-form-group">
                  <label className="signup-form-label" htmlFor="password">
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
                      id="password"
                      value={accountData.password}
                      onChange={(e) => setAccountData({ ...accountData, password: e.target.value })}
                      placeholder="Min. 6 characters"
                      className="signup-text-input"
                      required
                    />
                    <button
                      type="button"
                      className="signup-eye-toggle-btn"
                      onClick={() => setShowPassword(!showPassword)}
                      tabIndex="-1"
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

                <div className="signup-form-group">
                  <label className="signup-form-label" htmlFor="confirm_password">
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
                      id="confirm_password"
                      value={accountData.confirm_password}
                      onChange={(e) => setAccountData({ ...accountData, confirm_password: e.target.value })}
                      placeholder="Re-enter password"
                      className="signup-text-input"
                      required
                    />
                    <button
                      type="button"
                      className="signup-eye-toggle-btn"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      tabIndex="-1"
                      title={showConfirmPassword ? 'Hide password' : 'Show password'}
                      aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    >
                      {showConfirmPassword ? (
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
                          <line x1="1" y1="1" x2="23" y2="23"></line>
                        </svg>
                      ) : (
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                          <circle cx="12" cy="12" r="3"></circle>
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <PrivacyConsentCheckbox
                id="org_privacy_consent"
                checked={orgConsentAccepted}
                onChange={setOrgConsentAccepted}
                mode="organization"
              />

              <button type="submit" disabled={submitting} className="signup-submit-btn">
                {submitting ? (
                  <>
                    <span className="spinner-icon"></span>
                    <span>Creating Organization...</span>
                  </>
                ) : (
                  <>
                    <span>Continue to Shift Setup</span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="5" y1="12" x2="19" y2="12"></line>
                      <polyline points="12 5 19 12 12 19"></polyline>
                    </svg>
                  </>
                )}
              </button>
            </form>
            )}
          </main>
        ) : (
          <OnboardingModal
            registeredOrg={registeredOrg}
            onComplete={() => navigate('/app/dashboard')}
          />
        )}
      </div>
    </div>
  );
}
