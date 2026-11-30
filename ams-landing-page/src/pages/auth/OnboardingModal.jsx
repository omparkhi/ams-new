import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lottie } from 'lottie-react';
import congratulationsAnimation from '../../assets/Congratulations.json';
import api from '../../services/api';
import './OnboardingModal.css';

export default function OnboardingModal({ registeredOrg, onComplete }) {
  const navigate = useNavigate();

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

  // Step state: 0 = Shifts, 1 = Geofencing, 2 = Office Network, 3 = Launch
  // Restores from localStorage if page is refreshed on /signup/onboard
  const [currentStep, setCurrentStep] = useState(() => {
    try {
      const savedStep = localStorage.getItem('ams_onboarding_step');
      if (savedStep !== null) {
        const parsed = parseInt(savedStep, 10);
        if (!isNaN(parsed) && parsed >= 0 && parsed <= 3) return parsed;
      }
    } catch (e) {
      console.warn('Failed to read ams_onboarding_step:', e);
    }
    return 0;
  });

  const updateStep = (newStep) => {
    setCurrentStep(newStep);
    try {
      localStorage.setItem('ams_onboarding_step', String(newStep));
    } catch (e) {
      console.warn('Failed to save ams_onboarding_step:', e);
    }
  };

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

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
      leaves_per_month: '2'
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

  // Update PIN if org changes
  useEffect(() => {
    if (org?.kiosk_pin && !networkData.kiosk_pin) {
      updateNetwork({ kiosk_pin: org.kiosk_pin });
    }
  }, [org]);

  // Dynamic header titles
  const stepTitles = [
    {
      title: 'Configure Working Hours',
      subtitle: 'Set daily shift timings, minimum required hours, and monthly leaves.'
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
      title: 'Your Organization is Live!',
      subtitle: 'Your contactless attendance kiosk and admin portal are ready.'
    }
  ];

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
        leaves_per_month: shiftData.leaves_per_month
      });
      localStorage.setItem('ams_onboarding_shift', JSON.stringify(shiftData));
      updateStep(1);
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
      updateStep(2);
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
        kiosk_pin: networkData.kiosk_pin.trim() || '123456'
      });
      localStorage.setItem('ams_onboarding_network', JSON.stringify(networkData));
      updateStep(3);
    } catch (err) {
      setError(err.message || 'Could not save network settings.');
    } finally {
      setSubmitting(false);
    }
  };

  // --------------------------------------------------------------------------
  // KIOSK URL & Copy
  // --------------------------------------------------------------------------
  const orgSlug = org?.slug || org?.company_name?.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-') || 'demo';
  const kioskUrl = `${window.location.origin}/kiosk/${orgSlug}`;
  const studentPortalUrl = `${window.location.origin}/student/signup?slug=${orgSlug}&code=${networkData.kiosk_pin}`;
  const [copiedStudentLink, setCopiedStudentLink] = useState(false);

  const handleCopyStudentLink = () => {
    navigator.clipboard.writeText(studentPortalUrl);
    setCopiedStudentLink(true);
    setTimeout(() => setCopiedStudentLink(false), 2500);
  };

  const handleCopyKioskLink = () => {
    navigator.clipboard.writeText(kioskUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleFinish = () => {
    try {
      localStorage.removeItem('ams_onboarding_step');
      localStorage.removeItem('ams_onboarding_org');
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
        {currentStep < 3 && (
          <div className="onboarding-step-indicator" aria-label={`Step ${currentStep + 1} of 3`}>
            {[0, 1, 2].map((idx) => (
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
              SLIDE 0: Working Hours & Shift Policies
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 0}>
            <form onSubmit={handleShiftSubmit}>
              {/* <div className="onboarding-guide-box">
                  <span className="guide-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10"></circle>
                      <polyline points="12 6 12 12 16 14"></polyline>
                    </svg>
                  </span>
                  <div>
                    <strong>Shift & Attendance Hours</strong>
                    <p>Used to calculate on-time check-ins, half-days, overtime, and monthly leave balances.</p>
                  </div>
                </div> */}

              <div className="onboarding-grid-2">
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Shift Start Time</label>
                  <div className="onboarding-input-box">
                    <input
                      type="time"
                      value={shiftData.check_in_time}
                      onChange={(e) => updateShift({ check_in_time: e.target.value })}
                      className="onboarding-text-input"
                      required
                    />
                  </div>
                </div>
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Shift End Time</label>
                  <div className="onboarding-input-box">
                    <input
                      type="time"
                      value={shiftData.check_out_time}
                      onChange={(e) => updateShift({ check_out_time: e.target.value })}
                      className="onboarding-text-input"
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="onboarding-grid-2">
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Required Hours / Day</label>
                  <div className="onboarding-input-box">
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      max="24"
                      value={shiftData.required_hours}
                      onChange={(e) => updateShift({ required_hours: e.target.value })}
                      className="onboarding-text-input"
                      required
                    />
                  </div>
                </div>
                <div className="onboarding-form-group">
                  <label className="onboarding-form-label">Paid Leaves / Month</label>
                  <div className="onboarding-input-box">
                    <input
                      type="number"
                      min="0"
                      max="31"
                      value={shiftData.leaves_per_month}
                      onChange={(e) => updateShift({ leaves_per_month: e.target.value })}
                      className="onboarding-text-input"
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="onboarding-btn-row">
                <button
                  type="submit"
                  disabled={submitting}
                  className="onboarding-next-btn"
                >
                  {submitting ? 'Saving Shifts...' : 'Next →'}
                </button>
              </div>
            </form>
          </div>

          {/* =================================================================
              SLIDE 1: Office Geofencing & GPS Detection
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 1}>
            <form onSubmit={(e) => handleGeoSubmit(e, false)}>
              {/* <div className="onboarding-guide-box">
                <span className="guide-icon">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                    <circle cx="12" cy="10" r="3"></circle>
                  </svg>
                </span>
                <div>
                  <strong>Office Geofencing (100% Free GPS)</strong>
                  <p>Detect your physical location once. Scans outside your perimeter will be rejected automatically.</p>
                </div>
              </div> */}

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

              {/* 1-Click Detect GPS Button */}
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
                  onClick={() => updateStep(0)}
                  className="onboarding-back-btn"
                >
                  ← Back
                </button>
                {/* <button
                  type="button"
                  onClick={() => handleGeoSubmit(null, true)}
                  className="onboarding-skip-btn"
                >
                  Skip for Now
                </button> */}
                <button
                  type="submit"
                  disabled={submitting}
                  className="onboarding-next-btn"
                >
                  {submitting ? 'Saving Location...' : 'Next →'}
                </button>
              </div>
            </form>
          </div>

          {/* =================================================================
              SLIDE 2: Office Network Wi-Fi & Kiosk PIN
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 2}>
            <form onSubmit={handleNetworkSubmit}>
              {/* <div className="onboarding-guide-box">
                <span className="guide-icon">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="2" y1="12" x2="22" y2="12"></line>
                    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
                  </svg>
                </span>
                <div>
                  <strong>Office Wi-Fi & Device Lock</strong>
                  <p>Authorize your office broadband IP or secure your front-desk tablet with a PIN.</p>
                </div>
              </div> */}

              {/* Detected IP Card */}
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
                    {/* {detectedIp.includes('.') && detectedIp !== '127.0.0.1' && (
                      <button
                        type="button"
                        className="onboarding-set-ip-btn"
                        style={{
                          background: 'rgba(255, 255, 255, 0.18)',
                          color: '#FFFFFF',
                          border: '1px solid rgba(255, 255, 255, 0.35)'
                        }}
                        onClick={() => {
                          const subnet = detectedIp.split('.').slice(0, 3).join('.') + '.*';
                          updateNetwork({ office_ip: subnet, ip_verification_enabled: true });
                        }}
                        title="Authorize all employee phones and laptops on this office Wi-Fi router"
                      >
                        SeLt Whole Wi-Fi ({detectedIp.split('.').slice(0, 3).join('.')}.*)
                      </button>
                    )} */}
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
                  {submitting ? 'Finalizing Setup...' : 'Complete Setup & Launch →'}
                </button>
              </div>
            </form>
          </div>

          {/* =================================================================
              SLIDE 3: Launch & Dedicated Kiosk Portal
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 3}>
            <div className="onboarding-launch-content">
              <div className="onboarding-congrats-lottie-wrapper">
                <Lottie
                  src={congratulationsAnimation}
                  autoplay={true}
                  loop={true}
                  style={{ width: 280, height: 280, }}
                />
              </div>

              <h3 className="onboarding-launch-title">
                {org?.company_name || 'Organization'} is Live!
              </h3>
              <p className="onboarding-launch-desc">
                Your workspace, geofencing, and shift rules are fully active. Your team can start clocking in immediately.
              </p>

              {/* Student Self-Service Portal & Access Code Box */}
              <div className="onboarding-kiosk-box" style={{ marginBottom: '14px', background: 'rgba(255, 255, 255, 0.12)', border: '1px solid rgba(255, 255, 255, 0.28)' }}>
                <div className="onboarding-kiosk-box-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>Student Sign-Up & Portal Link:</span>
                  <span style={{ fontSize: '0.74rem', background: '#10B981', color: '#FFFFFF', padding: '2px 8px', borderRadius: '12px', fontWeight: 600 }}>Student Portal</span>
                </div>
                <div className="onboarding-kiosk-url-row">
                  <span className="onboarding-kiosk-url-text" style={{ wordBreak: 'break-all' }}>{studentPortalUrl}</span>
                  <button
                    type="button"
                    onClick={handleCopyStudentLink}
                    className="onboarding-copy-btn"
                  >
                    {copiedStudentLink ? '✓ Copied' : 'Copy Student Link'}
                  </button>
                </div>
                <div className="onboarding-pin-note" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', flexWrap: 'wrap', gap: '8px' }}>
                  <span>Organization Access Code: <strong style={{ letterSpacing: '2px', fontSize: '1.05rem', color: '#FFF9E6' }}>{networkData.kiosk_pin}</strong></span>
                  <a
                    href={studentPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      color: '#FFFFFF',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      textDecoration: 'underline',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    Open Student Portal ↗
                  </a>
                </div>
              </div>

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
