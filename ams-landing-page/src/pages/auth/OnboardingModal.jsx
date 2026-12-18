import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Lottie } from 'lottie-react';
import congratulationsAnimation from '../../assets/Congratulations.json';
import EmailOtpVerification from '../../components/EmailOtpVerification';
import PrivacyConsentCheckbox from '../../components/PrivacyConsentCheckbox';
import GeofenceMapPicker, { GeofenceMapModal } from '../../components/GeofenceMapPicker';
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

function PricingSelectionCard({
  eyebrow,
  headline,
  period,
  whereToUse,
  description,
  buttonText,
  features,
  onSelect,
  disabled = false,
  selected = false
}) {
  return (
    <div className={`pricing-card onboarding-pricing-card ${selected ? 'is-selected' : ''}`}>
      <div className="pricing-title-top">
        <div className="head-title">
          <p className="body-20-medium">{eyebrow}</p>
        </div>
        <div className="price-text">
          <div className="pricing-card-price">
            <h2 className="pricing-price-heading">{headline}</h2>
            {period && <p className="body-18-medium">{period}</p>}
          </div>
          {whereToUse && (
            <p className="body-text-14" style={{ fontWeight: 600, opacity: 0.96, marginBottom: '4px' }}>
              Where to Use: <span style={{ fontWeight: 400 }}>{whereToUse}</span>
            </p>
          )}
          <p className="body-text-14">{description}</p>
        </div>
      </div>

      <div className="pricing-button-features">
        <button
          type="button"
          data-wf--hero-button--variant="features"
          className="hero-button w-inline-block onboarding-pricing-btn"
          disabled={disabled}
          onClick={onSelect}
        >
          <div className="hero-button-content-wrap w-variant-2e2d7156-bf71-2b94-02c0-7d61d44d2e9b">
            <p className="hero-button-text w-variant-2e2d7156-bf71-2b94-02c0-7d61d44d2e9b">
              {buttonText}
            </p>
          </div>
        </button>

        <div className="pricing-features-lists">
          <p className="body-16-medium">What you get</p>
          <div className="pricing-card-features">
            {features.map((feat, idx) => (
              <div key={idx} className="pricing-card-feature-item">
                <img
                  width="Auto"
                  height="Auto"
                  alt="Feature icon"
                  src="/images/693f6993aff3e20a61a65006_Vector%20%2812%29.svg"
                  loading="lazy"
                  className="icon"
                />
                <p className="pricing-card-feature-text">{feat}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const ORG_TYPE_CARDS = [
  {
    key: 'college',
    eyebrow: 'Education & Campuses',
    headline: 'College',
    period: '/Campus Hub',
    description: 'Built for colleges, universities, and multi-department academic campuses.',
    buttonText: 'Continue as College / Campus →',
    features: [
      'Direct Multi-Department Campus Setup',
      'Dedicated HOD & Branch Admin Portals',
      '20-Frame Student Face Biometrics',
      'Campus-Wide Attendance & Excel Reports'
    ]
  },
  {
    key: 'corporate',
    eyebrow: 'Businesses & Workplaces',
    headline: 'Company',
    period: '/Office Hub',
    description: 'Built for offices, startups, and multi-branch corporate teams.',
    buttonText: 'Continue as Company / Office →',
    features: [
      'Single Office or Multi-Branch Network',
      'Daily Shift, Grace & Half-Day Rules',
      'Office Wi-Fi IP & GPS Geofencing Lock',
      'Attendance-Linked Monthly Payroll'
    ]
  }
];

const DEFAULT_ONBOARD_YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
const POPULAR_ONBOARD_DEPTS = [
  { name: 'Computer Science & Engineering', code: 'CSE' },
  { name: 'Information Technology', code: 'IT' },
  { name: 'Electronics & Communication', code: 'ECE' },
  { name: 'Mechanical Engineering', code: 'MECH' },
  { name: 'Civil Engineering', code: 'CIVIL' },
  { name: 'Artificial Intelligence & Data Science', code: 'AIDS' }
];

const COLLEGE_STRUCTURE_CARDS = [
  {
    attendanceMode: 'classroom',
    eyebrow: 'Subject-Wise Lectures',
    headline: 'Classroom Setup',
    period: '/Subject Lectures',
    whereToUse: 'Engineering & degree colleges taking per-lecture class attendance (DBMS, OS, CN, etc.).',
    description: 'Multiple subject punches per day with 1-scan Present, 75% criteria alerts, and no check-out or half-day.',
    buttonText: 'Next: Add Departments →',
    features: [
      'Multi-Department / Class Hub (CSE, IT, ECE, etc.)',
      'Subject-Wise Lecture Sessions (Multiple Punches/Day)',
      '1-Scan Present Only (No Check-Out or Half/Full Day)',
      '75% Eligibility Alerts & Subject Matrix Excel Export'
    ]
  },
  {
    attendanceMode: 'daily_shift',
    eyebrow: 'Partner Company Tracking',
    headline: 'Internship Tracking',
    period: '/Partner Companies',
    whereToUse: 'T&P cells & colleges tracking students placed at outside internship companies.',
    description: 'Add partner firms as branches with daily Check-In / Check-Out, hours worked, and office geofencing.',
    buttonText: 'Launch Internship Hub →',
    features: [
      'Multi-Company Partner Hub (Add Companies as Branches)',
      'Daily Check-In & Check-Out with Total Working Hours',
      'Company-Premise GPS Geofence & Office Wi-Fi Lock',
      'Full Day / Half Day Status & Internship Excel Reports'
    ]
  }
];

const COMPANY_STRUCTURE_CARDS = [
  {
    accountType: 'single',
    eyebrow: 'Single Location',
    headline: '1 Office',
    period: '/Direct Setup',
    description: 'One office or workplace with centralized kiosk, shift timings, geofence, and payroll.',
    buttonText: 'Setup Single Office →',
    features: [
      '1 Centralized Biometric Office Kiosk',
      'Shift Windows, Grace & Half-Day Rules',
      'Office Wi-Fi IP & GPS Perimeter Lock',
      'Automated Monthly Salary Calculations'
    ]
  },
  {
    accountType: 'multi_branch',
    eyebrow: 'Enterprise Network',
    headline: 'Multi-Branch',
    period: '/Headquarters',
    description: 'Headquarters managing multiple regional offices, branch admins, and live reports.',
    buttonText: 'Launch Multi-Branch Network →',
    features: [
      'Unlimited Regional Offices & Branch Hubs',
      'Dedicated Branch Manager OTP Portals',
      'Consolidated Cross-Branch Workforce View',
      'Master Multi-Branch Excel Exports'
    ]
  }
];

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

  // Step 0: Type & Organization Structure (persisted across refreshes)
  const [structureData, setStructureData] = useState(() => {
    try {
      const saved = localStorage.getItem('ams_onboarding_structure');
      if (saved) {
        const parsed = JSON.parse(saved);
      return {
        account_type: parsed.account_type || org?.account_type || 'single',
        organization_type: parsed.organization_type || org?.organization_type || 'corporate',
        attendance_mode: parsed.attendance_mode || org?.attendance_mode || 'daily_shift',
        step0_stage: ['structure', 'departments'].includes(parsed.step0_stage) ? parsed.step0_stage : 'type'
      };
    }
  } catch (e) { }
  return {
    account_type: org?.account_type || 'single',
    organization_type: org?.organization_type || 'corporate',
    attendance_mode: org?.attendance_mode || 'daily_shift',
    step0_stage: 'type'
  };
});

  // Departments setup state for Classroom Master Admin Onboarding
  const [onboardSelectedCodes, setOnboardSelectedCodes] = useState(['CSE', 'IT']);
  const [onboardCustomDepts, setOnboardCustomDepts] = useState([]);
  const [onboardCustomName, setOnboardCustomName] = useState('');
  const [onboardCustomCode, setOnboardCustomCode] = useState('');
  const [onboardYears, setOnboardYears] = useState([...DEFAULT_ONBOARD_YEARS]);

  // Subjects list for Classroom Onboarding Step 1
  const [onboardingSubjects, setOnboardingSubjects] = useState([]);
  const [subjectInputName, setSubjectInputName] = useState('');
  const [subjectInputCode, setSubjectInputCode] = useState('');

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
    const initialOrgIsCollege = (
      user?.organization_type ||
      user?.details?.['Organization Type'] ||
      org?.organization_type ||
      'corporate'
    ).toLowerCase() === 'college';
    try {
      const saved = localStorage.getItem('ams_onboarding_geo');
      if (saved) return JSON.parse(saved);
    } catch (e) { }
    return {
      latitude: '',
      longitude: '',
      geofence_radius: initialOrgIsCollege ? 25 : 100,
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
  const [detectedAccuracy, setDetectedAccuracy] = useState(null);
  const [mobileGeoMapOpen, setMobileGeoMapOpen] = useState(false);

  const parsedGeoLat = parseFloat(geoData.latitude);
  const parsedGeoLon = parseFloat(geoData.longitude);
  const hasValidGeoCoords =
    Number.isFinite(parsedGeoLat) &&
    Number.isFinite(parsedGeoLon) &&
    parsedGeoLat >= -90 &&
    parsedGeoLat <= 90 &&
    parsedGeoLon >= -180 &&
    parsedGeoLon <= 180;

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
  const isDeptOnboardStage = currentStep === 0 && !isBranchSetup && structureData.step0_stage === 'departments';
  const isPricingStage = currentStep === 0 && !isBranchSetup && !isDeptOnboardStage;
  const resolvedOrgType = (
    isBranchSetup
      ? (user?.organization_type || user?.details?.['Organization Type'] || org?.organization_type || 'corporate')
      : (structureData.organization_type || 'corporate')
  ).toLowerCase();
  const isCollegeOrg = resolvedOrgType === 'college';
  const resolvedAttendanceMode = (
    isBranchSetup
      ? (user?.attendance_mode || user?.details?.['Attendance Mode'] || org?.attendance_mode || 'daily_shift')
      : (structureData.attendance_mode || 'daily_shift')
  ).toLowerCase();
  const isClassroomMode = isCollegeOrg && resolvedAttendanceMode === 'classroom';
  const unitName = org?.branch_name || (isCollegeOrg ? 'your department' : 'your branch');

  const stepTitles = [
    isBranchSetup
      ? {
        title: branchOtpStep === 'otp'
          ? 'Enter Verification Code'
          : (isClassroomMode ? 'Verify Faculty / Class Email' : isCollegeOrg ? 'Verify Department Email' : 'Verify Manager Email'),
        subtitle: isClassroomMode
          ? `Verify your faculty / class coordinator email via OTP before setting up ${unitName}.`
          : isCollegeOrg
            ? `Verify your HOD / department admin email via OTP before setting up ${unitName}.`
            : `Verify your branch manager email via OTP before setting up ${unitName}.`
      }
      : structureData.step0_stage === 'type'
        ? {
          title: 'Choose Your Organization Type',
          subtitle: 'Select how you operate so Attendify tailors wording, structure, and workflows for you.'
        }
        : structureData.step0_stage === 'departments'
          ? {
            title: 'Add College Departments',
            subtitle: 'Select or add your branches — 1st to 4th Year classrooms are created automatically with no passwords needed yet.'
          }
          : isCollegeOrg
            ? {
              title: 'Choose Your College Attendance Flow',
              subtitle: 'Select Classroom Setup for subject-wise lectures or Internship Tracking for partner companies.'
            }
            : {
              title: 'Company Setup Structure',
              subtitle: 'Choose whether you are setting up a single office or a multi-branch corporate network.'
            },
    isClassroomMode
      ? {
        title: 'Add Class Subjects',
        subtitle: `Add subjects taught in ${unitName} (e.g., DBMS, OS, CN) for lecture-wise attendance.`
      }
      : {
        title: isCollegeOrg ? 'Configure Class Timings' : 'Configure Working Hours',
        subtitle: isCollegeOrg
          ? `Set daily class start and end timings for ${unitName}.`
          : (isBranchSetup
            ? `Set daily shift timings, required hours, and leaves for ${unitName}.`
            : 'Set daily shift timings, minimum required hours, and monthly leaves.')
      },
    {
      title: isCollegeOrg ? 'Set Campus Geofencing' : 'Set Office Geofencing',
      subtitle: isCollegeOrg
        ? `Prevent proxy check-ins from home. Ensure students scan inside ${unitName}.`
        : 'Prevent clock-ins from home. Ensure employees scan inside your office.'
    },
    {
      title: isCollegeOrg ? 'Campus Network & PIN' : 'Office Network & PIN',
      subtitle: isCollegeOrg
        ? 'Authorize your college Wi-Fi and set your classroom kiosk device PIN.'
        : 'Authorize your office Wi-Fi and set your biometric kiosk device PIN.'
    },
    {
      title: isBranchSetup
        ? (isCollegeOrg ? 'Your Department is Live!' : 'Your Branch is Live!')
        : 'Your Organization is Live!',
      subtitle: 'Your contactless attendance kiosk and admin portal are ready.'
    }
  ];

  // --------------------------------------------------------------------------
  // STEP 0: Type Selection & Structure Launch
  // --------------------------------------------------------------------------
  const handleSelectOrgType = (orgType) => {
    setError('');
    updateStructure({
      organization_type: orgType,
      account_type: orgType === 'college' ? 'multi_branch' : 'single',
      step0_stage: 'structure'
    });
  };

  const submitStructureChoice = async (selectedAccountType, selectedOrgType, selectedAttMode = 'daily_shift') => {
    setError('');
    setSubmitting(true);

    try {
      const effectiveAccountType = selectedOrgType === 'college' ? 'multi_branch' : selectedAccountType;
      const effectiveAttMode = selectedOrgType === 'college' ? selectedAttMode : 'daily_shift';
      updateStructure({
        account_type: effectiveAccountType,
        organization_type: selectedOrgType,
        attendance_mode: effectiveAttMode
      });

      if (effectiveAccountType === 'multi_branch') {
        await api.updateCompanySettings({
          account_type: 'multi_branch',
          role: 'master_admin',
          organization_type: selectedOrgType,
          attendance_mode: effectiveAttMode
        });

        if (selectedOrgType === 'college' && effectiveAttMode === 'classroom') {
          updateStructure({
            account_type: 'multi_branch',
            organization_type: 'college',
            attendance_mode: 'classroom',
            step0_stage: 'departments'
          });
          return;
        }

        if (refreshUser) {
          await refreshUser();
        }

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

      // Single Office (Corporate only): Save structure and proceed through wizard
      await api.updateCompanySettings({
        account_type: 'single',
        role: 'company_admin',
        organization_type: selectedOrgType
      });
      updateStructure({
        account_type: 'single',
        organization_type: selectedOrgType,
        step0_stage: 'structure'
      });
      updateStep(1);
    } catch (err) {
      setError(err.message || 'Could not save organization structure.');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleOnboardDeptCode = (code) => {
    setOnboardSelectedCodes((prev) => (
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    ));
  };

  const toggleOnboardYear = (yr) => {
    setOnboardYears((prev) => (
      prev.includes(yr) ? prev.filter((y) => y !== yr) : [...prev, yr]
    ));
  };

  const handleAddCustomOnboardDept = () => {
    const cleanName = onboardCustomName.trim();
    if (!cleanName) return;
    const rawCode = onboardCustomCode.trim().toUpperCase();
    const autoCode = rawCode || (
      cleanName.split(/\s+/).length === 1
        ? cleanName.toUpperCase().slice(0, 8)
        : cleanName.split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 6)
    );
    const exists = POPULAR_ONBOARD_DEPTS.some((d) => d.code === autoCode)
      || onboardCustomDepts.some((d) => d.code === autoCode);
    if (!exists) {
      setOnboardCustomDepts((prev) => [...prev, { name: cleanName, code: autoCode }]);
    }
    setOnboardSelectedCodes((prev) => (prev.includes(autoCode) ? prev : [...prev, autoCode]));
    setOnboardCustomName('');
    setOnboardCustomCode('');
  };

  const handleLaunchClassroomWithDepts = async (e, skipDepts = false) => {
    if (e) e.preventDefault();
    setError('');
    const allChoices = [...POPULAR_ONBOARD_DEPTS, ...onboardCustomDepts];
    const chosen = allChoices.filter((d) => onboardSelectedCodes.includes(d.code));

    if (!skipDepts && chosen.length === 0) {
      setError('Please select or add at least one department (or click Skip below).');
      return;
    }
    if (!skipDepts && onboardYears.length === 0) {
      setError('Please select at least one academic year (e.g. 1st Year).');
      return;
    }

    setSubmitting(true);
    try {
      await api.updateCompanySettings({
        account_type: 'multi_branch',
        role: 'master_admin',
        organization_type: 'college',
        attendance_mode: 'classroom'
      });

      if (!skipDepts && chosen.length > 0) {
        await api.quickLaunchDepartments({
          departments: chosen,
          years: onboardYears
        });
      }

      if (refreshUser) {
        await refreshUser();
      }

      localStorage.removeItem('ams_onboarding_step');
      localStorage.removeItem('ams_onboarding_org');
      localStorage.removeItem('ams_onboarding_structure');
      localStorage.removeItem('ams_onboarding_shift');
      localStorage.removeItem('ams_onboarding_geo');
      localStorage.removeItem('ams_onboarding_network');

      if (onComplete) {
        onComplete();
      } else {
        navigate('/app/branches');
      }
    } catch (err) {
      setError(err.message || 'Could not save college departments. Please try again.');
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
  // STEP 1: Save Shift / Class Timings Settings
  // --------------------------------------------------------------------------
  const computeDurationHours = (startStr, endStr) => {
    try {
      const [sh, sm] = String(startStr || '09:00').split(':').map(Number);
      const [eh, em] = String(endStr || '18:00').split(':').map(Number);
      if ([sh, sm, eh, em].some(Number.isNaN)) return '8.0';
      let mins = (eh * 60 + em) - (sh * 60 + sm);
      if (mins <= 0) mins += 24 * 60;
      return (mins / 60).toFixed(1);
    } catch {
      return '8.0';
    }
  };

  const handleAddOnboardingSubject = () => {
    const nm = subjectInputName.trim();
    if (!nm) return;
    if (onboardingSubjects.some((s) => s.name.toLowerCase() === nm.toLowerCase())) {
      setSubjectInputName('');
      setSubjectInputCode('');
      return;
    }
    setOnboardingSubjects((prev) => [...prev, { name: nm, code: subjectInputCode.trim() }]);
    setSubjectInputName('');
    setSubjectInputCode('');
  };

  const handleShiftSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (isClassroomMode) {
        const pendingName = subjectInputName.trim();
        const finalList = pendingName && !onboardingSubjects.some((s) => s.name.toLowerCase() === pendingName.toLowerCase())
          ? [...onboardingSubjects, { name: pendingName, code: subjectInputCode.trim() }]
          : onboardingSubjects;

        if (finalList.length === 0) {
          setError('Please add at least one subject (e.g., DBMS, OS) to continue.');
          setSubmitting(false);
          return;
        }

        await api.saveClassroomSubjects({ subjects: finalList });
        setOnboardingSubjects(finalList);
        setSubjectInputName('');
        setSubjectInputCode('');
        updateStep(2);
        return;
      }

      await api.updateCompanySettings({
        check_in_time: shiftData.check_in_time,
        check_out_time: shiftData.check_out_time,
        required_hours: isCollegeOrg
          ? computeDurationHours(shiftData.check_in_time, shiftData.check_out_time)
          : shiftData.required_hours,
        leaves_per_month: isCollegeOrg ? '0' : shiftData.leaves_per_month
      });
      localStorage.setItem('ams_onboarding_shift', JSON.stringify(shiftData));
      updateStep(2);
    } catch (err) {
      setError(err.message || (isClassroomMode ? 'Could not save subjects.' : (isCollegeOrg ? 'Could not save class timings.' : 'Could not save shift settings.')));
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
        setDetectedAccuracy(acc);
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

  const isSingleLaunchCard = false;

  const isGeoSplitStage = currentStep === 2 && hasValidGeoCoords;

  return (
    <div
      className={`onboarding-card-container ${
        isPricingStage
          ? `onboarding-pricing-stage ${isSingleLaunchCard ? 'is-single-card' : 'is-two-cards'}`
          : isDeptOnboardStage
            ? 'onboarding-dept-stage'
            : isGeoSplitStage
              ? 'onboarding-geo-split-stage'
              : ''
      }`}
    >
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
                  submitLabel={isCollegeOrg ? 'Verify Email & Continue →' : 'Verify Email & Continue to Shifts →'}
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
                      {isClassroomMode ? 'Faculty / Class Email Address' : isCollegeOrg ? 'Department / HOD Email Address' : 'Branch Manager Email Address'}{' '}
                      <span className="required-star">*</span>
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
                        placeholder={isClassroomMode ? 'faculty@college.edu' : isCollegeOrg ? 'hod@college.edu' : 'manager@company.com'}
                        className="signup-text-input"
                        autoComplete="email"
                        autoFocus
                        required
                      />
                    </div>
                  </div>
                  <p style={{ fontSize: '13.5px', color: 'rgba(255, 255, 255, 0.92)', margin: '0 0 12px 0', lineHeight: 1.5, fontWeight: 400 }}>
                    We will send a 6-digit verification code to verify your email and link it to{' '}
                    <strong>{org?.branch_name || org?.company_name || (isCollegeOrg ? 'this department' : 'this branch')}</strong>.
                  </p>
                  <PrivacyConsentCheckbox
                    id="branch_privacy_consent"
                    checked={branchConsentAccepted}
                    onChange={setBranchConsentAccepted}
                    mode="branch"
                    organizationType={resolvedOrgType}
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
            ) : structureData.step0_stage === 'type' ? (
              <div className="onboarding-pricing-grid two-col">
                {ORG_TYPE_CARDS.map((card) => (
                  <PricingSelectionCard
                    key={card.key}
                    eyebrow={card.eyebrow}
                    headline={card.headline}
                    period={card.period}
                    description={card.description}
                    buttonText={card.buttonText}
                    features={card.features}
                    disabled={submitting}
                    selected={structureData.organization_type === card.key}
                    onSelect={() => handleSelectOrgType(card.key)}
                  />
                ))}
              </div>
            ) : structureData.step0_stage === 'departments' ? (
              <form onSubmit={(e) => handleLaunchClassroomWithDepts(e, false)} noValidate>
                <div className="onboarding-form-group" style={{ marginBottom: '14px' }}>
                  <label className="onboarding-form-label" style={{ marginTop: 0 }}>
                    Select Departments
                  </label>
                  <div className="onboarding-dept-row-list">
                    {[...POPULAR_ONBOARD_DEPTS, ...onboardCustomDepts].map((dept) => {
                      const selected = onboardSelectedCodes.includes(dept.code);
                      return (
                        <button
                          key={dept.code}
                          type="button"
                          onClick={() => toggleOnboardDeptCode(dept.code)}
                          className={`onboarding-dept-block ${selected ? 'selected' : ''}`}
                        >
                          <span className={`signup-consent-box ${selected ? 'checked' : ''}`} style={{ marginTop: 0 }}>
                            {selected && (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </span>
                          <span className="onboarding-dept-block-name">
                            {dept.name}{dept.code ? ` (${dept.code})` : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="onboarding-grid-2" style={{ marginTop: '4px' }}>
                  <div className="onboarding-form-group" style={{ marginBottom: '12px' }}>
                    <label className="onboarding-form-label" style={{ marginTop: '6px' }}>Custom Department</label>
                    <div className="onboarding-input-box">
                      <input
                        type="text"
                        value={onboardCustomName}
                        onChange={(e) => setOnboardCustomName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && onboardCustomName.trim()) {
                            e.preventDefault();
                            handleAddCustomOnboardDept();
                          }
                        }}
                        placeholder="e.g. Biotechnology, MCA"
                        className="onboarding-text-input"
                      />
                    </div>
                  </div>
                  <div className="onboarding-form-group" style={{ marginBottom: '12px' }}>
                    <label className="onboarding-form-label" style={{ marginTop: '6px' }}>Code (Optional)</label>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <div className="onboarding-input-box" style={{ flex: 1 }}>
                        <input
                          type="text"
                          value={onboardCustomCode}
                          onChange={(e) => setOnboardCustomCode(e.target.value.toUpperCase())}
                          placeholder="e.g. BIOTECH"
                          className="onboarding-text-input"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleAddCustomOnboardDept}
                        className="onboarding-subject-add-btn"
                        style={{ background: '#FFFFFF', color: '#5B4BD6' }}
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                </div>

                <div className="onboarding-form-group" style={{ marginBottom: '16px' }}>
                  <label className="onboarding-form-label" style={{ marginTop: '6px' }}>
                    Default Academic Years Auto-Created Inside Each Department
                  </label>
                  <div className="onboarding-years-grid">
                    {DEFAULT_ONBOARD_YEARS.map((yr) => {
                      const active = onboardYears.includes(yr);
                      return (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => toggleOnboardYear(yr)}
                          className={`onboarding-dept-block ${active ? 'selected' : ''}`}
                        >
                          <span className={`signup-consent-box ${active ? 'checked' : ''}`} style={{ marginTop: 0 }}>
                            {active && (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </span>
                          <span className="onboarding-dept-block-name">{yr}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="onboarding-btn-row" style={{ marginTop: '14px' }}>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => { setError(''); updateStructure({ step0_stage: 'structure' }); }}
                    className="onboarding-back-btn"
                  >
                    ← Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="onboarding-next-btn"
                  >
                    {submitting
                      ? 'Creating Departments...'
                      : `Create (${onboardSelectedCodes.length}) & Launch Hub →`}
                  </button>
                </div>

                <div style={{ textAlign: 'center', marginTop: '12px' }}>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleLaunchClassroomWithDepts(null, true)}
                    className="onboarding-skip-link"
                  >
                    Skip for now &amp; add later inside dashboard →
                  </button>
                </div>
              </form>
            ) : isCollegeOrg ? (
              <div>
                <div className="onboarding-pricing-grid two-col">
                  {COLLEGE_STRUCTURE_CARDS.map((card) => (
                    <PricingSelectionCard
                      key={card.attendanceMode}
                      eyebrow={card.eyebrow}
                      headline={card.headline}
                      period={card.period}
                      whereToUse={card.whereToUse}
                      description={card.description}
                      buttonText={
                        submitting && structureData.attendance_mode === card.attendanceMode
                          ? 'Launching College Hub...'
                          : card.buttonText
                      }
                      features={card.features}
                      disabled={submitting}
                      selected={structureData.attendance_mode === card.attendanceMode}
                      onSelect={() => submitStructureChoice('multi_branch', 'college', card.attendanceMode)}
                    />
                  ))}
                </div>
                <div className="onboarding-stage-footer">
                  <button
                    type="button"
                    className="onboarding-stage-back-btn"
                    disabled={submitting}
                    onClick={() => { setError(''); updateStructure({ step0_stage: 'type' }); }}
                  >
                    ← Change Organization Type
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="onboarding-pricing-grid two-col">
                  {COMPANY_STRUCTURE_CARDS.map((card) => (
                    <PricingSelectionCard
                      key={card.accountType}
                      eyebrow={card.eyebrow}
                      headline={card.headline}
                      period={card.period}
                      description={card.description}
                      buttonText={
                        submitting && structureData.account_type === card.accountType
                          ? (card.accountType === 'multi_branch' ? 'Launching Network...' : 'Saving Setup...')
                          : card.buttonText
                      }
                      features={card.features}
                      disabled={submitting}
                      selected={structureData.account_type === card.accountType}
                      onSelect={() => submitStructureChoice(card.accountType, 'corporate')}
                    />
                  ))}
                </div>
                <div className="onboarding-stage-footer">
                  <button
                    type="button"
                    className="onboarding-stage-back-btn"
                    disabled={submitting}
                    onClick={() => { setError(''); updateStructure({ step0_stage: 'type' }); }}
                  >
                    ← Change Organization Type
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* =================================================================
              SLIDE 1: Working Hours & Shift Policies (Single Location)
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 1}>
            <form onSubmit={handleShiftSubmit}>
              {isClassroomMode ? (
                <div>
                  <div className="onboarding-grid-2">
                    <div className="onboarding-form-group">
                      <label className="onboarding-form-label">Subject Name *</label>
                      <div className="onboarding-input-box">
                        <input
                          type="text"
                          value={subjectInputName}
                          onChange={(e) => setSubjectInputName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && subjectInputName.trim()) {
                              e.preventDefault();
                              handleAddOnboardingSubject();
                            }
                          }}
                          placeholder="e.g., DBMS, Operating Systems"
                          className="onboarding-text-input"
                        />
                      </div>
                    </div>
                    <div className="onboarding-form-group">
                      <label className="onboarding-form-label">Subject Code (Optional)</label>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <div className="onboarding-input-box" style={{ flex: 1 }}>
                          <input
                            type="text"
                            value={subjectInputCode}
                            onChange={(e) => setSubjectInputCode(e.target.value)}
                            placeholder="e.g., CS401"
                            className="onboarding-text-input"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleAddOnboardingSubject}
                          className="onboarding-subject-add-btn"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  </div>

                  {onboardingSubjects.length > 0 && (
                    <div className="onboarding-subjects-wrap">
                      <p className="onboarding-subjects-label">
                        Selected Subjects ({onboardingSubjects.length})
                      </p>
                      <div className="onboarding-subjects-list">
                        {onboardingSubjects.map((sub, idx) => (
                          <span key={sub.name} className="onboarding-subject-chip">
                            <span>{sub.name}</span>
                            {sub.code && (
                              <span className="onboarding-subject-code">{sub.code}</span>
                            )}
                            <button
                              type="button"
                              onClick={() => setOnboardingSubjects((prev) => prev.filter((_, i) => i !== idx))}
                              className="onboarding-subject-remove"
                              title={`Remove ${sub.name}`}
                              aria-label={`Remove ${sub.name}`}
                            >
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                              </svg>
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="onboarding-grid-2">
                    <div className="onboarding-form-group">
                      <label className="onboarding-form-label">{isCollegeOrg ? 'Class Start Time' : 'Shift Start Time'}</label>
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
                      <label className="onboarding-form-label">{isCollegeOrg ? 'Class End Time' : 'Shift End Time'}</label>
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

                  {!isCollegeOrg && (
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
                  )}
                </>
              )}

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
                  {submitting
                    ? (isClassroomMode ? 'Saving Subjects...' : 'Saving Timings...')
                    : (isCollegeOrg ? 'Next: Campus Geofencing →' : 'Next: Geofencing →')}
                </button>
              </div>
            </form>
          </div>

          {/* =================================================================
              SLIDE 2: Office Geofencing & GPS Detection
              ================================================================= */}
          <div className="onboarding-slide" aria-hidden={currentStep !== 2}>
            <div className={hasValidGeoCoords ? 'onboarding-geo-split' : ''}>
              <form className="onboarding-geo-form-col" onSubmit={(e) => handleGeoSubmit(e, false)}>
                <div className="onboarding-form-group">
                  <div className="onboarding-radius-header">
                    <label className="onboarding-form-label" style={{ marginBottom: 0 }}>
                      {isCollegeOrg ? 'Allowed Classroom / Wing Radius' : 'Allowed Perimeter Radius'}
                    </label>
                    <span className="onboarding-radius-badge">{geoData.geofence_radius}m</span>
                  </div>
                  <div className="onboarding-radius-group">
                    {(isCollegeOrg
                      ? [
                        { val: 10, label: '10m' },
                        { val: 25, label: '25m' },
                        { val: 50, label: '50m' },
                        { val: 100, label: '100m' }
                      ]
                      : [
                        { val: 50, label: '50m' },
                        { val: 100, label: '100m' },
                        { val: 250, label: '250m' },
                        { val: 500, label: '500m' }
                      ]
                    ).map((item) => (
                      <button
                        key={item.val}
                        type="button"
                        className={`onboarding-radius-pill ${Number(geoData.geofence_radius) === item.val ? 'selected' : ''}`}
                        onClick={() => updateGeo({ geofence_radius: item.val })}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <div className="onboarding-radius-slider-wrap">
                    <input
                      type="range"
                      min={3}
                      max={isCollegeOrg ? 200 : 500}
                      step={1}
                      value={Math.max(3, Math.min(isCollegeOrg ? 200 : 500, Number(geoData.geofence_radius) || 25))}
                      onChange={(e) => updateGeo({ geofence_radius: Number(e.target.value) })}
                      className="geo-range-slider glass"
                      aria-label="Adjust geofence radius in meters"
                    />
                    <div className="onboarding-slider-scale">
                      <span>3m (Tight Room)</span>
                      <span>{isCollegeOrg ? '200m (Campus)' : '500m (Campus)'}</span>
                    </div>
                  </div>
                  {isCollegeOrg && (
                    <p style={{ margin: '6px 0 0 0', fontSize: '12px', color: 'rgba(255, 255, 255, 0.8)', lineHeight: 1.4 }}>
                      Tip: Switch the map to <strong>Inside Room</strong> to check your radius against exact room meters, or use <strong>Satellite</strong> for full campus.
                    </p>
                  )}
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
                        <span>{isCollegeOrg ? 'Detect Current Campus Location' : 'Detect Current Office Location'}</span>
                      </>
                    )}
                  </button>

                  {locationSuccessMsg && (
                    <div className="onboarding-location-badge">
                      ✓ {locationSuccessMsg}
                    </div>
                  )}

                  {hasValidGeoCoords && (
                    <button
                      type="button"
                      className="onboarding-mobile-map-btn"
                      onClick={() => setMobileGeoMapOpen(true)}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"></polygon>
                        <line x1="8" y1="2" x2="8" y2="18"></line>
                        <line x1="16" y1="6" x2="16" y2="22"></line>
                      </svg>
                      <span>Check Radius Visualization on Map</span>
                    </button>
                  )}
                </div>

                <div className="onboarding-grid-2">
                  <div className="onboarding-form-group">
                    <label className="onboarding-form-label">{isCollegeOrg ? 'Campus Latitude' : 'Office Latitude'}</label>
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
                    <label className="onboarding-form-label">{isCollegeOrg ? 'Campus Longitude' : 'Office Longitude'}</label>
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
                    {submitting
                      ? 'Saving Location...'
                      : (isCollegeOrg ? 'Next: Campus Network & PIN →' : 'Next: Office Network & PIN →')}
                  </button>
                </div>
              </form>

              {hasValidGeoCoords && (
                <div className="onboarding-geo-map-col">
                  <GeofenceMapPicker
                    latitude={geoData.latitude}
                    longitude={geoData.longitude}
                    radius={geoData.geofence_radius}
                    accuracyMeters={detectedAccuracy}
                    variant="glass"
                    height={360}
                    onCoordinatesChange={(lat, lon) => {
                      setDetectedAccuracy(null);
                      updateGeo({ latitude: lat, longitude: lon, geofence_enabled: true });
                      setLocationSuccessMsg(`Pin adjusted: ${lat}°, ${lon}°`);
                    }}
                  />
                </div>
              )}
            </div>

            <GeofenceMapModal
              isOpen={mobileGeoMapOpen && currentStep === 2}
              onClose={() => setMobileGeoMapOpen(false)}
              title="Radius Visualization & Pin Adjustment"
              subtitle="Drag the purple pin onto your building or switch to Inside Room to check exact meter dimensions."
              latitude={geoData.latitude}
              longitude={geoData.longitude}
              radius={geoData.geofence_radius}
              minRadius={3}
              maxRadius={isCollegeOrg ? 200 : 500}
              accuracyMeters={detectedAccuracy}
              presets={isCollegeOrg
                ? [
                  { val: 10, label: '10m' },
                  { val: 25, label: '25m' },
                  { val: 50, label: '50m' },
                  { val: 100, label: '100m' }
                ]
                : [
                  { val: 50, label: '50m' },
                  { val: 100, label: '100m' },
                  { val: 250, label: '250m' },
                  { val: 500, label: '500m' }
                ]}
              onCoordinatesChange={(lat, lon) => {
                setDetectedAccuracy(null);
                updateGeo({ latitude: lat, longitude: lon, geofence_enabled: true });
                setLocationSuccessMsg(`Pin adjusted: ${lat}°, ${lon}°`);
              }}
              onRadiusChange={(val) => updateGeo({ geofence_radius: val })}
            />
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
                <label className="onboarding-form-label">{isCollegeOrg ? 'Authorized Campus IP Address' : 'Authorized Office IP Address'}</label>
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
                  ? (isCollegeOrg
                    ? `Welcome to ${org?.company_name || 'your campus'}. Your department rules, geofencing, and classroom kiosk are fully active.`
                    : `Welcome to ${org?.company_name || 'your network'}. Your branch shift rules, geofencing, and biometric kiosk are fully active.`)
                  : 'Your workspace, geofencing, and shift rules are fully active. Your team can start clocking in immediately.'}
              </p>

              {/* Kiosk URL Box */}
              <div className="onboarding-kiosk-box">
                <div className="onboarding-kiosk-box-title">
                  {isCollegeOrg ? 'Your Dedicated Department Kiosk Portal Link:' : 'Your Dedicated Front-Desk Kiosk Terminal Link:'}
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
