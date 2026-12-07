import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Lottie } from 'lottie-react';
import congratulationsAnimation from '../../assets/Congratulations.json';
import EmailOtpVerification from '../../components/EmailOtpVerification';
import PrivacyConsentCheckbox from '../../components/PrivacyConsentCheckbox';
import api from '../../services/api';
import './OnboardingModal.css';

function PurpleNumberInput({ value, min, max, step = 1, onValueChange, required = false }) {
  const stepNum = Number(step) || 1;
  const adjust = (dir) => {
    const current = parseFloat(value);
    const base = Number.isFinite(current) ? current : Number(min) || 0;
    let next = base + dir * stepNum;
    if (min !== undefined) next = Math.max(Number(min), next);
    if (max !== undefined) next = Math.min(Number(max), next);
    const decimals = String(step).includes('.') ? String(step).split('.')[1].length : 0;
    onValueChange(decimals > 0 ? next.toFixed(decimals) : String(Math.round(next)));
  };

  return (
    <div className="onboarding-input-box">
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        className="onboarding-text-input"
        required={required}
      />
      <div className="onboarding-number-stepper">
        <button
          type="button"
          className="onboarding-stepper-btn"
          onClick={() => adjust(1)}
          tabIndex="-1"
          aria-label="Increase value"
        >
          <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 7l-7 9h14z" />
          </svg>
        </button>
        <button
          type="button"
          className="onboarding-stepper-btn"
          onClick={() => adjust(-1)}
          tabIndex="-1"
          aria-label="Decrease value"
        >
          <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 17l7-9H5z" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function PurpleSelectInput({ value, options, onValueChange, openUp = true }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selected = options.find((opt) => opt.value === value) || options[0];

  return (
    <div className="onboarding-dropdown-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`onboarding-trigger-btn ${open ? 'open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="onboarding-trigger-value">{selected?.label}</span>
        <span className="onboarding-trigger-icon chevron">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>

      {open && (
        <div className={`onboarding-popover ${openUp ? 'open-up' : ''}`}>
          {options.map((opt) => (
            <button
              key={String(opt.value)}
              type="button"
              className={`onboarding-select-option ${opt.value === value ? 'selected' : ''}`}
              onClick={() => {
                onValueChange(opt.value);
                setOpen(false);
              }}
            >
              <span>{opt.label}</span>
              {opt.value === value && (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const HOUR_OPTIONS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

function PurpleTimeInput({ value = '09:00', onValueChange }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [rawH, rawM] = String(value || '09:00').split(':');
  const h24 = Math.min(23, Math.max(0, parseInt(rawH, 10) || 0));
  const mins = String(Math.min(59, Math.max(0, parseInt(rawM, 10) || 0))).padStart(2, '0');
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12Num = h24 % 12 === 0 ? 12 : h24 % 12;
  const h12Str = String(h12Num).padStart(2, '0');

  const commitTime = (nextH12, nextMin, nextPeriod) => {
    let hr24 = parseInt(nextH12, 10) % 12;
    if (nextPeriod === 'PM') hr24 += 12;
    onValueChange(`${String(hr24).padStart(2, '0')}:${nextMin}`);
  };

  return (
    <div className="onboarding-dropdown-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`onboarding-trigger-btn ${open ? 'open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="onboarding-trigger-value">{`${h12Str}:${mins} ${period}`}</span>
        <span className="onboarding-trigger-icon">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
        </span>
      </button>

      {open && (
        <div className="onboarding-popover onboarding-time-popover">
          <div className="onboarding-time-grid">
            <div className="onboarding-time-col">
              {HOUR_OPTIONS.map((hr) => (
                <button
                  key={hr}
                  type="button"
                  className={`onboarding-time-cell ${hr === h12Str ? 'selected' : ''}`}
                  onClick={() => commitTime(hr, mins, period)}
                >
                  {hr}
                </button>
              ))}
            </div>
            <div className="onboarding-time-col">
              {MINUTE_OPTIONS.map((mn) => (
                <button
                  key={mn}
                  type="button"
                  className={`onboarding-time-cell ${mn === mins ? 'selected' : ''}`}
                  onClick={() => commitTime(h12Str, mn, period)}
                >
                  {mn}
                </button>
              ))}
            </div>
            <div className="onboarding-time-col">
              {['AM', 'PM'].map((ap) => (
                <button
                  key={ap}
                  type="button"
                  className={`onboarding-time-cell ${ap === period ? 'selected' : ''}`}
                  onClick={() => {
                    commitTime(h12Str, mins, ap);
                    setOpen(false);
                  }}
                >
                  {ap}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function OnboardingModal({ registeredOrg, onComplete }) {
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();

  // Active Organization from props or localStorage fallback
  const org = registeredOrg && (registeredOrg.company_name || registeredOrg.company_id)
    ? registeredOrg
    : (() => {
      try {
        const saved = localStorage.getItem('ams_onboarding_org');
        return saved ? JSON.parse(saved) : {};
      } catch {
        return {};
      }
    })();

  const [branchEmailJustVerified, setBranchEmailJustVerified] = useState(false);
  const isBranchSetup = Boolean(org?.is_branch_onboarding || user?.is_first_login);
  const needsBranchEmail = Boolean(isBranchSetup && !branchEmailJustVerified && !(user?.email && user?.email_verified));

  // Step state: 0 = Structure (or Branch Email Verification), 1 = Shifts, 2 = Geofencing, 3 = Office Network, 4 = Launch
  const [currentStep, setCurrentStep] = useState(() => {
    try {
      const savedStep = localStorage.getItem('ams_onboarding_step');
      if (savedStep !== null) {
        const parsed = parseInt(savedStep, 10);
        if (!isNaN(parsed) && parsed >= 0 && parsed <= 4) {
          if (isBranchSetup && needsBranchEmail) return 0;
          if (isBranchSetup && !needsBranchEmail && parsed === 0) return 1;
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Failed to read ams_onboarding_step:', e);
    }
    return isBranchSetup ? (needsBranchEmail ? 0 : 1) : 0;
  });

  const updateStep = (newStep) => {
    setCurrentStep(newStep);
    try {
      localStorage.setItem('ams_onboarding_step', String(newStep));
    } catch (e) {
      console.warn('Failed to save ams_onboarding_step:', e);
    }
  };

  // Ensure branch managers verify email before configuring shifts, and skip Step 0 once verified
  useEffect(() => {
    if (isBranchSetup && needsBranchEmail && currentStep !== 0) {
      updateStep(0);
    } else if (isBranchSetup && !needsBranchEmail && currentStep === 0) {
      updateStep(1);
    }
  }, [isBranchSetup, needsBranchEmail, currentStep]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Branch Manager First-Login Email Verification state
  const [branchEmail, setBranchEmail] = useState(() => user?.email || '');
  const [branchOtpStep, setBranchOtpStep] = useState('email'); // 'email' | 'otp'
  const [branchOtpCooldown, setBranchOtpCooldown] = useState(45);
  const [branchConsentAccepted, setBranchConsentAccepted] = useState(false);

  // Step 0: Organization Structure (persisted across refreshes)
  const [structureData, setStructureData] = useState(() => {
    try {
      const saved = localStorage.getItem('ams_onboarding_structure');
      if (saved) return JSON.parse(saved);
    } catch (e) { }
    return {
      account_type: org?.account_type || 'single',
      organization_type: org?.organization_type || 'corporate'
    };
  });

  const updateStructure = (fields) => {
    setStructureData((prev) => {
      const next = { ...prev, ...fields };
      try {
        localStorage.setItem('ams_onboarding_structure', JSON.stringify(next));
      } catch (e) { }
      return next;
    });
  };

  // Step 1: Shift Hours & Policies (persisted in localStorage across refreshes)
  const [shiftData, setShiftData] = useState(() => {
    try {
      const saved = localStorage.getItem('ams_onboarding_shift');
      if (saved) return JSON.parse(saved);
    } catch (e) { }
    return {
      check_in_time: '09:00',
      check_out_time: '18:00',
      required_hours: '8.0',
      leaves_per_month: '2',
      grace_minutes: '30',
      half_day_min_hours: '3.5',
      min_checkout_cooldown: '15',
      strict_half_day_lock: false,
      missed_checkout_rule: 'half_day'
    };
  });

  const updateShift = (fields) => {
    setShiftData((prev) => {
      const next = { ...prev, ...fields };
      try {
        localStorage.setItem('ams_onboarding_shift', JSON.stringify(next));
      } catch (e) { }
      return next;
    });
  };

  // Step 2: Geofencing (persisted in localStorage across refreshes)
  const [geoData, setGeoData] = useState(() => {
    try {
      const saved = localStorage.getItem('ams_onboarding_geo');
      if (saved) return JSON.parse(saved);
    } catch (e) { }
    return {
      latitude: '',
      longitude: '',
      geofence_radius: 100,
      geofence_enabled: true
    };
  });

  const updateGeo = (fields) => {
    setGeoData((prev) => {
      const next = { ...prev, ...fields };
      try {
        localStorage.setItem('ams_onboarding_geo', JSON.stringify(next));
      } catch (e) { }
      return next;
    });
  };

  const [detectingLocation, setDetectingLocation] = useState(false);
  const [locationSuccessMsg, setLocationSuccessMsg] = useState('');

  // Step 3: Office IP & PIN (persisted in localStorage across refreshes)
  const [detectedIp, setDetectedIp] = useState('');
  const [networkData, setNetworkData] = useState(() => {
    try {
      const saved = localStorage.getItem('ams_onboarding_network');
      if (saved) return JSON.parse(saved);
    } catch (e) { }
    return {
      office_ip: '',
      ip_verification_enabled: false,
      kiosk_pin: org?.kiosk_pin || '123456'
    };
  });

  const updateNetwork = (fields) => {
    setNetworkData((prev) => {
      const next = { ...prev, ...fields };
      try {
        localStorage.setItem('ams_onboarding_network', JSON.stringify(next));
      } catch (e) { }
      return next;
    });
  };

  // Fetch detected public IP on mount
  useEffect(() => {
    api.getMyIp()
      .then((res) => {
        if (res && res.ip) setDetectedIp(res.ip);
      })
      .catch(() => { });
  }, []);

  // Update PIN if org or user loads asynchronously
  useEffect(() => {
    const activePin = org?.kiosk_pin || user?.kiosk_pin;
    let hasSavedNetwork = false;
    try {
      hasSavedNetwork = Boolean(localStorage.getItem('ams_onboarding_network'));
    } catch { }
    if (activePin && (!networkData.kiosk_pin || (!hasSavedNetwork && networkData.kiosk_pin === '123456'))) {
      updateNetwork({ kiosk_pin: activePin });
    }
  }, [org?.kiosk_pin, user?.kiosk_pin]);

  // Dynamic header titles
  const stepTitles = [
    isBranchSetup
      ? {
        title: branchOtpStep === 'otp' ? 'Enter Verification Code' : 'Verify Manager Email',
        subtitle: `Verify your branch manager email via OTP before setting up ${org?.branch_name || 'your branch'}.`
      }
      : {
        title: 'Organization Structure',
        subtitle: 'Choose whether you are setting up a single location or a multi-branch network.'
      },
    {
      title: 'Configure Working Hours',
      subtitle: isBranchSetup
        ? `Set daily shift timings, required hours, and leaves for ${org?.branch_name || 'your branch'}.`
        : 'Set daily shift timings, minimum required hours, and monthly leaves.'
    },
    {
      title: 'Set Office Geofencing',
      subtitle: 'Prevent clock-ins from home. Ensure employees scan inside your office.'
    },
    {
      title: 'Office Network & PIN',
      subtitle: 'Authorize your office Wi-Fi and set your biometric kiosk device PIN.'
    },
    {
      title: isBranchSetup ? 'Your Branch is Live!' : 'Your Organization is Live!',
      subtitle: 'Your contactless attendance kiosk and admin portal are ready.'
    }
  ];

  // --------------------------------------------------------------------------
  // STEP 0: Organization Structure (Single vs Multi-Branch)
  // --------------------------------------------------------------------------
  const handleStructureSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      if (structureData.account_type === 'multi_branch') {
        // Instant Multi-Branch Account Creation: No shifts, no geofencing, no IP setup needed!
        await api.updateCompanySettings({
          account_type: 'multi_branch',
          role: 'master_admin',
          organization_type: structureData.organization_type
        });

        if (refreshUser) {
          await refreshUser();
        }

        // Clean up onboarding state
        localStorage.removeItem('ams_onboarding_step');
        localStorage.removeItem('ams_onboarding_org');
        localStorage.removeItem('ams_onboarding_structure');
        localStorage.removeItem('ams_onboarding_shift');
        localStorage.removeItem('ams_onboarding_geo');
        localStorage.removeItem('ams_onboarding_network');

        if (onComplete) {
          onComplete();
        } else {
          navigate('/app/dashboard');
        }
        return;
      }

      // Single Location: Save structure and proceed through standard 4-step wizard
      await api.updateCompanySettings({
        account_type: 'single',
        role: 'company_admin',
        organization_type: structureData.organization_type
      });
      localStorage.setItem('ams_onboarding_structure', JSON.stringify(structureData));
      updateStep(1);
    } catch (err) {
      setError(err.message || 'Could not save organization structure.');
    } finally {
      setSubmitting(false);
    }
  };

  // --------------------------------------------------------------------------
  // STEP 0B: Branch Manager Email OTP Dispatch & Verification
  // --------------------------------------------------------------------------
  const handleSendBranchEmailOtp = async (e) => {
    e.preventDefault();
    setError('');
    const cleanEmail = branchEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid work or personal email address.');
      return;
    }
    if (!branchConsentAccepted) {
      setError('Please accept the Privacy Policy (DPDP Act, 2023) to continue.');
      return;
    }

    setSubmitting(true);
    try {
      const otpRes = await api.sendEmailOtp({
        email: cleanEmail,
        purpose: 'branch_setup',
        name: org?.branch_name || user?.username || '',
        exclude_company_id: user?.company_id || org?.company_id || ''
      });
      setBranchOtpCooldown(otpRes?.resend_cooldown || 45);
      setBranchOtpStep('otp');
    } catch (err) {
      setError(err.message || 'Could not send verification code. Please check your email and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBranchEmailVerified = async (otpVerificationToken) => {
    setError('');
    setSubmitting(true);
    try {
      await api.verifyBranchManagerEmail({
        email: branchEmail.trim(),
        otp_verification_token: otpVerificationToken,
        consent_accepted: branchConsentAccepted
      });
      setBranchEmailJustVerified(true);
      if (refreshUser) {
        await refreshUser();
      }
      updateStep(1);
    } catch (err) {
      setError(err.message || 'Failed to link verified email to your branch.');
    } finally {
      setSubmitting(false);
    }
  };

  // --------------------------------------------------------------------------
  // STEP 1: Save Shift Settings
  // --------------------------------------------------------------------------
  const handleShiftSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await api.updateCompanySettings({
        check_in_time: shiftData.check_in_time,
        check_out_time: shiftData.check_out_time,
        required_hours: shiftData.required_hours,
        leaves_per_month: shiftData.leaves_per_month,
        grace_minutes: shiftData.grace_minutes ?? '30',
        half_day_min_hours: shiftData.half_day_min_hours ?? '3.5',
        min_checkout_cooldown: shiftData.min_checkout_cooldown ?? '15',
        strict_half_day_lock: Boolean(shiftData.strict_half_day_lock),
        missed_checkout_rule: shiftData.missed_checkout_rule || 'half_day'
      });
      localStorage.setItem('ams_onboarding_shift', JSON.stringify(shiftData));
      updateStep(2);
    } catch (err) {
      setError(err.message || 'Could not save shift settings.');
    } finally {
      setSubmitting(false);
    }
  };

  // --------------------------------------------------------------------------
  // STEP 2: Detect & Save Geofencing
  // --------------------------------------------------------------------------
  const handleDetectLocation = () => {
    setError('');
    setLocationSuccessMsg('');

    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser. Please enter coordinates manually.');
      return;
    }

    setDetectingLocation(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDetectingLocation(false);
        const lat = pos.coords.latitude.toFixed(7);
        const lon = pos.coords.longitude.toFixed(7);
        const acc = Math.round(pos.coords.accuracy || 10);
        updateGeo({
          latitude: lat,
          longitude: lon,
          geofence_enabled: true
        });
        setLocationSuccessMsg(`Detected: ${lat}°, ${lon}° (Accuracy: ±${acc}m)`);
      },
      (err) => {
        setDetectingLocation(false);
        if (err.code === 1) {
          setError('Location permission denied. Please allow location access or enter coordinates manually.');
        } else {
          setError('Unable to retrieve location. Please check your GPS or enter coordinates manually.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleGeoSubmit = async (e, skip = false) => {
    if (e) e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (!skip && geoData.geofence_enabled && geoData.latitude && geoData.longitude) {
        await api.updateCompanySettings({
          latitude: geoData.latitude,
          longitude: geoData.longitude,
          geofence_radius: geoData.geofence_radius,
          geofence_enabled: geoData.geofence_enabled
        });
      } else if (skip) {
        await api.updateCompanySettings({ geofence_enabled: 0 });
      }
      localStorage.setItem('ams_onboarding_geo', JSON.stringify(geoData));
      updateStep(3);
    } catch (err) {
      setError(err.message || 'Could not save geofencing settings.');
    } finally {
      setSubmitting(false);
    }
  };

  // --------------------------------------------------------------------------
  // STEP 3: Office Network & PIN
  // --------------------------------------------------------------------------
  const handleNetworkSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await api.updateCompanySettings({
        office_ip: networkData.office_ip.trim(),
        ip_verification_enabled: networkData.ip_verification_enabled,
        kiosk_pin: networkData.kiosk_pin.trim() || '123456',
        ...(isBranchSetup ? { is_first_login: 0 } : {})
      });
      localStorage.setItem('ams_onboarding_network', JSON.stringify(networkData));
      updateStep(4);
    } catch (err) {
      setError(err.message || 'Could not save network settings.');
    } finally {
      setSubmitting(false);
    }
  };

  // --------------------------------------------------------------------------
  // KIOSK URL & Copy
  // --------------------------------------------------------------------------
  const orgSlug = org?.slug || user?.slug || org?.company_name?.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-') || 'demo';
  const kioskUrl = `${window.location.origin}/kiosk/${orgSlug}`;

  const handleCopyKioskLink = () => {
    navigator.clipboard.writeText(kioskUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleFinish = async () => {
    try {
      if (refreshUser) {
        await refreshUser();
      }
      localStorage.removeItem('ams_onboarding_step');
      localStorage.removeItem('ams_onboarding_org');
      localStorage.removeItem('ams_onboarding_structure');
      localStorage.removeItem('ams_onboarding_shift');
      localStorage.removeItem('ams_onboarding_geo');
      localStorage.removeItem('ams_onboarding_network');
    } catch (e) { }
    if (onComplete) {
      onComplete();
    } else {
      navigate('/app/dashboard');
    }
  };

  return (
    <div className="onboarding-card-container">
      {/* Modal Inner Header */}
      <div className="onboarding-card-header">
        {currentStep > 0 && currentStep < 4 && (
          <div className="onboarding-step-indicator" aria-label={`Step ${currentStep} of 3`}>
            {[1, 2, 3].map((idx) => (
              <span
                key={idx}
                className={`onboarding-step-dot ${currentStep === idx ? 'active' : currentStep > idx ? 'completed' : ''}`}
              />
            ))}
          </div>
        )}
        <h2 className="onboarding-card-title">{(stepTitles[currentStep] || stepTitles[0]).title}</h2>
        <p className="onboarding-card-subtitle">{(stepTitles[currentStep] || stepTitles[0]).subtitle}</p>
      </div>

      {/* Global Error Banner */}
      {error && (
        <div className="onboarding-alert-error" role="alert">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: '1px' }}>
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          </svg>
          <div>{error}</div>
        </div>
      )}

      {/* Sliding Viewport Container */}
      <div className="onboarding-slider-viewport">
        <div
          className="onboarding-slider-track"
          style={{ transform: `translateX(-${currentStep * 100}%)` }}
        >
          {/* =================================================================
              SLIDE 0: Branch Manager Email Verification OR Organization Structure
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 0}>
            {isBranchSetup ? (
              branchOtpStep === 'otp' ? (
                <EmailOtpVerification
                  email={branchEmail.trim()}
                  purpose="branch_setup"
                  recipientName={org?.branch_name || user?.username || ''}
                  submitLabel="Verify Email & Continue to Shifts →"
                  initialCooldown={branchOtpCooldown}
                  onVerified={handleBranchEmailVerified}
                  onEditEmail={() => { setBranchOtpStep('email'); setError(''); }}
                  onError={setError}
                  variant="glass"
                />
              ) : (
                <form onSubmit={handleSendBranchEmailOtp} noValidate>
                  <div className="signup-form-group" style={{ marginBottom: '12px' }}>
                    <label className="signup-form-label" htmlFor="branch_manager_email">
                      Branch Manager Email Address <span className="required-star">*</span>
                    </label>
                    <div className="signup-input-box">
                      <span className="signup-input-icon">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                          <polyline points="22,6 12,13 2,6"></polyline>
                        </svg>
                      </span>
                      <input
                        id="branch_manager_email"
                        type="email"
                        value={branchEmail}
                        onChange={(e) => setBranchEmail(e.target.value)}
                        placeholder="manager@company.com"
                        className="signup-text-input"
                        autoComplete="email"
                        autoFocus
                        required
                      />
                    </div>
                  </div>
                  <p style={{ fontSize: '13.5px', color: 'rgba(255, 255, 255, 0.92)', margin: '0 0 12px 0', lineHeight: 1.5, fontWeight: 400 }}>
                    We will send a 6-digit verification code to verify your email and link it to <strong>{org?.branch_name || org?.company_name || 'this branch'}</strong>.
                  </p>
                  <PrivacyConsentCheckbox
                    id="branch_privacy_consent"
                    checked={branchConsentAccepted}
                    onChange={setBranchConsentAccepted}
                    mode="branch"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="signup-submit-btn"
                  >
                    {submitting ? (
                      <>
                        <span className="spinner-icon"></span>
                        <span>Sending Verification Code...</span>
                      </>
                    ) : (
                      <>
                        <span>Send 6-Digit OTP</span>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <line x1="5" y1="12" x2="19" y2="12"></line>
                          <polyline points="12 5 19 12 12 19"></polyline>
                        </svg>
                      </>
                    )}
                  </button>
                </form>
              )
            ) : (
              <form onSubmit={handleStructureSubmit}>
                <div className="onboarding-structure-grid">
                  <div
                    className={`onboarding-structure-card ${structureData.account_type === 'single' ? 'active' : ''}`}
                    onClick={() => updateStructure({ account_type: 'single' })}
                    role="button"
                    tabIndex="0"
                  >
                    <div className="onboarding-structure-header">
                      <div className="onboarding-structure-circle-icon">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 21h18" />
                          <path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16" />
                          <path d="M9 9h1" /><path d="M9 13h1" /><path d="M9 17h1" />
                          <path d="M14 9h1" /><path d="M14 13h1" /><path d="M14 17h1" />
                        </svg>
                      </div>
                      <div className="onboarding-structure-title">Single Location</div>
                    </div>
                    <div className="onboarding-structure-desc">
                      One office, institute, or campus with a direct centralized kiosk and staff roster.
                    </div>
                  </div>

                  <div
                    className={`onboarding-structure-card ${structureData.account_type === 'multi_branch' ? 'active' : ''}`}
                    onClick={() => updateStructure({ account_type: 'multi_branch' })}
                    role="button"
                    tabIndex="0"
                  >
                    <div className="onboarding-structure-header">
                      <div className="onboarding-structure-circle-icon">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="9" y="3" width="6" height="5" rx="1.5" />
                          <path d="M12 8v4" />
                          <path d="M5 12h14" />
                          <path d="M5 12v3" />
                          <path d="M19 12v3" />
                          <rect x="2" y="15" width="6" height="5" rx="1.5" />
                          <rect x="16" y="15" width="6" height="5" rx="1.5" />
                        </svg>
                      </div>
                      <div className="onboarding-structure-title">Multi-Branch / Campus</div>
                    </div>
                    <div className="onboarding-structure-desc">
                      Headquarters managing multiple regional branches, campuses, or partner internship hubs.
                    </div>
                  </div>
                </div>

                <div className="onboarding-btn-row" style={{ marginTop: '22px' }}>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="onboarding-next-btn"
                  >
                    {submitting
                      ? 'Setting Up Network...'
                      : structureData.account_type === 'multi_branch'
                        ? 'Launch Multi-Branch Network →'
                        : 'Next: Shift Setup →'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* =================================================================
              SLIDE 1: Working Hours & Shift Policies (Single Location)
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 1}>
            <form onSubmit={handleShiftSubmit}>
              <div className="onboarding-grid-2">
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Shift Start Time</label>
                  <PurpleTimeInput
                    value={shiftData.check_in_time}
                    onValueChange={(val) => updateShift({ check_in_time: val })}
                  />
                </div>
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Shift End Time</label>
                  <PurpleTimeInput
                    value={shiftData.check_out_time}
                    onValueChange={(val) => updateShift({ check_out_time: val })}
                  />
                </div>
              </div>

              <div className="onboarding-grid-2">
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Required Hours / Day</label>
                  <PurpleNumberInput
                    step="0.5"
                    min="1"
                    max="24"
                    value={shiftData.required_hours}
                    onValueChange={(val) => updateShift({ required_hours: val })}
                    required
                  />
                </div>
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Paid Leaves / Month</label>
                  <PurpleNumberInput
                    min="0"
                    max="31"
                    value={shiftData.leaves_per_month}
                    onValueChange={(val) => updateShift({ leaves_per_month: val })}
                    required
                  />
                </div>
              </div>

              <div className="onboarding-grid-2">
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Late Grace Time (Mins)</label>
                  <PurpleNumberInput
                    min="0"
                    max="180"
                    step="5"
                    value={shiftData.grace_minutes ?? '30'}
                    onValueChange={(val) => updateShift({ grace_minutes: val })}
                    required
                  />
                </div>
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Half-Day Min Hours</label>
                  <PurpleNumberInput
                    min="0.5"
                    max="12"
                    step="0.5"
                    value={shiftData.half_day_min_hours ?? '3.5'}
                    onValueChange={(val) => updateShift({ half_day_min_hours: val })}
                    required
                  />
                </div>
              </div>

              <div className="onboarding-grid-2">
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">If Check-Out Missed</label>
                  <PurpleSelectInput
                    value={shiftData.missed_checkout_rule || 'half_day'}
                    options={[
                      { value: 'half_day', label: 'Mark Half Day (Default)' },
                      { value: 'absent', label: 'Mark Absent / Pending' }
                    ]}
                    onValueChange={(val) => updateShift({ missed_checkout_rule: val })}
                    openUp={true}
                  />
                </div>
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Check-Out Protection</label>
                  <PurpleSelectInput
                    value={shiftData.strict_half_day_lock ? 'strict' : 'cooldown'}
                    options={[
                      { value: 'cooldown', label: '15 Min Cooldown (Flexible)' },
                      { value: 'strict', label: 'Lock Until Half-Day Hours' }
                    ]}
                    onValueChange={(val) => updateShift({ strict_half_day_lock: val === 'strict' })}
                    openUp={true}
                  />
                </div>
              </div>

              <div className="onboarding-btn-row">
                {!isBranchSetup && (
                  <button
                    type="button"
                    onClick={() => updateStep(0)}
                    className="onboarding-back-btn"
                  >
                    ← Back
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="onboarding-next-btn"
                >
                  {submitting ? 'Saving Shifts...' : 'Next: Geofencing →'}
                </button>
              </div>
            </form>
          </div>

          {/* =================================================================
              SLIDE 2: Office Geofencing & GPS Detection
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 2}>
            <form onSubmit={(e) => handleGeoSubmit(e, false)}>
              <div className="onboarding-form-group">
                <label className="onboarding-form-label">Allowed Perimeter Radius</label>
                <div className="onboarding-radius-group">
                  {[
                    { val: 50, label: '50m' },
                    { val: 100, label: '100m' },
                    { val: 250, label: '250m' },
                    { val: 500, label: '500m' }
                  ].map((item) => (
                    <button
                      key={item.val}
                      type="button"
                      className={`onboarding-radius-pill ${geoData.geofence_radius === item.val ? 'selected' : ''}`}
                      onClick={() => updateGeo({ geofence_radius: item.val })}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={handleDetectLocation}
                  disabled={detectingLocation}
                  className="onboarding-detect-btn"
                >
                  {detectingLocation ? (
                    <>
                      <span className="spinner-icon"></span>
                      <span>Acquiring GPS Signal...</span>
                    </>
                  ) : (
                    <>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <line x1="22" y1="12" x2="18" y2="12"></line>
                        <line x1="6" y1="12" x2="2" y2="12"></line>
                        <line x1="12" y1="6" x2="12" y2="2"></line>
                        <line x1="12" y1="22" x2="12" y2="18"></line>
                      </svg>
                      <span>Detect Current Office Location</span>
                    </>
                  )}
                </button>

                {locationSuccessMsg && (
                  <div className="onboarding-location-badge">
                    ✓ {locationSuccessMsg}
                  </div>
                )}
              </div>

              <div className="onboarding-grid-2">
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Office Latitude</label>
                  <div className="onboarding-input-box">
                    <input
                      type="text"
                      value={geoData.latitude}
                      onChange={(e) => updateGeo({ latitude: e.target.value })}
                      placeholder="e.g. 18.5204303"
                      className="onboarding-text-input"
                    />
                  </div>
                </div>
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Office Longitude</label>
                  <div className="onboarding-input-box">
                    <input
                      type="text"
                      value={geoData.longitude}
                      onChange={(e) => updateGeo({ longitude: e.target.value })}
                      placeholder="e.g. 73.8567437"
                      className="onboarding-text-input"
                    />
                  </div>
                </div>
              </div>

              <div className="onboarding-checkbox-row">
                <label className="onboarding-checkbox-label">
                  <input
                    type="checkbox"
                    checked={geoData.geofence_enabled}
                    onChange={(e) => updateGeo({ geofence_enabled: e.target.checked })}
                  />
                  <span>Enforce GPS Geofencing (Reject attendance outside boundary)</span>
                </label>
              </div>

              <div className="onboarding-btn-row">
                <button
                  type="button"
                  onClick={() => updateStep(1)}
                  className="onboarding-back-btn"
                >
                  ← Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="onboarding-next-btn"
                >
                  {submitting ? 'Saving Location...' : 'Next: Office Network & PIN →'}
                </button>
              </div>
            </form>
          </div>

          {/* =================================================================
              SLIDE 3: Office Network Wi-Fi & Kiosk PIN
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 3}>
            <form onSubmit={handleNetworkSubmit}>
              {detectedIp && (
                <div className="onboarding-ip-card">
                  <div>
                    <div style={{ fontSize: '0.72rem', color: 'rgba(255, 255, 255, 0.7)' }}>Your Current Network IP:</div>
                    <div style={{ fontSize: '0.92rem', fontWeight: '700', color: '#FFFFFF', fontFamily: 'monospace' }}>
                      {detectedIp}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="onboarding-set-ip-btn"
                      onClick={() => updateNetwork({ office_ip: detectedIp, ip_verification_enabled: true })}
                      title="Authorize this specific device IP"
                    >
                      Set Device IP
                    </button>
                  </div>
                </div>
              )}

              <div className="onboarding-form-group">
                <label className="onboarding-form-label">Authorized Office IP Address</label>
                <div className="onboarding-input-box">
                  <input
                    type="text"
                    value={networkData.office_ip}
                    onChange={(e) => updateNetwork({ office_ip: e.target.value })}
                    placeholder="e.g. 103.21.124.89 (Leave blank to allow any)"
                    className="onboarding-text-input"
                  />
                </div>
              </div>

              <div className="onboarding-checkbox-row">
                <label className="onboarding-checkbox-label">
                  <input
                    type="checkbox"
                    checked={networkData.ip_verification_enabled}
                    onChange={(e) => updateNetwork({ ip_verification_enabled: e.target.checked })}
                  />
                  <span>Enforce Wi-Fi IP Lock (Reject attendance from cellular or home network)</span>
                </label>
              </div>

              <div className="onboarding-form-group" style={{ marginTop: '12px' }}>
                <label className="onboarding-form-label">
                  Kiosk Security PIN (4-8 Digits)
                </label>
                <div className="onboarding-input-box">
                  <input
                    type="text"
                    maxLength="8"
                    value={networkData.kiosk_pin}
                    onChange={(e) => updateNetwork({ kiosk_pin: e.target.value })}
                    placeholder="e.g. 123456"
                    className="onboarding-text-input"
                    style={{ letterSpacing: '3px', fontWeight: '700' }}
                    required
                  />
                </div>
              </div>

              <div className="onboarding-btn-row">
                <button
                  type="button"
                  onClick={() => updateStep(2)}
                  className="onboarding-back-btn"
                >
                  ← Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="onboarding-next-btn"
                >
                  {submitting ? 'Finalizing Setup...' : 'Complete Setup & Launch →'}
                </button>
              </div>
            </form>
          </div>

          {/* =================================================================
              SLIDE 4: Launch & Dedicated Kiosk Portal (Single Location)
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 4}>
            <div className="onboarding-launch-content">
              <div className="onboarding-congrats-lottie-wrapper">
                <Lottie
                  src={congratulationsAnimation}
                  autoplay={true}
                  loop={true}
                  style={{ width: 280, height: 280 }}
                />
              </div>

              <h3 className="onboarding-launch-title">
                {org?.branch_name ? `${org.branch_name} is Live!` : `${org?.company_name || 'Organization'} is Live!`}
              </h3>
              <p className="onboarding-launch-desc">
                {isBranchSetup
                  ? `Welcome to ${org?.company_name || 'your network'}. Your branch shift rules, geofencing, and biometric kiosk are fully active.`
                  : 'Your workspace, geofencing, and shift rules are fully active. Your team can start clocking in immediately.'}
              </p>

              {/* Kiosk URL Box */}
              <div className="onboarding-kiosk-box">
                <div className="onboarding-kiosk-box-title">
                  Your Dedicated Front-Desk Kiosk Terminal Link:
                </div>
                <div className="onboarding-kiosk-url-row">
                  <span className="onboarding-kiosk-url-text">{kioskUrl}</span>
                  <button
                    type="button"
                    onClick={handleCopyKioskLink}
                    className="onboarding-copy-btn"
                  >
                    {copiedLink ? '✓ Copied' : 'Copy Link'}
                  </button>
                </div>
                <div className="onboarding-pin-note">
                  Kiosk Unlock PIN: <strong>{networkData.kiosk_pin}</strong>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="onboarding-launch-actions">
                <a
                  href={kioskUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="onboarding-open-kiosk-btn"
                >
                  <span>Open Kiosk</span>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                    <polyline points="15 3 21 3 21 9"></polyline>
                    <line x1="10" y1="14" x2="21" y2="3"></line>
                  </svg>
                </a>

                <button
                  type="button"
                  onClick={handleFinish}
                  className="onboarding-dashboard-btn"
                >
                  <span>Enter Admin Dashboard</span>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                    <polyline points="12 5 19 12 12 19"></polyline>
                  </svg>
                </button>
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
