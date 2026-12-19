import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import api from '../../../services/api';
import { formatTimeIST, getLiveTimeIST } from '../../../utils/timeUtils';
import { getCurrentCoordinates } from '../../../utils/geoUtils';

const AdminContext = createContext(null);

export const TAB_TO_ROUTE = {
  branches: '/app/branches',
  overview: '/app/dashboard',
  attendance: '/app/attendance',
  'mark-attendance': '/app/mark-attendance',
  records: '/app/students',
  approvals: '/app/approvals',
  payroll: '/app/payroll',
  settings: '/app/settings',
};

export function toUrlSlug(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function getDeptUrlSlug(dept) {
  if (!dept) return '';
  return toUrlSlug(dept.code || dept.name || dept.id);
}

export function getClassUrlSlugs(cls, departmentsList = []) {
  if (!cls) return null;
  const dept = departmentsList.find((d) => String(d.id) === String(cls.department_id));
  const deptLabel = cls.department_code || dept?.code || cls.department_name || dept?.name || 'general';
  const classLabel = cls.academic_year
    ? `${cls.academic_year}${cls.section ? `-${cls.section}` : ''}`
    : (cls.branch_name || cls.slug || String(cls.id));
  return {
    deptSlug: toUrlSlug(deptLabel) || 'general',
    classSlug: toUrlSlug(classLabel) || String(cls.id),
  };
}

export function parseAppPathSegments(pathname) {
  const parts = String(pathname || '').split('/').filter(Boolean);
  if (parts[0] !== 'app') return { tab: 'overview', deptSlug: null, classSlug: null };
  const routeTab = parts[1] || 'dashboard';
  if (routeTab === 'branches') {
    const deptSlug = parts[2] ? decodeURIComponent(parts[2]).toLowerCase() : null;
    const classSlug = parts[3] ? decodeURIComponent(parts[3]).toLowerCase() : null;
    const subTab = parts[4] ? decodeURIComponent(parts[4]).toLowerCase() : '';
    if (!deptSlug || !classSlug) {
      return { tab: 'branches', deptSlug, classSlug: null };
    }
    let resolvedTab = 'overview';
    if (subTab === 'attendance') resolvedTab = 'attendance';
    else if (subTab === 'mark-attendance') resolvedTab = 'mark-attendance';
    else if (subTab === 'students' || subTab === 'records') resolvedTab = 'records';
    else if (subTab === 'approvals') resolvedTab = 'approvals';
    else if (subTab === 'settings') resolvedTab = 'settings';
    return { tab: resolvedTab, deptSlug, classSlug };
  }
  if (routeTab === 'attendance') return { tab: 'attendance', deptSlug: null, classSlug: null };
  if (routeTab === 'mark-attendance') return { tab: 'mark-attendance', deptSlug: null, classSlug: null };
  if (routeTab === 'students' || routeTab === 'records') return { tab: 'records', deptSlug: null, classSlug: null };
  if (routeTab === 'approvals') return { tab: 'approvals', deptSlug: null, classSlug: null };
  if (routeTab === 'payroll') return { tab: 'payroll', deptSlug: null, classSlug: null };
  if (routeTab === 'settings') return { tab: 'settings', deptSlug: null, classSlug: null };
  return { tab: 'overview', deptSlug: null, classSlug: null };
}

export function routePathToTab(pathname) {
  return parseAppPathSegments(pathname).tab;
}

const TAB_TO_CLASS_SUBPATH = {
  overview: '',
  attendance: '/attendance',
  'mark-attendance': '/mark-attendance',
  records: '/students',
  approvals: '/approvals',
  settings: '/settings',
};

export function AdminProvider({ children }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const isMasterAdmin = (user?.role === 'master_admin' || user?.account_type === 'multi_branch' || user?.details?.Role === 'master_admin' || user?.details?.['Account Type'] === 'multi_branch') &&
    !user?.parent_company_id && !user?.details?.['Parent Company ID'];
  const isChildTeacherAdmin = Boolean(
    !isMasterAdmin && (user?.parent_company_id || user?.details?.['Parent Company ID'])
  );
  const isCollege = (user?.organization_type || user?.details?.['Organization Type'] || 'corporate').toLowerCase() === 'college';
  const [classroomModeOverride, setClassroomModeOverride] = useState(null);
  const attendanceMode = (classroomModeOverride || user?.attendance_mode || user?.details?.['Attendance Mode'] || 'daily_shift').toLowerCase();
  const isClassroomMode = isCollege && attendanceMode === 'classroom';

  const [activeClassId, setActiveClassId] = useState(null);
  const [branchesLoaded, setBranchesLoaded] = useState(false);

  const activeTab = routePathToTab(location.pathname);

  useEffect(() => {
    const parsed = parseAppPathSegments(location.pathname);
    if (isMasterAdmin && !activeClassId && (location.pathname === '/app/dashboard' || (isCollege && location.pathname === '/app/attendance'))) {
      navigate('/app/branches', { replace: true });
    }
    if (isMasterAdmin && (parsed.tab === 'mark-attendance' || parsed.tab === 'settings')) {
      if (parsed.deptSlug && parsed.classSlug) {
        navigate(`/app/branches/${parsed.deptSlug}/${parsed.classSlug}`, { replace: true });
      } else {
        navigate('/app/branches', { replace: true });
      }
    }
    if (isCollege && location.pathname.startsWith('/app/payroll')) {
      navigate(isMasterAdmin && !activeClassId ? '/app/branches' : '/app/dashboard', { replace: true });
    }
  }, [isMasterAdmin, isCollege, activeClassId, location.pathname, navigate]);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Multi-Branch & College Department Hierarchy State
  const [branches, setBranches] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [unassignedClasses, setUnassignedClasses] = useState([]);
  const [hqData, setHqData] = useState(null);
  const [activeDeptDrillId, setActiveDeptDrillId] = useState(null);
  const [showAddDeptForm, setShowAddDeptForm] = useState(false);
  const [creatingDept, setCreatingDept] = useState(false);
  const [quickLaunchingDepts, setQuickLaunchingDepts] = useState(false);
  const [deptFormError, setDeptFormError] = useState('');
  const [deptForm, setDeptForm] = useState({
    name: '',
    code: '',
    years: ['1st Year', '2nd Year', '3rd Year', '4th Year'],
    section: ''
  });
  const resetDeptFormState = () => {
    setDeptForm({
      name: '',
      code: '',
      years: ['1st Year', '2nd Year', '3rd Year', '4th Year'],
      section: ''
    });
    setDeptFormError('');
  };

  // Per-Year Coordinator Credential Activation & Share State
  const [activatingCreds, setActivatingCreds] = useState(false);
  const [credError, setCredError] = useState('');
  const [activatedShareMap, setActivatedShareMap] = useState({});
  const [copiedActivatedId, setCopiedActivatedId] = useState('');

  const [showAddBranchForm, setShowAddBranchForm] = useState(false);
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [branchFormError, setBranchFormError] = useState('');
  const [branchShareData, setBranchShareData] = useState(null);
  const [copiedShareText, setCopiedShareText] = useState(false);
  const [selectedDeptFilter, setSelectedDeptFilter] = useState('all');
  const [selectedBranchFilter, setSelectedBranchFilter] = useState('all');
  const [showBranchPassword, setShowBranchPassword] = useState(false);
  const [branchForm, setBranchForm] = useState({
    branch_name: '',
    username: '',
    password: '',
    department_id: '',
    academic_year: '',
    section: ''
  });
  const resetBranchFormState = (presetDeptId = '') => {
    setShowBranchPassword(false);
    setBranchForm({
      branch_name: '',
      username: '',
      password: '',
      department_id: presetDeptId ? String(presetDeptId) : '',
      academic_year: '',
      section: ''
    });
  };
  const [editingBranch, setEditingBranch] = useState(null);
  const [editBranchBusy, setEditBranchBusy] = useState(false);
  const [editBranchError, setEditBranchError] = useState('');
  const [showEditBranchPassword, setShowEditBranchPassword] = useState(false);

  // Classroom Subject-Wise State
  const [classroomSubjects, setClassroomSubjects] = useState([]);
  const [activeLecture, setActiveLecture] = useState(null);
  const [todayLectures, setTodayLectures] = useState([]);
  const [classroomTodayRecords, setClassroomTodayRecords] = useState([]);
  const [classroomStats, setClassroomStats] = useState(null);
  const [classroomSummary, setClassroomSummary] = useState({
    subjects: [],
    subject_cards: [],
    students: [],
    total_lectures: 0,
    defaulter_count: 0,
    avg_attendance_pct: 0,
    min_attendance_pct: 75,
    eligibility_mode: 'individual'
  });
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
  const [classroomViewFilter, setClassroomViewFilter] = useState('all');
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);

  // Core Data States
  const [todayData, setTodayData] = useState(null);
  const [students, setStudents] = useState([]);
  const [historyRecords, setHistoryRecords] = useState([]);
  const [loading, setLoading] = useState(true);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [avatarErrors, setAvatarErrors] = useState({});

  // Corporate Date Roster & Regularization State
  const _istTodayIso = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const [selectedAttendanceDate, setSelectedAttendanceDate] = useState(_istTodayIso);
  const [dateRosterData, setDateRosterData] = useState(null);
  const [dateLoading, setDateLoading] = useState(false);
  const [regularizeModal, setRegularizeModal] = useState({
    open: false,
    name: '',
    companyId: '',
    date: '',
    checkinTime: '',
    checkoutTime: '',
    dayStatus: 'Full Day',
    saving: false,
    error: ''
  });

  // Modals & Settings Sub-Navigation
  const [modalImage, setModalImage] = useState(null);
  const [settingsSubTab, setSettingsSubTab] = useState('shift');
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsAlert, setSettingsAlert] = useState({ text: '', type: '' });
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [attendanceSuccessModal, setAttendanceSuccessModal] = useState(null);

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
    default_buffer_minutes: 0,
    grace_minutes: 30,
    half_day_min_hours: '3.5',
    min_checkout_cooldown: 15,
    strict_half_day_lock: false,
    missed_checkout_rule: 'half_day',
    block_after_shift_end: true,
    bypass_geofence_admin_kiosk: true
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

  // Add User 20-frame burst refs & states
  const enrollVideoRef = useRef(null);
  const enrollCanvasRef = useRef(null);
  const [enrollName, setEnrollName] = useState('');
  const [enrollStreamActive, setEnrollStreamActive] = useState(false);
  const [enrollCapturing, setEnrollCapturing] = useState(false);
  const [enrollProgress, setEnrollProgress] = useState(0);
  const [enrollMsg, setEnrollMsg] = useState({ text: '', isError: false });

  const [downloading, setDownloading] = useState(false);
  const [deletionRequests, setDeletionRequests] = useState([]);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [approvalBusyId, setApprovalBusyId] = useState(null);
  const [approvalNotice, setApprovalNotice] = useState({ text: '', type: '' });

  const loadBranches = async () => {
    try {
      const res = await api.getBranches();
      if (res?.branches) setBranches(res.branches);
      if (res?.departments) setDepartments(res.departments);
      if (res?.unassigned_classes) setUnassignedClasses(res.unassigned_classes);
      if (res?.hq) setHqData(res.hq);
      setBranchesLoaded(true);
      return res;
    } catch (e) {
      console.warn('Could not load branches:', e);
      setBranchesLoaded(true);
      return null;
    }
  };

  const activeClassObj = activeClassId
    ? branches.find((b) => String(b.id) === String(activeClassId)) || null
    : null;
  const isInsideClassWorkspace = Boolean(isMasterAdmin && isClassroomMode && activeClassObj);

  const setActiveTab = (tabKey) => {
    const baseRoute = TAB_TO_ROUTE[tabKey] || '/app/dashboard';
    let targetPath = baseRoute;
    if (tabKey !== 'branches' && activeClassObj) {
      const slugs = getClassUrlSlugs(activeClassObj, departments);
      if (slugs) {
        const subSuffix = TAB_TO_CLASS_SUBPATH[tabKey] ?? '';
        targetPath = `/app/branches/${slugs.deptSlug}/${slugs.classSlug}${subSuffix}`;
      }
    }
    if (location.pathname !== targetPath) {
      navigate(targetPath);
    }
  };

  const selectDepartmentView = (deptOrId) => {
    if (!deptOrId) {
      setActiveDeptDrillId(null);
      if (location.pathname !== '/app/branches') {
        navigate('/app/branches');
      }
      return;
    }
    const deptObj = typeof deptOrId === 'object'
      ? deptOrId
      : departments.find((d) => String(d.id) === String(deptOrId));
    const targetId = deptObj ? deptObj.id : deptOrId;
    setActiveDeptDrillId(targetId);
    const dSlug = deptObj ? getDeptUrlSlug(deptObj) : '';
    const targetPath = dSlug ? `/app/branches/${dSlug}` : '/app/branches';
    if (location.pathname !== targetPath) {
      navigate(targetPath);
    }
  };

  const getEffectiveClassBranchId = () => {
    if (activeClassId) return String(activeClassId);
    if (selectedBranchFilter && selectedBranchFilter !== 'all') return String(selectedBranchFilter);
    return '';
  };

  const getActiveScopeParam = (branchOverride = null, deptOverride = null) => {
    if (branchOverride === null && activeClassId) return String(activeClassId);
    const bVal = branchOverride !== null ? branchOverride : selectedBranchFilter;
    const dVal = deptOverride !== null ? deptOverride : selectedDeptFilter;
    if (bVal && bVal !== 'all') return bVal;
    if (isClassroomMode && dVal && dVal !== 'all') return `dept:${dVal}`;
    return '';
  };

  const loadClassroomData = async (branchIdParam = null) => {
    const bFilter = branchIdParam !== null
      ? (branchIdParam && branchIdParam !== 'all' ? branchIdParam : '')
      : getActiveScopeParam();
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

  const loadDashboardData = async (explicitBranchId = null) => {
    try {
      const targetClassScope = explicitBranchId !== null
        ? (explicitBranchId && explicitBranchId !== 'all' ? String(explicitBranchId) : '')
        : (activeClassId ? String(activeClassId) : '');
      const listScope = explicitBranchId !== null
        ? explicitBranchId
        : (activeClassId ? String(activeClassId) : (getActiveScopeParam() || 'all'));

      const [todayRes, studentsRes, settingsRes, kioskRes, delReqRes] = await Promise.all([
        api.getTodayAttendance(listScope === 'all' ? {} : listScope).catch(() => null),
        api.getStudents(listScope === 'all' ? {} : listScope).catch(() => ({ students: [] })),
        api.getCompanySettings(targetClassScope).catch(() => ({ settings: {} })),
        api.getKioskSettings(targetClassScope).catch(() => null),
        api.getDeletionRequests(listScope === 'all' ? {} : { branch_id: listScope }).catch(() => ({ requests: [], pending_count: 0 })),
      ]);

      if (todayRes) setTodayData(todayRes);
      if (studentsRes) setStudents(studentsRes.students || []);
      if (delReqRes) {
        setDeletionRequests(delReqRes.requests || []);
        setPendingApprovalsCount(Number(delReqRes.pending_count || 0));
      }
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
          default_buffer_minutes: s.default_buffer_minutes != null ? Number(s.default_buffer_minutes) : (s['Default Buffer Minutes'] != null ? Number(s['Default Buffer Minutes']) : 0),
          grace_minutes: s['Grace Minutes'] != null ? Number(s['Grace Minutes']) : 30,
          half_day_min_hours: s['Half Day Min Hours'] || '3.5',
          min_checkout_cooldown: s['Min Checkout Cooldown'] != null ? Number(s['Min Checkout Cooldown']) : 15,
          strict_half_day_lock: Boolean(s['Strict Half Day Lock']),
          missed_checkout_rule: s['Missed Checkout Rule'] || 'half_day',
          block_after_shift_end: s['Block After Shift End'] == null ? true : Boolean(s['Block After Shift End']),
          bypass_geofence_admin_kiosk: s['Bypass Geofence Admin Kiosk'] == null ? true : Boolean(s['Bypass Geofence Admin Kiosk'])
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
        await loadClassroomData(targetClassScope || getActiveScopeParam());
      }
    } catch (err) {
      console.error('Error loading panel data:', err);
    } finally {
      setLoading(false);
    }
  };

  const openClassWorkspace = async (classOrId, targetBaseRoute = '/app/dashboard') => {
    const cid = typeof classOrId === 'object' && classOrId !== null ? classOrId.id : classOrId;
    if (!cid) return;
    const clsObj = typeof classOrId === 'object' && classOrId !== null
      ? classOrId
      : branches.find((b) => String(b.id) === String(cid));
    if (clsObj?.department_id) {
      setSelectedDeptFilter(String(clsObj.department_id));
      setActiveDeptDrillId(clsObj.department_id);
    }
    const slugs = getClassUrlSlugs(clsObj, departments);
    const subKey = routePathToTab(targetBaseRoute);
    const subSuffix = TAB_TO_CLASS_SUBPATH[subKey] ?? '';
    const targetRoute = slugs
      ? `/app/branches/${slugs.deptSlug}/${slugs.classSlug}${subSuffix}`
      : targetBaseRoute;
    setActiveClassId(String(cid));
    setSelectedBranchFilter(String(cid));
    setSelectedSubjectCard('ALL');
    setRosterSessionId('');
    setSessionRoster(null);
    setCredError('');
    setSettingsAlert({ text: '', type: '' });
    setLoading(true);
    if (location.pathname !== targetRoute) {
      navigate(targetRoute);
    }
    await loadDashboardData(String(cid));
  };

  const exitClassWorkspace = async (targetRoute = '/app/branches', keepDeptDrillId = undefined) => {
    setActiveClassId(null);
    setSelectedBranchFilter('all');
    let nextPath = targetRoute;
    if (keepDeptDrillId !== undefined) {
      setActiveDeptDrillId(keepDeptDrillId);
      setSelectedDeptFilter(keepDeptDrillId ? String(keepDeptDrillId) : 'all');
      if (keepDeptDrillId && targetRoute === '/app/branches') {
        const dObj = departments.find((d) => String(d.id) === String(keepDeptDrillId));
        const dSlug = getDeptUrlSlug(dObj);
        if (dSlug) nextPath = `/app/branches/${dSlug}`;
      }
    } else {
      setSelectedDeptFilter('all');
    }
    setSelectedSubjectCard('ALL');
    setRosterSessionId('');
    setSessionRoster(null);
    setCredError('');
    setSettingsAlert({ text: '', type: '' });
    setLoading(true);
    if (location.pathname !== nextPath) {
      navigate(nextPath);
    }
    await loadDashboardData('all');
  };

  const initialHydratedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    initialHydratedRef.current = false;
    const initWorkspace = async () => {
      if (!isMasterAdmin) {
        await loadDashboardData();
        initialHydratedRef.current = true;
        return;
      }
      const res = await loadBranches();
      if (cancelled) return;
      const bList = res?.branches || [];
      const dList = res?.departments || [];
      const parsed = parseAppPathSegments(location.pathname);

      if (parsed.tab !== 'branches' && parsed.deptSlug && parsed.classSlug) {
        const matchedCls = bList.find((c) => {
          const s = getClassUrlSlugs(c, dList);
          return s && s.deptSlug === parsed.deptSlug && s.classSlug === parsed.classSlug;
        });
        if (matchedCls) {
          setActiveClassId(String(matchedCls.id));
          setSelectedBranchFilter(String(matchedCls.id));
          if (matchedCls.department_id) {
            setActiveDeptDrillId(matchedCls.department_id);
            setSelectedDeptFilter(String(matchedCls.department_id));
          }
          await loadDashboardData(String(matchedCls.id));
          initialHydratedRef.current = true;
          return;
        }
        navigate('/app/branches', { replace: true });
      } else if (parsed.tab === 'branches' && parsed.deptSlug) {
        const matchedDept = dList.find((d) => getDeptUrlSlug(d) === parsed.deptSlug);
        if (matchedDept) {
          setActiveDeptDrillId(matchedDept.id);
        } else {
          navigate('/app/branches', { replace: true });
        }
      }

      await loadDashboardData();
      initialHydratedRef.current = true;
    };
    initWorkspace();
    return () => {
      cancelled = true;
    };
  }, [isMasterAdmin]);

  // Sync URL slugs <-> activeClassId & activeDeptDrillId on browser Back/Forward
  useEffect(() => {
    if (!isMasterAdmin || !branchesLoaded || !initialHydratedRef.current) return;
    const parsed = parseAppPathSegments(location.pathname);

    if (parsed.tab === 'branches') {
      if (activeClassId) {
        setActiveClassId(null);
        setSelectedBranchFilter('all');
        setSelectedSubjectCard('ALL');
        setRosterSessionId('');
        setSessionRoster(null);
        loadDashboardData('all');
      }
      if (parsed.deptSlug) {
        const matchedDept = departments.find((d) => getDeptUrlSlug(d) === parsed.deptSlug);
        if (matchedDept && String(activeDeptDrillId) !== String(matchedDept.id)) {
          setActiveDeptDrillId(matchedDept.id);
        }
      } else if (activeDeptDrillId !== null) {
        setActiveDeptDrillId(null);
      }
      return;
    }

    if (parsed.deptSlug && parsed.classSlug) {
      const matchedCls = branches.find((c) => {
        const s = getClassUrlSlugs(c, departments);
        return s && s.deptSlug === parsed.deptSlug && s.classSlug === parsed.classSlug;
      });
      if (matchedCls && String(activeClassId) !== String(matchedCls.id)) {
        setActiveClassId(String(matchedCls.id));
        setSelectedBranchFilter(String(matchedCls.id));
        if (matchedCls.department_id) {
          setActiveDeptDrillId(matchedCls.department_id);
          setSelectedDeptFilter(String(matchedCls.department_id));
        }
        loadDashboardData(String(matchedCls.id));
      }
    }
  }, [location.pathname, branchesLoaded, isMasterAdmin, departments, branches]);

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
          console.error('Enroll camera error:', err);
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
    if (!isClassroomMode && (!branchForm.password.trim() || branchForm.password.trim().length < 6)) {
      setBranchFormError('Access password must be at least 6 characters long.');
      return;
    }
    if (isClassroomMode && branchForm.password.trim() && branchForm.password.trim().length < 6) {
      setBranchFormError('Access password must be at least 6 characters (or leave blank to issue later).');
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
      new_password: '',
      department_id: branch.department_id != null ? String(branch.department_id) : '',
      academic_year: branch.academic_year || '',
      section: branch.section || ''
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
      const payload = { branch_name: cleanName, email: cleanEmail };
      if (cleanPass) payload.new_password = cleanPass;
      if (isClassroomMode) {
        payload.department_id = editingBranch.department_id === '' ? null : Number(editingBranch.department_id);
        payload.academic_year = editingBranch.academic_year || '';
        payload.section = editingBranch.section || '';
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

  const handleQuickLaunchDepartments = async (deptsList, yearsList) => {
    setDeptFormError('');
    setQuickLaunchingDepts(true);
    try {
      const res = await api.quickLaunchDepartments({
        departments: deptsList,
        years: yearsList,
      });
      await loadBranches();
      if (res?.created_departments?.length === 1) {
        setActiveDeptDrillId(res.created_departments[0].id);
      }
      return res;
    } catch (err) {
      setDeptFormError(err.message || 'Failed to launch departments.');
      return null;
    } finally {
      setQuickLaunchingDepts(false);
    }
  };

  const handleCreateDepartment = async (e) => {
    e.preventDefault();
    setDeptFormError('');
    const dName = (deptForm.name || '').trim();
    if (!dName) {
      setDeptFormError('Department name is required (e.g., Computer Science, CSE, IT).');
      return;
    }
    setCreatingDept(true);
    try {
      const res = await api.createDepartment({
        name: dName,
        code: (deptForm.code || '').trim(),
        create_default_classes: deptForm.years.length > 0,
        years: deptForm.years,
        section: (deptForm.section || '').trim(),
      });
      await loadBranches();
      setShowAddDeptForm(false);
      resetDeptFormState();
      if (res?.department?.id) {
        setActiveDeptDrillId(res.department.id);
      }
    } catch (err) {
      setDeptFormError(err.message || 'Failed to create department.');
    } finally {
      setCreatingDept(false);
    }
  };

  const handleRenameDepartment = async (dept) => {
    const nextName = window.prompt('Rename department:', dept.name);
    if (!nextName || nextName.trim() === dept.name) return;
    try {
      await api.updateDepartment(dept.id, { name: nextName.trim() });
      await loadBranches();
    } catch (err) {
      alert(err.message || 'Failed to rename department.');
    }
  };

  const handleDeleteDepartment = async (dept) => {
    const hasClasses = (dept.classes || []).length > 0;
    const msg = hasClasses
      ? `Delete department "${dept.name}"? Its ${dept.classes.length} year classroom(s) will be moved to Unassigned Classes.`
      : `Delete department "${dept.name}"?`;
    if (!window.confirm(msg)) return;
    try {
      await api.deleteDepartment(dept.id, false);
      if (String(activeDeptDrillId) === String(dept.id)) {
        setActiveDeptDrillId(null);
      }
      if (String(selectedDeptFilter) === String(dept.id)) {
        setSelectedDeptFilter('all');
        setSelectedBranchFilter('all');
      }
      await loadBranches();
    } catch (err) {
      alert(err.message || 'Failed to delete department.');
    }
  };

  const handleAssignClassToDept = async (classId, deptId) => {
    if (!classId || !deptId) return;
    try {
      await api.updateBranch(classId, { department_id: Number(deptId) });
      await loadBranches();
    } catch (err) {
      alert(err.message || 'Failed to assign class to department.');
    }
  };

  const handleActivateBranchCredentials = async (branchId, payload) => {
    setCredError('');
    setActivatingCreds(true);
    try {
      const res = await api.activateBranchCredentials(branchId, payload);
      if (res?.branch) {
        setActivatedShareMap((prev) => ({ ...prev, [String(branchId)]: res.branch }));
        await loadBranches();
        if (String(activeClassId) === String(branchId)) {
          await loadDashboardData(String(branchId));
        }
      }
      return res;
    } catch (err) {
      setCredError(err.message || 'Failed to activate class login credentials.');
      return null;
    } finally {
      setActivatingCreds(false);
    }
  };

  const handleCopyActivatedCredentials = (shareObj) => {
    if (!shareObj) return;
    const portalUrl = shareObj.portal_login_url || `${window.location.origin}/login`;
    const kioskUrl = shareObj.kiosk_url || `${window.location.origin}/kiosk/${shareObj.slug}`;
    const txt = shareObj.share_text || (
      `🎓 Attendify Faculty / Class Access\n`
      + `Class: ${shareObj.branch_name}\n`
      + `Portal Login: ${portalUrl}\n`
      + `Username: ${shareObj.username}\n`
      + `Password: ${shareObj.temporary_password}\n`
      + `Student Portal Link: ${kioskUrl}\n`
      + `Kiosk PIN: ${shareObj.kiosk_pin}`
    );
    navigator.clipboard.writeText(txt);
    setCopiedActivatedId(String(shareObj.id));
    setTimeout(() => setCopiedActivatedId(''), 3000);
  };

  const handleDeleteBranch = async (branchId, branchName) => {
    const unitLabel = isClassroomMode ? 'class' : isCollege ? 'department' : 'branch';
    if (!window.confirm(`Are you sure you want to remove ${unitLabel} "${branchName}"? All its login and portal access will be disabled.`)) {
      return;
    }
    try {
      await api.deleteBranch(branchId);
      if (String(activeClassId) === String(branchId)) {
        await exitClassWorkspace('/app/branches', activeDeptDrillId);
      } else {
        await loadBranches();
      }
    } catch (err) {
      alert(err.message || `Failed to remove ${unitLabel}.`);
    }
  };

  const handleCopyBranchCredentials = (bData) => {
    const portalLink = bData.slug
      ? `${window.location.origin}/kiosk/${bData.slug}`
      : `${window.location.origin}/kiosk/${encodeURIComponent(bData.company_name || '')}`;
    const credText = isCollege
      ? `🎓 Attendify Class Access Credentials\nClass: ${bData.branch_name}\nPortal Login: ${window.location.origin}/login\nUsername: ${bData.username}\nPassword: ${bData.temporary_password || branchForm.password}\nStudent Portal Link: ${portalLink}\nKiosk PIN: ${bData.kiosk_pin || ''}`
      : `🏢 Attendify Branch Access Credentials\nLocation: ${bData.branch_name}\nPortal Login: ${window.location.origin}/login\nUsername: ${bData.username}\nDefault Password: ${bData.temporary_password || branchForm.password}\nFirst Login Note: Branch manager will add and verify their email via OTP.\nDirect Face Kiosk: ${portalLink}`;
    navigator.clipboard.writeText(credText);
    setCopiedShareText(true);
    setTimeout(() => setCopiedShareText(false), 3000);
  };

  const handleDepartmentFilterChange = async (deptId) => {
    const nextDept = String(deptId || 'all');
    setSelectedDeptFilter(nextDept);
    setSelectedBranchFilter('all');
    const scopeParam = nextDept === 'all' ? 'all' : `dept:${nextDept}`;
    try {
      setLoading(true);
      const [todayRes, studentsRes] = await Promise.all([
        api.getTodayAttendance(scopeParam),
        api.getStudents(scopeParam)
      ]);
      if (todayRes) setTodayData(todayRes);
      if (studentsRes) setStudents(studentsRes.students || []);
      if (isClassroomMode) {
        await loadClassroomData(scopeParam === 'all' ? '' : scopeParam);
      }
    } catch (err) {
      console.error('Error filtering by department:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleBranchFilterChange = async (bId) => {
    const nextBranch = String(bId || 'all');
    setSelectedBranchFilter(nextBranch);
    const effectiveScope = nextBranch === 'all'
      ? (isClassroomMode && selectedDeptFilter !== 'all' ? `dept:${selectedDeptFilter}` : 'all')
      : nextBranch;
    try {
      setLoading(true);
      const [todayRes, studentsRes] = await Promise.all([
        api.getTodayAttendance(effectiveScope),
        api.getStudents(effectiveScope)
      ]);
      if (todayRes) setTodayData(todayRes);
      if (studentsRes) setStudents(studentsRes.students || []);
      if (isClassroomMode) {
        await loadClassroomData(effectiveScope === 'all' ? '' : effectiveScope);
      }
    } catch (err) {
      console.error('Error filtering by branch:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleForceCheckin = async (name, branchId = '') => {
    if (!window.confirm(`Check in ${name} now?`)) return;
    try {
      const res = await api.forceCheckin(name, branchId);
      const currentTime = formatTimeIST(res?.checkin_time || getLiveTimeIST());
      setAttendanceSuccessModal({
        open: true,
        name,
        type: 'checkin',
        time: currentTime,
        statusBadge: 'Manual Check-In',
        message: res?.message || `Checked in ${name} successfully!`
      });
      await loadDashboardData();
      if (selectedAttendanceDate !== _istTodayIso) {
        await loadAttendanceForDate(selectedAttendanceDate);
      }
    } catch (err) {
      alert(err.message || 'Failed to check in student.');
    }
  };

  const loadAttendanceForDate = async (dateIso = selectedAttendanceDate) => {
    setDateLoading(true);
    try {
      const scopeParam = getEffectiveClassBranchId() || getActiveScopeParam();
      const params = { date: dateIso };
      if (scopeParam && scopeParam !== 'all') {
        params.branch_id = scopeParam;
      }
      const res = await api.getTodayAttendance(params);
      if (res) {
        setDateRosterData(res);
        if (dateIso === _istTodayIso) {
          setTodayData(res);
        }
      }
    } catch (err) {
      console.error('Error loading attendance date:', err);
    } finally {
      setDateLoading(false);
    }
  };

  const openRegularizeModal = (row, fallbackDate = selectedAttendanceDate) => {
    setRegularizeModal({
      open: true,
      name: row.name,
      companyId: row.company_id || getEffectiveClassBranchId() || '',
      date: row.date_iso || row.date || fallbackDate,
      checkinTime: row.checkin ? String(row.checkin).slice(0, 5) : (companyInfo.check_in_time || '09:00').slice(0, 5),
      checkoutTime: row.checkout ? String(row.checkout).slice(0, 5) : (companyInfo.check_out_time || '18:00').slice(0, 5),
      dayStatus: ['Full Day', 'Half Day', 'Absent'].includes(row.day_status) ? row.day_status : 'Full Day',
      saving: false,
      error: ''
    });
  };

  const handleRegularizeSubmit = async (e) => {
    e.preventDefault();
    setRegularizeModal((prev) => ({ ...prev, saving: true, error: '' }));
    try {
      await api.regularizeAttendance({
        name: regularizeModal.name,
        branch_id: regularizeModal.companyId,
        date: regularizeModal.date,
        checkin_time: regularizeModal.checkinTime,
        checkout_time: regularizeModal.checkoutTime,
        day_status: regularizeModal.dayStatus
      });
      setRegularizeModal((prev) => ({ ...prev, open: false, saving: false }));
      await loadAttendanceForDate(selectedAttendanceDate);
      if (selectedAttendanceDate === _istTodayIso) {
        await loadDashboardData();
      }
    } catch (err) {
      setRegularizeModal((prev) => ({ ...prev, saving: false, error: err.message || 'Failed to update record.' }));
    }
  };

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
      const targetBranch = getEffectiveClassBranchId();
      const res = await api.enrollStudent({
        name: enrollName.trim(),
        images: capturedFrames,
        ...(targetBranch ? { branch_id: targetBranch } : {})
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

  const handleDeleteUser = async (name, explicitReason = null) => {
    if (isChildTeacherAdmin) {
      let reasonVal = explicitReason;
      if (reasonVal === null) {
        const promptInput = window.prompt(
          `Request deletion for "${name}"?\nThis will be sent to Super Admin for approval.\n\nOptional reason (e.g., Left College, Wrong Entry):`,
          ''
        );
        if (promptInput === null) return;
        reasonVal = promptInput.trim();
      }
      try {
        const res = await api.deleteStudent(name, getEffectiveClassBranchId(), reasonVal);
        setApprovalNotice({
          text: res?.message || `Deletion request for "${name}" sent to Super Admin for approval.`,
          type: 'success',
        });
        await loadDashboardData();
      } catch (err) {
        alert(err.message || 'Failed to submit deletion request.');
      }
      return;
    }

    if (!window.confirm(`Are you sure you want to delete ${name}? This will purge their biometric vectors and attendance records.`)) return;
    try {
      const res = await api.deleteStudent(name, getEffectiveClassBranchId());
      if (res?.pending_approval) {
        setApprovalNotice({
          text: res?.message || `Deletion request for "${name}" sent to Super Admin for approval.`,
          type: 'success',
        });
      }
      await loadDashboardData();
    } catch (err) {
      alert(err.message || 'Failed to delete user.');
    }
  };

  const handleApproveDeletion = async (reqId) => {
    if (!window.confirm('Approve deletion and permanently remove this student and their attendance records?')) return;
    setApprovalBusyId(reqId);
    setApprovalNotice({ text: '', type: '' });
    try {
      const res = await api.approveDeletionRequest(reqId);
      setApprovalNotice({ text: res?.message || 'Student deletion approved.', type: 'success' });
      await loadDashboardData();
    } catch (err) {
      setApprovalNotice({ text: err.message || 'Failed to approve deletion request.', type: 'error' });
    } finally {
      setApprovalBusyId(null);
    }
  };

  const handleRejectDeletion = async (reqId) => {
    const note = window.prompt('Optional rejection note for teacher (leave blank if none):', '');
    if (note === null) return;
    setApprovalBusyId(reqId);
    setApprovalNotice({ text: '', type: '' });
    try {
      const res = await api.rejectDeletionRequest(reqId, note.trim());
      setApprovalNotice({ text: res?.message || 'Deletion request rejected.', type: 'success' });
      await loadDashboardData();
    } catch (err) {
      setApprovalNotice({ text: err.message || 'Failed to reject deletion request.', type: 'error' });
    } finally {
      setApprovalBusyId(null);
    }
  };

  const handleCancelDeletionRequest = async (reqId) => {
    setApprovalBusyId(reqId);
    setApprovalNotice({ text: '', type: '' });
    try {
      const res = await api.cancelDeletionRequest(reqId);
      setApprovalNotice({ text: res?.message || 'Deletion request cancelled.', type: 'success' });
      await loadDashboardData();
    } catch (err) {
      setApprovalNotice({ text: err.message || 'Failed to cancel deletion request.', type: 'error' });
    } finally {
      setApprovalBusyId(null);
    }
  };

  const handleForceCheckout = async (name, branchId = '') => {
    if (!window.confirm(`Force check-out for ${name} now?`)) return;
    try {
      const res = await api.forceCheckout(name, branchId);
      const currentTime = formatTimeIST(res?.checkout_time || getLiveTimeIST());
      setAttendanceSuccessModal({
        open: true,
        name,
        type: 'checkout',
        time: currentTime,
        statusBadge: 'Manual Check-Out',
        message: res?.message || `Checked out ${name} successfully!`
      });
      await loadDashboardData();
      if (selectedAttendanceDate !== _istTodayIso) {
        await loadAttendanceForDate(selectedAttendanceDate);
      }
    } catch (err) {
      alert(err.message || 'Failed to force checkout.');
    }
  };

  const handleCopyKioskLink = () => {
    const slug = kioskInfo.slug || 'terminal';
    const fullUrl = `${window.location.origin}/kiosk/${slug}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(fullUrl);
    } else {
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

  const handleRegeneratePin = async () => {
    if (!window.confirm('Regenerating the Kiosk PIN will require all front-desk kiosk devices to authenticate with the new PIN. Proceed?')) {
      return;
    }
    setRegeneratingPin(true);
    try {
      const targetBranch = getEffectiveClassBranchId();
      const res = await api.updateKioskSettings({
        regenerate: true,
        ...(targetBranch ? { branch_id: targetBranch } : {})
      });
      if (res && res.success) {
        setKioskInfo(prev => ({
          ...prev,
          kiosk_pin: res.kiosk_pin,
          slug: res.slug || prev.slug
        }));
        setShowPin(true);
      }
    } catch (err) {
      alert(err.message || 'Failed to regenerate PIN');
    } finally {
      setRegeneratingPin(false);
    }
  };

  const handleDetectAdminLocation = () => {
    setAdminLocMsg('');
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser.');
      return;
    }
    setDetectingAdminLoc(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDetectingAdminLoc(false);
        const lat = pos.coords.latitude.toFixed(7);
        const lon = pos.coords.longitude.toFixed(7);
        const acc = Math.round(pos.coords.accuracy || 10);
        setCompanyInfo(prev => ({ ...prev, latitude: lat, longitude: lon, geofence_enabled: true }));
        setAdminLocMsg(`Detected: ${lat}°, ${lon}° (±${acc}m)`);
      },
      (err) => {
        setDetectingAdminLoc(false);
        alert(err.code === 1 ? 'Location permission denied. Please allow GPS access in your browser.' : 'Could not retrieve GPS coordinates. Please enter manually.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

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

      const targetBranch = getEffectiveClassBranchId();
      await api.updateCompanySettings({
        ...(targetBranch ? { branch_id: targetBranch } : {}),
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
        default_buffer_minutes: Number(companyInfo.default_buffer_minutes || 0),
        grace_minutes: companyInfo.grace_minutes,
        half_day_min_hours: companyInfo.half_day_min_hours,
        min_checkout_cooldown: companyInfo.min_checkout_cooldown,
        strict_half_day_lock: companyInfo.strict_half_day_lock,
        missed_checkout_rule: companyInfo.missed_checkout_rule,
        block_after_shift_end: companyInfo.block_after_shift_end,
        bypass_geofence_admin_kiosk: companyInfo.bypass_geofence_admin_kiosk
      });

      if (kioskInfo.slug || kioskInfo.kiosk_pin) {
        await api.updateKioskSettings({
          ...(targetBranch ? { branch_id: targetBranch } : {}),
          slug: kioskInfo.slug,
          kiosk_pin: kioskInfo.kiosk_pin
        }).catch(err => {
          console.warn('Kiosk settings update warning:', err);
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

  const _normalizeLocPayload = (rawId) => {
    if (rawId === '' || rawId === null || rawId === undefined) return null;
    if (rawId === '0' || rawId === 0) return 0;
    const n = Number(rawId);
    return Number.isFinite(n) ? n : null;
  };

  const handleStartLecture = async (subjOverride = '') => {
    if (isMasterAdmin) return;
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
        branch_id: getEffectiveClassBranchId()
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
        branch_id: getEffectiveClassBranchId()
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
          branch_id: getEffectiveClassBranchId()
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
        branch_id: getEffectiveClassBranchId()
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
    if (isMasterAdmin) return;
    setLectureBusy(true);
    try {
      await api.endLecture({
        branch_id: getEffectiveClassBranchId()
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
        branch_id: getEffectiveClassBranchId()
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

  const handleDownloadExcel = async () => {
    setDownloading(true);
    try {
      if (isClassroomMode) {
        await api.downloadClassroomExcel(getEffectiveClassBranchId());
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

  // Derived Totals & Branch Stats
  const activeAttData = (selectedAttendanceDate === _istTodayIso ? todayData : (dateRosterData || todayData));
  const totalStudents = todayData?.summary?.total_enrolled || students.length || 0;
  const presentStudents = activeAttData?.summary?.present_today ?? (todayData?.summary?.present_today || 0);
  const absentStudents = activeAttData?.summary?.absent_today ?? (totalStudents - presentStudents);
  const roster = activeAttData?.roster || [];
  const fullDayCount = roster.filter(r => r.day_status === 'Full Day').length;
  const attHalfDayCount = roster.filter(r => r.day_status === 'Half Day').length;
  const attMissedCount = roster.filter(r => r.checkout_status === 'Missed Checkout').length;
  const filteredRoster = roster.filter(r => {
    const matchesSearch = r.name.toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;
    if (activeFilter === 'present') return r.status === 'Present';
    if (activeFilter === 'absent') return r.status !== 'Present';
    if (activeFilter === 'half_day') return r.day_status === 'Half Day';
    if (activeFilter === 'missed_checkout') return r.checkout_status === 'Missed Checkout';
    return true;
  });

  const branchHeadcountTotal = branches.reduce((acc, b) => acc + (b.total_headcount || 0), 0);
  const branchPunchesTotal = branches.reduce((acc, b) => acc + (b.today_punches || 0), 0);
  const activeUnitCount = isCollege ? branches.length : branches.length + 1;
  const networkHeadcount = isCollege ? branchHeadcountTotal : (hqData?.total_headcount || 0) + branchHeadcountTotal;
  const networkPunches = isCollege ? branchPunchesTotal : (hqData?.today_punches || 0) + branchPunchesTotal;
  const networkAttendanceRate = networkHeadcount
    ? Math.min(100, Math.round((networkPunches / networkHeadcount) * 100))
    : 0;

  const renderLectureControlBar = ({ showExport = true } = {}) => {
    if (!isClassroomMode || isMasterAdmin) return null;

    const isSelectedCurrentlyLive = Boolean(activeLecture && String(activeLecture.subject_id) === String(selectedSubjectId));
    return (
      <div className="payroll-filter-bar" style={{ marginBottom: '18px', gap: '12px', flexWrap: 'wrap' }}>
        <div className="payroll-controls-left" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div className="payroll-control-group">
            <label className="payroll-control-label">Subject:</label>
            <select
              className="payroll-input"
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              disabled={lectureBusy || classroomSubjects.length === 0}
              style={{ minWidth: '175px' }}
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
                style={{ minWidth: '155px' }}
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
                style={{ minWidth: '108px' }}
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
        </div>

        <div className="payroll-controls-right" style={{ flexWrap: 'wrap', gap: '8px' }}>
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
                    : `Closes in ${formatBufferMMSS(activeBufferRemSecs)}`}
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
          {showExport && (
            <button
              type="button"
              className="btn-outline"
              onClick={handleDownloadExcel}
              disabled={downloading}
            >
              {downloading ? 'Exporting...' : 'Export Excel'}
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderBranchFilterPills = () => {
    if (!isMasterAdmin || activeClassId || (branches.length === 0 && departments.length === 0)) return null;

    if (isClassroomMode && departments.length > 0) {
      const activeDeptObj = selectedDeptFilter !== 'all'
        ? departments.find((d) => String(d.id) === String(selectedDeptFilter))
        : null;
      const yearClasses = activeDeptObj ? (activeDeptObj.classes || []) : [];

      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
          <div className="mb-location-filter-wrap" style={{ marginBottom: 0 }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#64748B', marginRight: '4px' }}>
              Department:
            </span>
            <button
              type="button"
              className={`mb-filter-pill ${selectedDeptFilter === 'all' && selectedBranchFilter === 'all' ? 'active' : ''}`}
              onClick={() => handleDepartmentFilterChange('all')}
            >
              All Departments ({departments.length})
            </button>
            {departments.map((d) => (
              <button
                key={d.id}
                type="button"
                className={`mb-filter-pill ${String(selectedDeptFilter) === String(d.id) ? 'active' : ''}`}
                onClick={() => handleDepartmentFilterChange(d.id)}
              >
                {d.code || d.name} ({d.total_classes})
              </button>
            ))}
          </div>

          {activeDeptObj && yearClasses.length > 0 && (
            <div className="mb-location-filter-wrap" style={{ marginBottom: 0 }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#64748B', marginRight: '4px' }}>
                Year / Class:
              </span>
              <button
                type="button"
                className={`mb-filter-pill ${selectedBranchFilter === 'all' ? 'active' : ''}`}
                onClick={() => handleBranchFilterChange('all')}
              >
                All in {activeDeptObj.code || activeDeptObj.name} ({yearClasses.length})
              </button>
              {yearClasses.map((cls) => (
                <button
                  key={cls.id}
                  type="button"
                  className={`mb-filter-pill ${selectedBranchFilter === String(cls.id) ? 'active' : ''}`}
                  onClick={() => handleBranchFilterChange(cls.id)}
                >
                  {cls.academic_year ? `${cls.academic_year}${cls.section ? ` (${cls.section})` : ''}` : cls.branch_name}
                </button>
              ))}
            </div>
          )}

          {!activeDeptObj && unassignedClasses.length > 0 && (
            <div className="mb-location-filter-wrap" style={{ marginBottom: 0 }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#64748B', marginRight: '4px' }}>
                Unassigned Classes:
              </span>
              {unassignedClasses.map((cls) => (
                <button
                  key={cls.id}
                  type="button"
                  className={`mb-filter-pill ${selectedBranchFilter === String(cls.id) ? 'active' : ''}`}
                  onClick={() => handleBranchFilterChange(cls.id)}
                >
                  {cls.branch_name}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="mb-location-filter-wrap">
        <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#64748B', marginRight: '4px' }}>
          {isCollege ? 'Department / Site:' : 'Location Hub:'}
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

  const value = {
    user,
    logout,
    isMasterAdmin,
    isChildTeacherAdmin,
    isCollege,
    attendanceMode,
    isClassroomMode,
    activeTab,
    setActiveTab,
    mobileMenuOpen,
    setMobileMenuOpen,
    sidebarCollapsed,
    setSidebarCollapsed,
    branches,
    departments,
    unassignedClasses,
    hqData,
    activeClassId,
    activeClassObj,
    isInsideClassWorkspace,
    openClassWorkspace,
    exitClassWorkspace,
    getEffectiveClassBranchId,
    activeDeptDrillId,
    setActiveDeptDrillId,
    selectDepartmentView,
    showAddDeptForm,
    setShowAddDeptForm,
    creatingDept,
    quickLaunchingDepts,
    deptFormError,
    setDeptFormError,
    deptForm,
    setDeptForm,
    resetDeptFormState,
    activatingCreds,
    credError,
    setCredError,
    activatedShareMap,
    setActivatedShareMap,
    copiedActivatedId,
    showAddBranchForm,
    setShowAddBranchForm,
    creatingBranch,
    branchFormError,
    setBranchFormError,
    branchShareData,
    setBranchShareData,
    copiedShareText,
    selectedDeptFilter,
    selectedBranchFilter,
    showBranchPassword,
    setShowBranchPassword,
    branchForm,
    setBranchForm,
    resetBranchFormState,
    editingBranch,
    setEditingBranch,
    editBranchBusy,
    editBranchError,
    showEditBranchPassword,
    setShowEditBranchPassword,
    loadBranches,
    handleCreateBranch,
    handleOpenEditBranch,
    handleUpdateBranch,
    handleDeleteBranch,
    handleCopyBranchCredentials,
    handleQuickLaunchDepartments,
    handleCreateDepartment,
    handleRenameDepartment,
    handleDeleteDepartment,
    handleAssignClassToDept,
    handleActivateBranchCredentials,
    handleCopyActivatedCredentials,
    handleDepartmentFilterChange,
    handleBranchFilterChange,
    classroomSubjects,
    activeLecture,
    todayLectures,
    classroomTodayRecords,
    classroomStats,
    classroomSummary,
    selectedSubjectId,
    setSelectedSubjectId,
    selectedSubjectCard,
    setSelectedSubjectCard,
    lectureSessionFilter,
    setLectureSessionFilter,
    newSubjectForm,
    setNewSubjectForm,
    classroomLocations,
    selectedLocationId,
    newLocationForm,
    setNewLocationForm,
    detectingRoomLoc,
    lectureBufferMinutes,
    setLectureBufferMinutes,
    activeBufferMin,
    activeBufferRemSecs,
    isActiveBufferClosed,
    formatBufferMMSS,
    rosterSessionId,
    setRosterSessionId,
    sessionRoster,
    rosterLoading,
    manualReasonDraft,
    setManualReasonDraft,
    adjustingStudentKey,
    lectureBusy,
    classroomViewFilter,
    setClassroomViewFilter,
    showChangePasswordModal,
    setShowChangePasswordModal,
    todayData,
    students,
    historyRecords,
    loading,
    searchQuery,
    setSearchQuery,
    activeFilter,
    setActiveFilter,
    avatarErrors,
    setAvatarErrors,
    modalImage,
    setModalImage,
    settingsSubTab,
    setSettingsSubTab,
    settingsSaving,
    settingsAlert,
    setSettingsAlert,
    showAddUserModal,
    setShowAddUserModal,
    attendanceSuccessModal,
    setAttendanceSuccessModal,
    companyInfo,
    setCompanyInfo,
    detectingAdminLoc,
    adminLocMsg,
    kioskInfo,
    setKioskInfo,
    copiedLink,
    regeneratingPin,
    showPin,
    setShowPin,
    enrollVideoRef,
    enrollCanvasRef,
    enrollName,
    setEnrollName,
    enrollStreamActive,
    enrollCapturing,
    enrollProgress,
    enrollMsg,
    downloading,
    deletionRequests,
    pendingApprovalsCount,
    approvalBusyId,
    approvalNotice,
    setApprovalNotice,
    loadDashboardData,
    loadClassroomData,
    handleForceCheckin,
    handleEnrollSubmit,
    handleDeleteUser,
    handleApproveDeletion,
    handleRejectDeletion,
    handleCancelDeletionRequest,
    handleForceCheckout,
    handleCopyKioskLink,
    handleRegeneratePin,
    handleDetectAdminLocation,
    handleSaveSettings,
    handleStartLecture,
    handleExtendLectureBuffer,
    handleManualAdjust,
    handleDeleteLectureSession,
    handleRoomSelectionChange,
    handleDetectRoomLocation,
    handleAddClassroomLocation,
    handleDeleteClassroomLocation,
    handleEndLecture,
    handleAddClassroomSubject,
    handleDeleteClassroomSubject,
    handleDownloadExcel,
    totalStudents,
    presentStudents,
    absentStudents,
    attHalfDayCount,
    attMissedCount,
    roster,
    fullDayCount,
    filteredRoster,
    todayIso: _istTodayIso,
    selectedAttendanceDate,
    setSelectedAttendanceDate,
    activeAttData,
    dateLoading,
    loadAttendanceForDate,
    regularizeModal,
    setRegularizeModal,
    openRegularizeModal,
    handleRegularizeSubmit,
    branchHeadcountTotal,
    branchPunchesTotal,
    activeUnitCount,
    networkHeadcount,
    networkPunches,
    networkAttendanceRate,
    renderLectureControlBar,
    renderBranchFilterPills,
  };

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) {
    throw new Error('useAdmin must be used inside AdminProvider');
  }
  return ctx;
}