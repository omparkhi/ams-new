import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import {
  DashboardHouseIcon,
  MultiBranchHubIcon,
  AttendanceBadgeIcon,
  ScanViewfinderIcon,
  StudentAvatarIcon,
  PayrollWalletIcon,
  ShiftSettingsIcon
} from '../../components/CustomNavIcons';
import '../../styles/ams-modern.css';
import SidebarBrandHeader from '../../components/SidebarBrandHeader';
import SidebarProfileMenu from '../../components/SidebarProfileMenu';
import ChangePasswordModal from '../../components/ChangePasswordModal';
import { formatTimeIST, formatShiftTime, getLiveTimeIST } from '../../utils/timeUtils';
import { getCurrentCoordinates } from '../../utils/geoUtils';
import { acquireChallengeAndBurst } from '../../utils/livenessCapture';

const resolveImageUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const apiOrigin = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000/api').replace(/\/api\/?$/, '');
  const fullUrl = `${apiOrigin}${url.startsWith('/') ? '' : '/'}${url}`;
  if (url.includes('/api/attendance/snapshot/')) {
    const token = localStorage.getItem('ams_token');
    if (token) {
      const sep = fullUrl.includes('?') ? '&' : '?';
      return `${fullUrl}${sep}token=${encodeURIComponent(token)}`;
    }
  }
  return fullUrl;
};

