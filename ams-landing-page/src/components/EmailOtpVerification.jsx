import React, { useState, useEffect } from 'react';
import api from '../services/api';

/**
 * Reusable 6-digit Brevo Email OTP verification step shared across:
 * - Organization Signup (Signup.jsx)
 * - Employee / Student Self-Registration (MemberAuthCard.jsx)
 * - Branch Manager First-Login Email Verification (OnboardingModal.jsx)
 */
export default function EmailOtpVerification({
  email,
  purpose,
  recipientName = '',
  submitLabel = 'Verify Email & Continue',
  onVerified,
  onEditEmail,
  onError,
  variant = 'glass', // 'glass' | 'onboarding'
  initialCooldown = 45,
}) {
  const [otp, setOtp] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(initialCooldown);
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const isOnboarding = variant === 'onboarding';

  const handleVerify = async (e) => {
    e.preventDefault();
    if (onError) onError('');
    setInfoMsg('');

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      if (onError) onError('Please enter the 6-digit verification code sent to your email.');
      return;
    }

    setVerifying(true);
    try {
      const res = await api.verifyEmailOtp({
        email,
        otp: cleanOtp,
        purpose,
      });
      if (onVerified) {
        await onVerified(res.otp_verification_token);
      }
    } catch (err) {
      if (onError) onError(err.message || 'Invalid verification code. Please try again.');
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    if (onError) onError('');
    setInfoMsg('');
    setResending(true);
    try {
      const res = await api.sendEmailOtp({
        email,
        purpose,
        name: recipientName,
      });
      setCooldown(res?.resend_cooldown || 45);
      setInfoMsg(`A fresh 6-digit code was sent to ${email}.`);
    } catch (err) {
      if (onError) onError(err.message || 'Could not resend verification code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <form onSubmit={handleVerify} noValidate>
      <div
        style={{
          padding: '12px 14px',
          borderRadius: '12px',
          marginBottom: '14px',
          fontSize: '0.84rem',
          lineHeight: 1.5,
          background: isOnboarding ? '#F5F3FF' : 'rgba(255, 255, 255, 0.14)',
          border: isOnboarding ? '1px solid #DDD6FE' : '1px solid rgba(255, 255, 255, 0.28)',
          color: isOnboarding ? '#312E81' : '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          Code sent to <strong>{email}</strong>
        </div>
        {onEditEmail && (
          <button
            type="button"
            onClick={onEditEmail}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
              textDecoration: 'underline',
              color: isOnboarding ? '#6857DF' : '#FFFFFF',
            }}
          >
            Change email
          </button>
        )}
      </div>

      {infoMsg && (
        <div
          style={{
            padding: '9px 12px',
            borderRadius: '8px',
            marginBottom: '12px',
            fontSize: '0.82rem',
            background: isOnboarding ? '#ECFDF5' : 'rgba(16, 185, 129, 0.2)',
            border: isOnboarding ? '1px solid #A7F3D0' : '1px solid rgba(167, 243, 208, 0.45)',
            color: isOnboarding ? '#065F46' : '#ECFDF5',
          }}
        >
          {infoMsg}
        </div>
      )}

      <div className={isOnboarding ? 'onboarding-form-group' : 'signup-form-group'}>
        <label className={isOnboarding ? 'onboarding-form-label' : 'signup-form-label'} htmlFor={`otp_${purpose}`}>
          Enter 6-Digit Verification Code { !isOnboarding && <span className="required-star">*</span> }
        </label>
        <div className={isOnboarding ? 'onboarding-input-box' : 'signup-input-box'}>
          {!isOnboarding && (
            <span className="signup-input-icon">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
              </svg>
            </span>
          )}
          <input
            id={`otp_${purpose}`}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className={isOnboarding ? 'onboarding-text-input' : 'signup-text-input'}
            style={{
              letterSpacing: '0.32em',
              fontWeight: 700,
              fontSize: '1.05rem',
              textAlign: 'center',
            }}
            autoFocus
            required
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={verifying || otp.length < 6}
        className={isOnboarding ? 'onboarding-next-btn' : 'signup-submit-btn'}
        style={isOnboarding ? { width: '100%' } : undefined}
      >
        {verifying ? (
          <>
            {!isOnboarding && <span className="spinner-icon"></span>}
            <span>Verifying Code...</span>
          </>
        ) : (
          <span>{submitLabel}</span>
        )}
      </button>

      <div
        style={{
          marginTop: '12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '6px',
          fontSize: '0.82rem',
          color: isOnboarding ? '#64748B' : 'rgba(255, 255, 255, 0.88)',
        }}
      >
        <span>Didn&apos;t receive the email?</span>
        <button
          type="button"
          onClick={handleResend}
          disabled={cooldown > 0 || resending}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            cursor: cooldown > 0 || resending ? 'not-allowed' : 'pointer',
            fontWeight: 600,
            color: isOnboarding ? (cooldown > 0 ? '#94A3B8' : '#6857DF') : '#FFFFFF',
            opacity: cooldown > 0 || resending ? 0.65 : 1,
            textDecoration: cooldown > 0 ? 'none' : 'underline',
          }}
        >
          {resending ? 'Sending...' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
        </button>
      </div>
    </form>
  );
}
