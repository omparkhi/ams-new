import React from 'react';
import { Link } from 'react-router-dom';

/**
 * DPDP Act 2023 compliant affirmative consent checkbox styled to match
 * Attendify's Login / Signup glassmorphic theme. Unchecked by default.
 */
export default function PrivacyConsentCheckbox({
  id = 'dpdp_privacy_consent',
  checked,
  onChange,
  mode = 'organization', // 'organization' | 'member' | 'branch'
  organizationType = 'corporate', // 'corporate' | 'college'
}) {
  const isCollege = String(organizationType || '').toLowerCase() === 'college';

  const renderNoticeText = () => {
    if (mode === 'member') {
      return (
        <>
          I consent to Attendify collecting and processing my email,{' '}
          <strong>128-d facial biometric vectors</strong>, and attendance logs solely for
          {isCollege ? ' classroom attendance verification' : ' attendance & payroll verification'} as per the{' '}
        </>
      );
    }
    if (mode === 'branch') {
      return (
        <>
          I consent to Attendify processing my verified email and{' '}
          {isCollege ? 'department administration' : 'branch administration'} records as per the{' '}
        </>
      );
    }
    return (
      <>
        I consent to Attendify collecting and processing my organization details, work email,
        and attendance records as per the{' '}
      </>
    );
  };

  return (
    <div className="signup-consent-group">
      <label className="signup-consent-label" htmlFor={id}>
        <span className={`signup-consent-box ${checked ? 'checked' : ''}`}>
          <input
            id={id}
            type="checkbox"
            checked={Boolean(checked)}
            onChange={(e) => onChange(e.target.checked)}
            className="signup-consent-native"
            required
          />
          {checked && (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
        </span>
        <span className="signup-consent-text">
          {renderNoticeText()}
          <Link
            to="/privacy-policy"
            target="_blank"
            rel="noopener noreferrer"
            className="signup-consent-link"
            onClick={(e) => e.stopPropagation()}
          >
            Privacy Policy
          </Link>
          {' '}(DPDP Act, 2023) &amp;{' '}
          <Link
            to="/terms-conditions"
            target="_blank"
            rel="noopener noreferrer"
            className="signup-consent-link"
            onClick={(e) => e.stopPropagation()}
          >
            Terms
          </Link>
          . <span className="required-star">*</span>
        </span>
      </label>
    </div>
  );
}