function CustomPayrollSelect({ value, options, onChange, minWidth = '130px' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const selectedOption = options.find((o) => o.value === value) || options[0];

  return (
    <div className="payroll-custom-select-wrap" ref={ref}>
      <button
        type="button"
        className={`payroll-custom-select-btn ${open ? 'open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        style={{ minWidth }}
      >
        <span>{selectedOption?.label || value}</span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`select-chevron ${open ? 'rotate' : ''}`}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div className="payroll-custom-select-dropdown">
          {options.map((opt) => (
            <div
              key={opt.value}
              className={`payroll-select-option ${opt.value === value ? 'selected' : ''}`}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
            >
              <span>{opt.label}</span>
              {opt.value === value && (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function UnifiedAdminPanel() {
  const { user, logout } = useAuth();

  // Master Admin & Organization Type checks
  const isMasterAdmin = (user?.role === 'master_admin' || user?.account_type === 'multi_branch' || user?.details?.Role === 'master_admin' || user?.details?.['Account Type'] === 'multi_branch') &&
    !user?.parent_company_id && !user?.details?.['Parent Company ID'];
  const isCollege = (user?.organization_type || user?.details?.['Organization Type'] || 'corporate').toLowerCase() === 'college';
  const [classroomModeOverride, setClassroomModeOverride] = useState(null);
  const attendanceMode = (classroomModeOverride || user?.attendance_mode || user?.details?.['Attendance Mode'] || 'daily_shift').toLowerCase();
  const isClassroomMode = isCollege && attendanceMode === 'classroom';

  const [activeTab, setActiveTab] = useState(() => {
    return isMasterAdmin ? 'branches' : 'overview';
  });

  useEffect(() => {
    if (isMasterAdmin && activeTab === 'overview') {
      setActiveTab('branches');
    }
    if (isCollege && activeTab === 'payroll') {
      setActiveTab(isMasterAdmin ? 'branches' : 'overview');
    }
  }, [isMasterAdmin, isCollege, activeTab]);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Multi-Branch State
  const [branches, setBranches] = useState([]);
  const [hqData, setHqData] = useState(null);
  const [showAddBranchForm, setShowAddBranchForm] = useState(false);
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [branchFormError, setBranchFormError] = useState('');
  const [branchShareData, setBranchShareData] = useState(null);
  const [copiedShareText, setCopiedShareText] = useState(false);
  const [selectedBranchFilter, setSelectedBranchFilter] = useState('all');
  const [showBranchPassword, setShowBranchPassword] = useState(false);
  const resetBranchFormState = () => {
    setShowBranchPassword(false);
    setBranchForm({
      branch_name: '',
      username: '',
      password: ''
    });
  };
  const [branchForm, setBranchForm] = useState({
    branch_name: '',
    username: '',
    password: ''
  });
  const [editingBranch, setEditingBranch] = useState(null);
  const [editBranchBusy, setEditBranchBusy] = useState(false);
  const [editBranchError, setEditBranchError] = useState('');
  const [showEditBranchPassword, setShowEditBranchPassword] = useState(false);

  const loadBranches = async () => {
    try {
      const res = await api.getBranches();
      if (res?.branches) {
        setBranches(res.branches);
      }
      if (res?.hq) {
        setHqData(res.hq);
      }
    } catch (e) {
      console.warn("Could not load branches:", e);
    }
  };

  const handleCreateBranch = async (e) => {
    e.preventDefault();
    setBranchFormError('');
    if (!branchForm.branch_name.trim()) {
      setBranchFormError('Branch or location name is required.');
      return;
    }
    if (!branchForm.username.trim()) {
      setBranchFormError('Manager login username is required.');
      return;
    }
    if (!branchForm.password.trim() || branchForm.password.trim().length < 6) {
      setBranchFormError('Access password must be at least 6 characters long.');
      return;
    }
    setCreatingBranch(true);
    try {
      const res = await api.createBranch(branchForm);
      if (res?.branch) {
        setBranchShareData(res.branch);
        await loadBranches();
      }
    } catch (err) {
      setBranchFormError(err.message || 'Failed to create branch.');
    } finally {
      setCreatingBranch(false);
    }
  };

  const handleOpenEditBranch = (branch) => {
    setEditBranchError('');
    setShowEditBranchPassword(false);
    setEditingBranch({
      id: branch.id,
      username: branch.username || '',
      branch_name: branch.branch_name || branch.company_name || '',
      email: branch.email || '',
      new_password: ''
    });
  };

  const handleUpdateBranch = async (e) => {
    e.preventDefault();
    if (!editingBranch) return;
    setEditBranchError('');
    const cleanName = (editingBranch.branch_name || '').trim();
    const cleanEmail = (editingBranch.email || '').trim();
    const cleanPass = (editingBranch.new_password || '').trim();

    if (!cleanName) {
      setEditBranchError(isClassroomMode ? 'Classroom name is required.' : isCollege ? 'Department name is required.' : 'Branch name is required.');
      return;
    }
    if (cleanPass && cleanPass.length < 6) {
      setEditBranchError('New password must be at least 6 characters long.');
      return;
    }

    setEditBranchBusy(true);
    try {
      const payload = {
        branch_name: cleanName,
        email: cleanEmail
      };
      if (cleanPass) {
        payload.new_password = cleanPass;
      }
      await api.updateBranch(editingBranch.id, payload);
      setEditingBranch(null);
      await loadBranches();
      await loadDashboardData();
    } catch (err) {
      setEditBranchError(err.message || 'Failed to update classroom / branch details.');
    } finally {
      setEditBranchBusy(false);
    }
  };

  const handleDeleteBranch = async (branchId, branchName) => {
    const unitLabel = isCollege ? 'department' : 'branch';
    if (!window.confirm(`Are you sure you want to remove ${unitLabel} "${branchName}"? All its login and portal access will be disabled.`)) {
      return;
    }
    try {
      await api.deleteBranch(branchId);
      await loadBranches();
    } catch (err) {
      alert(err.message || `Failed to remove ${unitLabel}.`);
    }
  };

  const handleCopyBranchCredentials = (bData) => {
    const portalLink = bData.slug
      ? `${window.location.origin}/kiosk/${bData.slug}`
      : `${window.location.origin}/kiosk/${encodeURIComponent(bData.company_name || '')}`;
    const credText = isCollege
      ? `🎓 Attendify Department Access Credentials\nDepartment: ${bData.branch_name}\nPortal Login: ${window.location.origin}/login\nHOD Username: ${bData.username}\nDefault Password: ${bData.temporary_password || branchForm.password}\nFirst Login Note: HOD / Department admin will add and verify their email via OTP.\nDepartment Portal Link: ${portalLink}`
      : `🏢 Attendify Branch Access Credentials\nLocation: ${bData.branch_name}\nPortal Login: ${window.location.origin}/login\nUsername: ${bData.username}\nDefault Password: ${bData.temporary_password || branchForm.password}\nFirst Login Note: Branch manager will add and verify their email via OTP.\nDirect Face Kiosk: ${portalLink}`;
    navigator.clipboard.writeText(credText);
    setCopiedShareText(true);
    setTimeout(() => setCopiedShareText(false), 3000);
  };

  const handleBranchFilterChange = async (bId) => {
    setSelectedBranchFilter(bId);
    try {
      setLoading(true);
      const [todayRes, studentsRes] = await Promise.all([
        api.getTodayAttendance(bId),
        api.getStudents(bId)
      ]);
      if (todayRes) setTodayData(todayRes);
      if (studentsRes) setStudents(studentsRes.students || []);
      if (isClassroomMode) {
        await loadClassroomData(bId === 'all' ? '' : bId);
      }
    } catch (err) {
      console.error("Error filtering by branch:", err);
    } finally {
      setLoading(false);
    }
  };

  // Classroom Subject-Wise State
  const [classroomSubjects, setClassroomSubjects] = useState([]);
  const [activeLecture, setActiveLecture] = useState(null);
  const [todayLectures, setTodayLectures] = useState([]);
  const [classroomTodayRecords, setClassroomTodayRecords] = useState([]);
  const [classroomStats, setClassroomStats] = useState(null);
  const [classroomSummary, setClassroomSummary] = useState({ subjects: [], subject_cards: [], students: [], total_lectures: 0, defaulter_count: 0, avg_attendance_pct: 0, min_attendance_pct: 75, eligibility_mode: 'individual' });
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedSubjectCard, setSelectedSubjectCard] = useState('ALL');
  const [lectureSessionFilter, setLectureSessionFilter] = useState('');
  const [newSubjectForm, setNewSubjectForm] = useState({ name: '', code: '', faculty_name: '' });
  const [classroomLocations, setClassroomLocations] = useState([]);
  const [selectedLocationId, setSelectedLocationId] = useState('');
  const [newLocationForm, setNewLocationForm] = useState({ name: '', latitude: '', longitude: '', radius: 30 });
  const [detectingRoomLoc, setDetectingRoomLoc] = useState(false);
  const [lectureBufferMinutes, setLectureBufferMinutes] = useState(0);
  const [nowTick, setNowTick] = useState(Date.now());
  const [rosterSessionId, setRosterSessionId] = useState('');
  const [sessionRoster, setSessionRoster] = useState(null);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [manualReasonDraft, setManualReasonDraft] = useState('');
  const [adjustingStudentKey, setAdjustingStudentKey] = useState('');
  const [lectureBusy, setLectureBusy] = useState(false);
  const [classroomViewFilter, setClassroomViewFilter] = useState('all'); // 'all' | 'eligible' | 'below75'
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);

  // Data states
  const [todayData, setTodayData] = useState(null);
  const [students, setStudents] = useState([]);
  const [historyRecords, setHistoryRecords] = useState([]);
  const [loading, setLoading] = useState(true);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all'); // 'all', 'present', 'absent'
  const [avatarErrors, setAvatarErrors] = useState({});

  // Modals & Settings Sub-Navigation
  const [modalImage, setModalImage] = useState(null);
  const [settingsSubTab, setSettingsSubTab] = useState('shift'); // 'shift' | 'kiosk' | 'security'
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsAlert, setSettingsAlert] = useState({ text: '', type: '' });
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [attendanceSuccessModal, setAttendanceSuccessModal] = useState(null);

  // Auto-dismiss attendance success popup after 3.8s
  useEffect(() => {
    if (attendanceSuccessModal) {
      const timer = setTimeout(() => {
        setAttendanceSuccessModal(null);
      }, 3800);
      return () => clearTimeout(timer);
    }
  }, [attendanceSuccessModal]);

  // Settings form state
  const [companyInfo, setCompanyInfo] = useState({
    address: '',
    contact: '',
    email: '',
    check_in_time: '10:00',
    check_out_time: '18:30',
    required_hours: '7.0',
    leaves_per_month: '2',
    latitude: '',
    longitude: '',
    geofence_radius: 100,
    geofence_enabled: false,
    office_ip: '',
    ip_verification_enabled: false,
    current_detected_ip: '',
    min_attendance_pct: 75,
    eligibility_mode: 'individual',
    default_buffer_minutes: 0
  });
  const [detectingAdminLoc, setDetectingAdminLoc] = useState(false);
  const [adminLocMsg, setAdminLocMsg] = useState('');

  // Kiosk Portal Link & Access PIN State
  const [kioskInfo, setKioskInfo] = useState({
    slug: '',
    kiosk_pin: '',
    kiosk_url: '',
    company_name: ''
  });
  const [copiedLink, setCopiedLink] = useState(false);
  const [regeneratingPin, setRegeneratingPin] = useState(false);
  const [showPin, setShowPin] = useState(false);

  // Mark Attendance Webcam refs & states
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const livenessChallengeRef = useRef(null);
  const [livenessGlow, setLivenessGlow] = useState(null);
  const [streamActive, setStreamActive] = useState(false);
  const [webcamStatus, setWebcamStatus] = useState('Align face and click capture to mark attendance');
  const [recognizedName, setRecognizedName] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [webcamError, setWebcamError] = useState('');
  const [selectedKioskStudent, setSelectedKioskStudent] = useState('');

  // Add User 20-frame burst refs & states
  const enrollVideoRef = useRef(null);
  const enrollCanvasRef = useRef(null);
  const [enrollName, setEnrollName] = useState('');
  const [enrollStreamActive, setEnrollStreamActive] = useState(false);
  const [enrollCapturing, setEnrollCapturing] = useState(false);
  const [enrollProgress, setEnrollProgress] = useState(0);
  const [enrollMsg, setEnrollMsg] = useState({ text: '', isError: false });

  // Download state
  const [downloading, setDownloading] = useState(false);

  // Load Classroom Subject & Lecture Data
  const loadClassroomData = async (branchIdParam = '') => {
    const bFilter = branchIdParam && branchIdParam !== 'all' ? branchIdParam : (selectedBranchFilter !== 'all' ? selectedBranchFilter : '');
    try {
      const [subjRes, todayLecRes, sumRes, locRes] = await Promise.all([
        api.getClassroomSubjects(bFilter).catch(() => ({ subjects: [] })),
        api.getClassroomToday(bFilter ? { branch_id: bFilter } : {}).catch(() => null),
        api.getClassroomSummary(bFilter ? { branch_id: bFilter } : {}).catch(() => null),
        api.getClassroomLocations(bFilter).catch(() => ({ locations: [] })),
      ]);
      const sList = subjRes?.subjects || [];
      setClassroomSubjects(sList);
      setClassroomLocations(locRes?.locations || []);
      if (todayLecRes) {
        setActiveLecture(todayLecRes.active_session || null);
        setTodayLectures(todayLecRes.today_sessions || []);
        setClassroomTodayRecords(todayLecRes.records || []);
        setClassroomStats(todayLecRes.stats || null);
        if (todayLecRes.active_session?.subject_id) {
          setSelectedSubjectId(String(todayLecRes.active_session.subject_id));
        } else if (sList.length > 0) {
          setSelectedSubjectId((prev) => (prev && sList.some((s) => String(s.id) === prev) ? prev : String(sList[0].id)));
        } else {
          setSelectedSubjectId('');
        }
        if (todayLecRes.active_session) {
          setSelectedLocationId(
            todayLecRes.active_session.location_id != null
              ? String(todayLecRes.active_session.location_id)
              : ''
          );
        }
      } else if (sList.length > 0) {
        setSelectedSubjectId((prev) => (prev && sList.some((s) => String(s.id) === prev) ? prev : String(sList[0].id)));
      } else {
        setSelectedSubjectId('');
      }
      if (sumRes) {
        setClassroomSummary(sumRes);
      }
    } catch (e) {
      console.warn('Could not load classroom data:', e);
    }
  };

  // Load Dashboard Data
  const loadDashboardData = async () => {
    try {
      const [todayRes, studentsRes, settingsRes, kioskRes] = await Promise.all([
        api.getTodayAttendance().catch(() => null),
        api.getStudents().catch(() => ({ students: [] })),
        api.getCompanySettings().catch(() => ({ settings: {} })),
        api.getKioskSettings().catch(() => null)
      ]);

      if (todayRes) setTodayData(todayRes);
      if (studentsRes) setStudents(studentsRes.students || []);
      let resolvedClassroom = isClassroomMode;
      if (settingsRes?.settings) {
        const s = settingsRes.settings;
        if (s.attendance_mode) {
          setClassroomModeOverride(s.attendance_mode);
          resolvedClassroom = isCollege && s.attendance_mode.toLowerCase() === 'classroom';
        }
        setCompanyInfo({
          address: s['Address'] || '',
          contact: s['Contact'] || '',
          email: s['Email'] || '',
          check_in_time: (s['Check In Time'] || '10:00:00').substring(0, 5),
          check_out_time: (s['Check Out Time'] || '18:30:00').substring(0, 5),
          required_hours: String(s['Required Hours'] || '7.0'),
          leaves_per_month: String(s['Leaves Per Month'] || '2'),
          latitude: s['Latitude'] != null ? String(s['Latitude']) : '',
          longitude: s['Longitude'] != null ? String(s['Longitude']) : '',
          geofence_radius: s['Geofence Radius'] != null ? Number(s['Geofence Radius']) : 100,
          geofence_enabled: Boolean(s['Geofence Enabled']),
          office_ip: s['Office IP'] || '',
          ip_verification_enabled: Boolean(s['IP Verification Enabled']),
          current_detected_ip: s['current_detected_ip'] || '',
          min_attendance_pct: s.min_attendance_pct != null ? Number(s.min_attendance_pct) : (s['Min Attendance Pct'] != null ? Number(s['Min Attendance Pct']) : 75),
          eligibility_mode: s.eligibility_mode || s['Eligibility Mode'] || 'individual',
          default_buffer_minutes: s.default_buffer_minutes != null ? Number(s.default_buffer_minutes) : (s['Default Buffer Minutes'] != null ? Number(s['Default Buffer Minutes']) : 0)
        });
        const resolvedBuf = s.default_buffer_minutes != null ? Number(s.default_buffer_minutes) : (s['Default Buffer Minutes'] != null ? Number(s['Default Buffer Minutes']) : 0);
        setLectureBufferMinutes(Number.isFinite(resolvedBuf) ? resolvedBuf : 0);
      }
      if (kioskRes && kioskRes.success) {
        setKioskInfo({
          slug: kioskRes.slug || '',
          kiosk_pin: kioskRes.kiosk_pin || '',
          kiosk_url: kioskRes.kiosk_url || `/kiosk/${kioskRes.slug}`,
          company_name: kioskRes.company_name || ''
        });
      }
      if (resolvedClassroom) {
        await loadClassroomData();
      }
    } catch (err) {
      console.error("Error loading panel data:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
    if (isMasterAdmin) {
      loadBranches();
    }
  }, [isMasterAdmin]);

  // Handle Webcam for Mark Attendance Tab
  useEffect(() => {
    let stream = null;
    if (activeTab === 'mark-attendance') {
      navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } })
        .then((s) => {
          stream = s;
          if (videoRef.current) {
            videoRef.current.srcObject = s;
            videoRef.current.play();
            setStreamActive(true);
          }
        })
        .catch((err) => {
          setWebcamError("Error accessing camera. Please check camera permissions.");
          console.error("Webcam error:", err);
        });
    } else {
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((t) => t.stop());
        videoRef.current.srcObject = null;
        setStreamActive(false);
      }
    }

    return () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [activeTab]);

  // Handle Webcam for Add User Modal
  useEffect(() => {
    let stream = null;
    if (showAddUserModal) {
      navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } })
        .then((s) => {
          stream = s;
          if (enrollVideoRef.current) {
            enrollVideoRef.current.srcObject = s;
            enrollVideoRef.current.play();
            setEnrollStreamActive(true);
          }
        })
        .catch((err) => {
          console.error("Enroll camera error:", err);
        });
    } else {
      if (enrollVideoRef.current && enrollVideoRef.current.srcObject) {
        enrollVideoRef.current.srcObject.getTracks().forEach((t) => t.stop());
        enrollVideoRef.current.srcObject = null;
        setEnrollStreamActive(false);
      }
    }

    return () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [showAddUserModal]);

  // Mark Attendance Capture
  const handleCaptureAttendance = async () => {
    if (!videoRef.current || !canvasRef.current || isProcessing) return;

    setIsProcessing(true);
    setWebcamStatus("Verifying live face & matching biometrics...");
    setWebcamError('');
    setRecognizedName('');

    try {
      const [coords, livenessData] = await Promise.all([
        getCurrentCoordinates(),
        acquireChallengeAndBurst({
          api,
          challengeRef: livenessChallengeRef,
          videoEl: videoRef.current,
          canvasEl: canvasRef.current,
          onGlowChange: setLivenessGlow,
        }),
      ]);
      const result = await api.scanKiosk(livenessData.image, '', coords, '', livenessData);
      setWebcamStatus(result.message || 'Action completed');
      if (result.name && result.name !== 'Unknown') {
        setRecognizedName(`✓ Recognized: ${result.name}`);
        const isCheckout = result.status === 'checkout_success';
        const isCompleted = result.status === 'already_completed' || result.status === 'already_marked_lecture';
        const isBlocked = result.status === 'checkout_blocked';
        const isLectureOk = result.status === 'lecture_marked_success';
        const timeVal = formatTimeIST(result.marked_at || result.checkout_time || result.checkin_time || getLiveTimeIST());

        setAttendanceSuccessModal({
          open: true,
          name: result.name,
          type: isCheckout ? 'checkout' : isCompleted || isBlocked ? 'info' : 'checkin',
          time: timeVal,
          statusBadge: isLectureOk
            ? `Present • ${result.subject_name || 'Lecture'}`
            : isCompleted && result.subject_name
              ? `Already Marked • ${result.subject_name}`
              : isBlocked ? 'Scan Cooldown' : isCompleted ? 'Attendance Completed' : isCheckout ? 'Check-Out Recorded' : (result.day_status || 'Check-In Recorded'),
          message: result.message || 'Biometric attendance verified successfully!'
        });
      }
      await loadDashboardData();
    } catch (err) {
      setWebcamError(err.message || 'Error processing image.');
      setWebcamStatus('Recognition failed. Try again with clear lighting.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Direct / Manual Check-In
  const handleForceCheckin = async (name) => {
    if (!window.confirm(`Check in ${name} now?`)) return;
    try {
      const res = await api.forceCheckin(name);
      const currentTime = formatTimeIST(res?.checkin_time || getLiveTimeIST());
      setAttendanceSuccessModal({
        open: true,
        name: name,
        type: 'checkin',
        time: currentTime,
        statusBadge: 'Manual Check-In',
        message: res?.message || `Checked in ${name} successfully!`
      });
      await loadDashboardData();
    } catch (err) {
      alert(err.message || 'Failed to check in student.');
    }
  };

  // 20-frame Add User Capture
  const handleEnrollSubmit = async (e) => {
    e.preventDefault();
    if (!enrollName.trim()) return;

    const video = enrollVideoRef.current;
    const canvas = enrollCanvasRef.current;
    if (!video || !canvas) {
      setEnrollMsg({ text: 'Camera hardware is not ready. Please allow camera access.', isError: true });
      return;
    }

    setEnrollCapturing(true);
    setEnrollProgress(0);
    setEnrollMsg({ text: '', isError: false });

    const capturedFrames = [];
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');

    for (let i = 1; i <= 20; i++) {
      await new Promise((r) => setTimeout(r, 300));
      ctx.drawImage(video, 0, 0);
      capturedFrames.push(canvas.toDataURL('image/jpeg', 0.75));
      setEnrollProgress(i);
    }

    try {
      const res = await api.enrollStudent({
        name: enrollName.trim(),
        images: capturedFrames
      });
      setEnrollMsg({ text: `✓ ${res.message || 'User registered successfully!'}`, isError: false });
      setEnrollName('');
      await loadDashboardData();
      setTimeout(() => {
        setShowAddUserModal(false);
        setEnrollMsg({ text: '', isError: false });
      }, 1500);
    } catch (err) {
      setEnrollMsg({ text: err.message || 'Failed to enroll user.', isError: true });
    } finally {
      setEnrollCapturing(false);
    }
  };

  // Delete User
  const handleDeleteUser = async (name) => {
    if (!window.confirm(`Are you sure you want to delete ${name}? This will purge their biometric vectors and attendance records.`)) return;
    try {
      await api.deleteStudent(name);
      await loadDashboardData();
    } catch (err) {
      alert(err.message || 'Failed to delete user.');
    }
  };

  // Force Checkout
  const handleForceCheckout = async (name) => {
    if (!window.confirm(`Force check-out for ${name} now?`)) return;
    try {
      const res = await api.forceCheckout(name);
      const currentTime = formatTimeIST(res?.checkout_time || getLiveTimeIST());
      setAttendanceSuccessModal({
        open: true,
        name: name,
        type: 'checkout',
        time: currentTime,
        statusBadge: 'Manual Check-Out',
        message: res?.message || `Checked out ${name} successfully!`
      });
      await loadDashboardData();
    } catch (err) {
      alert(err.message || 'Failed to force checkout.');
    }
  };

  // Copy Kiosk Link
  const handleCopyKioskLink = () => {
    const slug = kioskInfo.slug || 'terminal';
    const fullUrl = `${window.location.origin}/kiosk/${slug}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(fullUrl);
    } else {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = fullUrl;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  // Regenerate Kiosk PIN
  const handleRegeneratePin = async () => {
    if (!window.confirm("Regenerating the Kiosk PIN will require all front-desk kiosk devices to authenticate with the new PIN. Proceed?")) {
      return;
    }
    setRegeneratingPin(true);
    try {
      const res = await api.updateKioskSettings({ regenerate: true });
      if (res && res.success) {
        setKioskInfo(prev => ({
          ...prev,
          kiosk_pin: res.kiosk_pin,
          slug: res.slug || prev.slug
        }));
        setShowPin(true);
      }
    } catch (err) {
      alert(err.message || "Failed to regenerate PIN");
    } finally {
      setRegeneratingPin(false);
    }
  };

  // 1-Click Detect Location for Admin Shift & Location Settings
  const handleDetectAdminLocation = () => {
    setAdminLocMsg('');
    if (!navigator.geolocation) {
      alert("Geolocation is not supported by your browser.");
      return;
    }
    setDetectingAdminLoc(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDetectingAdminLoc(false);
        const lat = pos.coords.latitude.toFixed(7);
        const lon = pos.coords.longitude.toFixed(7);
        const acc = Math.round(pos.coords.accuracy || 10);
        setCompanyInfo(prev => ({
          ...prev,
          latitude: lat,
          longitude: lon,
          geofence_enabled: true
        }));
        setAdminLocMsg(`Detected: ${lat}°, ${lon}° (±${acc}m)`);
      },
      (err) => {
        setDetectingAdminLoc(false);
        alert(err.code === 1 ? "Location permission denied. Please allow GPS access in your browser." : "Could not retrieve GPS coordinates. Please enter manually.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  // Save Settings Tab
  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSettingsSaving(true);
    setSettingsAlert({ text: '', type: '' });
    try {
      let derivedReqHours = companyInfo.required_hours;
      if (isCollege) {
        try {
          const [sh, sm] = String(companyInfo.check_in_time || '09:00').split(':').map(Number);
          const [eh, em] = String(companyInfo.check_out_time || '17:00').split(':').map(Number);
          if (![sh, sm, eh, em].some(Number.isNaN)) {
            let mins = (eh * 60 + em) - (sh * 60 + sm);
            if (mins <= 0) mins += 24 * 60;
            derivedReqHours = (mins / 60).toFixed(1);
          }
        } catch { }
      }

      await api.updateCompanySettings({
        address: companyInfo.address,
        contact: companyInfo.contact,
        email: companyInfo.email,
        check_in_time: companyInfo.check_in_time,
        check_out_time: companyInfo.check_out_time,
        required_hours: derivedReqHours,
        leaves_per_month: isCollege ? '0' : companyInfo.leaves_per_month,
        latitude: companyInfo.latitude,
        longitude: companyInfo.longitude,
        geofence_radius: companyInfo.geofence_radius,
        geofence_enabled: companyInfo.geofence_enabled,
        office_ip: companyInfo.office_ip,
        ip_verification_enabled: companyInfo.ip_verification_enabled,
        kiosk_pin: kioskInfo.kiosk_pin,
        min_attendance_pct: companyInfo.min_attendance_pct,
        eligibility_mode: companyInfo.eligibility_mode,
        default_buffer_minutes: Number(companyInfo.default_buffer_minutes || 0)
      });

      if (kioskInfo.slug || kioskInfo.kiosk_pin) {
        await api.updateKioskSettings({
          slug: kioskInfo.slug,
          kiosk_pin: kioskInfo.kiosk_pin
        }).catch(err => {
          console.warn("Kiosk settings update warning:", err);
        });
      }

      await loadDashboardData();
      setSettingsAlert({
        text: isCollege
          ? 'Class timings, department portal & campus security settings saved successfully.'
          : 'Shift timings, attendance rules & security settings saved successfully.',
        type: 'success'
      });
    } catch (err) {
      setSettingsAlert({ text: err.message || 'Failed to update settings.', type: 'error' });
    } finally {
      setSettingsSaving(false);
    }
  };

  // Classroom Subject & Lecture Handlers
  const _normalizeLocPayload = (rawId) => {
    if (rawId === '' || rawId === null || rawId === undefined) return null;
    if (rawId === '0' || rawId === 0) return 0;
    const n = Number(rawId);
    return Number.isFinite(n) ? n : null;
  };

  const handleStartLecture = async (subjOverride = '') => {
    const targetSubjId = subjOverride || selectedSubjectId;
    if (!targetSubjId) {
      alert('Please select or add a subject first.');
      return;
    }
    setLectureBusy(true);
    try {
      const res = await api.startLecture({
        subject_id: Number(targetSubjId),
        location_id: _normalizeLocPayload(selectedLocationId),
        buffer_minutes: Number(lectureBufferMinutes || 0),
        branch_id: selectedBranchFilter !== 'all' ? selectedBranchFilter : ''
      });
      await loadClassroomData();
      if (res?.session?.id) {
        setRosterSessionId(String(res.session.id));
      }
    } catch (err) {
      alert(err.message || 'Failed to start lecture session.');
    } finally {
      setLectureBusy(false);
    }
  };

  useEffect(() => {
    if (!activeLecture || !(Number(activeLecture.buffer_minutes) > 0)) return undefined;
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [activeLecture?.id, activeLecture?.buffer_minutes, activeLecture?.buffer_expires_at]);

  const activeBufferMin = Number(activeLecture?.buffer_minutes || 0);
  const activeBufferExpMs = activeLecture?.buffer_expires_at ? Date.parse(activeLecture.buffer_expires_at) : 0;
  const activeBufferRemSecs = (activeLecture && activeBufferMin > 0 && activeBufferExpMs && !Number.isNaN(activeBufferExpMs))
    ? Math.max(0, Math.floor((activeBufferExpMs - nowTick) / 1000))
    : null;
  const isActiveBufferClosed = Boolean(
    activeLecture && activeBufferMin > 0 && (activeLecture.buffer_expired || activeBufferRemSecs === 0)
  );
  const formatBufferMMSS = (secs) => {
    const s = Math.max(0, Number(secs || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };

  const handleExtendLectureBuffer = async (minutes = 2) => {
    setLectureBusy(true);
    try {
      await api.extendLectureBuffer({
        minutes,
        branch_id: selectedBranchFilter !== 'all' ? selectedBranchFilter : ''
      });
      setNowTick(Date.now());
      await loadClassroomData();
    } catch (err) {
      alert(err.message || 'Failed to extend lecture attendance window.');
    } finally {
      setLectureBusy(false);
    }
  };

  const loadSessionRoster = async (sessId) => {
    if (!sessId) {
      setSessionRoster(null);
      return;
    }
    setRosterLoading(true);
    try {
      const res = await api.getLectureSessionRoster(Number(sessId));
      setSessionRoster(res);
    } catch (err) {
      console.warn('Could not load session roster:', err);
      setSessionRoster(null);
    } finally {
      setRosterLoading(false);
    }
  };

  useEffect(() => {
    if (!isClassroomMode || activeTab !== 'attendance') return;
    const recentList = classroomSummary?.recent_sessions || [];
    const fallbackId = activeLecture?.id || todayLectures?.[0]?.id || recentList?.[0]?.id;
    const stillValid = rosterSessionId && (
      String(activeLecture?.id) === String(rosterSessionId) ||
      todayLectures.some((s) => String(s.id) === String(rosterSessionId)) ||
      recentList.some((s) => String(s.id) === String(rosterSessionId))
    );
    if (!stillValid && fallbackId) {
      setRosterSessionId(String(fallbackId));
      return;
    }
    if (rosterSessionId) {
      loadSessionRoster(rosterSessionId);
    } else {
      setSessionRoster(null);
    }
  }, [isClassroomMode, activeTab, rosterSessionId, activeLecture?.id, todayLectures.length, classroomSummary?.recent_sessions?.length]);

  const handleManualAdjust = async (studentName, status) => {
    if (!rosterSessionId) return;
    setAdjustingStudentKey(`${studentName}__${status}`);
    try {
      await api.manualAdjustLectureAttendance({
        session_id: Number(rosterSessionId),
        user_name: studentName,
        status,
        reason: manualReasonDraft.trim()
      });
      await Promise.all([loadSessionRoster(rosterSessionId), loadClassroomData()]);
    } catch (err) {
      alert(err.message || 'Failed to update student attendance.');
    } finally {
      setAdjustingStudentKey('');
    }
  };

  const handleDeleteLectureSession = async (sessId) => {
    if (!sessId) return;
    if (!window.confirm('Delete this lecture session and all its attendance records? Attendance percentages will recalculate automatically.')) {
      return;
    }
    setLectureBusy(true);
    try {
      await api.deleteLectureSession(Number(sessId));
      if (String(rosterSessionId) === String(sessId)) {
        setRosterSessionId('');
        setSessionRoster(null);
      }
      await loadClassroomData();
    } catch (err) {
      alert(err.message || 'Failed to delete lecture session.');
    } finally {
      setLectureBusy(false);
    }
  };

  const handleRoomSelectionChange = async (nextLocId) => {
    setSelectedLocationId(nextLocId);
    if (activeLecture) {
      setLectureBusy(true);
      try {
        await api.switchActiveLectureLocation({
          location_id: _normalizeLocPayload(nextLocId),
          branch_id: selectedBranchFilter !== 'all' ? selectedBranchFilter : ''
        });
        await loadClassroomData();
      } catch (err) {
        alert(err.message || 'Failed to switch room location.');
      } finally {
        setLectureBusy(false);
      }
    }
  };

  const handleDetectRoomLocation = async () => {
    setDetectingRoomLoc(true);
    try {
      const coords = await getCurrentCoordinates(8000);
      if (coords?.latitude != null && coords?.longitude != null) {
        setNewLocationForm((prev) => ({
          ...prev,
          latitude: String(Number(coords.latitude).toFixed(6)),
          longitude: String(Number(coords.longitude).toFixed(6))
        }));
      } else {
        setSettingsAlert({ text: 'Could not read browser GPS coordinates. Ensure location permission is allowed.', type: 'error' });
      }
    } finally {
      setDetectingRoomLoc(false);
    }
  };

  const handleAddClassroomLocation = async () => {
    const rName = (newLocationForm.name || '').trim();
    if (!rName) return;
    setLectureBusy(true);
    try {
      const res = await api.saveClassroomLocation({
        name: rName,
        latitude: newLocationForm.latitude,
        longitude: newLocationForm.longitude,
        radius: Number(newLocationForm.radius || 30),
        branch_id: selectedBranchFilter !== 'all' ? selectedBranchFilter : ''
      });
      setNewLocationForm({ name: '', latitude: '', longitude: '', radius: 30 });
      setSettingsAlert({ text: res?.message || `Saved room "${rName}".`, type: 'success' });
      await loadClassroomData();
    } catch (err) {
      setSettingsAlert({ text: err.message || 'Failed to save room location.', type: 'error' });
    } finally {
      setLectureBusy(false);
    }
  };

  const handleDeleteClassroomLocation = async (locId, locName) => {
    if (!window.confirm(`Remove saved room "${locName}"?`)) return;
    try {
      await api.deleteClassroomLocation(locId);
      if (String(selectedLocationId) === String(locId)) {
        setSelectedLocationId('');
      }
      await loadClassroomData();
    } catch (err) {
      setSettingsAlert({ text: err.message || 'Failed to delete room location.', type: 'error' });
    }
  };

  const handleEndLecture = async () => {
    setLectureBusy(true);
    try {
      await api.endLecture({
        branch_id: selectedBranchFilter !== 'all' ? selectedBranchFilter : ''
      });
      await loadClassroomData();
    } catch (err) {
      alert(err.message || 'Failed to end lecture session.');
    } finally {
      setLectureBusy(false);
    }
  };

  const handleAddClassroomSubject = async () => {
    const nm = newSubjectForm.name.trim();
    if (!nm) return;
    setLectureBusy(true);
    try {
      await api.saveClassroomSubjects({
        name: nm,
        code: newSubjectForm.code.trim(),
        faculty_name: newSubjectForm.faculty_name.trim(),
        branch_id: selectedBranchFilter !== 'all' ? selectedBranchFilter : ''
      });
      setNewSubjectForm({ name: '', code: '', faculty_name: '' });
      setSettingsAlert({ text: `Subject "${nm}" saved successfully.`, type: 'success' });
      await loadClassroomData();
    } catch (err) {
      setSettingsAlert({ text: err.message || 'Failed to add subject.', type: 'error' });
    } finally {
      setLectureBusy(false);
    }
  };

  const handleDeleteClassroomSubject = async (subjectId, subjectName) => {
    if (!window.confirm(`Delete subject "${subjectName}"? Its past lecture logs will also be removed.`)) return;
    try {
      await api.deleteClassroomSubject(subjectId);
      await loadClassroomData();
    } catch (err) {
      alert(err.message || 'Failed to delete subject.');
    }
  };

  // Download Excel
  const handleDownloadExcel = async () => {
    setDownloading(true);
    try {
      if (isClassroomMode) {
        await api.downloadClassroomExcel(selectedBranchFilter !== 'all' ? selectedBranchFilter : '');
      } else {
        const now = new Date();
        await api.downloadExcel(now.getMonth() + 1, now.getFullYear());
      }
    } catch (err) {
      alert(err.message || 'Failed to download attendance Excel.');
    } finally {
      setDownloading(false);
    }
  };

  const totalStudents = todayData?.summary?.total_enrolled || students.length || 0;
  const presentStudents = todayData?.summary?.present_today || 0;
  const absentStudents = todayData?.summary?.absent_today || (totalStudents - presentStudents);
  const roster = todayData?.roster || [];
  const fullDayCount = roster.filter(r => r.day_status === 'Full Day').length;

  // Filter roster by search & filter
  const filteredRoster = roster.filter(r => {
    const matchesSearch = r.name.toLowerCase().includes(searchQuery.toLowerCase());
    if (activeFilter === 'present') return matchesSearch && r.status === 'Present';
    if (activeFilter === 'absent') return matchesSearch && r.status !== 'Present';
    return matchesSearch;
  });

  // ==========================================================================
  // PAYROLL & COMPENSATION STATE & HANDLERS
  // ==========================================================================
  const currentJsDate = new Date();
  const [payrollMonth, setPayrollMonth] = useState(currentJsDate.getMonth() + 1);
  const [payrollYear, setPayrollYear] = useState(currentJsDate.getFullYear());
  const [payrollWorkingDays, setPayrollWorkingDays] = useState(26);
  const [payrollItems, setPayrollItems] = useState([]);
  const [payrollSummary, setPayrollSummary] = useState(null);
  const [payrollMembers, setPayrollMembers] = useState([]);
  const [availablePayrollUsers, setAvailablePayrollUsers] = useState([]);
  const [payrollSubTab, setPayrollSubTab] = useState('payout'); // 'payout' or 'staff'
  const [payrollLoading, setPayrollLoading] = useState(false);
  const [payrollFinalizing, setPayrollFinalizing] = useState(false);
  const [payrollAlert, setPayrollAlert] = useState({ text: '', type: '' });
  const [payrollSearch, setPayrollSearch] = useState('');

  // Payslip Modal
  const [selectedPayslip, setSelectedPayslip] = useState(null);
  const [showPayslipModal, setShowPayslipModal] = useState(false);

  // Edit Staff Salary Modal
  const [salaryEditModal, setSalaryEditModal] = useState({ open: false, userName: '', designation: 'Staff Member', baseSalary: 25000, saving: false });

  // Add Staff to Payroll Modal
  const [addStaffModal, setAddStaffModal] = useState({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false });

  const formatCurrency = (amount) => {
    const val = Number(amount) || 0;
    return '₹' + val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const getMonthName = (m) => {
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    return months[(parseInt(m, 10) - 1)] || `Month ${m}`;
  };

  const loadPayrollData = async (m = payrollMonth, y = payrollYear, wd = payrollWorkingDays) => {
    setPayrollLoading(true);
    setPayrollAlert({ text: '', type: '' });
    try {
      const res = await api.calculatePayroll(m, y, wd);
      if (res) {
        setPayrollItems(res.items || []);
        setPayrollSummary(res.summary || null);
      }
    } catch (err) {
      console.error("Error calculating payroll:", err);
      setPayrollAlert({ text: err.message || 'Failed to calculate payroll from attendance records', type: 'error' });
    } finally {
      setPayrollLoading(false);
    }
  };

  const loadPayrollMembers = async () => {
    try {
      const res = await api.getPayrollMembers();
      if (res && res.members) {
        setPayrollMembers(res.members);
      }
    } catch (err) {
      console.error("Error loading payroll members:", err);
    }
  };

  const loadAvailablePayrollUsers = async () => {
    try {
      const res = await api.getPayrollAvailableUsers();
      if (res && res.available_users) {
        setAvailablePayrollUsers(res.available_users);
      }
    } catch (err) {
      console.error("Error loading available payroll users:", err);
    }
  };

  useEffect(() => {
    if (activeTab === 'payroll') {
      if (payrollSubTab === 'payout') {
        loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays);
        loadPayrollMembers();
      } else if (payrollSubTab === 'staff') {
        loadPayrollMembers();
        loadAvailablePayrollUsers();
      }
    }
  }, [activeTab, payrollSubTab]);

  const handleFinalizePayroll = async () => {
    if (!payrollItems || payrollItems.length === 0) return;
    const confirmMsg = `Approve and finalize payroll for ${getMonthName(payrollMonth)} ${payrollYear}?\n\nTotal Net Disbursement: ${formatCurrency(payrollSummary?.total_payout)}\nTotal Employees: ${payrollSummary?.total_employees || payrollItems.length}\n\nThis will lock the monthly payroll and record individual payslips in the database.`;
    if (!window.confirm(confirmMsg)) return;

    setPayrollFinalizing(true);
    try {
      const res = await api.finalizePayroll({
        month: payrollMonth,
        year: payrollYear,
        working_days: payrollWorkingDays,
        items: payrollItems
      });
      setPayrollAlert({ text: res.message || 'Payroll finalized and locked successfully.', type: 'success' });
      await loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays);
    } catch (err) {
      console.error("Error finalizing payroll:", err);
      setPayrollAlert({ text: err.message || 'Failed to finalize payroll', type: 'error' });
    } finally {
      setPayrollFinalizing(false);
    }
  };

  const handleSaveSalary = async (e) => {
    e.preventDefault();
    if (!salaryEditModal.userName) return;
    setSalaryEditModal(prev => ({ ...prev, saving: true }));
    try {
      await api.updateMemberSalary(salaryEditModal.userName, salaryEditModal.baseSalary, salaryEditModal.designation);
      setPayrollAlert({ text: `Salary for ${salaryEditModal.userName} updated to ${formatCurrency(salaryEditModal.baseSalary)} (${salaryEditModal.designation})`, type: 'success' });
      setSalaryEditModal({ open: false, userName: '', designation: 'Staff Member', baseSalary: 25000, saving: false });
      await loadPayrollMembers();
      loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays);
    } catch (err) {
      console.error("Error updating salary:", err);
      alert(err.message || 'Failed to update salary');
      setSalaryEditModal(prev => ({ ...prev, saving: false }));
    }
  };

  const handleAddStaff = async (e) => {
    e.preventDefault();
    if (!addStaffModal.userName) {
      alert('Please select a member to place on payroll.');
      return;
    }
    setAddStaffModal(prev => ({ ...prev, saving: true }));
    try {
      await api.updateMemberSalary(addStaffModal.userName, addStaffModal.baseSalary, addStaffModal.designation);
      setPayrollAlert({ text: `${addStaffModal.userName} has been added to payroll with salary ${formatCurrency(addStaffModal.baseSalary)} (${addStaffModal.designation})`, type: 'success' });
      setAddStaffModal({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false });
      await loadPayrollMembers();
      await loadAvailablePayrollUsers();
      loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays);
    } catch (err) {
      console.error("Error adding staff to payroll:", err);
      alert(err.message || 'Failed to add staff to payroll');
      setAddStaffModal(prev => ({ ...prev, saving: false }));
    }
  };

  const handleDeleteStaff = async (userName) => {
    if (!window.confirm(`Are you sure you want to remove "${userName}" from payroll?\n\nThey will remain registered in Attendify, but will no longer appear on monthly payroll payouts.`)) return;
    try {
      await api.deletePayrollMember(userName);
      setPayrollAlert({ text: `${userName} has been removed from payroll.`, type: 'success' });
      await loadPayrollMembers();
      await loadAvailablePayrollUsers();
      loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays);
    } catch (err) {
      console.error("Error removing staff from payroll:", err);
      alert(err.message || 'Failed to remove staff from payroll');
    }
  };

  const handleExportPayrollCsv = () => {
    if (!payrollItems || payrollItems.length === 0) {
      alert('No payroll records available to export for this period.');
      return;
    }
    const headers = ['Employee Name', 'Designation', 'Monthly Salary', 'Working Days', 'Days Present', 'Half Days', 'Days Absent', 'Absent Deduction', 'Final Net Pay', 'Status'];
    const rows = payrollItems.map(it => [
      `"${it.user_name}"`,
      `"${it.designation || 'Staff Member'}"`,
      it.base_salary,
      it.working_days,
      it.present_days,
      it.half_days,
      it.absent_days,
      it.lop_deduction,
      it.net_pay,
      it.status
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Payroll_${getMonthName(payrollMonth)}_${payrollYear}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenPayslip = (item) => {
    setSelectedPayslip({
      ...item,
      month: payrollMonth,
      year: payrollYear,
      company_name: user?.company_name || 'Attendify Technologies Inc.',
      date_generated: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    });
    setShowPayslipModal(true);
  };

  const filteredPayrollItems = payrollItems.filter(it =>
    it.user_name.toLowerCase().includes(payrollSearch.toLowerCase()) ||
    (it.designation && it.designation.toLowerCase().includes(payrollSearch.toLowerCase()))
  );
  const filteredPayrollMembers = payrollMembers.filter(m =>
    m.name.toLowerCase().includes(payrollSearch.toLowerCase()) ||
    (m.designation && m.designation.toLowerCase().includes(payrollSearch.toLowerCase()))
  );

  // Aggregate metrics for Multi-Branch / College Departments Hub
  const branchHeadcountTotal = branches.reduce((acc, b) => acc + (b.total_headcount || 0), 0);
  const branchPunchesTotal = branches.reduce((acc, b) => acc + (b.today_punches || 0), 0);
  const activeUnitCount = isCollege ? branches.length : branches.length + 1;
  const networkHeadcount = isCollege ? branchHeadcountTotal : (hqData?.total_headcount || 0) + branchHeadcountTotal;
  const networkPunches = isCollege ? branchPunchesTotal : (hqData?.today_punches || 0) + branchPunchesTotal;
  const networkAttendanceRate = networkHeadcount
    ? Math.min(100, Math.round((networkPunches / networkHeadcount) * 100))
    : 0;

  const renderLectureControlBar = () => {
    if (!isClassroomMode) return null;
    const isSelectedCurrentlyLive = Boolean(activeLecture && String(activeLecture.subject_id) === String(selectedSubjectId));
    return (
      <div className="payroll-filter-bar" style={{ marginBottom: '18px' }}>
        <div className="payroll-controls-left" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div className="payroll-control-group">
            <label className="payroll-control-label">Subject Lecture:</label>
            <select
              className="payroll-input"
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              disabled={lectureBusy || classroomSubjects.length === 0}
              style={{ minWidth: '190px' }}
            >
              {classroomSubjects.length === 0 ? (
                <option value="">No subjects added yet</option>
              ) : (
                classroomSubjects.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name}{s.code ? ` (${s.code})` : ''}
                  </option>
                ))
              )}
            </select>
          </div>

          {classroomLocations.length > 0 && (
            <div className="payroll-control-group">
              <label className="payroll-control-label">Room / Lab:</label>
              <select
                className="payroll-input"
                value={selectedLocationId}
                onChange={(e) => handleRoomSelectionChange(e.target.value)}
                disabled={lectureBusy}
                style={{ minWidth: '165px' }}
                title="Choose GPS room/lab for this lecture"
              >
                <option value="">Primary Campus</option>
                <option value="0">Any Saved Room / Lab</option>
                {classroomLocations.map((loc) => (
                  <option key={loc.id} value={String(loc.id)}>
                    {loc.name} ({loc.radius}m)
                  </option>
                ))}
              </select>
            </div>
          )}

          {classroomSubjects.length > 0 && !isSelectedCurrentlyLive && (
            <div className="payroll-control-group">
              <label className="payroll-control-label">Window:</label>
              <select
                className="payroll-input"
                value={String(lectureBufferMinutes)}
                onChange={(e) => setLectureBufferMinutes(Number(e.target.value))}
                disabled={lectureBusy}
                style={{ minWidth: '112px' }}
                title="Student mobile face-scan window after starting lecture"
              >
                <option value="0">Unlimited</option>
                <option value="2">2 min</option>
                <option value="3">3 min</option>
                <option value="5">5 min</option>
                <option value="10">10 min</option>
              </select>
            </div>
          )}

          {classroomSubjects.length === 0 ? (
            <button
              type="button"
              className="btn-solid-primary"
              onClick={() => { setActiveTab('settings'); setSettingsSubTab('shift'); setSidebarCollapsed(true); }}
            >
              + Add Subjects First
            </button>
          ) : !isSelectedCurrentlyLive && (
            <button
              type="button"
              className="btn-solid-primary"
              disabled={lectureBusy || !selectedSubjectId}
              onClick={() => handleStartLecture()}
            >
              {lectureBusy ? 'Starting...' : 'Start Lecture'}
            </button>
          )}

          {activeLecture && (
            <>
              <span
                className="payroll-status-badge approved"
                style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              >
                Live: {activeLecture.subject_name}{activeLecture.location_name ? ` • ${activeLecture.location_name}` : ''} • {activeLecture.started_at_formatted} ({classroomStats?.active_session_present ?? 0} Present)
              </span>
              {activeBufferMin > 0 && (
                <span
                  className={`status-chip ${isActiveBufferClosed ? 'absent' : 'present'}`}
                  style={{ fontSize: '0.78rem', padding: '5px 10px' }}
                >
                  {isActiveBufferClosed
                    ? `Window Closed (${activeBufferMin}m)`
                    : `Scan closes in ${formatBufferMMSS(activeBufferRemSecs)}`}
                </span>
              )}
              <button
                type="button"
                className="btn-outline"
                disabled={lectureBusy}
                onClick={() => handleExtendLectureBuffer(2)}
                title="Add +2 minutes to the student scan window from now"
                style={{ padding: '6px 11px', fontSize: '0.8rem', borderColor: '#5B50E5', color: '#5B50E5' }}
              >
                +2 Min
              </button>
              <button
                type="button"
                className="btn-outline"
                disabled={lectureBusy}
                onClick={handleEndLecture}
              >
                End Lecture
              </button>
            </>
          )}
        </div>

        <div className="payroll-controls-right">
          <button
            type="button"
            className="btn-outline"
            onClick={handleDownloadExcel}
            disabled={downloading}
          >
            {downloading ? 'Exporting...' : 'Export Subject Excel'}
          </button>
        </div>
      </div>
    );
  };

  const renderBranchFilterPills = () => {
    if (!isMasterAdmin || branches.length === 0) return null;
    return (
      <div className="mb-location-filter-wrap">
        <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#64748B', marginRight: '4px' }}>
          {isCollege ? 'Department:' : 'Location Hub:'}
        </span>
        <button
          type="button"
          className={`mb-filter-pill ${selectedBranchFilter === 'all' ? 'active' : ''}`}
          onClick={() => handleBranchFilterChange('all')}
        >
          {isCollege ? `All Departments (${branches.length})` : `All Hubs (${branches.length + 1})`}
        </button>
        {!isCollege && (
          <button
            type="button"
            className={`mb-filter-pill ${selectedBranchFilter === String(user?.company_id || user?.id || 'hq') ? 'active' : ''}`}
            onClick={() => handleBranchFilterChange(user?.company_id || user?.id || 'hq')}
          >
            Headquarters
          </button>
        )}
        {branches.map((b) => (
          <button
            key={b.id}
            type="button"
            className={`mb-filter-pill ${selectedBranchFilter === String(b.id) ? 'active' : ''}`}
            onClick={() => handleBranchFilterChange(b.id)}
          >
            {b.branch_name || b.company_name}
          </button>
        ))}
      </div>
    );
  };

  return (
    <div className="modern-app-layout">
      {/* Mobile Drawer Backdrop */}
      <div
        className={`sidebar-backdrop ${mobileMenuOpen ? 'active' : ''}`}
        onClick={() => setMobileMenuOpen(false)}
        aria-hidden="true"
      />

      {/* ==========================================================================
          LEFT SIDEBAR (RIVERO STYLE)
          ========================================================================== */}
      <aside className={`modern-sidebar ${mobileMenuOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <SidebarBrandHeader
          sidebarCollapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
          onCloseMobile={() => setMobileMenuOpen(false)}
          href="#/app"
        />

        <nav className="sidebar-nav">
          {isMasterAdmin ? (
            <button
              className={`nav-item ${activeTab === 'branches' ? 'active' : ''}`}
              onClick={() => { setActiveTab('branches'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
              title={isCollege ? 'Departments' : 'Multi-Branch Hub'}
            >
              <MultiBranchHubIcon size={20} />
              <span className="nav-label">{isCollege ? 'Departments' : 'Multi-Branch Hub'}</span>
            </button>
          ) : (
            <button
              className={`nav-item ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => { setActiveTab('overview'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
              title="Dashboard"
            >
              <DashboardHouseIcon size={20} />
              <span className="nav-label">Dashboard</span>
            </button>
          )}

          <button
            className={`nav-item ${activeTab === 'attendance' ? 'active' : ''}`}
            onClick={() => { setActiveTab('attendance'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title={isCollege && isMasterAdmin ? 'Campus Attendance' : 'Attendance'}
          >
            <AttendanceBadgeIcon size={20} />
            <span className="nav-label">{isCollege && isMasterAdmin ? 'Campus Attendance' : 'Attendance'}</span>
          </button>

          {!isMasterAdmin && (
            <button
              className={`nav-item ${activeTab === 'mark-attendance' ? 'active' : ''}`}
              onClick={() => { setActiveTab('mark-attendance'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
              title="Mark Attendance"
            >
              <ScanViewfinderIcon size={20} />
              <span className="nav-label">Mark Attendance</span>
            </button>
          )}

          <button
            className={`nav-item ${activeTab === 'records' ? 'active' : ''}`}
            onClick={() => { setActiveTab('records'); setSidebarCollapsed(false); setMobileMenuOpen(false); }}
            title={isCollege ? 'Students & Faculty' : 'Students / Records'}
          >
            <StudentAvatarIcon size={20} />
            <span className="nav-label">{isCollege ? 'Students & Faculty' : 'Students / Records'}</span>
          </button>

          {!isCollege && (
            <button
              className={`nav-item ${activeTab === 'payroll' ? 'active' : ''}`}
              onClick={() => { setActiveTab('payroll'); setSidebarCollapsed(true); setMobileMenuOpen(false); }}
              title="Payroll"
            >
              <PayrollWalletIcon size={20} />
              <span className="nav-label">Payroll</span>
            </button>
          )}

          {!isMasterAdmin && (
            <button
              className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => { setActiveTab('settings'); setSidebarCollapsed(true); setMobileMenuOpen(false); }}
              title={isCollege ? 'Class Settings' : 'Shift Settings'}
            >
              <ShiftSettingsIcon size={20} />
              <span className="nav-label">{isCollege ? 'Class Settings' : 'Shift Settings'}</span>
            </button>
          )}
        </nav>

        <div className="sidebar-footer">
          <SidebarProfileMenu
            name={user?.branch_name ? user.branch_name : (user?.company_name || user?.username || 'Attendify')}
            email={user?.email || user?.details?.Email || user?.username || ''}
            onChangePassword={() => { setShowChangePasswordModal(true); setMobileMenuOpen(false); }}
            onLogout={() => { logout(); setMobileMenuOpen(false); }}
          />
        </div>
      </aside>

      {/* ==========================================================================
          MAIN CONTENT AREA
          ========================================================================== */}
      <main className={`modern-main ${sidebarCollapsed ? 'collapsed' : ''}`}>
        {/* TOP BAR */}
        <header className="modern-topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open Navigation Menu"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="12" x2="21" y2="12"></line>
                <line x1="3" y1="6" x2="21" y2="6"></line>
                <line x1="3" y1="18" x2="21" y2="18"></line>
              </svg>
            </button>
            <h1 className="topbar-title">
              {activeTab === 'branches' && (isCollege ? 'College Departments & Campus Hub' : 'Multi-Branch & Campus Network')}
              {activeTab === 'overview' && 'Dashboard'}
              {activeTab === 'attendance' && (isCollege && isMasterAdmin ? 'Campus Attendance Roster' : 'Live Attendance Roster')}
              {activeTab === 'mark-attendance' && 'Face Recognition Kiosk'}
              {activeTab === 'records' && (isCollege ? 'Students & Faculty Directory' : 'Student Records & Management')}
              {activeTab === 'payroll' && !isCollege && 'Payroll & Compensation'}
              {activeTab === 'settings' && (isCollege ? 'Class & Campus Settings' : 'Shift & Policy Settings')}
            </h1>
          </div>

          <div className="topbar-actions">
            <a href="mailto:support@tarstechnologies.com" className="help-link">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              <span>Need help?</span>
            </a>

            <button className="icon-btn" title="Notifications">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              <span className="unread-dot"></span>
            </button>

            <div
              className="tenant-avatar"
              style={{ width: '38px', height: '38px', fontSize: '0.95rem', cursor: isCollege && isMasterAdmin ? 'default' : 'pointer' }}
              onClick={() => {
                if (!(isCollege && isMasterAdmin)) {
                  setActiveTab('settings');
                  setSidebarCollapsed(true);
                }
              }}
              title={isCollege && isMasterAdmin ? (user?.company_name || 'College Admin') : (isCollege ? 'Class & Campus Settings' : 'Shift & Policy Settings')}
            >
              {(user?.company_name || 'T')[0].toUpperCase()}
            </div>
          </div>
        </header>

        {/* CONTENT BODY */}
        <div className={`modern-content-body ${(activeTab === 'payroll' || activeTab === 'settings') ? 'payroll-page-body' : ''}`}>

          {/* ==========================================================================
              TAB 0: MULTI-BRANCH & CAMPUS NETWORK (MASTER ADMIN HUB)
              ========================================================================== */}
          {activeTab === 'branches' && (
            <div className="mb-hub-container">
              {/* HUB HEADER & ACTION */}
              <div className="mb-hub-header">
                <div className="mb-hub-header-left">
                  <h2>{isCollege ? 'College Departments & Campus Hub' : 'Multi-Branch & Campus Network'}</h2>
                  <p>
                    {isClassroomMode
                      ? 'Classroom Setup Mode • Subject-wise lecture tracking across all college departments (1-scan Present, 75% criteria).'
                      : isCollege
                        ? 'Internship & Campus Hub • Centralized monitoring across all college departments & internship partners.'
                        : 'Centralized monitoring for regional offices, satellite branches, and college internship partner centers.'}
                  </p>
                </div>
                <div>
                  <button
                    type="button"
                    className="mb-btn-primary"
                    onClick={() => {
                      setShowAddBranchForm(!showAddBranchForm);
                      setBranchShareData(null);
                      setBranchFormError('');
                      if (!showAddBranchForm) {
                        resetBranchFormState();
                      }
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="12" y1="5" x2="12" y2="19" />
                      <line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    <span>
                      {showAddBranchForm
                        ? 'Close Form'
                        : isCollege
                          ? 'Add Department'
                          : 'Add New Branch / Location'}
                    </span>
                  </button>
                </div>
              </div>

              {/* KPI STATS CARDS (Clean Payroll Style) */}
              <div className="payroll-kpi-grid">
                <div className="payroll-kpi-card">
                  <div className="payroll-kpi-info">
                    <span className="payroll-kpi-label">{isCollege ? 'Active Departments' : 'Active Locations'}</span>
                    <span className="payroll-kpi-val">{activeUnitCount} Active</span>
                  </div>
                </div>

                <div className="payroll-kpi-card">
                  <div className="payroll-kpi-info">
                    <span className="payroll-kpi-label">{isCollege ? 'Total Enrolled' : 'Network Headcount'}</span>
                    <span className="payroll-kpi-val">
                      {networkHeadcount} {isCollege ? 'Students' : 'Enrolled'}
                    </span>
                  </div>
                </div>

                <div className="payroll-kpi-card">
                  <div className="payroll-kpi-info">
                    <span className="payroll-kpi-label">{isCollege ? "Today's Present" : "Today's Punches"}</span>
                    <span className="payroll-kpi-val">
                      {networkPunches}
                    </span>
                  </div>
                </div>

                <div className="payroll-kpi-card">
                  <div className="payroll-kpi-info">
                    <span className="payroll-kpi-label">{isCollege ? 'Campus Attendance' : 'Network Attendance'}</span>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <span className="payroll-kpi-val">
                        {networkAttendanceRate}%
                      </span>
                      <span className="payroll-status-badge calculated">Live Sync</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* IN-PAGE ADD BRANCH / SHARE CREDENTIALS SECTION */}
              {showAddBranchForm && (
                <div>
                  {branchShareData ? (
                    <div className="mb-share-card">
                      <div className="mb-share-badge">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        <span>{isCollege ? 'Department Ready to Deploy' : 'Branch Ready to Deploy'}</span>
                      </div>
                      <h3 style={{ margin: '0 0 6px 0', fontSize: '1.2rem', color: '#0F172A', fontWeight: 700 }}>
                        {branchShareData.branch_name} is Created!
                      </h3>
                      <p style={{ margin: 0, fontSize: '0.88rem', color: '#475569' }}>
                        {isCollege
                          ? 'Share these credentials with the HOD / Department Admin. They can immediately log in to manage department students and classroom attendance.'
                          : 'Share these credentials with the branch manager. They can immediately log in to manage their local attendance, or open their dedicated face kiosk.'}
                      </p>

                      <div className="mb-share-grid">
                        <div>
                          <div className="mb-share-item-label">{isCollege ? 'Department Name' : 'Branch Name'}</div>
                          <div className="mb-share-item-val">{branchShareData.branch_name}</div>
                        </div>
                        <div>
                          <div className="mb-share-item-label">{isCollege ? 'HOD Username' : 'Username'}</div>
                          <div className="mb-share-item-val">{branchShareData.username}</div>
                        </div>
                        <div>
                          <div className="mb-share-item-label">Access Password</div>
                          <div className="mb-share-item-val">{branchShareData.temporary_password || branchForm.password}</div>
                        </div>
                        <div>
                          <div className="mb-share-item-label">Email Setup</div>
                          <div className="mb-share-item-val" style={{ fontSize: '0.84rem', color: '#D97706' }}>
                            {isCollege ? 'Verified by HOD on 1st Login' : 'Verified by Manager on 1st Login'}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginTop: '16px' }}>
                        <button
                          type="button"
                          className="mb-btn-whatsapp"
                          onClick={() => handleCopyBranchCredentials(branchShareData)}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.3 20.62C8.75 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.03 14.69 2 12.04 2M12.05 3.67C14.25 3.67 16.31 4.53 17.87 6.09C19.42 7.65 20.28 9.72 20.28 11.92C20.28 16.46 16.58 20.15 12.04 20.15C10.56 20.15 9.11 19.76 7.85 19L7.55 18.83L4.43 19.65L5.26 16.61L5.06 16.29C4.24 14.99 3.8 13.47 3.8 11.91C3.81 7.37 7.5 3.67 12.05 3.67Z" />
                          </svg>
                          <span>{copiedShareText ? 'Copied to Clipboard!' : 'Copy WhatsApp / Email Access Details'}</span>
                        </button>

                        <a
                          href={branchShareData.slug ? `/kiosk/${branchShareData.slug}` : `/kiosk/${encodeURIComponent(branchShareData.company_name || '')}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mb-btn-outline"
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                            <polyline points="15 3 21 3 21 9" />
                            <line x1="10" y1="14" x2="21" y2="3" />
                          </svg>
                          <span>{isCollege ? 'Open Department Portal Link' : 'Open Member Portal Link'}</span>
                        </a>

                        <button
                          type="button"
                          className="mb-btn-outline"
                          style={{ marginLeft: 'auto' }}
                          onClick={() => {
                            setBranchShareData(null);
                            resetBranchFormState();
                          }}
                        >
                          {isCollege ? '+ Add Another Department' : '+ Add Another Branch'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mb-form-card">
                      <div className="mb-form-header">
                        <h3>{isCollege ? 'Register New Department' : 'Register New Branch / Campus Partner'}</h3>
                        <p>
                          {isCollege
                            ? 'Creates an isolated department space with immediate HOD / Admin login credentials.'
                            : 'Creates isolated attendance records and immediate manager credentials in seconds.'}
                        </p>
                      </div>

                      {branchFormError && (
                        <div style={{ background: '#FEE2E2', color: '#B91C1C', padding: '10px 14px', borderRadius: '8px', fontSize: '0.86rem', marginBottom: '16px' }}>
                          {branchFormError}
                        </div>
                      )}

                      <form onSubmit={handleCreateBranch}>
                        <div className="mb-form-grid">
                          <div className="mb-input-group">
                            <label>{isCollege ? 'Department Name *' : 'Branch or Campus Name *'}</label>
                            <input
                              type="text"
                              required
                              placeholder={isCollege ? 'e.g. Computer Science (CSE), IT Dept, Mechanical' : 'e.g. Pune Hub, Infosys Center, North Campus'}
                              value={branchForm.branch_name}
                              onChange={(e) => {
                                const val = e.target.value;
                                setBranchForm(prev => {
                                  const autoUser = val.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 15);
                                  return {
                                    ...prev,
                                    branch_name: val,
                                    username: prev.username || autoUser
                                  };
                                });
                              }}
                            />
                          </div>

                          <div className="mb-input-group">
                            <label>{isCollege ? 'HOD / Department Admin Username *' : 'Manager Login Username *'}</label>
                            <input
                              type="text"
                              required
                              placeholder={isCollege ? 'e.g. cse_hod_admin' : 'e.g. pune_hub_admin'}
                              value={branchForm.username}
                              onChange={(e) => setBranchForm({ ...branchForm, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })}
                            />
                          </div>

                          <div className="mb-input-group">
                            <label>Access Password *</label>
                            <div style={{ position: 'relative' }}>
                              <input
                                type={showBranchPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                required
                                minLength={6}
                                placeholder="Enter password (min. 6 characters)"
                                value={branchForm.password}
                                onChange={(e) => setBranchForm({ ...branchForm, password: e.target.value })}
                                style={{ paddingRight: '38px' }}
                              />
                              <button
                                type="button"
                                onClick={() => setShowBranchPassword((prev) => !prev)}
                                tabIndex="-1"
                                title={showBranchPassword ? 'Hide password' : 'Show password'}
                                aria-label={showBranchPassword ? 'Hide password' : 'Show password'}
                                style={{
                                  position: 'absolute',
                                  right: '10px',
                                  top: '50%',
                                  transform: 'translateY(-50%)',
                                  background: 'transparent',
                                  border: 'none',
                                  color: '#64748B',
                                  cursor: 'pointer',
                                  padding: '4px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center'
                                }}
                              >
                                {showBranchPassword ? (
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                                    <line x1="1" y1="1" x2="23" y2="23" />
                                  </svg>
                                ) : (
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                    <circle cx="12" cy="12" r="3" />
                                  </svg>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="mb-form-actions">
                          <button
                            type="button"
                            className="mb-btn-outline"
                            onClick={() => setShowAddBranchForm(false)}
                            disabled={creatingBranch}
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="mb-btn-primary"
                            disabled={creatingBranch}
                          >
                            {creatingBranch
                              ? (isCollege ? 'Creating Department...' : 'Creating Branch...')
                              : (isCollege ? 'Create Department & Generate Access →' : 'Create Branch & Generate Access →')}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              )}

              {/* REGISTERED BRANCHES / DEPARTMENTS GRID */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                  <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#0F172A', margin: 0 }}>
                    {isCollege ? `Active Departments (${branches.length})` : `Active Network Hubs (${branches.length + 1})`}
                  </h3>
                  <span style={{ fontSize: '0.82rem', color: '#64748B' }}>
                    Live roll-up sync enabled
                  </span>
                </div>

                <div className="mb-branches-grid">
                  {/* HQ CARD (Corporate / Office only; hidden for College) */}
                  {!isCollege && (
                    <div className="mb-branch-card is-hq">
                      <span className="mb-hq-pill">Headquarters</span>
                      <div className="mb-card-top">
                        <div className="mb-card-avatar" style={{ background: '#F5F3FF', color: '#6857DF' }}>
                          HQ
                        </div>
                        <div>
                          <h4 className="mb-branch-title">{hqData?.company_name || user?.company_name || 'Main HQ'}</h4>
                          <p className="mb-branch-subtitle">{user?.email || 'Master Organization Account'}</p>
                        </div>
                      </div>

                      <div className="mb-metrics-box">
                        <div>
                          <div className="mb-metric-num">{hqData?.total_headcount || 0}</div>
                          <div className="mb-metric-lbl">Headcount</div>
                        </div>
                        <div>
                          <div className="mb-metric-num">{hqData?.today_punches || 0}</div>
                          <div className="mb-metric-lbl">Punches</div>
                        </div>
                        <div>
                          <div className="mb-metric-num">{hqData?.attendance_rate || 0}%</div>
                          <div className="mb-metric-lbl">Attendance</div>
                        </div>
                      </div>

                      <div className="mb-card-footer">
                        <a
                          href={kioskInfo.slug ? `/kiosk/${kioskInfo.slug}` : (hqData?.slug ? `/kiosk/${hqData.slug}` : '#')}
                          target="_blank"
                          rel="noreferrer"
                          className="mb-kiosk-btn"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                          </svg>
                          <span>HQ Portal Link</span>
                        </a>
                        <span style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 500 }}>Master HQ</span>
                      </div>
                    </div>
                  )}

                  {/* EMPTY STATE FOR COLLEGE WHEN NO DEPARTMENTS EXIST */}
                  {isCollege && branches.length === 0 && !showAddBranchForm && (
                    <div
                      className="mb-branch-card"
                      style={{
                        gridColumn: '1 / -1',
                        alignItems: 'center',
                        textAlign: 'center',
                        padding: '36px 24px',
                        borderStyle: 'dashed',
                        borderColor: '#CBD5E1',
                        background: '#F8FAFC'
                      }}
                    >
                      <h4 style={{ margin: '0 0 6px 0', fontSize: '1.05rem', fontWeight: 700, color: '#0F172A' }}>
                        No Departments Added Yet
                      </h4>
                      <p style={{ margin: '0 0 16px 0', fontSize: '0.88rem', color: '#64748B', maxWidth: '460px' }}>
                        Create your first college department (e.g. CSE, IT, ECE, Mechanical) to generate HOD credentials and start onboarding classes & students.
                      </p>
                      <button
                        type="button"
                        className="mb-btn-primary"
                        onClick={() => {
                          setShowAddBranchForm(true);
                          setBranchShareData(null);
                          setBranchFormError('');
                          resetBranchFormState();
                        }}
                      >
                        + Add First Department
                      </button>
                    </div>
                  )}

                  {/* CHILD BRANCH / DEPARTMENT CARDS */}
                  {branches.map((b) => (
                    <div key={b.id} className="mb-branch-card">
                      <div className="mb-card-top">
                        <div className="mb-card-avatar">
                          {(b.branch_name || b.company_name || 'B').charAt(0).toUpperCase()}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <h4 className="mb-branch-title" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {b.branch_name || b.company_name}
                          </h4>
                          <p className="mb-branch-subtitle" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {b.username} • {b.email ? (b.email_verified ? b.email : `${b.email} (Unverified)`) : (isCollege ? 'Pending HOD Email' : 'Pending Manager Email')}
                          </p>
                        </div>
                      </div>

                      <div className="mb-metrics-box">
                        <div>
                          <div className="mb-metric-num">{b.total_headcount || 0}</div>
                          <div className="mb-metric-lbl">{isCollege ? 'Enrolled' : 'Headcount'}</div>
                        </div>
                        <div>
                          <div className="mb-metric-num">{b.today_punches || 0}</div>
                          <div className="mb-metric-lbl">{isCollege ? 'Present' : 'Punches'}</div>
                        </div>
                        <div>
                          <div className="mb-metric-num">{b.attendance_rate || 0}%</div>
                          <div className="mb-metric-lbl">Attendance</div>
                        </div>
                      </div>

                      <div className="mb-card-footer">
                        <a
                          href={b.slug ? `/kiosk/${b.slug}` : '#'}
                          target="_blank"
                          rel="noreferrer"
                          className="mb-kiosk-btn"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                          </svg>
                          <span>{isCollege ? 'Department Portal Link' : 'Branch Portal Link'}</span>
                        </a>

                        <button
                          type="button"
                          className="mb-delete-btn"
                          style={{ color: '#4F46E5', borderColor: '#E0E7FF', background: '#EEF2FF' }}
                          title={isClassroomMode ? 'Edit classroom details or password' : isCollege ? 'Edit department' : 'Edit branch'}
                          onClick={() => handleOpenEditBranch(b)}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                          </svg>
                        </button>

                        <button
                          type="button"
                          className="mb-delete-btn"
                          title={isCollege ? 'Remove department' : 'Remove branch'}
                          onClick={() => handleDeleteBranch(b.id, b.branch_name || b.company_name)}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ==========================================================================
              TAB 1: OVERVIEW (RIVERO DASHBOARD EXACT REPRODUCTION)
              ========================================================================== */}
          {activeTab === 'overview' && (
            isClassroomMode ? (() => {
              const subjNames = classroomSummary.subjects && classroomSummary.subjects.length > 0
                ? classroomSummary.subjects
                : classroomSubjects.map((s) => s.name);
              const chartSubjects = subjNames.slice(0, 7).map((sname) => {
                const stus = classroomSummary.students || [];
                let att = 0;
                let tot = 0;
                stus.forEach((st) => {
                  const b = st.subjects?.[sname];
                  if (b) {
                    att += b.attended || 0;
                    tot += b.total || 0;
                  }
                });
                return {
                  name: sname,
                  pct: tot > 0 ? Math.round((att / tot) * 100) : 0,
                  hasData: tot > 0
                };
              });

              const eligibleCount = (classroomSummary.students || []).filter((s) => !s.below_75).length;
              const defaulterCount = classroomSummary.defaulter_count || 0;
              const minPct = Number(classroomSummary.min_attendance_pct || companyInfo.min_attendance_pct || 75);
              const eligMode = classroomSummary.eligibility_mode || companyInfo.eligibility_mode || 'individual';
              const activePresentCount = classroomStats?.active_session_present ?? 0;
              const avgPct = classroomSummary.avg_attendance_pct ?? 0;

              // Semi-circle arc length = pi * 65 = 204.2
              const ARC_LEN = 204.2;
              const eligibleFrac = totalStudents > 0 ? Math.min(1, Math.max(0, eligibleCount / totalStudents)) : 0;
              const eligibleLen = eligibleFrac * ARC_LEN;

              const hasAnyTrend = (classroomSummary.total_lectures || 0) > 0 && chartSubjects.length > 0;
              const plotPoints = chartSubjects.length === 1
                ? [
                  { x: 60, y: 175, label: 'Start', pct: 0 },
                  { x: 600, y: 175 - (chartSubjects[0].pct / 100) * 155, label: chartSubjects[0].name, pct: chartSubjects[0].pct }
                ]
                : chartSubjects.map((cs, idx) => {
                  const stepX = chartSubjects.length > 1 ? 540 / (chartSubjects.length - 1) : 0;
                  return {
                    x: Math.round(60 + idx * stepX),
                    y: Math.round(175 - (cs.pct / 100) * 155),
                    label: cs.name.length > 10 ? `${cs.name.slice(0, 9)}…` : cs.name,
                    pct: cs.pct
                  };
                });

              const linePathD = plotPoints.length > 0
                ? plotPoints.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ')
                : '';
              const areaPathD = plotPoints.length > 0
                ? `${linePathD} L ${plotPoints[plotPoints.length - 1].x} 175 L ${plotPoints[0].x} 175 Z`
                : '';
              const lastPt = plotPoints[plotPoints.length - 1] || { x: 600, y: 175 };

              const miniSubjectBars = Array.from({ length: 7 }, (_, i) => {
                if (chartSubjects[i]) {
                  return Math.max(15, chartSubjects[i].pct);
                }
                return [35, 50, 62, 48, 65, 72, Math.max(15, Math.round(avgPct))][i];
              });

              return (
                <div>
                  {renderLectureControlBar()}

                  {/* 4 CLASSROOM KPI CARDS DIRECTLY ABOVE CHARTS */}
                  <div className="payroll-kpi-grid" style={{ marginBottom: '20px' }}>
                    <div className="payroll-kpi-card">
                      <div className="payroll-kpi-info">
                        <span className="payroll-kpi-label">Active Lecture</span>
                        <span className="payroll-kpi-val" style={{ fontSize: '1.15rem' }}>
                          {activeLecture ? activeLecture.subject_name : 'No Lecture Active'}
                        </span>
                        <span style={{ fontSize: '0.78rem', color: activeLecture ? '#16A34A' : '#64748B' }}>
                          {activeLecture
                            ? `Started ${activeLecture.started_at_formatted} • ${activePresentCount} scanned`
                            : 'Select a subject above to start a lecture'}
                        </span>
                      </div>
                    </div>

                    <div className="payroll-kpi-card">
                      <div className="payroll-kpi-info">
                        <span className="payroll-kpi-label">Today&apos;s Lectures</span>
                        <span className="payroll-kpi-val">{classroomStats?.todays_lectures ?? todayLectures.length}</span>
                        <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                          Total conducted: {classroomSummary.total_lectures || 0}
                        </span>
                      </div>
                    </div>

                    <div className="payroll-kpi-card">
                      <div className="payroll-kpi-info">
                        <span className="payroll-kpi-label">Enrolled Students</span>
                        <span className="payroll-kpi-val">{totalStudents}</span>
                        <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                          {classroomSubjects.length} subjects configured
                        </span>
                      </div>
                    </div>

                    <div className="payroll-kpi-card">
                      <div className="payroll-kpi-info">
                        <span className="payroll-kpi-label">Avg Subject Rate</span>
                        <span className="payroll-kpi-val">{avgPct}%</span>
                        <span style={{ fontSize: '0.78rem', color: defaulterCount > 0 ? '#DC2626' : '#16A34A' }}>
                          {defaulterCount > 0
                            ? `${defaulterCount} student(s) below ${minPct}%`
                            : `All meeting ${minPct}% (${eligMode === 'individual' ? 'all subjects' : 'overall'})`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* TOP ROW: Area Chart (Left) + Action Buttons & Donut Gauge (Right) */}
                  <div className="dashboard-grid-top">
                    <div className="modern-card">
                      <div className="card-header-flex">
                        <div>
                          <h3 className="card-title">Subject Attendance Trend</h3>
                          <p className="card-subtitle">Live lecture attendance ratio across configured subjects</p>
                        </div>
                        <span className="badge-pill">{activeLecture ? `Live: ${activeLecture.subject_name}` : 'Subject Analytics'}</span>
                      </div>

                      {totalStudents === 0 || !hasAnyTrend ? (
                        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
                          <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: '#EEF2FF', color: '#6857DF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: '12px' }}>
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 3v18h18" />
                              <path d="m19 9-5 5-4-4-3 3" />
                            </svg>
                          </div>
                          <h4 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', marginBottom: '4px' }}>
                            No Lecture Attendance Recorded Yet
                          </h4>
                          <p style={{ fontSize: '0.82rem', color: '#64748B', maxWidth: '360px', margin: '0 auto 16px' }}>
                            {totalStudents === 0
                              ? 'Enroll students and start a subject lecture to view live classroom trends.'
                              : 'Select a subject above, start a lecture, and scan via the Classroom Kiosk to plot subject trends.'}
                          </p>
                          {totalStudents === 0 ? (
                            <button
                              type="button"
                              className="btn-solid-primary"
                              onClick={() => setShowAddUserModal(true)}
                              style={{ padding: '6px 14px', fontSize: '0.82rem' }}
                            >
                              Enroll First Student
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn-solid-primary"
                              onClick={() => setActiveTab('mark-attendance')}
                              style={{ padding: '6px 14px', fontSize: '0.82rem' }}
                            >
                              Open Classroom Kiosk
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="area-chart-container">
                          <svg className="area-svg" viewBox="0 0 650 200">
                            <defs>
                              <linearGradient id="classroomAreaGradient" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#5B50E5" stopOpacity="0.28" />
                                <stop offset="100%" stopColor="#5B50E5" stopOpacity="0.0" />
                              </linearGradient>
                            </defs>

                            <line x1="40" y1="20" x2="630" y2="20" stroke="#F1F5F9" strokeWidth="1" />
                            <text x="10" y="24" fill="#94A3B8" fontSize="11" fontWeight="500">100%</text>

                            <line x1="40" y1="60" x2="630" y2="60" stroke="#F1F5F9" strokeWidth="1" />
                            <text x="14" y="64" fill="#94A3B8" fontSize="11" fontWeight="500">75%</text>

                            <line x1="40" y1="100" x2="630" y2="100" stroke="#F1F5F9" strokeWidth="1" />
                            <text x="14" y="104" fill="#94A3B8" fontSize="11" fontWeight="500">50%</text>

                            <line x1="40" y1="140" x2="630" y2="140" stroke="#F1F5F9" strokeWidth="1" />
                            <text x="14" y="144" fill="#94A3B8" fontSize="11" fontWeight="500">25%</text>

                            <line x1="40" y1="175" x2="630" y2="175" stroke="#E2E8F0" strokeWidth="1" />
                            <text x="20" y="179" fill="#94A3B8" fontSize="11" fontWeight="500">0%</text>

                            <path d={areaPathD} fill="url(#classroomAreaGradient)" />
                            <path d={linePathD} fill="none" stroke="#5B50E5" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

                            <line x1={lastPt.x} y1={lastPt.y} x2={lastPt.x} y2="175" stroke="#5B50E5" strokeWidth="1.5" strokeDasharray="3 3" />
                            {plotPoints.map((pt, idx) => (
                              <g key={idx}>
                                <circle cx={pt.x} cy={pt.y} r="5" fill="#5B50E5" stroke="#FFFFFF" strokeWidth="2.5" />
                                <text x={pt.x} y="195" fill="#94A3B8" fontSize="11" textAnchor="middle">
                                  {pt.label}
                                </text>
                              </g>
                            ))}
                          </svg>
                        </div>
                      )}
                    </div>

                    <div className="dashboard-top-right-col">
                      <div className="action-buttons-group dashboard-actions-above-member">
                        <button
                          className="btn-outline"
                          onClick={() => setShowAddUserModal(true)}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                          Enroll Student
                        </button>

                        <button
                          className="btn-solid-primary"
                          onClick={handleDownloadExcel}
                          disabled={downloading}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                          </svg>
                          {downloading ? 'Exporting...' : 'Export all'}
                        </button>
                      </div>

                      <div className="modern-card member-attendance-card">
                        <div className="card-header-flex">
                          <div>
                            <h3 className="card-title">{minPct}% Eligibility Ratio</h3>
                            <p className="card-subtitle">
                              {eligMode === 'individual' ? 'All subjects must meet cutoff' : 'Overall attendance criteria'}
                            </p>
                          </div>
                          <span className="link-see-all" onClick={() => setActiveTab('attendance')}>See All</span>
                        </div>

                        <div className="donut-gauge-wrap">
                          <div className="donut-svg-box">
                            <svg width="180" height="120" viewBox="0 0 180 120">
                              <path
                                d="M 25 100 A 65 65 0 0 1 155 100"
                                fill="none"
                                stroke="#F1F5F9"
                                strokeWidth="14"
                                strokeLinecap="round"
                              />
                              {totalStudents > 0 && defaulterCount > 0 && (
                                <path
                                  d="M 25 100 A 65 65 0 0 1 155 100"
                                  fill="none"
                                  stroke="#FFB800"
                                  strokeWidth="14"
                                  strokeLinecap="round"
                                />
                              )}
                              {totalStudents > 0 && eligibleCount > 0 && (
                                <path
                                  d="M 25 100 A 65 65 0 0 1 155 100"
                                  fill="none"
                                  stroke="#5B50E5"
                                  strokeWidth="14"
                                  strokeLinecap="round"
                                  strokeDasharray={`${eligibleLen} ${ARC_LEN}`}
                                />
                              )}
                            </svg>

                            <div className="donut-center-text">
                              <span className="label">Students</span>
                              <span className="number">{totalStudents}</span>
                            </div>
                          </div>

                          <div className="donut-legend-flex">
                            <div className="legend-item">
                              <span className="dot-indicator" style={{ backgroundColor: '#5B50E5' }}></span>
                              <div>
                                <div className="main">{eligibleCount} Eligible</div>
                                <div className="sub">
                                  {totalStudents > 0 ? `${Math.round((eligibleCount / totalStudents) * 100)}% >= ${minPct}%` : '0%'}
                                </div>
                              </div>
                            </div>

                            <div className="legend-item">
                              <span className="dot-indicator" style={{ backgroundColor: '#FFB800' }}></span>
                              <div>
                                <div className="main">{defaulterCount} Below {minPct}%</div>
                                <div className="sub">
                                  {totalStudents > 0 ? `${Math.round((defaulterCount / totalStudents) * 100)}% alert` : '0%'}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* MIDDLE ROW: 3 KPI & Mini-Chart Cards */}
                  <div className="dashboard-grid-mid">
                    <div className="modern-card">
                      <div className="card-header-flex">
                        <h3 className="card-title">{activeLecture ? `Live: ${activeLecture.subject_name}` : 'Active Lecture'}</h3>
                        <span className="link-see-all" onClick={() => setActiveTab('attendance')}>See All</span>
                      </div>

                      <div className="metric-value-huge">
                        {activePresentCount} <span style={{ fontSize: '1.1rem', color: '#64748B', fontWeight: '500' }}>/ {totalStudents}</span>
                      </div>

                      <div className="metric-trend-sub">
                        {activeLecture
                          ? `Started at ${activeLecture.started_at_formatted} • ${classroomStats?.todays_lectures ?? todayLectures.length} lectures today`
                          : `${classroomStats?.todays_lectures ?? todayLectures.length} lectures conducted today`}
                      </div>

                      <div className="mini-bar-chart">
                        {miniSubjectBars.map((h, idx) => (
                          <div
                            key={idx}
                            className={`mini-bar ${idx === 6 ? 'highlight-amber' : ''}`}
                            style={{ height: `${totalStudents === 0 ? 15 : h}%`, opacity: totalStudents === 0 ? 0.3 : 1 }}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="modern-card">
                      <div className="card-header-flex">
                        <h3 className="card-title">Avg Subject Rate</h3>
                        <span className="link-see-all" onClick={() => setActiveTab('attendance')}>Matrix</span>
                      </div>

                      <div className="metric-value-huge">
                        {avgPct}% <span style={{ fontSize: '1.05rem', color: '#64748B', fontWeight: '500' }}>({classroomSummary.total_lectures || 0} Lectures)</span>
                      </div>

                      <div className="metric-trend-sub">
                        {classroomSubjects.length} subjects configured • {defaulterCount > 0 ? `${defaulterCount} below ${minPct}%` : `All meeting ${minPct}%`}
                      </div>

                      <div className="mini-bar-chart">
                        {miniSubjectBars.map((h, idx) => (
                          <div
                            key={idx}
                            className={`mini-bar ${idx === 6 ? 'highlight-purple' : ''}`}
                            style={{ height: `${classroomSummary.total_lectures === 0 ? 15 : h}%`, opacity: classroomSummary.total_lectures === 0 ? 0.3 : 1 }}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="modern-card">
                      <div className="card-header-flex">
                        <h3 className="card-title">Recent Lecture Scans</h3>
                        <button
                          className="icon-btn"
                          style={{ width: '28px', height: '28px' }}
                          onClick={() => setActiveTab('mark-attendance')}
                          title="Open Classroom Kiosk"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                        </button>
                      </div>

                      <div className="recent-activity-list">
                        {classroomTodayRecords.slice(0, 4).map((rec) => (
                          <div key={rec.id} className="activity-item">
                            <div className="activity-left">
                              <div className="user-thumb-circle">
                                {!avatarErrors[`lec_${rec.id}`] && rec.snapshot_url ? (
                                  <img
                                    src={resolveImageUrl(rec.snapshot_url)}
                                    alt={rec.name}
                                    onError={() => setAvatarErrors((prev) => ({ ...prev, [`lec_${rec.id}`]: true }))}
                                  />
                                ) : (
                                  (rec.name || 'S')[0].toUpperCase()
                                )}
                              </div>
                              <div>
                                <div className="activity-name">{rec.name}</div>
                                <div className="activity-time">{rec.subject_name} • {rec.marked_at}</div>
                              </div>
                            </div>
                            <span className="status-chip present">✓ Present</span>
                          </div>
                        ))}

                        {classroomTodayRecords.length === 0 && (
                          <div style={{ textAlign: 'center', padding: '28px 10px', color: '#94A3B8', fontSize: '0.84rem' }}>
                            <p style={{ margin: '0 0 8px 0' }}>No lecture scans recorded today yet.</p>
                            <button
                              type="button"
                              className="btn-outline"
                              style={{ padding: '5px 12px', fontSize: '0.78rem' }}
                              onClick={() => setActiveTab('mark-attendance')}
                            >
                              Open Classroom Kiosk
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* BOTTOM ROW: Today's Lecture Attendance Feed */}
                  <div className="modern-card">
                    <div className="card-header-flex">
                      <div>
                        <h3 className="card-title">Today&apos;s Lecture Attendance Feed</h3>
                        <p className="card-subtitle">Real-time subject-wise scans (no checkout or half-day)</p>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="btn-outline"
                          onClick={() => setActiveTab('mark-attendance')}
                        >
                          Open Classroom Kiosk
                        </button>
                        <span className="link-see-all" onClick={() => setActiveTab('attendance')}>Full Matrix →</span>
                      </div>
                    </div>

                    <div className="table-responsive">
                      <table className="roster-table">
                        <thead>
                          <tr>
                            <th>Student Name</th>
                            <th>Subject</th>
                            <th>Marked At</th>
                            <th>Verification</th>
                            <th>Photo Proof</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {classroomTodayRecords.slice(0, 10).map((rec) => (
                            <tr key={rec.id}>
                              <td>
                                <div className="member-cell">
                                  <div className="avatar">{(rec.name || 'S')[0].toUpperCase()}</div>
                                  <div>
                                    <div className="name">{rec.name}</div>
                                    <div className="sub">{rec.branch_name}</div>
                                  </div>
                                </div>
                              </td>
                              <td><span className="dept-pill">{rec.subject_name}</span></td>
                              <td><strong>{rec.marked_at}</strong></td>
                              <td><span className="dept-pill">{rec.location_status || 'Verified'}</span></td>
                              <td>
                                {rec.snapshot_url ? (
                                  <button
                                    type="button"
                                    className="btn-outline"
                                    style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                                    onClick={() => setModalImage(resolveImageUrl(rec.snapshot_url))}
                                  >
                                    View Photo
                                  </button>
                                ) : (
                                  <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}>No Photo</span>
                                )}
                              </td>
                              <td><span className="status-chip present">{rec.status || 'Present'}</span></td>
                            </tr>
                          ))}
                          {classroomTodayRecords.length === 0 && (
                            <tr>
                              <td colSpan="6" style={{ textAlign: 'center', padding: '28px 0', color: '#94A3B8' }}>
                                {classroomSubjects.length === 0
                                  ? 'Add subjects first, start a lecture, and students can scan to mark attendance.'
                                  : 'No lecture punches recorded today yet. Start a lecture above and open the Classroom Kiosk!'}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })() : (
              <div>
                {/* KIOSK SHARE & ACCESS CONTROL BANNER */}
                {/* <div className="kiosk-share-banner">
                <div className="kiosk-share-left">
                  <div className="kiosk-share-icon">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                      <line x1="8" y1="21" x2="16" y2="21" />
                      <line x1="12" y1="17" x2="12" y2="21" />
                    </svg>
                  </div>
                  <div className="kiosk-share-info">
                    <div className="kiosk-share-title">
                      <span>Front-Desk Kiosk Terminal</span>
                      <span className="kiosk-share-pill">
                        {kioskInfo.slug ? `/kiosk/${kioskInfo.slug}` : 'Configured'}
                      </span>
                    </div>
                    <div className="kiosk-share-desc">
                      Share this isolated link with reception tablets or interns. Only biometric check-in, check-out, and self-enrollment are exposed. Payroll and administrative records remain 100% confidential.
                    </div>
                  </div>
                </div>

                <div className="kiosk-share-actions">
                  <div className="kiosk-pin-chip" title="Kiosk 6-digit access PIN">
                    <span className="kiosk-pin-label">PIN:</span>
                    <span className="kiosk-pin-value">
                      {showPin ? (kioskInfo.kiosk_pin || '------') : (kioskInfo.kiosk_pin ? '••••••' : '------')}
                    </span>
                    <button
                      type="button"
                      className="kiosk-pin-toggle"
                      onClick={() => setShowPin(!showPin)}
                      title={showPin ? "Hide PIN" : "Reveal PIN"}
                      aria-label="Toggle PIN Visibility"
                    >
                      {showPin ? (
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                          <line x1="1" y1="1" x2="23" y2="23" />
                        </svg>
                      ) : (
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                    <button
                      type="button"
                      className="kiosk-pin-regen"
                      onClick={handleRegeneratePin}
                      disabled={regeneratingPin}
                      title="Regenerate PIN"
                      aria-label="Regenerate PIN"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="23 4 23 10 17 10" />
                        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                      </svg>
                    </button>
                  </div>

                  <button
                    type="button"
                    className="kiosk-copy-btn"
                    onClick={handleCopyKioskLink}
                    title="Copy direct kiosk URL to clipboard"
                  >
                    {copiedLink ? (
                      <>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                        <span>Copy Kiosk Link</span>
                      </>
                    )}
                  </button>

                  <a
                    href={`/kiosk/${kioskInfo.slug || 'terminal'}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="kiosk-open-btn"
                    title="Open Kiosk Terminal in new tab"
                  >
                    <span>Launch</span>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                      <polyline points="15 3 21 3 21 9" />
                      <line x1="10" y1="14" x2="21" y2="3" />
                    </svg>
                  </a>
                </div>
              </div> */}

                {/* TOP ROW: Area Chart (Left) + Donut Gauge (Right) */}
                <div className="dashboard-grid-top">
                  {/* WIDGET 1: Avg. Work Hours Area Chart */}
                  <div className="modern-card">
                    <div className="card-header-flex">
                      <div>
                        <h3 className="card-title">Attendance Hours Trend</h3>
                        <p className="card-subtitle">Daily average student/staff active hours</p>
                      </div>
                      <span className="badge-pill">Live Tracking</span>
                    </div>

                    {totalStudents === 0 || roster.filter(r => r.checkin).length === 0 ? (
                      <div style={{ padding: '44px 20px', textAlign: 'center' }}>
                        <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: '#EEF2FF', color: '#6857DF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: '12px' }}>
                          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 3v18h18" />
                            <path d="m19 9-5 5-4-4-3 3" />
                          </svg>
                        </div>
                        <h4 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', marginBottom: '4px' }}>
                          No Attendance Activity Recorded Yet
                        </h4>
                        <p style={{ fontSize: '0.82rem', color: '#64748B', maxWidth: '340px', margin: '0 auto 16px' }}>
                          {totalStudents === 0
                            ? 'Enroll students or team members to start tracking daily work hours and attendance.'
                            : 'Students are enrolled. Check in using the Camera Kiosk to generate daily work hour trends.'}
                        </p>
                        {totalStudents === 0 ? (
                          <button
                            type="button"
                            className="btn-solid-primary"
                            onClick={() => setShowAddUserModal(true)}
                            style={{ padding: '6px 14px', fontSize: '0.82rem' }}
                          >
                            Enroll First Student
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn-solid-primary"
                            onClick={() => setActiveTab('mark-attendance')}
                            style={{ padding: '6px 14px', fontSize: '0.82rem' }}
                          >
                            Open Camera Kiosk
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="area-chart-container">
                        <svg className="area-svg" viewBox="0 0 650 200">
                          <defs>
                            <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#5B50E5" stopOpacity="0.25" />
                              <stop offset="100%" stopColor="#5B50E5" stopOpacity="0.0" />
                            </linearGradient>
                          </defs>

                          {/* Horizontal Grid lines */}
                          <line x1="40" y1="20" x2="630" y2="20" stroke="#F1F5F9" strokeWidth="1" />
                          <text x="15" y="24" fill="#94A3B8" fontSize="11" fontWeight="500">8h</text>

                          <line x1="40" y1="60" x2="630" y2="60" stroke="#F1F5F9" strokeWidth="1" />
                          <text x="15" y="64" fill="#94A3B8" fontSize="11" fontWeight="500">6h</text>

                          <line x1="40" y1="100" x2="630" y2="100" stroke="#F1F5F9" strokeWidth="1" />
                          <text x="15" y="104" fill="#94A3B8" fontSize="11" fontWeight="500">4h</text>

                          <line x1="40" y1="140" x2="630" y2="140" stroke="#F1F5F9" strokeWidth="1" />
                          <text x="15" y="144" fill="#94A3B8" fontSize="11" fontWeight="500">2h</text>

                          <line x1="40" y1="175" x2="630" y2="175" stroke="#E2E8F0" strokeWidth="1" />
                          <text x="20" y="179" fill="#94A3B8" fontSize="11" fontWeight="500">0</text>

                          {/* Area Fill */}
                          <path
                            d="M 60 145 Q 150 130, 240 140 T 410 120 T 500 90 T 600 80 L 600 175 L 60 175 Z"
                            fill="url(#areaGradient)"
                          />

                          {/* Stroke Line Curve */}
                          <path
                            d="M 60 145 Q 150 130, 240 140 T 410 120 T 500 90 T 600 80"
                            fill="none"
                            stroke="#5B50E5"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                          />

                          {/* Interactive Point for Today */}
                          <circle cx="600" cy="80" r="5" fill="#5B50E5" stroke="#FFFFFF" strokeWidth="2.5" />
                          <line x1="600" y1="80" x2="600" y2="175" stroke="#5B50E5" strokeWidth="1.5" strokeDasharray="3 3" />

                          {/* Dynamic 7 Days Labels */}
                          {Array.from({ length: 7 }, (_, i) => {
                            const d = new Date();
                            d.setDate(d.getDate() - (6 - i));
                            const label = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
                            const xPos = 60 + i * 90;
                            return (
                              <text key={i} x={xPos} y="195" fill="#94A3B8" fontSize="11" textAnchor="middle">
                                {label}
                              </text>
                            );
                          })}
                        </svg>
                      </div>
                    )}
                  </div>

                  {/* WIDGET 2: Member Attendance Column with Action Buttons directly above it */}
                  <div className="dashboard-top-right-col">
                    <div className="action-buttons-group dashboard-actions-above-member">
                      <button
                        className="btn-outline"
                        onClick={() => setShowAddUserModal(true)}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <line x1="12" y1="5" x2="12" y2="19" />
                          <line x1="5" y1="12" x2="19" y2="12" />
                        </svg>
                        Enroll Student
                      </button>

                      <button
                        className="btn-solid-primary"
                        onClick={handleDownloadExcel}
                        disabled={downloading}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="7 10 12 15 17 10" />
                          <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        {downloading ? 'Exporting...' : 'Export all'}
                      </button>
                    </div>

                    <div className="modern-card member-attendance-card">
                      <div className="card-header-flex">
                        <div>
                          <h3 className="card-title">Member Attendance</h3>
                          <p className="card-subtitle">Active member attendance ratio</p>
                        </div>
                        <span className="link-see-all" onClick={() => setActiveTab('attendance')}>See All</span>
                      </div>

                      <div className="donut-gauge-wrap">
                        <div className="donut-svg-box">
                          <svg width="180" height="120" viewBox="0 0 180 120">
                            {/* Background track */}
                            <path
                              d="M 25 100 A 65 65 0 0 1 155 100"
                              fill="none"
                              stroke="#F1F5F9"
                              strokeWidth="14"
                              strokeLinecap="round"
                            />
                            {/* Purple Arc (Present) - only if there are enrolled members and present students */}
                            {totalStudents > 0 && presentStudents > 0 && (
                              <path
                                d={presentStudents === totalStudents
                                  ? "M 25 100 A 65 65 0 0 1 155 100"
                                  : "M 25 100 A 65 65 0 0 1 125 45"}
                                fill="none"
                                stroke="#5B50E5"
                                strokeWidth="14"
                                strokeLinecap="round"
                              />
                            )}
                            {/* Yellow Arc (Absent) - only if there are enrolled members and absent students */}
                            {totalStudents > 0 && absentStudents > 0 && (
                              <path
                                d={presentStudents === 0
                                  ? "M 25 100 A 65 65 0 0 1 155 100"
                                  : "M 132 50 A 65 65 0 0 1 155 100"}
                                fill="none"
                                stroke="#FFB800"
                                strokeWidth="14"
                                strokeLinecap="round"
                              />
                            )}
                          </svg>

                          <div className="donut-center-text">
                            <span className="label">Total</span>
                            <span className="number">{totalStudents}</span>
                          </div>
                        </div>

                        <div className="donut-legend-flex">
                          <div className="legend-item">
                            <span className="dot-indicator" style={{ backgroundColor: '#5B50E5' }}></span>
                            <div>
                              <div className="main">{presentStudents} Present</div>
                              <div className="sub">
                                {totalStudents > 0 ? `${Math.round((presentStudents / totalStudents) * 100)}% active today` : '0% active'}
                              </div>
                            </div>
                          </div>

                          <div className="legend-item">
                            <span className="dot-indicator" style={{ backgroundColor: '#FFB800' }}></span>
                            <div>
                              <div className="main">{absentStudents} Absent</div>
                              <div className="sub">
                                {totalStudents > 0 ? `${Math.round((absentStudents / totalStudents) * 100)}% absent today` : '0% absent'}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* MIDDLE ROW: 3 Columns (Present Stat, Compliance Stat, Recent Stream) */}
                <div className="dashboard-grid-mid">
                  {/* WIDGET 3: Present Today */}
                  <div className="modern-card">
                    <div className="card-header-flex">
                      <h3 className="card-title">Present Today</h3>
                      <span className="link-see-all" onClick={() => setActiveTab('attendance')}>See All</span>
                    </div>

                    <div className="metric-value-huge">
                      {presentStudents} <span style={{ fontSize: '1.1rem', color: '#64748B', fontWeight: '500' }}>/ {totalStudents}</span>
                    </div>

                    <div className="metric-trend-sub">
                      {totalStudents > 0
                        ? `${Math.round((presentStudents / totalStudents) * 100)}% attendance rate`
                        : 'No members enrolled yet'}
                    </div>

                    <div className="mini-bar-chart">
                      {[35, 48, 60, 45, 55, 70, totalStudents > 0 ? Math.max(15, Math.round((presentStudents / totalStudents) * 100)) : 10].map((h, idx) => (
                        <div
                          key={idx}
                          className={`mini-bar ${idx === 6 ? 'highlight-amber' : ''}`}
                          style={{ height: `${totalStudents === 0 ? 15 : h}%`, opacity: totalStudents === 0 ? 0.3 : 1 }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* WIDGET 4: Shift Compliance */}
                  <div className="modern-card">
                    <div className="card-header-flex">
                      <h3 className="card-title">Full Day Shifts</h3>
                      <span className="link-see-all" onClick={() => setActiveTab('attendance')}>See All</span>
                    </div>

                    <div className="metric-value-huge">
                      {fullDayCount} <span style={{ fontSize: '1.1rem', color: '#64748B', fontWeight: '500' }}>On-Time</span>
                    </div>

                    <div className="metric-trend-sub">
                      {presentStudents > 0
                        ? `${Math.round((fullDayCount / presentStudents) * 100)}% on-time compliance`
                        : `Shift hours: ${companyInfo.check_in_time} - ${companyInfo.check_out_time}`}
                    </div>

                    <div className="mini-bar-chart">
                      {[25, 40, 50, 65, 45, 60, presentStudents > 0 ? Math.max(15, Math.round((fullDayCount / presentStudents) * 100)) : 10].map((h, idx) => (
                        <div
                          key={idx}
                          className={`mini-bar ${idx === 6 ? 'highlight-purple' : ''}`}
                          style={{ height: `${presentStudents === 0 ? 15 : h}%`, opacity: presentStudents === 0 ? 0.3 : 1 }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* WIDGET 5: Recent Check-Ins Activity Stream */}
                  <div className="modern-card">
                    <div className="card-header-flex">
                      <h3 className="card-title">Recent Check-Ins</h3>
                      <button
                        className="icon-btn"
                        style={{ width: '28px', height: '28px' }}
                        onClick={() => setActiveTab('mark-attendance')}
                        title="Open Camera Kiosk"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <line x1="12" y1="5" x2="12" y2="19" />
                          <line x1="5" y1="12" x2="19" y2="12" />
                        </svg>
                      </button>
                    </div>

                    <div className="recent-activity-list">
                      {roster.filter(r => r.checkin).slice(0, 4).map((r, i) => (
                        <div key={r.name || i} className="activity-item">
                          <div className="activity-left">
                            <div className="user-thumb-circle">
                              {!avatarErrors[`act_${r.name}`] && r.has_snapshot && r.snapshot_url ? (
                                <img
                                  src={resolveImageUrl(r.snapshot_url)}
                                  alt={r.name}
                                  onError={() => setAvatarErrors(prev => ({ ...prev, [`act_${r.name}`]: true }))}
                                />
                              ) : (
                                (r.name || 'U')[0].toUpperCase()
                              )}
                            </div>
                            <div>
                              <div className="activity-name">{r.name}</div>
                              <div className="activity-time">Checked in at {formatTimeIST(r.checkin)}</div>
                            </div>
                          </div>

                          <span className={`status-chip ${r.status === 'Present' ? 'present' : 'absent'}`}>
                            {r.status === 'Present' ? '✓ In' : '✕ Out'}
                          </span>
                        </div>
                      ))}

                      {roster.filter(r => r.checkin).length === 0 && (
                        <div style={{ textAlign: 'center', padding: '28px 10px', color: '#94A3B8', fontSize: '0.84rem' }}>
                          <p style={{ margin: '0 0 8px 0' }}>No check-ins recorded today yet.</p>
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '5px 12px', fontSize: '0.78rem' }}
                            onClick={() => setActiveTab('mark-attendance')}
                          >
                            Open Camera Kiosk
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* BOTTOM ROW: Live Attendance Roster (List of Member - 1:1 Rivero Design) */}
                <div className="modern-card roster-card">
                  <div className="card-header-flex">
                    <div>
                      <h3 className="card-title">List of Member</h3>
                      <p className="card-subtitle">Daily attendance logs & biometric verification status</p>
                    </div>

                    <div className="member-search-wrap">
                      <svg className="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8" />
                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                      </svg>
                      <input
                        type="text"
                        placeholder="Search member..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="member-search-input"
                      />
                    </div>
                  </div>

                  <div className="member-list-container">
                    {totalStudents === 0 ? (
                      <div style={{ textAlign: 'center', padding: '48px 20px', background: '#FAFAFD', borderRadius: '12px', border: '1px dashed #E2E8F0', margin: '8px 0' }}>
                        <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: '#EEF2FF', color: '#6857DF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: '12px' }}>
                          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                            <circle cx="8.5" cy="7" r="4" />
                            <line x1="20" y1="8" x2="20" y2="14" />
                            <line x1="23" y1="11" x2="17" y2="11" />
                          </svg>
                        </div>
                        <h4 style={{ fontSize: '0.96rem', fontWeight: 600, color: '#1E293B', marginBottom: '4px' }}>
                          No Members Enrolled Yet
                        </h4>
                        <p style={{ fontSize: '0.84rem', color: '#64748B', maxWidth: '380px', margin: '0 auto 16px' }}>
                          Enroll students or team members to start tracking attendance and generating biometric logs.
                        </p>
                        <button
                          type="button"
                          className="btn-solid-primary"
                          onClick={() => setShowAddUserModal(true)}
                          style={{ padding: '8px 18px', fontSize: '0.84rem' }}
                        >
                          Enroll New Student
                        </button>
                      </div>
                    ) : (
                      filteredRoster.slice(0, 10).map((r) => (
                        <div className="member-row-card" key={r.name}>
                          {/* Col 1: Profile (Avatar + Name) */}
                          <div className="member-col-profile">
                            <div
                              className="member-avatar-box"
                              style={{ cursor: r.has_snapshot ? 'pointer' : 'default' }}
                              onClick={() => r.has_snapshot && setModalImage(resolveImageUrl(r.snapshot_url))}
                              title={r.has_snapshot ? 'Click to view biometric snapshot' : r.name}
                            >
                              {!avatarErrors[r.name] && r.has_snapshot && r.snapshot_url ? (
                                <img
                                  src={resolveImageUrl(r.snapshot_url)}
                                  alt={r.name}
                                  onError={() => setAvatarErrors(prev => ({ ...prev, [r.name]: true }))}
                                  className="member-avatar-img"
                                />
                              ) : (
                                <div className="member-avatar-fallback">
                                  {r.name ? r.name.substring(0, 2).toUpperCase() : 'U'}
                                </div>
                              )}
                            </div>
                            <div className="member-name-block">
                              <div className="member-name-title">{r.name}</div>
                              <div className="member-name-sub">
                                {r.roll_number || user?.company_name || 'Enrolled Student'}
                              </div>
                            </div>
                          </div>

                          {/* Col 2: Shift Info */}
                          <div className="member-col-shift">
                            <div className="shift-title">Fulltime</div>
                            <div className="shift-sub">
                              {companyInfo.required_hours || '8.0'}h ({formatShiftTime(companyInfo.check_in_time)} - {formatShiftTime(companyInfo.check_out_time)})
                            </div>
                          </div>

                          {/* Col 3: Timestamps */}
                          <div className="member-col-time">
                            <div className="time-title">
                              {r.checkin ? formatTimeIST(r.checkin) : <span className="time-empty">—</span>}
                            </div>
                            <div className="time-sub">
                              {r.checkout ? `Out: ${formatTimeIST(r.checkout)}` : r.checkin ? `Working: ${r.hours || '0'}h` : 'No Check-in'}
                            </div>
                          </div>

                          {/* Col 4: Status & Date */}
                          <div className="member-col-status">
                            <div className={`status-title-text ${r.status === 'Present' ? 'present' : 'absent'}`}>
                              {r.day_status || r.status || 'Absent'}
                            </div>
                            <div className="status-date-sub">
                              {r.date || new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </div>
                            {r.location_status && (
                              <div style={{ fontSize: '0.68rem', color: '#16A34A', fontWeight: '600', marginTop: '3px' }}>
                                📍 {r.location_status}
                              </div>
                            )}
                          </div>

                          {/* Col 5: Action Button */}
                          <div className="member-col-action">
                            {r.allow_checkout ? (
                              <button
                                className="btn-member-action checkout"
                                onClick={() => handleForceCheckout(r.name)}
                              >
                                Force Checkout
                              </button>
                            ) : r.checkout ? (
                              <span className="badge-member-completed">✓ Completed</span>
                            ) : (
                              <button
                                className="btn-member-action checkin"
                                onClick={() => handleForceCheckin(r.name)}
                              >
                                Check In
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}

                    {totalStudents > 0 && filteredRoster.length === 0 && (
                      <div style={{ textAlign: 'center', padding: '36px 0', color: '#8E8CA8', fontSize: '0.84rem' }}>
                        No matching members found in attendance roster.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          )}

          {/* ==========================================================================
              TAB 2: ATTENDANCE FULL ROSTER VIEW
              ========================================================================== */}
          {activeTab === 'attendance' && (
            isClassroomMode ? (() => {
              const minPct = Number(classroomSummary.min_attendance_pct || companyInfo.min_attendance_pct || 75);
              const eligMode = classroomSummary.eligibility_mode || companyInfo.eligibility_mode || 'individual';
              const subjectCardsList = (classroomSummary.subject_cards && classroomSummary.subject_cards.length > 0)
                ? classroomSummary.subject_cards
                : classroomSubjects.map((s) => ({
                  name: s.name,
                  code: s.code || '',
                  faculty_name: s.faculty_name || '',
                  lectures_conducted: 0,
                  today_present: 0,
                  total_students: totalStudents,
                  avg_pct: 0,
                  eligible_count: 0,
                  below_75_count: 0,
                }));

              const activeSubjectCard = selectedSubjectCard !== 'ALL'
                ? subjectCardsList.find((c) => c.name === selectedSubjectCard) || null
                : null;

              const todayScanByUserSubj = {};
              classroomTodayRecords.forEach((r) => {
                const k = `${r.name}__${r.subject_name}`;
                if (!todayScanByUserSubj[k]) {
                  todayScanByUserSubj[k] = r;
                }
              });

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                  {renderBranchFilterPills()}
                  {renderLectureControlBar()}

                  {/* SUBJECT-WISE ATTENDANCE SUMMARY CARDS (Click any card to inspect that subject) */}
                  <div className="payroll-kpi-grid">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedSubjectCard('ALL')}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSelectedSubjectCard('ALL'); }}
                      className="payroll-kpi-card"
                      style={{
                        cursor: 'pointer',
                        border: selectedSubjectCard === 'ALL' ? '2px solid #5B50E5' : '1px solid #E2E8F0',
                        background: selectedSubjectCard === 'ALL' ? '#F5F3FF' : '#FFFFFF',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <div className="payroll-kpi-info">
                        <span className="payroll-kpi-label">All Subjects ({subjectCardsList.length})</span>
                        <span className="payroll-kpi-val">{classroomSummary.avg_attendance_pct ?? 0}%</span>
                        <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                          {classroomSummary.total_lectures || 0} total lectures • {classroomSummary.defaulter_count || 0} &lt;{minPct}%
                        </span>
                      </div>
                    </div>

                    {subjectCardsList.map((sc) => {
                      const isSelected = selectedSubjectCard === sc.name;
                      const isLiveSubj = activeLecture?.subject_name === sc.name;
                      return (
                        <div
                          key={sc.name}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedSubjectCard(isSelected ? 'ALL' : sc.name)}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSelectedSubjectCard(isSelected ? 'ALL' : sc.name); }}
                          className="payroll-kpi-card"
                          style={{
                            cursor: 'pointer',
                            border: isSelected ? '2px solid #5B50E5' : '1px solid #E2E8F0',
                            background: isSelected ? '#F5F3FF' : '#FFFFFF',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <div className="payroll-kpi-info">
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                              <span className="payroll-kpi-label" style={{ color: isSelected ? '#5B50E5' : undefined }}>
                                {sc.name}{sc.code ? ` (${sc.code})` : ''}
                              </span>
                              {isLiveSubj && (
                                <span className="payroll-status-badge approved" style={{ fontSize: '0.68rem', padding: '2px 7px' }}>
                                  Live
                                </span>
                              )}
                            </div>
                            <span className="payroll-kpi-val">
                              {sc.avg_pct}% <span style={{ fontSize: '0.9rem', fontWeight: 500, color: '#64748B' }}>({sc.lectures_conducted} Lec)</span>
                            </span>
                            <span style={{ fontSize: '0.78rem', color: sc.below_75_count > 0 ? '#DC2626' : '#16A34A' }}>
                              Today: {sc.today_present}/{sc.total_students} Present
                              {sc.below_75_count > 0 ? ` • ${sc.below_75_count} <${minPct}%` : ''}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* SUBJECT-SPECIFIC STUDENT ROSTER WHEN A SUBJECT CARD IS CLICKED */}
                  {activeSubjectCard ? (
                    <div className="modern-card">
                      <div className="card-header-flex roster-header-flex">
                        <div>
                          <h3 className="card-title">
                            {activeSubjectCard.name}{activeSubjectCard.code ? ` (${activeSubjectCard.code})` : ''} — Student Attendance Listing
                          </h3>
                          <p className="card-subtitle">
                            {activeSubjectCard.lectures_conducted} lecture(s) conducted • Today present: {activeSubjectCard.today_present}/{activeSubjectCard.total_students} • Avg rate: {activeSubjectCard.avg_pct}%
                          </p>
                        </div>

                        <div className="filter-buttons-group" style={{ alignItems: 'center' }}>
                          <button
                            type="button"
                            className="btn-outline"
                            onClick={() => setSelectedSubjectCard('ALL')}
                          >
                            ← All Subjects
                          </button>
                          {[
                            { key: 'all', label: `All (${classroomSummary.students.length})`, variant: 'roster-filter-all' },
                            { key: 'eligible', label: `>= ${minPct}% Eligible`, variant: 'roster-filter-present' },
                            { key: 'below75', label: `Below ${minPct}% (${activeSubjectCard.below_75_count || 0})`, variant: 'roster-filter-absent' }
                          ].map((f) => (
                            <button
                              key={f.key}
                              type="button"
                              className={`btn-outline roster-filter-btn ${f.variant} ${classroomViewFilter === f.key ? 'active' : ''}`}
                              onClick={() => setClassroomViewFilter(f.key)}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="table-responsive">
                        <table className="roster-table">
                          <thead>
                            <tr>
                              <th>Student Name</th>
                              <th>Today in {activeSubjectCard.name}</th>
                              <th>Lectures Attended</th>
                              <th>Subject %</th>
                              <th>Photo Proof</th>
                              <th>{minPct}% Criteria</th>
                            </tr>
                          </thead>
                          <tbody>
                            {classroomSummary.students
                              .filter((stu) => {
                                const matchesName = stu.name.toLowerCase().includes(searchQuery.toLowerCase());
                                if (!matchesName) return false;
                                const sb = stu.subjects?.[activeSubjectCard.name];
                                const isSubBelow = Boolean(sb && sb.total > 0 && sb.percentage < minPct);
                                if (classroomViewFilter === 'below75') return isSubBelow;
                                if (classroomViewFilter === 'eligible') return !isSubBelow;
                                return true;
                              })
                              .map((stu) => {
                                const sb = stu.subjects?.[activeSubjectCard.name] || { attended: 0, total: 0, percentage: 0 };
                                const scanToday = todayScanByUserSubj[`${stu.name}__${activeSubjectCard.name}`];
                                const isSubBelow = sb.total > 0 && sb.percentage < minPct;
                                return (
                                  <tr key={`${stu.company_id}_${stu.name}`}>
                                    <td>
                                      <div className="member-cell">
                                        <div className="avatar">{(stu.name || 'S')[0].toUpperCase()}</div>
                                        <div>
                                          <div className="name">{stu.name}</div>
                                          <div className="sub">{stu.branch_name}</div>
                                        </div>
                                      </div>
                                    </td>
                                    <td>
                                      {scanToday ? (
                                        <span className="status-chip present">Present • {scanToday.marked_at}</span>
                                      ) : (
                                        <span className="status-chip absent">Not Scanned Today</span>
                                      )}
                                    </td>
                                    <td><strong>{sb.attended} / {sb.total}</strong></td>
                                    <td><strong style={{ color: isSubBelow ? '#DC2626' : '#5B50E5' }}>{sb.percentage}%</strong></td>
                                    <td>
                                      {scanToday?.snapshot_url ? (
                                        <button
                                          type="button"
                                          className="btn-outline"
                                          style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                                          onClick={() => setModalImage(resolveImageUrl(scanToday.snapshot_url))}
                                        >
                                          View Photo
                                        </button>
                                      ) : (
                                        <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}>—</span>
                                      )}
                                    </td>
                                    <td>
                                      <span className={`status-chip ${sb.total === 0 ? 'present' : (isSubBelow ? 'absent' : 'present')}`}>
                                        {sb.total === 0 ? 'No Lectures' : (isSubBelow ? `Below ${minPct}%` : 'Eligible')}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })}
                            {classroomSummary.students.length === 0 && (
                              <tr>
                                <td colSpan="6" style={{ textAlign: 'center', padding: '28px 0', color: '#94A3B8' }}>
                                  No students enrolled yet in this department.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* SUBJECT-BY-SUBJECT SUMMARY LISTING */}
                      <div className="modern-card">
                        <div className="card-header-flex roster-header-flex">
                          <div>
                            <h3 className="card-title">Subject-Wise Attendance Summary ({subjectCardsList.length})</h3>
                            <p className="card-subtitle">Click any subject card above or &quot;View Students&quot; to open that subject&apos;s attendance list</p>
                          </div>
                        </div>

                        <div className="table-responsive">
                          <table className="roster-table">
                            <thead>
                              <tr>
                                <th>Subject</th>
                                <th>Lectures Conducted</th>
                                <th>Today&apos;s Present</th>
                                <th>Avg Attendance</th>
                                <th>Below {minPct}%</th>
                                <th style={{ textAlign: 'right' }}>Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {subjectCardsList.map((sc) => (
                                <tr key={sc.name}>
                                  <td>
                                    <strong>{sc.name}</strong>
                                    {sc.code && <span style={{ color: '#64748B', fontSize: '0.8rem', marginLeft: '6px' }}>({sc.code})</span>}
                                    {activeLecture?.subject_name === sc.name && (
                                      <span className="payroll-status-badge approved" style={{ marginLeft: '8px', fontSize: '0.7rem', padding: '2px 7px' }}>
                                        Live
                                      </span>
                                    )}
                                  </td>
                                  <td><strong>{sc.lectures_conducted}</strong></td>
                                  <td>{sc.today_present} / {sc.total_students}</td>
                                  <td><strong style={{ color: '#5B50E5' }}>{sc.avg_pct}%</strong></td>
                                  <td>
                                    <span className={`status-chip ${sc.below_75_count > 0 ? 'absent' : 'present'}`}>
                                      {sc.below_75_count > 0 ? `${sc.below_75_count} Alert` : 'All Eligible'}
                                    </span>
                                  </td>
                                  <td style={{ textAlign: 'right' }}>
                                    <button
                                      type="button"
                                      className="btn-outline"
                                      style={{ padding: '5px 12px', fontSize: '0.8rem' }}
                                      onClick={() => setSelectedSubjectCard(sc.name)}
                                    >
                                      View Students →
                                    </button>
                                  </td>
                                </tr>
                              ))}
                              {subjectCardsList.length === 0 && (
                                <tr>
                                  <td colSpan="6" style={{ textAlign: 'center', padding: '24px 0', color: '#94A3B8' }}>
                                    No subjects added yet. Go to Class Settings → Subjects to add subjects.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* FULL STUDENT × SUBJECT MATRIX */}
                      <div className="modern-card">
                        <div className="card-header-flex roster-header-flex">
                          <div>
                            <h3 className="card-title">Student × Subject Attendance Matrix</h3>
                            <p className="card-subtitle">
                              {eligMode === 'individual'
                                ? `Cumulative lecture tracking • Every subject must be >= ${minPct}% to be Eligible`
                                : `Cumulative lecture tracking • Overall average >= ${minPct}% eligibility`}
                            </p>
                          </div>

                          <div className="filter-buttons-group">
                            {[
                              { key: 'all', label: `All (${classroomSummary.students.length})`, variant: 'roster-filter-all' },
                              { key: 'eligible', label: `>= ${minPct}% Eligible`, variant: 'roster-filter-present' },
                              { key: 'below75', label: `Below ${minPct}% (${classroomSummary.defaulter_count || 0})`, variant: 'roster-filter-absent' }
                            ].map((f) => (
                              <button
                                key={f.key}
                                type="button"
                                className={`btn-outline roster-filter-btn ${f.variant} ${classroomViewFilter === f.key ? 'active' : ''}`}
                                onClick={() => setClassroomViewFilter(f.key)}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="table-responsive">
                          <table className="roster-table">
                            <thead>
                              <tr>
                                <th>Student Name</th>
                                {(classroomSummary.subjects || []).map((sname) => (
                                  <th key={sname} style={{ cursor: 'pointer' }} onClick={() => setSelectedSubjectCard(sname)}>
                                    {sname}
                                  </th>
                                ))}
                                <th>Total Attended</th>
                                <th>Overall %</th>
                                <th>{minPct}% Criteria</th>
                              </tr>
                            </thead>
                            <tbody>
                              {classroomSummary.students
                                .filter((stu) => {
                                  const matchesName = stu.name.toLowerCase().includes(searchQuery.toLowerCase());
                                  if (!matchesName) return false;
                                  if (classroomViewFilter === 'below75') return stu.below_75;
                                  if (classroomViewFilter === 'eligible') return stu.total_conducted === 0 || !stu.below_75;
                                  return true;
                                })
                                .map((stu) => (
                                  <tr key={`${stu.company_id}_${stu.name}`}>
                                    <td>
                                      <div className="member-cell">
                                        <div className="avatar">{(stu.name || 'S')[0].toUpperCase()}</div>
                                        <div>
                                          <div className="name">{stu.name}</div>
                                          <div className="sub">{stu.branch_name}</div>
                                        </div>
                                      </div>
                                    </td>
                                    {(classroomSummary.subjects || []).map((sname) => {
                                      const sb = stu.subjects?.[sname];
                                      return (
                                        <td key={sname}>
                                          {sb ? (
                                            <span style={{ fontWeight: 600, color: sb.total > 0 && sb.percentage < minPct ? '#DC2626' : '#0F172A' }}>
                                              {sb.attended}/{sb.total} <span style={{ color: '#64748B', fontSize: '0.78rem' }}>({sb.percentage}%)</span>
                                            </span>
                                          ) : '—'}
                                        </td>
                                      );
                                    })}
                                    <td><strong>{stu.total_attended} / {stu.total_conducted}</strong></td>
                                    <td><strong style={{ color: '#5B50E5' }}>{stu.overall_pct}%</strong></td>
                                    <td>
                                      <span className={`status-chip ${stu.total_conducted === 0 ? 'present' : (stu.below_75 ? 'absent' : 'present')}`}>
                                        {stu.total_conducted === 0
                                          ? 'No Lectures'
                                          : (stu.short_subjects && stu.short_subjects.length > 0 && eligMode === 'individual'
                                            ? `Short: ${(stu.short_subject_names || []).join(', ')}`
                                            : (stu.below_75 ? `Below ${minPct}%` : 'Eligible'))}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              {classroomSummary.students.length === 0 && (
                                <tr>
                                  <td colSpan={4 + (classroomSummary.subjects?.length || 0)} style={{ textAlign: 'center', padding: '28px 0', color: '#94A3B8' }}>
                                    No students enrolled yet in this department.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="modern-card">
                    <div className="card-header-flex roster-header-flex">
                      <div>
                        <h3 className="card-title">Lecture Roll-Call &amp; Manual Adjustment</h3>
                        <p className="card-subtitle">
                          Mark Present, Excused (OD/Medical), or Absent for late/manual students, or delete an accidental test session
                        </p>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <select
                          className="payroll-input"
                          value={rosterSessionId}
                          onChange={(e) => setRosterSessionId(e.target.value)}
                          disabled={lectureBusy}
                          style={{ minWidth: '230px' }}
                        >
                          <option value="">Select Lecture Session</option>
                          {((classroomSummary.recent_sessions && classroomSummary.recent_sessions.length > 0)
                            ? classroomSummary.recent_sessions
                            : todayLectures).map((ls) => (
                            <option key={ls.id} value={String(ls.id)}>
                              {ls.date} • {ls.subject_name} ({ls.started_at_formatted}{ls.is_active ? ' • Live' : ''})
                            </option>
                          ))}
                        </select>
                        {rosterSessionId && (
                          <button
                            type="button"
                            className="btn-outline"
                            disabled={lectureBusy}
                            onClick={() => handleDeleteLectureSession(rosterSessionId)}
                            style={{ borderColor: '#FCA5A5', color: '#DC2626', padding: '6px 12px', fontSize: '0.8rem' }}
                          >
                            Delete Session
                          </button>
                        )}
                      </div>
                    </div>

                    {rosterSessionId && (
                      <div className="payroll-filter-bar" style={{ marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
                        <div className="payroll-controls-left" style={{ flexWrap: 'wrap', gap: '10px' }}>
                          <label className="payroll-control-label">Adjustment Reason (Optional):</label>
                          <input
                            type="text"
                            className="payroll-input"
                            placeholder="e.g., OD / Event, Medical, Late Entry, Scan Issue"
                            value={manualReasonDraft}
                            onChange={(e) => setManualReasonDraft(e.target.value)}
                            style={{ minWidth: '250px' }}
                          />
                          {['OD / Event', 'Medical', 'Late Entry', 'Scan Issue'].map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              className="btn-outline"
                              onClick={() => setManualReasonDraft(manualReasonDraft === tag ? '' : tag)}
                              style={{
                                padding: '4px 10px',
                                fontSize: '0.76rem',
                                borderColor: manualReasonDraft === tag ? '#5B50E5' : undefined,
                                color: manualReasonDraft === tag ? '#5B50E5' : undefined,
                                background: manualReasonDraft === tag ? '#F5F3FF' : undefined
                              }}
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                        {sessionRoster?.summary && (
                          <span style={{ fontSize: '0.8rem', color: '#475569', fontWeight: 600 }}>
                            Present: {sessionRoster.summary.present} • Excused: {sessionRoster.summary.excused} • Absent: {sessionRoster.summary.absent} • Unmarked: {sessionRoster.summary.unmarked}
                          </span>
                        )}
                      </div>
                    )}

                    {rosterLoading ? (
                      <div style={{ padding: '20px', textAlign: 'center', color: '#64748B', fontSize: '0.88rem' }}>
                        Loading session roll-call...
                      </div>
                    ) : !rosterSessionId ? (
                      <div style={{ padding: '20px', textAlign: 'center', color: '#94A3B8', fontSize: '0.88rem' }}>
                        Start a lecture or select a session above to mark manual attendance.
                      </div>
                    ) : (
                      <div className="table-responsive">
                        <table className="roster-table">
                          <thead>
                            <tr>
                              <th>Student Name</th>
                              <th>Current Status</th>
                              <th>Time / Audit Note</th>
                              <th style={{ textAlign: 'right' }}>Manual Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(sessionRoster?.roster || [])
                              .filter((st) => st.name.toLowerCase().includes(searchQuery.toLowerCase()))
                              .map((st) => {
                                const stStatus = st.status || 'Not Marked';
                                const isExcused = stStatus === 'Excused';
                                const isPresent = stStatus === 'Present';
                                const isAbsent = stStatus === 'Absent';
                                return (
                                  <tr key={st.name}>
                                    <td><strong>{st.name}</strong></td>
                                    <td>
                                      {isExcused ? (
                                        <span
                                          className="status-chip"
                                          style={{ background: '#EEF2FF', color: '#4338CA', border: '1px solid #C7D2FE' }}
                                        >
                                          Excused (OD)
                                        </span>
                                      ) : isPresent ? (
                                        <span className="status-chip present">Present</span>
                                      ) : isAbsent ? (
                                        <span className="status-chip absent">Absent</span>
                                      ) : (
                                        <span className="dept-pill">Not Marked</span>
                                      )}
                                    </td>
                                    <td style={{ fontSize: '0.82rem', color: '#64748B' }}>
                                      {st.marked_at ? `${st.marked_at}` : '—'}
                                      {st.marked_by ? ` • By ${st.marked_by}` : ''}
                                      {st.adjustment_reason ? ` (${st.adjustment_reason})` : ''}
                                    </td>
                                    <td style={{ textAlign: 'right' }}>
                                      <div style={{ display: 'inline-flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                        {['Present', 'Excused', 'Absent'].map((opt) => {
                                          const isCurr = stStatus === opt;
                                          const busyRow = adjustingStudentKey === `${st.name}__${opt}`;
                                          return (
                                            <button
                                              key={opt}
                                              type="button"
                                              className="btn-outline"
                                              disabled={Boolean(adjustingStudentKey)}
                                              onClick={() => handleManualAdjust(st.name, opt)}
                                              style={{
                                                padding: '4px 10px',
                                                fontSize: '0.76rem',
                                                fontWeight: isCurr ? 700 : 500,
                                                background: isCurr
                                                  ? (opt === 'Present' ? '#DCFCE7' : opt === 'Excused' ? '#EEF2FF' : '#FEE2E2')
                                                  : undefined,
                                                borderColor: isCurr
                                                  ? (opt === 'Present' ? '#16A34A' : opt === 'Excused' ? '#5B50E5' : '#DC2626')
                                                  : undefined,
                                                color: isCurr
                                                  ? (opt === 'Present' ? '#166534' : opt === 'Excused' ? '#4338CA' : '#991B1B')
                                                  : undefined
                                              }}
                                            >
                                              {busyRow ? '...' : (opt === 'Excused' ? 'Excused (OD)' : opt)}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            {(sessionRoster?.roster || []).length === 0 && (
                              <tr>
                                <td colSpan="4" style={{ textAlign: 'center', padding: '20px 0', color: '#94A3B8' }}>
                                  No students enrolled in this classroom yet.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="modern-card">
                    <div className="card-header-flex roster-header-flex">
                      <div>
                        <h3 className="card-title">Today&apos;s Subject Scans ({classroomTodayRecords.length})</h3>
                        <p className="card-subtitle">Filter by lecture session conducted today</p>
                      </div>
                      <select
                        className="payroll-input"
                        value={lectureSessionFilter}
                        onChange={(e) => setLectureSessionFilter(e.target.value)}
                      >
                        <option value="">All Today&apos;s Lectures ({todayLectures.length})</option>
                        {todayLectures.map((ls) => (
                          <option key={ls.id} value={String(ls.id)}>
                            {ls.subject_name} ({ls.started_at_formatted}{ls.is_active ? ' • Live' : ''})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="table-responsive">
                      <table className="roster-table">
                        <thead>
                          <tr>
                            <th>Student Name</th>
                            <th>Subject</th>
                            <th>Marked At</th>
                            <th>Verification</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {classroomTodayRecords
                            .filter((r) => !lectureSessionFilter || String(r.session_id) === lectureSessionFilter)
                            .map((r) => (
                              <tr key={r.id}>
                                <td><strong>{r.name}</strong></td>
                                <td><span className="dept-pill">{r.subject_name}</span></td>
                                <td>{r.marked_at}</td>
                                <td>
                                  <span className="dept-pill">{r.location_status || 'Verified'}</span>
                                  {r.adjustment_reason && (
                                    <span style={{ display: 'block', fontSize: '0.73rem', color: '#64748B', marginTop: '2px' }}>
                                      {r.adjustment_reason}
                                    </span>
                                  )}
                                </td>
                                <td>
                                  {r.status === 'Absent' ? (
                                    <span className="status-chip absent">Absent</span>
                                  ) : r.status === 'Excused' ? (
                                    <span
                                      className="status-chip"
                                      style={{ background: '#EEF2FF', color: '#4338CA', border: '1px solid #C7D2FE' }}
                                    >
                                      Excused
                                    </span>
                                  ) : (
                                    <span className="status-chip present">{r.status || 'Present'}</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          {classroomTodayRecords.length === 0 && (
                            <tr>
                              <td colSpan="5" style={{ textAlign: 'center', padding: '24px 0', color: '#94A3B8' }}>
                                No lecture attendance scans recorded today yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })() : (
              <div>
                {/* BRANCH / DEPARTMENT FILTER PILLS FOR MASTER ADMIN */}
                {renderBranchFilterPills()}

                <div className="modern-card">
                  <div className="card-header-flex roster-header-flex">
                    <div>
                      <h3 className="card-title">Live Attendance Roster</h3>
                      <p className="card-subtitle">Real-time contactless check-in/out records for today</p>
                    </div>

                    <div className="filter-buttons-group">
                      {[
                        { key: 'all', label: `All (${roster.length})`, variant: 'roster-filter-all' },
                        { key: 'present', label: `Present (${presentStudents})`, variant: 'roster-filter-present' },
                        { key: 'absent', label: `Absent (${absentStudents})`, variant: 'roster-filter-absent' }
                      ].map((f) => (
                        <button
                          key={f.key}
                          type="button"
                          className={`btn-outline roster-filter-btn ${f.variant} ${activeFilter === f.key ? 'active' : ''}`}
                          onClick={() => setActiveFilter(f.key)}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="table-responsive">
                    <table className="roster-table">
                      <thead>
                        <tr>
                          <th>Student Name</th>
                          <th>Check-In</th>
                          <th>Check-Out</th>
                          <th>Status</th>
                          <th>Hours Worked</th>
                          <th>Photo Proof</th>
                          <th>Shift Category</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRoster.map((r) => (
                          <tr key={r.name}>
                            <td>
                              <div className="member-cell">
                                <div className="avatar">{r.name[0]}</div>
                                <div>
                                  <div className="name">{r.name}</div>
                                  <div className="sub">{user?.company_name}</div>
                                </div>
                              </div>
                            </td>
                            <td><strong>{r.checkin ? formatTimeIST(r.checkin) : '—'}</strong></td>
                            <td><strong>{r.checkout ? formatTimeIST(r.checkout) : '—'}</strong></td>
                            <td>
                              <span className={`status-chip ${r.status === 'Present' ? 'present' : 'absent'}`}>
                                {r.status}
                              </span>
                            </td>
                            <td>
                              <strong style={{ color: '#5B50E5' }}>{r.hours && r.hours !== '0' ? `${r.hours} hrs` : '—'}</strong>
                            </td>
                            <td>
                              {r.has_snapshot ? (
                                <button
                                  className="btn-outline"
                                  style={{ padding: '4px 10px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                                  onClick={() => setModalImage(resolveImageUrl(r.snapshot_url))}
                                >
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                                    <circle cx="12" cy="13" r="4" />
                                  </svg>
                                  View Photo
                                </button>
                              ) : (
                                <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}>No Photo</span>
                              )}
                            </td>
                            <td>
                              <span className="dept-pill">{r.day_status || 'Regular'}</span>
                            </td>
                            <td>
                              {r.allow_checkout ? (
                                <button
                                  className="btn-table-action checkout"
                                  onClick={() => handleForceCheckout(r.name)}
                                >
                                  Force Checkout
                                </button>
                              ) : r.checkout ? (
                                <span style={{ color: '#10B981', fontSize: '0.82rem', fontWeight: '600' }}>✓ Completed</span>
                              ) : (
                                <button
                                  className="btn-table-action checkin"
                                  onClick={() => handleForceCheckin(r.name)}
                                >
                                  Check In
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )
          )}

          {/* ==========================================================================
              TAB 3: MARK ATTENDANCE (CAMERA KIOSK)
              ========================================================================== */}
          {activeTab === 'mark-attendance' && (
            <div className="modern-card kiosk-card-modern">
              <h3 className="card-title" style={{ fontSize: '1.25rem', marginBottom: '3px' }}>
                {isClassroomMode ? 'Classroom Subject Face Kiosk' : 'Biometric Face Attendance'}
              </h3>
              <p className="card-subtitle" style={{ maxWidth: '460px', margin: '0 auto 10px auto', fontSize: '0.82rem' }}>
                {isClassroomMode
                  ? 'Select the current subject lecture, start session, and let students scan — 1 scan marks Present (no checkout).'
                  : 'Look directly into the camera with clear lighting for instant biometric verification.'}
              </p>

              {isClassroomMode && (
                <div style={{ maxWidth: '560px', margin: '0 auto 14px auto', display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center', alignItems: 'center' }}>
                  <select
                    className="payroll-input"
                    value={selectedSubjectId}
                    onChange={(e) => setSelectedSubjectId(e.target.value)}
                    disabled={lectureBusy || classroomSubjects.length === 0}
                  >
                    {classroomSubjects.length === 0 ? (
                      <option value="">No subjects configured</option>
                    ) : (
                      classroomSubjects.map((s) => (
                        <option key={s.id} value={String(s.id)}>{s.name}</option>
                      ))
                    )}
                  </select>
                  {classroomLocations.length > 0 && (
                    <select
                      className="payroll-input"
                      value={selectedLocationId}
                      onChange={(e) => handleRoomSelectionChange(e.target.value)}
                      disabled={lectureBusy}
                      title="Room / Lab GPS zone"
                    >
                      <option value="">Primary Campus</option>
                      <option value="0">Any Saved Room</option>
                      {classroomLocations.map((loc) => (
                        <option key={loc.id} value={String(loc.id)}>{loc.name}</option>
                      ))}
                    </select>
                  )}
                  {classroomSubjects.length > 0 && (!activeLecture || String(activeLecture.subject_id) !== String(selectedSubjectId)) && (
                    <>
                      <select
                        className="payroll-input"
                        value={String(lectureBufferMinutes)}
                        onChange={(e) => setLectureBufferMinutes(Number(e.target.value))}
                        disabled={lectureBusy}
                        title="Student mobile punch window"
                      >
                        <option value="0">Unlimited</option>
                        <option value="2">2 min</option>
                        <option value="3">3 min</option>
                        <option value="5">5 min</option>
                        <option value="10">10 min</option>
                      </select>
                      <button
                        type="button"
                        className="btn-solid-primary"
                        disabled={lectureBusy || !selectedSubjectId}
                        onClick={() => handleStartLecture()}
                        style={{ padding: '7px 14px', fontSize: '0.82rem' }}
                      >
                        {lectureBusy ? 'Starting...' : 'Start Lecture'}
                      </button>
                    </>
                  )}
                  {activeLecture && (
                    <>
                      <span className="payroll-status-badge approved">
                        Live: {activeLecture.subject_name}{activeLecture.location_name ? ` • ${activeLecture.location_name}` : ''} ({activeLecture.started_at_formatted})
                      </span>
                      {activeBufferMin > 0 && (
                        <span
                          className={`status-chip ${isActiveBufferClosed ? 'absent' : 'present'}`}
                          style={{ fontSize: '0.76rem', padding: '4px 9px' }}
                        >
                          {isActiveBufferClosed ? `Closed (${activeBufferMin}m)` : `${formatBufferMMSS(activeBufferRemSecs)}`}
                        </span>
                      )}
                      <button
                        type="button"
                        className="btn-outline"
                        disabled={lectureBusy}
                        onClick={() => handleExtendLectureBuffer(2)}
                        style={{ padding: '6px 10px', fontSize: '0.78rem', borderColor: '#5B50E5', color: '#5B50E5' }}
                      >
                        +2 Min
                      </button>
                      <button
                        type="button"
                        className="btn-outline"
                        disabled={lectureBusy}
                        onClick={handleEndLecture}
                        style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                      >
                        End Lecture
                      </button>
                    </>
                  )}
                </div>
              )}

              <div className="video-view-wrap">
                <video ref={videoRef} width="640" height="480" autoPlay playsInline muted />
                <div className="face-target-guide"></div>
              </div>
              {livenessGlow && (
                <div
                  style={{
                    position: 'fixed',
                    inset: 0,
                    background: livenessGlow,
                    pointerEvents: 'none',
                    zIndex: 9998,
                  }}
                />
              )}
              <canvas ref={canvasRef} style={{ display: 'none' }} />

              <button
                className="btn-solid-primary"
                onClick={handleCaptureAttendance}
                disabled={isProcessing || !streamActive}
                style={{
                  margin: '10px auto 4px auto',
                  padding: '10px 28px',
                  fontSize: '0.94rem',
                  borderRadius: '12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
                {isProcessing ? 'Verifying Biometrics...' : 'Capture Image & Mark Attendance'}
              </button>

              <p style={{ marginTop: '8px', fontSize: '0.82rem', color: '#64748B' }}>{webcamStatus}</p>
              {recognizedName && (
                <div style={{ marginTop: '4px', color: '#10B981', fontWeight: '400', fontSize: '0.95rem' }}>
                  {recognizedName}
                </div>
              )}
              {webcamError && (
                <div style={{ marginTop: '4px', color: '#EF4444', fontSize: '0.82rem' }}>
                  {webcamError}
                </div>
              )}
            </div>
          )}

          {/* ==========================================================================
              TAB 4: RECORDS & MEMBER MANAGEMENT
              ========================================================================== */}
          {activeTab === 'records' && (
            <div>
              {/* BRANCH / DEPARTMENT FILTER PILLS FOR MASTER ADMIN */}
              {renderBranchFilterPills()}

              <div className="modern-card">
                <div className="card-header-flex records-header-flex">
                  <div>
                    <h3 className="card-title">{isCollege ? `Enrolled Students & Faculty (${students.length})` : `Enrolled Members (${students.length})`}</h3>
                    <p className="card-subtitle">
                      {isCollege
                        ? 'Manage campus biometric database & department student roster'
                        : 'Manage company biometric vector database & registered students'}
                    </p>
                  </div>

                  <button
                    className="btn-solid-primary"
                    onClick={() => setShowAddUserModal(true)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="12" y1="5" x2="12" y2="19" />
                      <line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    Enroll New Student
                  </button>
                </div>

                <div className="table-responsive">
                  <table className="roster-table">
                    <thead>
                      <tr>
                        <th>Student Name</th>
                        <th>Biometric Vectors</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {students.map((s) => (
                        <tr key={s.name}>
                          <td>
                            <div className="member-cell">
                              <div className="avatar" style={{ overflow: 'hidden', padding: 0 }}>
                                {!avatarErrors[`rec_${s.name}`] && s.avatar_url ? (
                                  <img
                                    src={resolveImageUrl(s.avatar_url)}
                                    alt={s.name}
                                    onError={() => setAvatarErrors(prev => ({ ...prev, [`rec_${s.name}`]: true }))}
                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                  />
                                ) : (
                                  s.name[0]
                                )}
                              </div>
                              <div>
                                <div className="name">
                                  {s.name}
                                  {s.branch_name && (
                                    <span style={{ marginLeft: '8px', fontSize: '0.72rem', background: '#F1F5F9', color: '#6857DF', padding: '2px 8px', borderRadius: '12px', fontWeight: 600 }}>
                                      {s.branch_name}
                                    </span>
                                  )}
                                </div>
                                <div className="sub">{s.branch_name ? `${s.branch_name} • ${user?.company_name}` : user?.company_name}</div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="badge-pill">
                              {s.vector_count || 10} vectors cached
                            </span>
                          </td>
                          <td>
                            <span className="status-chip present">
                              ✓ Enrolled
                            </span>
                          </td>
                          <td>
                            <button
                              className="btn-table-action checkout"
                              onClick={() => handleDeleteUser(s.name)}
                              style={{ color: '#EF4444' }}
                            >
                              Delete Student
                            </button>
                          </td>
                        </tr>
                      ))}

                      {students.length === 0 && (
                        <tr>
                          <td colSpan="4" style={{ textAlign: 'center', padding: '32px 0', color: '#94A3B8' }}>
                            No students enrolled yet. Click "Enroll New Student" to get started.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ==========================================================================
              TAB 5: PAYROLL & COMPENSATION INTEGRATION
              ========================================================================== */}
          {!isCollege && activeTab === 'payroll' && (
            <div className="payroll-layout-wrapper">
              {/* Vertical Secondary Sub-Sidebar (Attached flush to left collapsed outer sidebar) */}
              <aside className="payroll-secondary-sidebar">
                <div className="payroll-secondary-header">
                  <div className="payroll-sec-badge">Payroll Management</div>
                  {/* <h3 className="payroll-sec-title">Management</h3> */}
                </div>

                <nav className="payroll-secondary-nav">
                  <button
                    type="button"
                    className={`payroll-sec-nav-item ${payrollSubTab === 'payout' ? 'active' : ''}`}
                    onClick={() => setPayrollSubTab('payout')}
                    title="Monthly Payout & Attendance"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="4" width="20" height="16" rx="2" />
                      <line x1="12" y1="8" x2="12" y2="16" />
                      <line x1="8" y1="12" x2="16" y2="12" />
                    </svg>
                    <span className="payroll-sec-label">Monthly Payout</span>
                  </button>

                  <button
                    type="button"
                    className={`payroll-sec-nav-item ${payrollSubTab === 'staff' ? 'active' : ''}`}
                    onClick={() => setPayrollSubTab('staff')}
                    title="Staff & Salary Configuration"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                    <span className="payroll-sec-label">Staff & Salary</span>
                    {payrollMembers.length > 0 && (
                      <span className="payroll-sec-count">{payrollMembers.length}</span>
                    )}
                  </button>
                </nav>

                <div className="payroll-secondary-footer">
                  <div className="tenant-badge" style={{ cursor: 'default' }}>
                    <div className="tenant-avatar" style={{ background: '#EEF2FF', color: '#6857DF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                        <circle cx="9" cy="7" r="4" />
                      </svg>
                    </div>
                    <div className="tenant-info">
                      <div className="name">{payrollMembers.length} Staff Configured</div>
                      <div className="role">Active Biometrics</div>
                    </div>
                  </div>
                </div>
              </aside>

              {/* Main Content Area */}
              <div className="payroll-main-panel">
                {/* Alert Notification */}
                {payrollAlert.text && (
                  <div
                    style={{
                      padding: '12px 18px',
                      borderRadius: '12px',
                      fontSize: '0.86rem',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: payrollAlert.type === 'error' ? '#FEF2F2' : '#F0FDF4',
                      border: `1px solid ${payrollAlert.type === 'error' ? '#FECACA' : '#BBF7D0'}`,
                      color: payrollAlert.type === 'error' ? '#B91C1C' : '#15803D'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      {payrollAlert.type === 'error' ? (
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
                        </svg>
                      ) : (
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" />
                        </svg>
                      )}
                      <span>{payrollAlert.text}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPayrollAlert({ text: '', type: '' })}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </div>
                )}

                {/* -------------------------------------------------------------
                  VIEW 1: MONTHLY PAYOUT DISBURSEMENT
                  ------------------------------------------------------------- */}
                {payrollSubTab === 'payout' && (
                  <>
                    {/* Controls & Period Selector Bar */}
                    <div className="payroll-filter-bar">
                      <div className="payroll-controls-left">
                        <div className="payroll-control-group">
                          <label className="payroll-control-label">Month:</label>
                          <CustomPayrollSelect
                            value={payrollMonth}
                            onChange={(m) => setPayrollMonth(m)}
                            minWidth="140px"
                            options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(m => ({
                              value: m,
                              label: getMonthName(m)
                            }))}
                          />
                        </div>

                        <div className="payroll-control-group">
                          <label className="payroll-control-label">Year:</label>
                          <CustomPayrollSelect
                            value={payrollYear}
                            onChange={(y) => setPayrollYear(y)}
                            minWidth="95px"
                            options={[2024, 2025, 2026, 2027].map(y => ({
                              value: y,
                              label: y.toString()
                            }))}
                          />
                        </div>

                        <div className="payroll-control-group">
                          <label className="payroll-control-label">Working Days:</label>
                          <input
                            type="number"
                            className="payroll-input"
                            style={{ width: '70px' }}
                            min="1"
                            max="31"
                            value={payrollWorkingDays}
                            onChange={(e) => setPayrollWorkingDays(Math.max(1, parseInt(e.target.value, 10) || 26))}
                          />
                        </div>
                      </div>

                      <div className="payroll-controls-right">
                        <button
                          type="button"
                          className="btn-outline"
                          onClick={handleExportPayrollCsv}
                          disabled={!payrollItems.length}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                          title="Download CSV for Accountant or Excel"
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                          </svg>
                          Export CSV
                        </button>

                        <button
                          type="button"
                          className="btn-outline"
                          onClick={() => loadPayrollData(payrollMonth, payrollYear, payrollWorkingDays)}
                          disabled={payrollLoading}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="23 4 23 10 17 10" />
                            <polyline points="1 20 1 14 7 14" />
                            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                          </svg>
                          {payrollLoading ? 'Calculating...' : 'Recalculate'}
                        </button>

                        <button
                          type="button"
                          className="btn-solid-primary"
                          onClick={handleFinalizePayroll}
                          disabled={payrollFinalizing || !payrollItems.length || payrollSummary?.is_locked}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                        >
                          {payrollSummary?.is_locked ? (
                            <>
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                              </svg>
                              Locked & Finalized
                            </>
                          ) : (
                            <>
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                              {payrollFinalizing ? 'Finalizing...' : 'Finalize & Approve'}
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Top KPI Summary Cards */}
                    <div className="payroll-kpi-grid">
                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Total Net Payout</span>
                          <span className="payroll-kpi-val">
                            {formatCurrency(payrollSummary?.total_payout || 0)}
                          </span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Salaried Staff</span>
                          <span className="payroll-kpi-val">
                            {payrollSummary?.total_employees || payrollItems.length} Active
                          </span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Avg Attendance Rate</span>
                          <span className="payroll-kpi-val">
                            {payrollSummary?.avg_attendance_rate || 0}%
                          </span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Month Status</span>
                          <div>
                            {payrollSummary?.is_locked ? (
                              <span className="payroll-status-badge approved">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                                Approved & Locked
                              </span>
                            ) : (
                              <span className="payroll-status-badge calculated">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                                </svg>
                                Active Draft
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Main Payroll Roster Table */}
                    <div className="modern-card">
                      <div className="card-header-flex">
                        <div>
                          <h3 className="card-title">
                            Monthly Attendance-Linked Payout ({filteredPayrollItems.length})
                          </h3>
                          <p className="card-subtitle">
                            Automated payout calculated strictly from facial biometric punches for {getMonthName(payrollMonth)} {payrollYear}
                          </p>
                        </div>

                        <div className="member-search-wrap">
                          <svg className="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="11" cy="11" r="8" />
                            <line x1="21" y1="21" x2="16.65" y2="16.65" />
                          </svg>
                          <input
                            type="text"
                            className="member-search-input"
                            placeholder="Search staff, employee, intern..."
                            value={payrollSearch}
                            onChange={(e) => setPayrollSearch(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="table-responsive">
                        <table className="roster-table payroll-table">
                          <thead>
                            <tr>
                              <th>Staff Member</th>
                              <th>Designation</th>
                              <th>Monthly Salary</th>
                              <th>Days Present</th>
                              <th>Absent Deduction</th>
                              <th>Net Payable</th>
                              <th>Status</th>
                              <th style={{ textAlign: 'right' }}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredPayrollItems.map((item) => (
                              <tr key={item.user_name}>
                                <td>
                                  <div className="member-cell">
                                    <div className="avatar">{item.user_name[0]}</div>
                                    <div>
                                      <div className="name">{item.user_name}</div>
                                      <div className="sub">{user?.company_name || 'Staff Member'}</div>
                                    </div>
                                  </div>
                                </td>
                                <td>
                                  <span style={{
                                    display: 'inline-block',
                                    padding: '3px 9px',
                                    borderRadius: '6px',
                                    // background: '#F1F5F9',
                                    color: '#475569',
                                    fontSize: '0.78rem',
                                    fontWeight: 500
                                  }}>
                                    {item.designation || 'Staff Member'}
                                  </span>
                                </td>
                                <td className="payroll-num">
                                  {formatCurrency(item.base_salary)}
                                </td>
                                <td className="payroll-num">
                                  <span style={{ color: '#15803D', fontWeight: 600 }}>{item.present_days}</span>
                                  <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}> / {item.working_days}d</span>
                                  {item.half_days > 0 && (
                                    <div style={{ fontSize: '0.72rem', color: '#D97706' }}>({item.half_days} half-day)</div>
                                  )}
                                </td>
                                <td className="payroll-num lop">
                                  {item.lop_deduction > 0 ? `-${formatCurrency(item.lop_deduction)}` : '₹0.00'}
                                </td>
                                <td className="payroll-num net">
                                  {formatCurrency(item.net_pay)}
                                </td>
                                <td>
                                  {item.status === 'Approved' ? (
                                    <span className="payroll-status-badge approved">Approved</span>
                                  ) : (
                                    <span className="payroll-status-badge calculated">Calculated</span>
                                  )}
                                </td>
                                <td style={{ textAlign: 'right' }}>
                                  <div style={{ display: 'inline-flex', gap: '8px', justifyContent: 'flex-end' }}>
                                    <button
                                      type="button"
                                      className="payroll-btn-action payslip"
                                      onClick={() => handleOpenPayslip(item)}
                                      title="View Branded Payslip"
                                    >
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                        <polyline points="14 2 14 8 20 8" />
                                        <line x1="16" y1="13" x2="8" y2="13" />
                                        <line x1="16" y1="17" x2="8" y2="17" />
                                      </svg>
                                      View Payslip
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}

                            {filteredPayrollItems.length === 0 && (
                              <tr className="payroll-empty-row">
                                <td colSpan="8" style={{ textAlign: 'center', padding: '80px 24px 85px 24px', background: 'transparent' }}>
                                  {payrollLoading ? (
                                    <div style={{ color: '#64748B' }}>Calculating payroll from attendance logs...</div>
                                  ) : payrollMembers.length === 0 ? (
                                    <div style={{ padding: '8px 0' }}>
                                      <h4 style={{ fontSize: '1.05rem', fontWeight: 600, color: '#1E293B', marginBottom: '8px', marginTop: '0' }}>
                                        No Staff Members on Payroll Yet
                                      </h4>
                                      <p style={{ fontSize: '0.84rem', color: '#64748B', maxWidth: '440px', margin: '0 auto 24px', lineHeight: 1.6 }}>
                                        Enrolled students and users are not placed on payroll automatically. Add your paid faculty or staff in <strong>Staff & Salary Setup</strong> to start tracking compensation.
                                      </p>
                                      <button
                                        type="button"
                                        className="btn-solid-primary"
                                        onClick={() => setPayrollSubTab('staff')}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 20px' }}
                                      >
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                          <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                                        </svg>
                                        Go to Staff & Salary Setup
                                      </button>
                                    </div>
                                  ) : (
                                    <div style={{ color: '#94A3B8' }}>
                                      No staff records match your search query "{payrollSearch}".
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}

                {/* -------------------------------------------------------------
                  VIEW 2: STAFF & SALARY SETUP
                  ------------------------------------------------------------- */}
                {payrollSubTab === 'staff' && (
                  <div className="modern-card">
                    <div className="card-header-flex">
                      <div>
                        <h3 className="card-title">Staff Members on Payroll ({filteredPayrollMembers.length})</h3>
                        <p className="card-subtitle">
                          Select which registered members are paid staff and set their monthly compensation. Regular students are excluded.
                        </p>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div className="member-search-wrap">
                          <svg className="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="11" cy="11" r="8" />
                            <line x1="21" y1="21" x2="16.65" y2="16.65" />
                          </svg>
                          <input
                            type="text"
                            className="member-search-input"
                            placeholder="Search staff, employee, intern..."
                            value={payrollSearch}
                            onChange={(e) => setPayrollSearch(e.target.value)}
                          />
                        </div>

                        <button
                          type="button"
                          className="btn-solid-primary"
                          onClick={() => {
                            loadAvailablePayrollUsers();
                            setAddStaffModal({
                              open: true,
                              userName: availablePayrollUsers[0] || '',
                              designation: 'Faculty / Staff',
                              baseSalary: 25000,
                              saving: false
                            });
                          }}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap' }}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                          Add Staff to Payroll
                        </button>
                      </div>
                    </div>

                    <div className="table-responsive">
                      <table className="roster-table payroll-table">
                        <thead>
                          <tr>
                            <th>Staff Member</th>
                            <th>Designation / Role</th>
                            <th>Monthly Base Salary</th>
                            <th>Standard Daily Rate (26d)</th>
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredPayrollMembers.map((m) => (
                            <tr key={m.name}>
                              <td>
                                <div className="member-cell">
                                  <div className="avatar">{m.name[0]}</div>
                                  <div>
                                    <div className="name">{m.name}</div>
                                    <div className="sub">{user?.company_name || 'Enrolled Staff'}</div>
                                  </div>
                                </div>
                              </td>
                              <td>
                                <span style={{
                                  display: 'inline-block',
                                  padding: '3px 9px',
                                  borderRadius: '6px',
                                  background: '#EEF2FF',
                                  color: '#6857DF',
                                  fontSize: '0.80rem',
                                  fontWeight: 500
                                }}>
                                  {m.designation || 'Staff Member'}
                                </span>
                              </td>
                              <td className="payroll-num">
                                {formatCurrency(m.base_salary)}
                              </td>
                              <td className="payroll-num" style={{ color: '#64748B' }}>
                                ~{formatCurrency(m.base_salary / 26)} / day
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', gap: '8px', justifyContent: 'flex-end' }}>
                                  <button
                                    type="button"
                                    className="payroll-btn-action edit-salary"
                                    onClick={() => setSalaryEditModal({
                                      open: true,
                                      userName: m.name,
                                      designation: m.designation || 'Staff Member',
                                      baseSalary: m.base_salary,
                                      saving: false
                                    })}
                                  >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                    </svg>
                                    Edit Salary
                                  </button>

                                  <button
                                    type="button"
                                    className="payroll-btn-action remove-staff"
                                    onClick={() => handleDeleteStaff(m.name)}
                                    title="Remove from payroll"
                                  >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                      <polyline points="3 6 5 6 21 6" />
                                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                    </svg>
                                    Remove
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}

                          {filteredPayrollMembers.length === 0 && (
                            <tr className="payroll-empty-row">
                              <td colSpan="5" style={{ textAlign: 'center', padding: '80px 24px 85px 24px', background: 'transparent' }}>
                                {payrollMembers.length === 0 ? (
                                  <div style={{ padding: '8px 0' }}>
                                    <h4 style={{ fontSize: '1.05rem', fontWeight: 600, color: '#1E293B', marginBottom: '8px', marginTop: '0' }}>
                                      No Staff Configured on Payroll
                                    </h4>
                                    <p style={{ fontSize: '0.84rem', color: '#64748B', maxWidth: '440px', margin: '0 auto 24px', lineHeight: 1.6 }}>
                                      Regular students and members are not charged or salaried. Click below button to pick an employee and configure their monthly salary.
                                    </p>
                                    <button
                                      type="button"
                                      className="btn-solid-primary"
                                      onClick={() => {
                                        loadAvailablePayrollUsers();
                                        setAddStaffModal({
                                          open: true,
                                          userName: availablePayrollUsers[0] || '',
                                          designation: 'Faculty / Staff',
                                          baseSalary: 25000,
                                          saving: false
                                        });
                                      }}
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 20px' }}
                                    >
                                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                        <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                                      </svg>
                                      Add Staff to Payroll
                                    </button>
                                  </div>
                                ) : (
                                  <div style={{ color: '#94A3B8' }}>
                                    No staff records match your search query "{payrollSearch}".
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==========================================================================
              TAB 6: SHIFT / CLASS & ORGANIZATION POLICY SETTINGS (100% PAYROLL LAYOUT)
              ========================================================================== */}
          {activeTab === 'settings' && (
            <form id="company-settings-form" onSubmit={handleSaveSettings} className="payroll-layout-wrapper">
              {/* Vertical Secondary Sub-Sidebar (Exact same layout & font as Payroll) */}
              <aside className="payroll-secondary-sidebar">
                <div className="payroll-secondary-header">
                  <div className="payroll-sec-badge">{isClassroomMode ? 'Classroom & Policy' : isCollege ? 'Class & Policy' : 'Shift & Policy'}</div>
                </div>

                <nav className="payroll-secondary-nav">
                  <button
                    type="button"
                    className={`payroll-sec-nav-item ${settingsSubTab === 'shift' ? 'active' : ''}`}
                    onClick={() => setSettingsSubTab('shift')}
                    title={isClassroomMode ? 'Subjects & Lecture Management' : isCollege ? 'Class Timings & Rules' : 'Shift Timings & Attendance Rules'}
                  >
                    <ShiftSettingsIcon size={18} />
                    <span className="payroll-sec-label">{isClassroomMode ? 'Subjects' : isCollege ? 'Class & Rules' : 'Shift & Rules'}</span>
                  </button>

                  <button
                    type="button"
                    className={`payroll-sec-nav-item ${settingsSubTab === 'kiosk' ? 'active' : ''}`}
                    onClick={() => setSettingsSubTab('kiosk')}
                    title={isCollege ? 'Department & Kiosk Portal' : 'Organization & Kiosk Portal'}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                      <line x1="8" y1="21" x2="16" y2="21" />
                      <line x1="12" y1="17" x2="12" y2="21" />
                    </svg>
                    <span className="payroll-sec-label">{isCollege ? 'Dept & Kiosk Portal' : 'Org & Kiosk Portal'}</span>
                  </button>

                  <button
                    type="button"
                    className={`payroll-sec-nav-item ${settingsSubTab === 'security' ? 'active' : ''}`}
                    onClick={() => setSettingsSubTab('security')}
                    title="Geofencing & Wi-Fi IP Security"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 2a8 8 0 0 0-8 8c0 5.25 8 12 8 12s8-6.75 8-12a8 8 0 0 0-8-8z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                    <span className="payroll-sec-label">Location & Wi-Fi</span>
                  </button>
                </nav>

                <div className="payroll-secondary-footer">
                  <div className="tenant-badge" style={{ cursor: 'default' }}>
                    <div className="tenant-avatar" style={{ background: '#EEF2FF', color: '#6857DF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {(user?.branch_name || user?.company_name || 'A')[0].toUpperCase()}
                    </div>
                    <div className="tenant-info">
                      <div className="name">{user?.branch_name || user?.company_name || 'Workspace'}</div>
                      <div className="role">
                        {isClassroomMode
                          ? `${classroomSubjects.length} Subjects Active`
                          : `${formatShiftTime(companyInfo.check_in_time)} – ${formatShiftTime(companyInfo.check_out_time)}`}
                      </div>
                    </div>
                  </div>
                </div>
              </aside>

              {/* Main Content Panel (Exact Payroll Classes, Padding, Margins & Font Sizes) */}
              <div className="payroll-main-panel">
                {settingsAlert.text && (
                  <div
                    style={{
                      padding: '12px 18px',
                      borderRadius: '12px',
                      fontSize: '0.86rem',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: settingsAlert.type === 'error' ? '#FEF2F2' : '#F0FDF4',
                      border: `1px solid ${settingsAlert.type === 'error' ? '#FECACA' : '#BBF7D0'}`,
                      color: settingsAlert.type === 'error' ? '#B91C1C' : '#15803D'
                    }}
                  >
                    <span>{settingsAlert.text}</span>
                    <button
                      type="button"
                      onClick={() => setSettingsAlert({ text: '', type: '' })}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
                    >
                      ✕
                    </button>
                  </div>
                )}

                {/* Top Filter / Quick Timings Controls Bar */}
                <div className="payroll-filter-bar">
                  <div className="payroll-controls-left">
                    {isClassroomMode ? (
                      <>
                        <span className="payroll-status-badge approved">Classroom Setup • Subject Lectures</span>
                        <span style={{ fontSize: '0.84rem', color: '#475569', fontWeight: 500 }}>
                          1-Scan Present per lecture • No check-out or half-day
                        </span>
                      </>
                    ) : (
                      <>
                        <div className="payroll-control-group">
                          <label className="payroll-control-label">{isCollege ? 'Class Start:' : 'Shift Start:'}</label>
                          <input
                            type="time"
                            className="payroll-input"
                            value={companyInfo.check_in_time}
                            onChange={(e) => setCompanyInfo({ ...companyInfo, check_in_time: e.target.value })}
                            required
                          />
                        </div>

                        <div className="payroll-control-group">
                          <label className="payroll-control-label">{isCollege ? 'Class End:' : 'Shift End:'}</label>
                          <input
                            type="time"
                            className="payroll-input"
                            value={companyInfo.check_out_time}
                            onChange={(e) => setCompanyInfo({ ...companyInfo, check_out_time: e.target.value })}
                            required
                          />
                        </div>

                        {!isCollege && (
                          <div className="payroll-control-group">
                            <label className="payroll-control-label">Required Hrs:</label>
                            <input
                              type="number"
                              step="0.5"
                              min="1"
                              max="24"
                              className="payroll-input"
                              style={{ width: '70px' }}
                              value={companyInfo.required_hours}
                              onChange={(e) => setCompanyInfo({ ...companyInfo, required_hours: e.target.value })}
                              required
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  <div className="payroll-controls-right">
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={() => { loadDashboardData(); setSettingsAlert({ text: '', type: '' }); }}
                    >
                      Reset
                    </button>
                    <button
                      type="submit"
                      className="btn-solid-primary"
                      disabled={settingsSaving}
                    >
                      {settingsSaving ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </div>

                {/* Top 4 KPI Cards (Exact Payroll Proportions) */}
                <div className="payroll-kpi-grid">
                  {isClassroomMode ? (
                    <>
                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Subjects Configured</span>
                          <span className="payroll-kpi-val">{classroomSubjects.length}</span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Today&apos;s Lectures</span>
                          <span className="payroll-kpi-val">{classroomStats?.todays_lectures ?? todayLectures.length}</span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Classroom Radius</span>
                          <span className="payroll-kpi-val">{companyInfo.geofence_radius || 25}m</span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Security Locks</span>
                          <div>
                            <span className={`payroll-status-badge ${companyInfo.geofence_enabled || companyInfo.ip_verification_enabled ? 'approved' : 'calculated'}`}>
                              {companyInfo.geofence_enabled || companyInfo.ip_verification_enabled ? 'Enforced' : 'Standard'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </>
                  ) : isCollege ? (
                    <>
                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Class Start</span>
                          <span className="payroll-kpi-val">{formatShiftTime(companyInfo.check_in_time)}</span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Class End</span>
                          <span className="payroll-kpi-val">{formatShiftTime(companyInfo.check_out_time)}</span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Classroom Radius</span>
                          <span className="payroll-kpi-val">{companyInfo.geofence_radius || 25}m</span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Security Locks</span>
                          <div>
                            <span className={`payroll-status-badge ${companyInfo.geofence_enabled || companyInfo.ip_verification_enabled ? 'approved' : 'calculated'}`}>
                              {companyInfo.geofence_enabled || companyInfo.ip_verification_enabled ? 'Enforced' : 'Standard'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Daily Shift Target</span>
                          <span className="payroll-kpi-val">{companyInfo.required_hours || '8.0'} hrs</span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Shift Window</span>
                          <span className="payroll-kpi-val" style={{ fontSize: '1.15rem' }}>
                            {formatShiftTime(companyInfo.check_in_time)} – {formatShiftTime(companyInfo.check_out_time)}
                          </span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Paid Leaves / Month</span>
                          <span className="payroll-kpi-val">{companyInfo.leaves_per_month || '2'} Days</span>
                        </div>
                      </div>

                      <div className="payroll-kpi-card">
                        <div className="payroll-kpi-info">
                          <span className="payroll-kpi-label">Security Policy</span>
                          <div>
                            <span className={`payroll-status-badge ${companyInfo.geofence_enabled || companyInfo.ip_verification_enabled ? 'approved' : 'calculated'}`}>
                              {companyInfo.geofence_enabled || companyInfo.ip_verification_enabled ? 'Enforced' : 'Standard'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* SUB-TAB 1: SUBJECTS (Classroom) OR SHIFT / CLASS TIMINGS TABLE */}
                {settingsSubTab === 'shift' && (
                  isClassroomMode ? (
                    <div className="modern-card">
                      <div className="card-header-flex" style={{ flexWrap: 'wrap', gap: '12px' }}>
                        <div>
                          <h3 className="card-title">Department Subjects ({classroomSubjects.length})</h3>
                          <p className="card-subtitle">
                            Add subjects taught in this classroom/department for lecture-wise attendance tracking
                          </p>
                        </div>
                      </div>

                      <div className="payroll-filter-bar" style={{ marginBottom: '16px' }}>
                        <div className="payroll-controls-left" style={{ flexWrap: 'wrap', gap: '10px', flex: 1 }}>
                          <input
                            type="text"
                            className="payroll-input"
                            placeholder="Subject Name (e.g., DBMS) *"
                            value={newSubjectForm.name}
                            onChange={(e) => setNewSubjectForm({ ...newSubjectForm, name: e.target.value })}
                            style={{ minWidth: '180px' }}
                          />
                          <input
                            type="text"
                            className="payroll-input"
                            placeholder="Code (e.g., CS401)"
                            value={newSubjectForm.code}
                            onChange={(e) => setNewSubjectForm({ ...newSubjectForm, code: e.target.value })}
                            style={{ width: '130px' }}
                          />
                          <input
                            type="text"
                            className="payroll-input"
                            placeholder="Faculty Name (Optional)"
                            value={newSubjectForm.faculty_name}
                            onChange={(e) => setNewSubjectForm({ ...newSubjectForm, faculty_name: e.target.value })}
                            style={{ minWidth: '160px' }}
                          />
                          <button
                            type="button"
                            className="btn-solid-primary"
                            disabled={lectureBusy || !newSubjectForm.name.trim()}
                            onClick={handleAddClassroomSubject}
                          >
                            + Add Subject
                          </button>
                        </div>
                      </div>

                      <div className="table-responsive">
                        <table className="roster-table payroll-table">
                          <thead>
                            <tr>
                              <th>Subject Name</th>
                              <th>Code</th>
                              <th>Faculty</th>
                              <th style={{ textAlign: 'right' }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {classroomSubjects.map((sub) => (
                              <tr key={sub.id}>
                                <td><strong>{sub.name}</strong></td>
                                <td>{sub.code || '—'}</td>
                                <td>{sub.faculty_name || '—'}</td>
                                <td style={{ textAlign: 'right' }}>
                                  <button
                                    type="button"
                                    className="btn-outline"
                                    style={{ color: '#DC2626', borderColor: '#FECACA', padding: '4px 10px', fontSize: '0.78rem' }}
                                    onClick={() => handleDeleteClassroomSubject(sub.id, sub.name)}
                                  >
                                    Remove
                                  </button>
                                </td>
                              </tr>
                            ))}
                            {classroomSubjects.length === 0 && (
                              <tr>
                                <td colSpan="4" style={{ textAlign: 'center', padding: '24px 0', color: '#94A3B8' }}>
                                  No subjects added yet. Add your first subject above (e.g., DBMS, Operating Systems).
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>

                      <div className="payroll-filter-bar" style={{ marginTop: '16px', flexWrap: 'wrap', gap: '12px' }}>
                        <div className="payroll-controls-left" style={{ flexWrap: 'wrap', gap: '14px' }}>
                          <div className="payroll-control-group">
                            <label className="payroll-control-label">Min Attendance %:</label>
                            <input
                              type="number"
                              min="50"
                              max="100"
                              className="payroll-input"
                              style={{ width: '78px' }}
                              value={companyInfo.min_attendance_pct}
                              onChange={(e) => setCompanyInfo({ ...companyInfo, min_attendance_pct: e.target.value })}
                            />
                          </div>
                          <div className="payroll-control-group">
                            <label className="payroll-control-label">Eligibility Rule:</label>
                            <select
                              className="payroll-input"
                              style={{ minWidth: '230px', textAlign: 'left' }}
                              value={companyInfo.eligibility_mode}
                              onChange={(e) => setCompanyInfo({ ...companyInfo, eligibility_mode: e.target.value })}
                            >
                              <option value="individual">Each Subject Individual &gt;= {companyInfo.min_attendance_pct || 75}%</option>
                              <option value="overall">Overall Average Only &gt;= {companyInfo.min_attendance_pct || 75}%</option>
                            </select>
                          </div>
                          <div className="payroll-control-group">
                            <label className="payroll-control-label">Default Punch Window:</label>
                            <select
                              className="payroll-input"
                              style={{ minWidth: '165px', textAlign: 'left' }}
                              value={String(companyInfo.default_buffer_minutes ?? 0)}
                              onChange={(e) => setCompanyInfo({ ...companyInfo, default_buffer_minutes: Number(e.target.value) })}
                            >
                              <option value="0">Unlimited (No Lock)</option>
                              <option value="2">2 Minutes Buffer</option>
                              <option value="3">3 Minutes Buffer</option>
                              <option value="5">5 Minutes Buffer</option>
                              <option value="10">10 Minutes Buffer</option>
                            </select>
                          </div>
                        </div>
                        <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                          Click &quot;Save Settings&quot; above to apply threshold updates
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="modern-card">
                      <div className="card-header-flex">
                        <div>
                          <h3 className="card-title">
                            {isCollege ? 'Class Timings & Department Rules (2)' : 'Shift Timings & Attendance Rules (4)'}
                          </h3>
                          <p className="card-subtitle">
                            {isCollege
                              ? `Configure daily class window (${formatShiftTime(companyInfo.check_in_time)} – ${formatShiftTime(companyInfo.check_out_time)}) for student portals and classroom scanning`
                              : `Automated check-in window, required hours & paid leaves for ${formatShiftTime(companyInfo.check_in_time)} – ${formatShiftTime(companyInfo.check_out_time)}`}
                          </p>
                        </div>
                      </div>

                      <div className="table-responsive">
                        <table className="roster-table payroll-table">
                          <thead>
                            <tr>
                              <th>Policy Rule</th>
                              <th>Behavior Description</th>
                              <th style={{ textAlign: 'right' }}>Setting</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <td><strong>{isCollege ? 'Class Start Time' : 'Shift Start Time'}</strong></td>
                              <td style={{ color: '#64748B' }}>
                                {isCollege ? 'Daily lecture / campus start time for this department' : 'Daily office shift start time'}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <input
                                  type="time"
                                  className="payroll-input"
                                  value={companyInfo.check_in_time}
                                  onChange={(e) => setCompanyInfo({ ...companyInfo, check_in_time: e.target.value })}
                                  required
                                />
                              </td>
                            </tr>

                            <tr>
                              <td><strong>{isCollege ? 'Class End Time' : 'Shift End Time'}</strong></td>
                              <td style={{ color: '#64748B' }}>
                                {isCollege ? 'Daily lecture / campus closing time for this department' : 'Daily office shift end time'}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <input
                                  type="time"
                                  className="payroll-input"
                                  value={companyInfo.check_out_time}
                                  onChange={(e) => setCompanyInfo({ ...companyInfo, check_out_time: e.target.value })}
                                  required
                                />
                              </td>
                            </tr>

                            {!isCollege && (
                              <>
                                <tr>
                                  <td><strong>Required Hours / Day</strong></td>
                                  <td style={{ color: '#64748B' }}>Daily working hour benchmark for Full Day attendance</td>
                                  <td style={{ textAlign: 'right' }}>
                                    <input
                                      type="number"
                                      step="0.5"
                                      min="1"
                                      max="24"
                                      className="payroll-input"
                                      style={{ width: '90px' }}
                                      value={companyInfo.required_hours}
                                      onChange={(e) => setCompanyInfo({ ...companyInfo, required_hours: e.target.value })}
                                      required
                                    />
                                  </td>
                                </tr>

                                <tr>
                                  <td><strong>Paid Leaves / Month</strong></td>
                                  <td style={{ color: '#64748B' }}>Monthly paid leave balance allocated per member</td>
                                  <td style={{ textAlign: 'right' }}>
                                    <input
                                      type="number"
                                      min="0"
                                      max="31"
                                      className="payroll-input"
                                      style={{ width: '90px' }}
                                      value={companyInfo.leaves_per_month}
                                      onChange={(e) => setCompanyInfo({ ...companyInfo, leaves_per_month: e.target.value })}
                                      required
                                    />
                                  </td>
                                </tr>
                              </>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )
                )}

                {/* SUB-TAB 2: ORGANIZATION / DEPARTMENT & KIOSK PORTAL TABLE */}
                {settingsSubTab === 'kiosk' && (
                  <div className="modern-card">
                    <div className="card-header-flex">
                      <div>
                        <h3 className="card-title">
                          {isCollege ? 'Department Profile & Kiosk Portal (5)' : 'Organization Profile & Kiosk Portal (5)'}
                        </h3>
                        <p className="card-subtitle">
                          {isCollege
                            ? 'Manage department contact details, student portal link slug, and 6-digit access code'
                            : 'Manage tenant contact metadata, dedicated kiosk link slug, and 6-digit access code'}
                        </p>
                      </div>
                    </div>

                    <div className="table-responsive">
                      <table className="roster-table payroll-table">
                        <thead>
                          <tr>
                            <th>Field</th>
                            <th>Details</th>
                            <th style={{ textAlign: 'right' }}>Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td><strong>{isCollege ? 'Campus / Department Address' : 'Office / Campus Address'}</strong></td>
                            <td style={{ color: '#64748B' }}>Primary location address displayed on records</td>
                            <td style={{ textAlign: 'right' }}>
                              <input
                                type="text"
                                className="payroll-input"
                                style={{ width: '280px', textAlign: 'left' }}
                                value={companyInfo.address}
                                onChange={(e) => setCompanyInfo({ ...companyInfo, address: e.target.value })}
                                placeholder="Enter full address"
                              />
                            </td>
                          </tr>

                          <tr>
                            <td><strong>Contact Phone</strong></td>
                            <td style={{ color: '#64748B' }}>
                              {isCollege ? 'HOD or department coordinator phone number' : 'Administrator or reception support phone number'}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <input
                                type="text"
                                className="payroll-input"
                                style={{ width: '220px', textAlign: 'left' }}
                                value={companyInfo.contact}
                                onChange={(e) => setCompanyInfo({ ...companyInfo, contact: e.target.value })}
                                placeholder="+91 98765 43210"
                              />
                            </td>
                          </tr>

                          <tr>
                            <td><strong>Support Email</strong></td>
                            <td style={{ color: '#64748B' }}>
                              {isCollege ? 'Official department email for notifications' : 'Official email for organization notifications'}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <input
                                type="email"
                                className="payroll-input"
                                style={{ width: '220px', textAlign: 'left' }}
                                value={companyInfo.email}
                                onChange={(e) => setCompanyInfo({ ...companyInfo, email: e.target.value })}
                                placeholder={isCollege ? 'hod@college.edu' : 'admin@company.com'}
                              />
                            </td>
                          </tr>

                          <tr>
                            <td><strong>Dedicated Portal URL Slug</strong></td>
                            <td style={{ color: '#64748B' }}>Public portal link: <code style={{ color: '#6857DF' }}>/kiosk/{kioskInfo.slug || 'org'}</code></td>
                            <td style={{ textAlign: 'right' }}>
                              <input
                                type="text"
                                className="payroll-input"
                                style={{ width: '220px', textAlign: 'left' }}
                                value={kioskInfo.slug}
                                onChange={(e) => setKioskInfo({ ...kioskInfo, slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })}
                                placeholder="your-org"
                              />
                            </td>
                          </tr>

                          <tr>
                            <td><strong>Kiosk PIN (6 Digits)</strong></td>
                            <td style={{ color: '#64748B' }}>
                              {isCollege ? 'Access code shared with students and classroom portals' : 'Access code shared with tablets and member self-signup'}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                <input
                                  type="text"
                                  maxLength="6"
                                  className="payroll-input"
                                  style={{ width: '130px', letterSpacing: '2px' }}
                                  value={kioskInfo.kiosk_pin}
                                  onChange={(e) => setKioskInfo({ ...kioskInfo, kiosk_pin: e.target.value.replace(/\D/g, '') })}
                                  placeholder="123456"
                                />
                                <button
                                  type="button"
                                  onClick={handleRegeneratePin}
                                  disabled={regeneratingPin}
                                  className="payroll-btn-action edit-salary"
                                >
                                  {regeneratingPin ? '...' : 'Regen'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* SUB-TAB 3: LOCATION & WI-FI SECURITY TABLE */}
                {settingsSubTab === 'security' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div className="modern-card">
                      <div className="card-header-flex">
                        <div>
                          <h3 className="card-title">
                            {isCollege ? 'Classroom Geofencing & Campus Wi-Fi Lock (5)' : 'Geofencing & Office Wi-Fi Lock (5)'}
                          </h3>
                          <p className="card-subtitle">
                            GPS perimeter & IP verification rules {adminLocMsg ? `• ✓ ${adminLocMsg}` : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={handleDetectAdminLocation}
                          disabled={detectingAdminLoc}
                          className="btn-outline"
                        >
                          {detectingAdminLoc ? 'Detecting GPS...' : 'Detect Current Location'}
                        </button>
                      </div>

                      <div className="table-responsive">
                        <table className="roster-table payroll-table">
                          <thead>
                            <tr>
                              <th>Security Rule</th>
                              <th>Policy Details</th>
                              <th style={{ textAlign: 'right' }}>Configuration</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <td><strong>GPS Geofencing Check</strong></td>
                              <td style={{ color: '#64748B' }}>
                                {isCollege
                                  ? 'Reject student phone scans outside registered classroom/campus radius'
                                  : 'Reject member scans outside registered office radius'}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <CustomPayrollSelect
                                  minWidth="150px"
                                  value={companyInfo.geofence_enabled ? 1 : 0}
                                  options={[
                                    { value: 0, label: 'Disabled' },
                                    { value: 1, label: 'Enforced' }
                                  ]}
                                  onChange={(val) => setCompanyInfo({ ...companyInfo, geofence_enabled: Boolean(val) })}
                                />
                              </td>
                            </tr>

                            <tr>
                              <td><strong>{isCollege ? 'Campus Coordinates (Lat / Lng)' : 'Office Coordinates (Lat / Lng)'}</strong></td>
                              <td style={{ color: '#64748B' }}>Center GPS coordinates for perimeter calculation</td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                  <input
                                    type="text"
                                    className="payroll-input"
                                    style={{ width: '125px' }}
                                    value={companyInfo.latitude || ''}
                                    onChange={(e) => setCompanyInfo({ ...companyInfo, latitude: e.target.value })}
                                    placeholder="Latitude"
                                  />
                                  <input
                                    type="text"
                                    className="payroll-input"
                                    style={{ width: '125px' }}
                                    value={companyInfo.longitude || ''}
                                    onChange={(e) => setCompanyInfo({ ...companyInfo, longitude: e.target.value })}
                                    placeholder="Longitude"
                                  />
                                </div>
                              </td>
                            </tr>

                            <tr>
                              <td><strong>{isCollege ? 'Allowed Classroom / Wing Radius' : 'Allowed Perimeter Radius'}</strong></td>
                              <td style={{ color: '#64748B' }}>Maximum permitted GPS radius around coordinates</td>
                              <td style={{ textAlign: 'right' }}>
                                <CustomPayrollSelect
                                  minWidth="195px"
                                  value={Number(companyInfo.geofence_radius || (isCollege ? 25 : 100))}
                                  options={isCollege
                                    ? [
                                      { value: 15, label: '15m (Tight Room)' },
                                      { value: 25, label: '25m (Classroom / Wing)' },
                                      { value: 50, label: '50m (Department Block)' },
                                      { value: 100, label: '100m (Campus Zone)' }
                                    ]
                                    : [
                                      { value: 50, label: '50m (Strict Building)' },
                                      { value: 100, label: '100m (Standard)' },
                                      { value: 250, label: '250m (Large Office)' },
                                      { value: 500, label: '500m (Large Campus)' }
                                    ]}
                                  onChange={(val) => setCompanyInfo({ ...companyInfo, geofence_radius: Number(val) })}
                                />
                              </td>
                            </tr>

                            <tr>
                              <td><strong>{isCollege ? 'Campus Wi-Fi IP Lock' : 'Office Wi-Fi IP Lock'}</strong></td>
                              <td style={{ color: '#64748B' }}>
                                {isCollege
                                  ? 'Allow scans only from authorized campus broadband IP'
                                  : 'Allow punches only from authorized office broadband IP'}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <CustomPayrollSelect
                                  minWidth="150px"
                                  value={companyInfo.ip_verification_enabled ? 1 : 0}
                                  options={[
                                    { value: 0, label: 'Disabled' },
                                    { value: 1, label: 'Enforced' }
                                  ]}
                                  onChange={(val) => setCompanyInfo({ ...companyInfo, ip_verification_enabled: Boolean(val) })}
                                />
                              </td>
                            </tr>

                            <tr>
                              <td><strong>Authorized Public IP</strong></td>
                              <td style={{ color: '#64748B' }}>
                                {companyInfo.current_detected_ip
                                  ? <>Detected: <strong style={{ fontFamily: 'monospace', color: '#0F172A' }}>{companyInfo.current_detected_ip}</strong></>
                                  : 'Authorized IPv4 / CIDR address'}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                  <input
                                    type="text"
                                    className="payroll-input"
                                    style={{ width: '165px', textAlign: 'left' }}
                                    value={companyInfo.office_ip || ''}
                                    onChange={(e) => setCompanyInfo({ ...companyInfo, office_ip: e.target.value })}
                                    placeholder="e.g. 103.21.124.89"
                                  />
                                  {companyInfo.current_detected_ip && (
                                    <button
                                      type="button"
                                      onClick={() => setCompanyInfo({ ...companyInfo, office_ip: companyInfo.current_detected_ip, ip_verification_enabled: true })}
                                      className="payroll-btn-action edit-salary"
                                    >
                                      Use My IP
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {isClassroomMode && (
                      <div className="modern-card">
                        <div className="card-header-flex" style={{ flexWrap: 'wrap', gap: '10px' }}>
                          <div>
                            <h3 className="card-title">Saved Rooms, Labs & Campus Zones ({classroomLocations.length})</h3>
                            <p className="card-subtitle">
                              Add multiple rooms or practical labs so faculty can switch lecture locations without breaking student GPS
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleDetectRoomLocation}
                            disabled={detectingRoomLoc}
                            className="btn-outline"
                          >
                            {detectingRoomLoc ? 'Capturing...' : 'Capture Current GPS'}
                          </button>
                        </div>

                        <div className="payroll-filter-bar" style={{ marginBottom: '16px' }}>
                          <div className="payroll-controls-left" style={{ flexWrap: 'wrap', gap: '10px', flex: 1 }}>
                            <input
                              type="text"
                              className="payroll-input"
                              placeholder="Room / Lab Name (e.g., CS Lab 1) *"
                              value={newLocationForm.name}
                              onChange={(e) => setNewLocationForm({ ...newLocationForm, name: e.target.value })}
                              style={{ minWidth: '190px', textAlign: 'left' }}
                            />
                            <input
                              type="text"
                              className="payroll-input"
                              placeholder="Latitude *"
                              value={newLocationForm.latitude}
                              onChange={(e) => setNewLocationForm({ ...newLocationForm, latitude: e.target.value })}
                              style={{ width: '115px' }}
                            />
                            <input
                              type="text"
                              className="payroll-input"
                              placeholder="Longitude *"
                              value={newLocationForm.longitude}
                              onChange={(e) => setNewLocationForm({ ...newLocationForm, longitude: e.target.value })}
                              style={{ width: '115px' }}
                            />
                            <select
                              className="payroll-input"
                              value={newLocationForm.radius}
                              onChange={(e) => setNewLocationForm({ ...newLocationForm, radius: Number(e.target.value) })}
                            >
                              <option value={15}>15m</option>
                              <option value={25}>25m</option>
                              <option value={30}>30m</option>
                              <option value={50}>50m</option>
                              <option value={100}>100m</option>
                            </select>
                            <button
                              type="button"
                              className="btn-solid-primary"
                              disabled={lectureBusy || !newLocationForm.name.trim() || !newLocationForm.latitude || !newLocationForm.longitude}
                              onClick={handleAddClassroomLocation}
                            >
                              + Save Room
                            </button>
                          </div>
                        </div>

                        <div className="table-responsive">
                          <table className="roster-table payroll-table">
                            <thead>
                              <tr>
                                <th>Room / Lab Name</th>
                                <th>Coordinates</th>
                                <th>Radius</th>
                                <th style={{ textAlign: 'right' }}>Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {classroomLocations.map((loc) => (
                                <tr key={loc.id}>
                                  <td>
                                    <strong>{loc.name}</strong>
                                    {loc.is_shared && (
                                      <span className="dept-pill" style={{ marginLeft: '8px', fontSize: '0.72rem' }}>Campus Shared</span>
                                    )}
                                  </td>
                                  <td style={{ fontFamily: 'monospace', fontSize: '0.82rem', color: '#475569' }}>
                                    {Number(loc.latitude).toFixed(5)}, {Number(loc.longitude).toFixed(5)}
                                  </td>
                                  <td>{loc.radius}m</td>
                                  <td style={{ textAlign: 'right' }}>
                                    {!loc.is_shared ? (
                                      <button
                                        type="button"
                                        className="btn-outline"
                                        style={{ color: '#DC2626', borderColor: '#FECACA', padding: '4px 10px', fontSize: '0.78rem' }}
                                        onClick={() => handleDeleteClassroomLocation(loc.id, loc.name)}
                                      >
                                        Remove
                                      </button>
                                    ) : (
                                      <span style={{ fontSize: '0.78rem', color: '#94A3B8' }}>Inherited</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                              {classroomLocations.length === 0 && (
                                <tr>
                                  <td colSpan="4" style={{ textAlign: 'center', padding: '20px 0', color: '#94A3B8' }}>
                                    No additional rooms/labs saved yet. Add labs or seminar halls above to switch rooms at lecture start.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </form>
          )}
        </div>
      </main>

      {/* ==========================================================================
          MODAL 1: ADD USER (20-FRAME BURST CAMERA ENROLLMENT)
          ========================================================================== */}
      {showAddUserModal && (
        <div className="modern-modal-overlay" onClick={() => !enrollCapturing && setShowAddUserModal(false)}>
          <div className="modern-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="card-header-flex">
              <div>
                <h3 className="card-title">Enroll Student (20-Frame Burst)</h3>
                <p className="card-subtitle">Captures 20 camera frames to build high-accuracy 128-d embeddings</p>
              </div>
              <button
                className="icon-btn"
                style={{ width: '32px', height: '32px' }}
                onClick={() => !enrollCapturing && setShowAddUserModal(false)}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleEnrollSubmit}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: '600', marginBottom: '6px', color: '#0F172A' }}>
                  Student Full Name:
                </label>
                <input
                  type="text"
                  placeholder="Enter student name (e.g. John Doe)"
                  value={enrollName}
                  onChange={(e) => setEnrollName(e.target.value)}
                  disabled={enrollCapturing}
                  required
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    fontSize: '0.9rem',
                    outline: 'none'
                  }}
                />
              </div>

              <div style={{ position: 'relative', borderRadius: '12px', overflow: 'hidden', background: '#000', marginBottom: '14px' }}>
                <video ref={enrollVideoRef} width="100%" height="240" autoPlay playsInline muted style={{ display: 'block' }} />
                <div className="face-target-guide" style={{ width: '130px', height: '130px' }} />
                <canvas ref={enrollCanvasRef} style={{ display: 'none' }} />
              </div>

              {enrollCapturing && (
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginBottom: '6px', color: '#5B50E5', fontWeight: '600' }}>
                    <span>Capturing Biometric Burst...</span>
                    <span>{enrollProgress} / 20</span>
                  </div>
                  <div style={{ width: '100%', height: '8px', background: '#F1F5F9', borderRadius: '4px', overflow: 'hidden' }}>
                    <div style={{ width: `${(enrollProgress / 20) * 100}%`, height: '100%', background: '#5B50E5', transition: 'width 0.2s linear' }}></div>
                  </div>
                </div>
              )}

              {enrollMsg.text && (
                <div style={{ marginBottom: '14px', padding: '10px', borderRadius: '8px', fontSize: '0.85rem', backgroundColor: enrollMsg.isError ? '#FEF2F2' : '#ECFDF5', color: enrollMsg.isError ? '#EF4444' : '#10B981' }}>
                  {enrollMsg.text}
                </div>
              )}

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setShowAddUserModal(false)}
                  disabled={enrollCapturing}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-solid-primary"
                  disabled={enrollCapturing || !enrollName.trim()}
                >
                  {enrollCapturing ? 'Processing Burst...' : 'Start 20-Frame Capture'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==========================================================================
          MODAL 3: CHECK-IN SNAPSHOT PROOF PREVIEW
          ========================================================================== */}
      {modalImage && (
        <div className="modern-modal-overlay" onClick={() => setModalImage(null)}>
          <div className="modern-modal-dialog" style={{ textAlign: 'center', maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <h3 className="card-title" style={{ marginBottom: '12px' }}>Check-In Snapshot Proof</h3>
            <img
              src={modalImage}
              alt="Check-in Snapshot"
              style={{ width: '100%', borderRadius: '12px', border: '1px solid #EEF2F6', marginBottom: '16px' }}
            />
            <button
              className="btn-outline"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => setModalImage(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* ==========================================================================
          MODAL 4: ATTENDIFY BRANDED PRINTABLE PAYSLIP MODAL
          ========================================================================== */}
      {showPayslipModal && selectedPayslip && (
        <div className="payslip-modal-overlay" onClick={() => setShowPayslipModal(false)}>
          <div className="payslip-modal-card" onClick={(e) => e.stopPropagation()}>
            {/* Top Toolbar (Hidden on Print) */}
            <div className="payslip-modal-actions-top">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6857DF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
                <span>Attendify Verified Payslip</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <button
                  type="button"
                  className="btn-solid-primary"
                  style={{ padding: '7px 14px', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  onClick={() => window.print()}
                  title="Print or Save as PDF"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="6 9 6 2 18 2 18 9" />
                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                    <rect x="6" y="14" width="12" height="8" />
                  </svg>
                  Print / Save PDF
                </button>

                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: '32px', height: '32px' }}
                  onClick={() => setShowPayslipModal(false)}
                  title="Close preview"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Printable Payslip Sheet */}
            <div className="payslip-sheet">
              {/* Header */}
              <div className="payslip-sheet-header">
                <div className="payslip-brand-col">
                  <div className="payslip-brand-mark">
                    A
                  </div>
                  <div>
                    <div className="payslip-brand-title">
                      {selectedPayslip.company_name || 'Attendify Technologies'}
                    </div>
                    <div className="payslip-brand-sub">
                      Automated Biometric Attendance & Payroll Reconciliation
                    </div>
                  </div>
                </div>

                <div className="payslip-sheet-title-col">
                  <div className="payslip-badge-title">Salary Payslip</div>
                  <div className="payslip-period-text">
                    {getMonthName(selectedPayslip.month).toUpperCase()} {selectedPayslip.year}
                  </div>
                </div>
              </div>

              {/* Details Grid */}
              <div className="payslip-details-grid">
                <div className="payslip-detail-item">
                  <span className="payslip-detail-label">Employee Name</span>
                  <span className="payslip-detail-value">{selectedPayslip.user_name}</span>
                </div>

                <div className="payslip-detail-item">
                  <span className="payslip-detail-label">Organization</span>
                  <span className="payslip-detail-value">{selectedPayslip.company_name || 'Attendify Tenant'}</span>
                </div>

                <div className="payslip-detail-item">
                  <span className="payslip-detail-label">Pay Period</span>
                  <span className="payslip-detail-value">
                    01 {getMonthName(selectedPayslip.month).substring(0, 3)} - {selectedPayslip.working_days} {getMonthName(selectedPayslip.month).substring(0, 3)} {selectedPayslip.year}
                  </span>
                </div>

                <div className="payslip-detail-item">
                  <span className="payslip-detail-label">Issue Date</span>
                  <span className="payslip-detail-value">{selectedPayslip.date_generated}</span>
                </div>
              </div>

              {/* Attendance Strip */}
              <div className="payslip-attendance-strip">
                <div className="payslip-att-col">
                  <div className="payslip-att-col-lbl">Total Working Days</div>
                  <div className="payslip-att-col-val">{selectedPayslip.working_days}</div>
                </div>
                <div className="payslip-att-col">
                  <div className="payslip-att-col-lbl">Days Present</div>
                  <div className="payslip-att-col-val" style={{ color: '#15803D' }}>
                    {selectedPayslip.present_days}
                  </div>
                </div>
                <div className="payslip-att-col">
                  <div className="payslip-att-col-lbl">Half Days</div>
                  <div className="payslip-att-col-val" style={{ color: '#D97706' }}>
                    {selectedPayslip.half_days}
                  </div>
                </div>
                <div className="payslip-att-col">
                  <div className="payslip-att-col-lbl">Absent (LOP) Days</div>
                  <div className="payslip-att-col-val" style={{ color: '#EF4444' }}>
                    {selectedPayslip.absent_days}
                  </div>
                </div>
              </div>

              {/* Breakdown Grid: Earnings vs Deductions */}
              <div className="payslip-breakdown-grid">
                {/* Left: Earnings */}
                <div className="payslip-col-box">
                  <div className="payslip-col-head">Earnings Breakdown</div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">Base Monthly Salary</span>
                    <span className="payslip-col-row-val">{formatCurrency(selectedPayslip.base_salary)}</span>
                  </div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">HRA & Allowances</span>
                    <span className="payslip-col-row-val">₹0.00</span>
                  </div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">Performance Bonus</span>
                    <span className="payslip-col-row-val">₹0.00</span>
                  </div>
                  <div className="payslip-col-row total-row">
                    <span>Total Gross Earnings</span>
                    <span>{formatCurrency(selectedPayslip.base_salary)}</span>
                  </div>
                </div>

                {/* Right: Deductions */}
                <div className="payslip-col-box">
                  <div className="payslip-col-head">Deductions Breakdown</div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">Loss of Pay (Absenteeism)</span>
                    <span className="payslip-col-row-val" style={{ color: '#EF4444' }}>
                      {selectedPayslip.lop_deduction > 0 ? `-${formatCurrency(selectedPayslip.lop_deduction)}` : '₹0.00'}
                    </span>
                  </div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">Professional Tax</span>
                    <span className="payslip-col-row-val">₹0.00</span>
                  </div>
                  <div className="payslip-col-row">
                    <span className="payslip-col-row-label">Statutory Provident Fund</span>
                    <span className="payslip-col-row-val">₹0.00</span>
                  </div>
                  <div className="payslip-col-row total-row">
                    <span>Total Deductions</span>
                    <span style={{ color: '#EF4444' }}>
                      -{formatCurrency(selectedPayslip.lop_deduction)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Net Payable Highlight Card */}
              <div className="payslip-net-box">
                <div>
                  <div className="payslip-net-label">Net Disbursed Pay</div>
                  <div className="payslip-net-note">
                    Verified through facial biometric attendance audit logs
                  </div>
                </div>
                <div className="payslip-net-amount">
                  {formatCurrency(selectedPayslip.net_pay)}
                </div>
              </div>

              {/* Signatures & Verification */}
              <div className="payslip-footer-signatures">
                <div className="payslip-sig-box">
                  <div className="payslip-sig-line"></div>
                  <div className="payslip-sig-label">Employee Signature</div>
                </div>

                <div className="payslip-sig-box">
                  <div className="payslip-sig-line"></div>
                  <div className="payslip-sig-label">Authorized Signatory</div>
                </div>
              </div>

              <div className="payslip-computer-gen">
                This is a digitally generated document approved via Attendify Biometric Cloud. No physical signature is required.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==========================================================================
          MODAL 5: EDIT STAFF SALARY & ROLE
          ========================================================================== */}
      {salaryEditModal.open && (
        <div
          className="modern-modal-overlay"
          onClick={() => !salaryEditModal.saving && setSalaryEditModal({ open: false, userName: '', designation: 'Staff Member', baseSalary: 25000, saving: false })}
        >
          <div className="modern-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="card-header-flex">
              <div>
                <h3 className="card-title">Edit Staff Compensation</h3>
                <p className="card-subtitle">
                  Update role and monthly salary for <strong>{salaryEditModal.userName}</strong>
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                style={{ width: '32px', height: '32px' }}
                onClick={() => setSalaryEditModal({ open: false, userName: '', designation: 'Staff Member', baseSalary: 25000, saving: false })}
                disabled={salaryEditModal.saving}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSaveSalary} style={{ marginTop: '16px' }}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Designation / Role:
                </label>
                <input
                  type="text"
                  className="modern-input"
                  value={salaryEditModal.designation}
                  onChange={(e) => setSalaryEditModal({ ...salaryEditModal, designation: e.target.value })}
                  placeholder="e.g. Senior Faculty, Lab Assistant, Office Staff"
                  required
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.92rem' }}
                />
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                  Monthly Base Salary (₹):
                </label>
                <input
                  type="number"
                  min="0"
                  step="500"
                  className="modern-input"
                  value={salaryEditModal.baseSalary}
                  onChange={(e) => setSalaryEditModal({ ...salaryEditModal, baseSalary: Math.max(0, parseFloat(e.target.value) || 0) })}
                  required
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '1rem', fontWeight: 600 }}
                />
                <div style={{ marginTop: '6px', fontSize: '0.78rem', color: '#64748B' }}>
                  Daily rate equivalent: ~{formatCurrency(salaryEditModal.baseSalary / 26)} / day (standard 26 working days)
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setSalaryEditModal({ open: false, userName: '', designation: 'Staff Member', baseSalary: 25000, saving: false })}
                  disabled={salaryEditModal.saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-solid-primary"
                  disabled={salaryEditModal.saving}
                >
                  {salaryEditModal.saving ? 'Updating...' : 'Save Compensation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==========================================================================
          MODAL 6: ADD STAFF TO PAYROLL
          ========================================================================== */}
      {addStaffModal.open && (
        <div
          className="modern-modal-overlay"
          onClick={() => !addStaffModal.saving && setAddStaffModal({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false })}
        >
          <div className="modern-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="card-header-flex">
              <div>
                <h3 className="card-title">+ Add Staff to Payroll</h3>
                <p className="card-subtitle">
                  Pick an enrolled member to put on active payroll and set their salary
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                style={{ width: '32px', height: '32px' }}
                onClick={() => setAddStaffModal({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false })}
                disabled={addStaffModal.saving}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {availablePayrollUsers.length === 0 ? (
              <div style={{ padding: '24px 0', textAlign: 'center' }}>
                <p style={{ color: '#64748B', fontSize: '0.9rem', marginBottom: '16px' }}>
                  All registered members are already configured on payroll.
                </p>
                <p style={{ color: '#94A3B8', fontSize: '0.82rem', marginBottom: '20px' }}>
                  To add a new employee or staff member, enroll them first using the "+ Enroll Student/Member" face scan button.
                </p>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setAddStaffModal({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false })}
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleAddStaff} style={{ marginTop: '16px' }}>
                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                    Select Enrolled Member:
                  </label>
                  <select
                    className="modern-input"
                    value={addStaffModal.userName}
                    onChange={(e) => setAddStaffModal({ ...addStaffModal, userName: e.target.value })}
                    required
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.92rem', background: '#FFFFFF' }}
                  >
                    <option value="" disabled>-- Choose a registered member --</option>
                    {availablePayrollUsers.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                    Designation / Role:
                  </label>
                  <input
                    type="text"
                    className="modern-input"
                    value={addStaffModal.designation}
                    onChange={(e) => setAddStaffModal({ ...addStaffModal, designation: e.target.value })}
                    placeholder="e.g. Senior Faculty, Lab Assistant, Office Staff"
                    required
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.92rem' }}
                  />
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                    {['Faculty', 'Office Staff', 'Admin', 'Lab Assistant', 'Intern'].map((role) => (
                      <button
                        key={role}
                        type="button"
                        onClick={() => setAddStaffModal({ ...addStaffModal, designation: role })}
                        style={{
                          fontSize: '0.72rem',
                          padding: '2px 8px',
                          borderRadius: '12px',
                          border: '1px solid #E2E8F0',
                          background: '#F8FAFC',
                          color: '#475569',
                          cursor: 'pointer'
                        }}
                      >
                        {role}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                    Monthly Base Salary (₹):
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="500"
                    className="modern-input"
                    value={addStaffModal.baseSalary}
                    onChange={(e) => setAddStaffModal({ ...addStaffModal, baseSalary: Math.max(0, parseFloat(e.target.value) || 0) })}
                    required
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '1rem', fontWeight: 600 }}
                  />
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                    {[15000, 25000, 35000, 50000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setAddStaffModal({ ...addStaffModal, baseSalary: amt })}
                        style={{
                          fontSize: '0.72rem',
                          padding: '2px 8px',
                          borderRadius: '12px',
                          border: '1px solid #E2E8F0',
                          background: '#F8FAFC',
                          color: '#475569',
                          cursor: 'pointer'
                        }}
                      >
                        ₹{amt.toLocaleString('en-IN')}
                      </button>
                    ))}
                  </div>
                  <div style={{ marginTop: '6px', fontSize: '0.78rem', color: '#64748B' }}>
                    Daily rate equivalent: ~{formatCurrency(addStaffModal.baseSalary / 26)} / day (standard 26 working days)
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => setAddStaffModal({ open: false, userName: '', designation: 'Faculty / Staff', baseSalary: 25000, saving: false })}
                    disabled={addStaffModal.saving}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-solid-primary"
                    disabled={addStaffModal.saving || !addStaffModal.userName}
                  >
                    {addStaffModal.saving ? 'Adding...' : 'Save & Add to Payroll'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==========================================================================
          MODAL: ATTENDANCE SUCCESS ANIMATED VERIFICATION POPUP
          ========================================================================== */}
      {attendanceSuccessModal && (
        <div className="attendance-popup-overlay" onClick={() => setAttendanceSuccessModal(null)}>
          <div className="attendance-popup-card" onClick={(e) => e.stopPropagation()}>
            <div className="attendance-tick-circle">
              <svg className="attendance-tick-svg" viewBox="0 0 52 52">
                <circle cx="26" cy="26" r="25" />
                <path d="M14 27l7 7 17-17" />
              </svg>
            </div>

            <div className={`attendance-popup-badge ${attendanceSuccessModal.type}`}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              {attendanceSuccessModal.type === 'checkout'
                ? 'Check-Out Verified'
                : attendanceSuccessModal.type === 'info'
                  ? 'Attendance Status'
                  : 'Check-In Verified'}
            </div>

            <h3 className="attendance-popup-name">{attendanceSuccessModal.name}</h3>

            {attendanceSuccessModal.time && (
              <div className="attendance-popup-time">
                Recorded at {formatTimeIST(attendanceSuccessModal.time)}
              </div>
            )}

            {attendanceSuccessModal.statusBadge && (
              <div style={{ marginBottom: '10px' }}>
                <span className="badge-status present" style={{ fontSize: '0.78rem', padding: '3px 10px' }}>
                  {attendanceSuccessModal.statusBadge}
                </span>
              </div>
            )}

            <p className="attendance-popup-msg">
              {attendanceSuccessModal.message}
            </p>

            <button
              type="button"
              className="btn-solid-primary"
              onClick={() => setAttendanceSuccessModal(null)}
              style={{ width: '100%', padding: '10px 20px', borderRadius: '12px', fontSize: '0.92rem' }}
            >
              Continue
            </button>

            <div className="attendance-popup-progress" />
          </div>
        </div>
      )}

      {editingBranch && (
        <div className="modal-overlay" onClick={() => !editBranchBusy && setEditingBranch(null)}>
          <div className="modal-content" style={{ maxWidth: '450px', width: '92%' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#0F172A' }}>
                  {isClassroomMode ? 'Edit Classroom Access' : isCollege ? 'Edit Department Access' : 'Edit Branch Details'}
                </h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '0.82rem', color: '#64748B' }}>
                  Update name, coordinator email, or reset shared login password without affecting student records
                </p>
              </div>
              <button
                type="button"
                disabled={editBranchBusy}
                onClick={() => setEditingBranch(null)}
                aria-label="Close modal"
                style={{ background: 'none', border: 'none', fontSize: '1.2rem', cursor: 'pointer', color: '#64748B' }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleUpdateBranch} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {editBranchError && (
                <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: '0.84rem', fontWeight: 500 }}>
                  {editBranchError}
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#64748B', marginBottom: '4px' }}>
                  Shared Login Username (Fixed)
                </label>
                <input
                  type="text"
                  readOnly
                  disabled
                  className="payroll-input"
                  style={{ width: '100%', textAlign: 'left', padding: '9px 12px', background: '#F8FAFC', color: '#475569' }}
                  value={editingBranch.username}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                  {isClassroomMode ? 'Classroom / Year Name *' : isCollege ? 'Department Name *' : 'Branch / Location Name *'}
                </label>
                <input
                  type="text"
                  required
                  className="payroll-input"
                  style={{ width: '100%', textAlign: 'left', padding: '9px 12px' }}
                  value={editingBranch.branch_name}
                  onChange={(e) => setEditingBranch({ ...editingBranch, branch_name: e.target.value })}
                  placeholder={isCollege ? 'e.g. CSE 3rd Year' : 'e.g. Pune Main Branch'}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                  {isCollege ? 'Coordinator / Recovery Email' : 'Manager / Recovery Email'}
                </label>
                <input
                  type="email"
                  className="payroll-input"
                  style={{ width: '100%', textAlign: 'left', padding: '9px 12px' }}
                  value={editingBranch.email}
                  onChange={(e) => setEditingBranch({ ...editingBranch, email: e.target.value })}
                  placeholder="coordinator@college.edu (optional)"
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                  New Shared Password (Optional)
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showEditBranchPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={6}
                    className="payroll-input"
                    style={{ width: '100%', textAlign: 'left', padding: '9px 44px 9px 12px' }}
                    value={editingBranch.new_password}
                    onChange={(e) => setEditingBranch({ ...editingBranch, new_password: e.target.value })}
                    placeholder="Leave blank to keep existing password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditBranchPassword((p) => !p)}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      fontSize: '0.76rem',
                      fontWeight: 600,
                      color: '#64748B',
                      cursor: 'pointer'
                    }}
                  >
                    {showEditBranchPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <div className="modal-footer" style={{ padding: '8px 0 0 0', marginTop: '4px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn-outline" onClick={() => setEditingBranch(null)} disabled={editBranchBusy}>
                  Cancel
                </button>
                <button type="submit" className="btn-solid-primary" disabled={editBranchBusy}>
                  {editBranchBusy ? 'Saving Changes...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ChangePasswordModal
        open={showChangePasswordModal}
        onClose={() => setShowChangePasswordModal(false)}
      />
    </div>
  );
}
