import React, { Suspense, useState, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import {
  DashboardHouseIcon,
  MultiBranchHubIcon,
  AttendanceBadgeIcon,
  ScanViewfinderIcon,
  StudentAvatarIcon,
  PayrollWalletIcon,
  ShiftSettingsIcon,
  DepartmentFolderIcon,
  ClassYearIcon,
  BackArrowIcon,
  ApprovalCheckIcon
} from '../../../components/CustomNavIcons';
import '../../../styles/ams-modern.css';
import SidebarBrandHeader from '../../../components/SidebarBrandHeader';
import SidebarProfileMenu from '../../../components/SidebarProfileMenu';
import { AdminProvider, useAdmin } from './AdminContext';
import AdminModals from './AdminModals';

function AdminShellInner() {
  const {
    user,
    logout,
    isMasterAdmin,
    isCollege,
    isClassroomMode,
    departments,
    activeDeptDrillId,
    selectDepartmentView,
    activeClassObj,
    isInsideClassWorkspace,
    openClassWorkspace,
    exitClassWorkspace,
    activeTab,
    setActiveTab,
    mobileMenuOpen,
    setMobileMenuOpen,
    sidebarCollapsed,
    setSidebarCollapsed,
    setShowChangePasswordModal,
    pendingApprovalsCount,
  } = useAdmin();

  const [expandedDeptIds, setExpandedDeptIds] = useState({});

  useEffect(() => {
    if (activeDeptDrillId) {
      setExpandedDeptIds((prev) => ({ ...prev, [activeDeptDrillId]: true }));
    } else if (departments.length > 0) {
      setExpandedDeptIds((prev) => (
        Object.keys(prev).length === 0 ? { [departments[0].id]: true } : prev
      ));
    }
  }, [activeDeptDrillId, departments]);

  const classBreadcrumb = isInsideClassWorkspace
    ? [activeClassObj.department_name || activeClassObj.department_code, activeClassObj.academic_year || activeClassObj.branch_name].filter(Boolean).join(' › ')
    : (isClassroomMode && !isMasterAdmin
      ? [user?.department_name, user?.academic_year || user?.branch_name].filter(Boolean).join(' › ')
      : '');

  const navigateTab = (tabKey, collapseSidebar = false) => {
    setActiveTab(tabKey);
    setSidebarCollapsed(collapseSidebar);
    setMobileMenuOpen(false);
  };

  const toggleDeptTreeItem = (dept) => {
    setExpandedDeptIds((prev) => ({ ...prev, [dept.id]: !prev[dept.id] }));
    selectDepartmentView(dept);
    setMobileMenuOpen(false);
  };

  const showTeacherControls = !isMasterAdmin;

  return (
    <div className="modern-app-layout">
      <div
        className={`sidebar-backdrop ${mobileMenuOpen ? 'active' : ''}`}
        onClick={() => setMobileMenuOpen(false)}
        aria-hidden="true"
      />

      {/* LEFT SIDEBAR */}
      <aside className={`modern-sidebar ${mobileMenuOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <SidebarBrandHeader
          sidebarCollapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
          onCloseMobile={() => setMobileMenuOpen(false)}
          href="/app/dashboard"
        />

        <nav className="sidebar-nav">
          {isInsideClassWorkspace && (
            <button
              type="button"
              className="sidebar-class-back-nav"
              onClick={() => {
                exitClassWorkspace('/app/branches', activeClassObj.department_id || null);
                setMobileMenuOpen(false);
              }}
              title={`Back to ${activeClassObj.department_code || activeClassObj.department_name || 'Departments'}`}
            >
              <BackArrowIcon size={16} />
              <span className="nav-label sidebar-class-back-label">
                {activeClassObj.department_code || activeClassObj.department_name || 'Departments'} /{' '}
                <span>
                  {activeClassObj.academic_year || activeClassObj.branch_name}
                  {activeClassObj.section ? ` (${activeClassObj.section})` : ''}
                </span>
              </span>
            </button>
          )}

          {isMasterAdmin && !isInsideClassWorkspace ? (
            <>
              <button
                className={`nav-item ${activeTab === 'branches' && !activeDeptDrillId ? 'active' : ''}`}
                onClick={() => {
                  selectDepartmentView(null);
                  setMobileMenuOpen(false);
                }}
                title={isCollege ? 'Departments' : 'Multi-Branch Hub'}
              >
                <MultiBranchHubIcon size={20} />
                <span className="nav-label">{isCollege ? 'Departments' : 'Multi-Branch Hub'}</span>
              </button>

              {isClassroomMode && departments.length > 0 && (
                <div className="sidebar-dept-tree">
                  {departments.map((dept) => {
                    const isOpen = Boolean(expandedDeptIds[dept.id]);
                    const isActiveDept = activeTab === 'branches' && String(activeDeptDrillId) === String(dept.id);
                    const classesList = dept.classes || [];
                    return (
                      <div key={dept.id} className="sidebar-dept-group">
                        <button
                          type="button"
                          className={`sidebar-dept-row ${isActiveDept ? 'active' : ''}`}
                          onClick={() => toggleDeptTreeItem(dept)}
                          title={dept.name}
                        >
                          <DepartmentFolderIcon size={15} />
                          <span className="sidebar-dept-name">{dept.code || dept.name}</span>
                          <span className={`sidebar-dept-chevron ${isOpen ? 'is-open' : ''}`}>
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <polyline points="9 18 15 12 9 6" />
                            </svg>
                          </span>
                        </button>

                        {isOpen && classesList.length > 0 && (
                          <div className="sidebar-class-list">
                            {classesList.map((cls) => (
                              <button
                                key={cls.id}
                                type="button"
                                className="sidebar-class-item"
                                onClick={() => {
                                  openClassWorkspace(cls, '/app/dashboard');
                                  setMobileMenuOpen(false);
                                }}
                                title={
                                  cls.credential_active
                                    ? `Open ${cls.branch_name} (Login Active)`
                                    : `Open ${cls.branch_name} (Create Coordinator Login)`
                                }
                              >
                                <ClassYearIcon size={14} />
                                <span className="sidebar-class-label">
                                  {cls.academic_year
                                    ? `${cls.academic_year}${cls.section ? ` (${cls.section})` : ''}`
                                    : cls.branch_name}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <button
              className={`nav-item ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => navigateTab('overview', false)}
              title="Dashboard"
            >
              <DashboardHouseIcon size={20} />
              <span className="nav-label">{isInsideClassWorkspace ? 'Class Overview' : 'Dashboard'}</span>
            </button>
          )}

          {!(isCollege && isMasterAdmin && !isInsideClassWorkspace) && (
            <button
              className={`nav-item ${activeTab === 'attendance' ? 'active' : ''}`}
              onClick={() => navigateTab('attendance', false)}
              title="Attendance"
            >
              <AttendanceBadgeIcon size={20} />
              <span className="nav-label">Attendance</span>
            </button>
          )}

          {showTeacherControls && (
            <button
              className={`nav-item ${activeTab === 'mark-attendance' ? 'active' : ''}`}
              onClick={() => navigateTab('mark-attendance', false)}
              title="Mark Attendance"
            >
              <ScanViewfinderIcon size={20} />
              <span className="nav-label">Mark Attendance</span>
            </button>
          )}

          <button
            className={`nav-item ${activeTab === 'records' ? 'active' : ''}`}
            onClick={() => navigateTab('records', false)}
            title={isCollege ? 'Students & Faculty' : 'Students / Records'}
          >
            <StudentAvatarIcon size={20} />
            <span className="nav-label">{isCollege ? 'Students & Faculty' : 'Students / Records'}</span>
          </button>

          {isMasterAdmin && (
            <button
              className={`nav-item ${activeTab === 'approvals' ? 'active' : ''}`}
              onClick={() => navigateTab('approvals', false)}
              title="Student Deletion Approvals"
            >
              <ApprovalCheckIcon size={20} />
              <span className="nav-label">Approvals</span>
              {pendingApprovalsCount > 0 && (
                <span className="nav-badge-count">{pendingApprovalsCount}</span>
              )}
            </button>
          )}

          {!isCollege && (
            <button
              className={`nav-item ${activeTab === 'payroll' ? 'active' : ''}`}
              onClick={() => navigateTab('payroll', true)}
              title="Payroll"
            >
              <PayrollWalletIcon size={20} />
              <span className="nav-label">Payroll</span>
            </button>
          )}

          {showTeacherControls && (
            <button
              className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => navigateTab('settings', true)}
              title={isCollege ? 'Class Settings' : 'Shift Settings'}
            >
              <ShiftSettingsIcon size={20} />
              <span className="nav-label">{isCollege ? 'Class Settings' : 'Shift Settings'}</span>
            </button>
          )}
        </nav>

        <div className="sidebar-footer">
          <SidebarProfileMenu
            name={
              isInsideClassWorkspace
                ? `${activeClassObj.department_code || activeClassObj.department_name || ''} • ${activeClassObj.academic_year || activeClassObj.branch_name}`
                : (user?.branch_name ? user.branch_name : (user?.company_name || user?.username || 'Attendify'))
            }
            email={user?.email || user?.details?.Email || user?.username || ''}
            onChangePassword={() => { setShowChangePasswordModal(true); setMobileMenuOpen(false); }}
            onLogout={() => { logout(); setMobileMenuOpen(false); }}
          />
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <main className={`modern-main ${sidebarCollapsed ? 'collapsed' : ''}`}>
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
              {activeTab === 'branches' && (isClassroomMode ? 'Departments & Classes Hub' : isCollege ? 'College Departments & Campus Hub' : 'Multi-Branch & Campus Network')}
              {activeTab === 'overview' && (isInsideClassWorkspace ? 'Class Access & Dashboard' : 'Dashboard')}
              {activeTab === 'attendance' && (isCollege && isMasterAdmin && !isInsideClassWorkspace ? 'Campus Attendance Roster' : 'Live Attendance Roster')}
              {activeTab === 'mark-attendance' && 'Face Recognition Kiosk'}
              {activeTab === 'records' && (isCollege ? 'Students & Faculty Directory' : 'Student Records & Management')}
              {activeTab === 'approvals' && 'Student Deletion Approvals'}
              {activeTab === 'payroll' && !isCollege && 'Payroll & Compensation'}
              {activeTab === 'settings' && (isCollege ? 'Class & Campus Settings' : 'Shift & Policy Settings')}
            </h1>
            {classBreadcrumb && (
              <span className="dept-pill" style={{ marginLeft: '10px', fontSize: '0.76rem' }}>
                {classBreadcrumb}
              </span>
            )}
          </div>

          <div className="topbar-actions">
            {isInsideClassWorkspace && (
              <button
                type="button"
                className="btn-outline"
                onClick={() => exitClassWorkspace('/app/branches', null)}
                style={{ padding: '6px 12px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <BackArrowIcon size={14} />
                <span>All Departments</span>
              </button>
            )}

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
              style={{ width: '38px', height: '38px', fontSize: '0.95rem', cursor: isMasterAdmin ? 'default' : 'pointer' }}
              onClick={() => {
                if (!isMasterAdmin) {
                  navigateTab('settings', true);
                }
              }}
              title={isMasterAdmin ? (user?.company_name || 'Super Admin') : (isCollege ? 'Class & Campus Settings' : 'Shift & Policy Settings')}
            >
              {(user?.company_name || 'T')[0].toUpperCase()}
            </div>
          </div>
        </header>

        <div className={`modern-content-body ${(activeTab === 'payroll' || activeTab === 'settings') ? 'payroll-page-body' : ''}`}>
          <Suspense
            fallback={
              <div style={{ padding: '48px 24px', textAlign: 'center', color: '#64748B', fontSize: '0.9rem' }}>
                Loading module...
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </div>
      </main>

      <AdminModals />
    </div>
  );
}

export default function AdminShell() {
  return (
    <AdminProvider>
      <AdminShellInner />
    </AdminProvider>
  );
}
