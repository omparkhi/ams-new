import React, { useState } from 'react';
import { BackArrowIcon } from '../../../components/CustomNavIcons';
import { useAdmin } from './AdminContext';

const STANDARD_YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
const POPULAR_BRANCHES = [
  { name: 'Computer Science & Engineering', code: 'CSE' },
  { name: 'Information Technology', code: 'IT' },
  { name: 'Electronics & Communication', code: 'ECE' },
  { name: 'Mechanical Engineering', code: 'MECH' },
  { name: 'Civil Engineering', code: 'CIVIL' },
  { name: 'Artificial Intelligence & Data Science', code: 'AIDS' },
];

export default function AdminBranchesTab() {
  const {
    user,
    isCollege,
    isClassroomMode,
    branches,
    departments,
    unassignedClasses,
    hqData,
    kioskInfo,
    activeDeptDrillId,
    selectDepartmentView,
    openClassWorkspace,
    showAddDeptForm,
    setShowAddDeptForm,
    creatingDept,
    quickLaunchingDepts,
    deptFormError,
    setDeptFormError,
    deptForm,
    setDeptForm,
    resetDeptFormState,
    showAddBranchForm,
    setShowAddBranchForm,
    creatingBranch,
    branchFormError,
    setBranchFormError,
    branchShareData,
    setBranchShareData,
    copiedShareText,
    showBranchPassword,
    setShowBranchPassword,
    branchForm,
    setBranchForm,
    resetBranchFormState,
    handleCreateBranch,
    handleOpenEditBranch,
    handleDeleteBranch,
    handleCopyBranchCredentials,
    handleQuickLaunchDepartments,
    handleCreateDepartment,
    handleRenameDepartment,
    handleDeleteDepartment,
    handleAssignClassToDept,
    activeUnitCount,
    networkHeadcount,
    networkPunches,
    networkAttendanceRate,
  } = useAdmin();

  const [selectedQuickCodes, setSelectedQuickCodes] = useState(['CSE', 'IT']);
  const [customQuickDepts, setCustomQuickDepts] = useState([]);
  const [customQuickInput, setCustomQuickInput] = useState('');
  const [quickYears, setQuickYears] = useState([...STANDARD_YEARS]);

  if (isClassroomMode) {
    const activeDept = activeDeptDrillId != null
      ? departments.find((d) => String(d.id) === String(activeDeptDrillId)) || null
      : null;

    const totalActiveCreds = branches.filter((b) => b.credential_active).length;

    const toggleQuickCode = (code) => {
      setSelectedQuickCodes((prev) => (
        prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
      ));
    };

    const toggleQuickYear = (yr) => {
      setQuickYears((prev) => (
        prev.includes(yr) ? prev.filter((y) => y !== yr) : [...prev, yr]
      ));
    };

    const handleAddCustomQuickBranch = () => {
      const val = customQuickInput.trim();
      if (!val) return;
      const code = val.split(/\s+/).length === 1
        ? val.toUpperCase().slice(0, 8)
        : val.split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 6);
      if (!POPULAR_BRANCHES.some((b) => b.code === code) && !customQuickDepts.some((c) => c.code === code)) {
        setCustomQuickDepts((prev) => [...prev, { name: val, code }]);
        setSelectedQuickCodes((prev) => (prev.includes(code) ? prev : [...prev, code]));
      }
      setCustomQuickInput('');
    };

    const handleSubmitQuickLaunch = async () => {
      const allOptions = [...POPULAR_BRANCHES, ...customQuickDepts];
      const chosen = allOptions.filter((opt) => selectedQuickCodes.includes(opt.code));
      if (chosen.length === 0) {
        setDeptFormError('Select at least one branch (e.g. CSE, IT) to set up.');
        return;
      }
      if (quickYears.length === 0) {
        setDeptFormError('Select at least one academic year (e.g. 1st Year).');
        return;
      }
      await handleQuickLaunchDepartments(chosen, quickYears);
    };

    const toggleDefaultYear = (yr) => {
      setDeptForm((prev) => {
        const exists = prev.years.includes(yr);
        return {
          ...prev,
          years: exists ? prev.years.filter((y) => y !== yr) : [...prev.years, yr],
        };
      });
    };

    // LEVEL 2: SELECTED DEPARTMENT -> YEAR CARDS (1st Year - 4th Year)
    if (activeDept) {
      const deptClasses = activeDept.classes || [];
      return (
        <div className="mb-hub-container">
          <div className="mb-hub-header">
            <div className="mb-hub-header-left">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ padding: '5px 12px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  onClick={() => {
                    selectDepartmentView(null);
                    setShowAddBranchForm(false);
                    setBranchShareData(null);
                  }}
                >
                  <BackArrowIcon size={14} />
                  <span>All Departments</span>
                </button>
                <span className="dept-pill" style={{ fontSize: '0.76rem' }}>
                  {activeDept.active_credentials_count || 0} / {deptClasses.length} Coordinator Logins Active
                </span>
              </div>
              <h2>{activeDept.name}{activeDept.code ? ` (${activeDept.code})` : ''}</h2>
              <p>
                Click any year below to create &amp; share its faculty login credentials or manage subjects, attendance, and settings.
              </p>
            </div>
            <div>
              <button
                type="button"
                className="mb-btn-primary"
                onClick={() => {
                  const opening = !showAddBranchForm;
                  setShowAddBranchForm(opening);
                  setBranchShareData(null);
                  setBranchFormError('');
                  if (opening) {
                    resetBranchFormState(activeDept.id);
                    const defCode = (activeDept.code || activeDept.name).trim();
                    setBranchForm((prev) => ({
                      ...prev,
                      department_id: String(activeDept.id),
                      academic_year: '1st Year',
                      section: 'B',
                      branch_name: `${defCode} • 1st Year (B)`,
                      username: `${defCode.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}_1styear_b`
                    }));
                  }
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>{showAddBranchForm ? 'Close Form' : 'Add Year / Section'}</span>
              </button>
            </div>
          </div>

          <div className="payroll-kpi-grid">
            <div className="payroll-kpi-card">
              <div className="payroll-kpi-info">
                <span className="payroll-kpi-label">Years / Sections</span>
                <span className="payroll-kpi-val">{deptClasses.length} Classes</span>
              </div>
            </div>
            <div className="payroll-kpi-card">
              <div className="payroll-kpi-info">
                <span className="payroll-kpi-label">Coordinators Ready</span>
                <span className="payroll-kpi-val">{activeDept.active_credentials_count || 0} / {deptClasses.length}</span>
              </div>
            </div>
            <div className="payroll-kpi-card">
              <div className="payroll-kpi-info">
                <span className="payroll-kpi-label">Department Students</span>
                <span className="payroll-kpi-val">{activeDept.total_enrolled || 0} Enrolled</span>
              </div>
            </div>
            <div className="payroll-kpi-card">
              <div className="payroll-kpi-info">
                <span className="payroll-kpi-label">Today&apos;s Attendance</span>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span className="payroll-kpi-val">{activeDept.attendance_rate || 0}%</span>
                  <span className="payroll-status-badge calculated">Live Sync</span>
                </div>
              </div>
            </div>
          </div>

          {showAddBranchForm && (
            <div>
              {branchShareData ? (
                <div className="mb-share-card">
                  <div className="mb-share-badge">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>{branchShareData.credential_active ? 'Class Created & Login Ready' : 'Year / Section Slot Created'}</span>
                  </div>
                  <h3 style={{ margin: '0 0 6px 0', fontSize: '1.2rem', color: '#0F172A', fontWeight: 700 }}>
                    {branchShareData.branch_name} Added Under {activeDept.name}!
                  </h3>
                  <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginTop: '14px' }}>
                    {branchShareData.credential_active && (
                      <button type="button" className="mb-btn-whatsapp" onClick={() => handleCopyBranchCredentials(branchShareData)}>
                        <span>{copiedShareText ? 'Copied to Clipboard!' : 'Copy Faculty Credentials'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="mb-btn-primary"
                      onClick={() => {
                        setShowAddBranchForm(false);
                        openClassWorkspace(branchShareData, '/app/dashboard');
                      }}
                    >
                      Open Class →
                    </button>
                    <button
                      type="button"
                      className="mb-btn-outline"
                      style={{ marginLeft: 'auto' }}
                      onClick={() => {
                        setBranchShareData(null);
                        resetBranchFormState(activeDept.id);
                      }}
                    >
                      + Add Another Section
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mb-form-card">
                  <div className="mb-form-header">
                    <h3>Add Year / Section under {activeDept.name}</h3>
                    <p>Password is optional — you can issue coordinator login credentials directly inside the class anytime.</p>
                  </div>

                  {branchFormError && (
                    <div style={{ background: '#FEE2E2', color: '#B91C1C', padding: '10px 14px', borderRadius: '8px', fontSize: '0.86rem', marginBottom: '16px' }}>
                      {branchFormError}
                    </div>
                  )}

                  <form onSubmit={handleCreateBranch}>
                    <div className="mb-form-grid">
                      <div className="mb-input-group">
                        <label>Academic Year *</label>
                        <select
                          value={branchForm.academic_year || '1st Year'}
                          onChange={(e) => {
                            const yr = e.target.value;
                            const code = (activeDept.code || activeDept.name).trim();
                            const sec = branchForm.section ? ` (${branchForm.section.trim()})` : '';
                            const secTag = branchForm.section ? `_${branchForm.section.trim().toLowerCase().replace(/[^a-z0-9]/g, '')}` : '';
                            setBranchForm((prev) => ({
                              ...prev,
                              academic_year: yr,
                              branch_name: `${code} • ${yr}${sec}`,
                              username: `${code.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}_${yr.toLowerCase().replace(/[^a-z0-9]/g, '')}${secTag}`
                            }));
                          }}
                        >
                          {STANDARD_YEARS.map((y) => (
                            <option key={y} value={y}>{y}</option>
                          ))}
                          <option value="PG / Other">PG / Other</option>
                        </select>
                      </div>

                      <div className="mb-input-group">
                        <label>Section / Division (Optional)</label>
                        <input
                          type="text"
                          placeholder="e.g. A, B, Batch 1"
                          value={branchForm.section}
                          onChange={(e) => {
                            const sec = e.target.value;
                            const code = (activeDept.code || activeDept.name).trim();
                            const yr = branchForm.academic_year || '1st Year';
                            const secTag = sec.trim() ? `_${sec.trim().toLowerCase().replace(/[^a-z0-9]/g, '')}` : '';
                            setBranchForm((prev) => ({
                              ...prev,
                              section: sec,
                              branch_name: `${code} • ${yr}${sec.trim() ? ` (${sec.trim()})` : ''}`,
                              username: `${code.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}_${yr.toLowerCase().replace(/[^a-z0-9]/g, '')}${secTag}`
                            }));
                          }}
                        />
                      </div>

                      <div className="mb-input-group">
                        <label>Display Name *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. CSE • 1st Year (B)"
                          value={branchForm.branch_name}
                          onChange={(e) => setBranchForm({ ...branchForm, branch_name: e.target.value })}
                        />
                      </div>

                      <div className="mb-input-group">
                        <label>Suggested Coordinator Username *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. cse_1styear_b"
                          value={branchForm.username}
                          onChange={(e) => setBranchForm({ ...branchForm, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })}
                        />
                      </div>

                      <div className="mb-input-group">
                        <label>Access Password (Optional)</label>
                        <div style={{ position: 'relative' }}>
                          <input
                            type={showBranchPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            minLength={branchForm.password ? 6 : undefined}
                            placeholder="Leave blank to create later"
                            value={branchForm.password}
                            onChange={(e) => setBranchForm({ ...branchForm, password: e.target.value })}
                            style={{ paddingRight: '42px' }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowBranchPassword((p) => !p)}
                            tabIndex="-1"
                            style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', fontSize: '0.75rem', fontWeight: 600, color: '#64748B', cursor: 'pointer' }}
                          >
                            {showBranchPassword ? 'Hide' : 'Show'}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="mb-form-actions">
                      <button type="button" className="mb-btn-outline" onClick={() => setShowAddBranchForm(false)} disabled={creatingBranch}>
                        Cancel
                      </button>
                      <button type="submit" className="mb-btn-primary" disabled={creatingBranch}>
                        {creatingBranch ? 'Creating...' : 'Create Class →'}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          <div className="mb-branches-grid">
            {deptClasses.length === 0 && !showAddBranchForm && (
              <div
                className="mb-branch-card"
                style={{ gridColumn: '1 / -1', alignItems: 'center', textAlign: 'center', padding: '36px 24px', borderStyle: 'dashed', borderColor: '#CBD5E1', background: '#F8FAFC' }}
              >
                <h4 style={{ margin: '0 0 6px 0', fontSize: '1.05rem', fontWeight: 700, color: '#0F172A' }}>
                  No Year Classrooms in {activeDept.name} Yet
                </h4>
                <p style={{ margin: '0 0 16px 0', fontSize: '0.88rem', color: '#64748B' }}>
                  Add your first academic year (e.g. 1st Year, 2nd Year) under {activeDept.name}.
                </p>
                <button
                  type="button"
                  className="mb-btn-primary"
                  onClick={() => {
                    setShowAddBranchForm(true);
                    resetBranchFormState(activeDept.id);
                    const defCode = (activeDept.code || activeDept.name).trim();
                    setBranchForm((prev) => ({
                      ...prev,
                      department_id: String(activeDept.id),
                      academic_year: '1st Year',
                      branch_name: `${defCode} • 1st Year`,
                      username: `${defCode.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}_1styear`
                    }));
                  }}
                >
                  + Add Class
                </button>
              </div>
            )}

            {deptClasses.map((b) => (
              <div key={b.id} className="mb-branch-card">
                <div
                  className="mb-card-top"
                  style={{ cursor: 'pointer', alignItems: 'flex-start' }}
                  onClick={() => openClassWorkspace(b, '/app/dashboard')}
                  title={`Open ${b.branch_name}`}
                >
                  <div className="mb-card-avatar" style={{ background: '#EEF2FF', color: '#5B50E5', fontSize: '0.82rem' }}>
                    {b.academic_year ? b.academic_year.slice(0, 3).toUpperCase() : (b.branch_name || 'C').charAt(0).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <h4 className="mb-branch-title" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {b.academic_year ? `${b.academic_year}${b.section ? ` (${b.section})` : ''}` : b.branch_name}
                      </h4>
                      <span className={`mb-cred-badge ${b.credential_active ? 'active' : 'pending'}`}>
                        {b.credential_active ? 'Login Active' : 'Setup Needed'}
                      </span>
                    </div>
                    <p className="mb-branch-subtitle" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: '3px' }}>
                      {b.credential_active
                        ? `${b.username} • ${b.email ? b.email : '1st Login Pending'}`
                        : 'Coordinator credentials not issued yet'}
                    </p>
                  </div>
                </div>

                <div className="mb-metrics-box">
                  <div>
                    <div className="mb-metric-num">{b.total_headcount || 0}</div>
                    <div className="mb-metric-lbl">Enrolled</div>
                  </div>
                  <div>
                    <div className="mb-metric-num">{b.today_punches || 0}</div>
                    <div className="mb-metric-lbl">Present</div>
                  </div>
                  <div>
                    <div className="mb-metric-num">{b.attendance_rate || 0}%</div>
                    <div className="mb-metric-lbl">Attendance</div>
                  </div>
                </div>

                <div className="mb-card-footer">
                  <button
                    type="button"
                    className="mb-btn-primary"
                    style={{ flex: 1, justifyContent: 'center', padding: '9px 12px', fontSize: '0.84rem' }}
                    onClick={() => openClassWorkspace(b, '/app/dashboard')}
                  >
                    {b.credential_active ? 'Manage Class →' : 'Create Login & Share →'}
                  </button>

                  <a
                    href={b.slug ? `/kiosk/${b.slug}` : '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="mb-delete-btn"
                    style={{ color: '#4F46E5', borderColor: '#E2E8F0', background: '#F8FAFC' }}
                    title="Open Student Portal Link"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                    </svg>
                  </a>

                  <button
                    type="button"
                    className="mb-delete-btn"
                    style={{ color: '#4F46E5', borderColor: '#E0E7FF', background: '#EEF2FF' }}
                    title="Edit class details"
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
                    title="Remove class"
                    onClick={() => handleDeleteBranch(b.id, b.branch_name)}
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
      );
    }

    // LEVEL 1: COLLEGE DEPARTMENTS HUB & QUICK LAUNCH
    return (
      <div className="mb-hub-container">
        <div className="mb-hub-header">
          <div className="mb-hub-header-left">
            <h2>Departments &amp; Year-Wise Classrooms</h2>
            <p>
              Organize college branches (CSE, IT, ECE) with default 1st–4th Year classrooms. Open any year in the sidebar or cards to create &amp; share coordinator credentials.
            </p>
          </div>
          <div>
            <button
              type="button"
              className="mb-btn-primary"
              onClick={() => {
                setShowAddDeptForm(!showAddDeptForm);
                setDeptFormError('');
                if (!showAddDeptForm) resetDeptFormState();
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>{showAddDeptForm ? 'Close Form' : 'Add Department'}</span>
            </button>
          </div>
        </div>

        <div className="payroll-kpi-grid">
          <div className="payroll-kpi-card">
            <div className="payroll-kpi-info">
              <span className="payroll-kpi-label">Departments</span>
              <span className="payroll-kpi-val">{departments.length} Active</span>
            </div>
          </div>
          <div className="payroll-kpi-card">
            <div className="payroll-kpi-info">
              <span className="payroll-kpi-label">Year Classrooms</span>
              <span className="payroll-kpi-val">{branches.length} Classes</span>
            </div>
          </div>
          <div className="payroll-kpi-card">
            <div className="payroll-kpi-info">
              <span className="payroll-kpi-label">Coordinator Logins</span>
              <span className="payroll-kpi-val">{totalActiveCreds} / {branches.length} Issued</span>
            </div>
          </div>
          <div className="payroll-kpi-card">
            <div className="payroll-kpi-info">
              <span className="payroll-kpi-label">Campus Attendance</span>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span className="payroll-kpi-val">{networkAttendanceRate}%</span>
                <span className="payroll-status-badge calculated">Live Sync</span>
              </div>
            </div>
          </div>
        </div>

        {/* + ADD SINGLE DEPARTMENT FORM (ZERO PASSWORD PROMPT) */}
        {showAddDeptForm && (
          <div className="mb-form-card">
            <div className="mb-form-header">
              <h3>Add College Department</h3>
              <p>Creates a department and sets up its default Academic Year classrooms in the sidebar — no password needed until you issue a coordinator login.</p>
            </div>

            {deptFormError && (
              <div style={{ background: '#FEE2E2', color: '#B91C1C', padding: '10px 14px', borderRadius: '8px', fontSize: '0.86rem', marginBottom: '16px' }}>
                {deptFormError}
              </div>
            )}

            <form onSubmit={handleCreateDepartment}>
              <div className="mb-form-grid">
                <div className="mb-input-group">
                  <label>Department Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Computer Science & Engineering"
                    value={deptForm.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      const autoCode = val.trim().split(/\s+/).length === 1
                        ? val.trim().toUpperCase().slice(0, 8)
                        : val.trim().split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 6);
                      setDeptForm((prev) => ({ ...prev, name: val, code: prev.code_touched ? prev.code : autoCode }));
                    }}
                  />
                </div>

                <div className="mb-input-group">
                  <label>Short Code *</label>
                  <input
                    type="text"
                    placeholder="e.g. CSE"
                    value={deptForm.code}
                    onChange={(e) => setDeptForm((prev) => ({ ...prev, code: e.target.value.toUpperCase(), code_touched: true }))}
                  />
                </div>

                <div className="mb-input-group">
                  <label>Default Section (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. A (leave blank if single section)"
                    value={deptForm.section}
                    onChange={(e) => setDeptForm((prev) => ({ ...prev, section: e.target.value }))}
                  />
                </div>
              </div>

              <div style={{ marginTop: '14px', padding: '12px 14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#0F172A', marginBottom: '8px' }}>
                  Auto-create default years inside this department:
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {STANDARD_YEARS.map((yr) => {
                    const active = deptForm.years.includes(yr);
                    return (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => toggleDefaultYear(yr)}
                        className={`mb-filter-pill ${active ? 'active' : ''}`}
                        style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                      >
                        {active ? '✓ ' : '+ '}{yr}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mb-form-actions">
                <button type="button" className="mb-btn-outline" onClick={() => setShowAddDeptForm(false)} disabled={creatingDept}>
                  Cancel
                </button>
                <button type="submit" className="mb-btn-primary" disabled={creatingDept}>
                  {creatingDept ? 'Creating Department...' : 'Create Department & Years →'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* FIRST LAUNCH: QUICK BRANCH LAUNCHER WHEN 0 DEPARTMENTS EXIST */}
        {departments.length === 0 && !showAddDeptForm ? (
          <div className="mb-form-card" style={{ borderColor: '#DDD6FE', background: 'linear-gradient(180deg, #FAF9FF 0%, #FFFFFF 100%)' }}>
            <div className="mb-form-header">
              <span className="dept-pill" style={{ marginBottom: '8px', display: 'inline-block' }}>Quick Campus Setup</span>
              <h3>Select Your College Branches / Departments</h3>
              <p>
                Pick your departments below to auto-create <strong>1st Year – 4th Year</strong> classrooms in your sidebar. Next, open any <strong>Branch → Year</strong> to issue &amp; share teacher login credentials.
              </p>
            </div>

            {deptFormError && (
              <div style={{ background: '#FEE2E2', color: '#B91C1C', padding: '10px 14px', borderRadius: '8px', fontSize: '0.86rem', marginBottom: '16px' }}>
                {deptFormError}
              </div>
            )}

            <div style={{ marginBottom: '18px' }}>
              <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#0F172A', marginBottom: '10px' }}>
                1. Choose Branches (click to toggle)
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                {[...POPULAR_BRANCHES, ...customQuickDepts].map((b) => {
                  const selected = selectedQuickCodes.includes(b.code);
                  return (
                    <button
                      key={b.code}
                      type="button"
                      onClick={() => toggleQuickCode(b.code)}
                      className={`mb-filter-pill ${selected ? 'active' : ''}`}
                      style={{ padding: '8px 14px', fontSize: '0.84rem' }}
                    >
                      {selected ? '✓ ' : '+ '}{b.code} — {b.name}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', gap: '8px', maxWidth: '420px' }}>
                <input
                  type="text"
                  className="payroll-input"
                  style={{ flex: 1, textAlign: 'left', padding: '8px 12px' }}
                  placeholder="+ Add custom branch (e.g. Biotechnology, MCA)"
                  value={customQuickInput}
                  onChange={(e) => setCustomQuickInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomQuickBranch();
                    }
                  }}
                />
                <button
                  type="button"
                  className="mb-btn-outline"
                  onClick={handleAddCustomQuickBranch}
                >
                  Add
                </button>
              </div>
            </div>

            <div style={{ padding: '14px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '18px' }}>
              <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#0F172A', marginBottom: '8px' }}>
                2. Default Years Created Inside Each Selected Branch
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {STANDARD_YEARS.map((yr) => {
                  const active = quickYears.includes(yr);
                  return (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => toggleQuickYear(yr)}
                      className={`mb-filter-pill ${active ? 'active' : ''}`}
                      style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                    >
                      {active ? '✓ ' : '+ '}{yr}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <span style={{ fontSize: '0.82rem', color: '#64748B' }}>
                Selected: <strong>{selectedQuickCodes.length}</strong> branch(es) × <strong>{quickYears.length}</strong> year(s) = <strong>{selectedQuickCodes.length * quickYears.length}</strong> classrooms ready (0 passwords needed now)
              </span>
              <button
                type="button"
                className="mb-btn-primary"
                disabled={quickLaunchingDepts}
                onClick={handleSubmitQuickLaunch}
              >
                {quickLaunchingDepts ? 'Setting Up Branches...' : 'Create Departments & Default Years →'}
              </button>
            </div>
          </div>
        ) : departments.length > 0 && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#0F172A', margin: 0 }}>
                Academic Departments ({departments.length})
              </h3>
              <span style={{ fontSize: '0.82rem', color: '#64748B' }}>
                Select a department in the sidebar or cards to manage year logins
              </span>
            </div>

            <div className="mb-branches-grid">
              {departments.map((d) => (
                <div key={d.id} className="mb-branch-card">
                  <div
                    className="mb-card-top"
                    style={{ cursor: 'pointer', alignItems: 'flex-start' }}
                    onClick={() => {
                      selectDepartmentView(d);
                      setShowAddBranchForm(false);
                      setBranchShareData(null);
                    }}
                  >
                    <div className="mb-card-avatar" style={{ background: '#F5F3FF', color: '#5B50E5', fontSize: '0.85rem' }}>
                      {(d.code || d.name).slice(0, 4).toUpperCase()}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <h4 className="mb-branch-title" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {d.name}
                        </h4>
                        <span className={`mb-cred-badge ${(d.active_credentials_count || 0) > 0 ? 'active' : 'pending'}`}>
                          {d.active_credentials_count || 0}/{d.total_classes || 0} Logins
                        </span>
                      </div>
                      <p className="mb-branch-subtitle">
                        {(d.classes || []).map((c) => c.academic_year || c.branch_name).slice(0, 4).join(' • ') || 'No years yet'}
                      </p>
                    </div>
                  </div>

                  <div className="mb-metrics-box">
                    <div>
                      <div className="mb-metric-num">{d.total_classes || 0}</div>
                      <div className="mb-metric-lbl">Years</div>
                    </div>
                    <div>
                      <div className="mb-metric-num">{d.total_enrolled || 0}</div>
                      <div className="mb-metric-lbl">Students</div>
                    </div>
                    <div>
                      <div className="mb-metric-num">{d.attendance_rate || 0}%</div>
                      <div className="mb-metric-lbl">Today Rate</div>
                    </div>
                  </div>

                  <div className="mb-card-footer">
                    <button
                      type="button"
                      className="mb-kiosk-btn"
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        selectDepartmentView(d);
                        setShowAddBranchForm(false);
                        setBranchShareData(null);
                      }}
                    >
                      <span>Open Years ({d.total_classes || 0}) →</span>
                    </button>

                    <button
                      type="button"
                      className="mb-delete-btn"
                      style={{ color: '#4F46E5', borderColor: '#E0E7FF', background: '#EEF2FF' }}
                      title="Rename department"
                      onClick={() => handleRenameDepartment(d)}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                      </svg>
                    </button>

                    <button
                      type="button"
                      className="mb-delete-btn"
                      title="Delete department"
                      onClick={() => handleDeleteDepartment(d)}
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
        )}

        {unassignedClasses.length > 0 && (
          <div className="modern-card" style={{ marginTop: '16px' }}>
            <div className="card-header-flex">
              <div>
                <h3 className="card-title">Unassigned / Existing Classes ({unassignedClasses.length})</h3>
                <p className="card-subtitle">Assign existing classes to a department or open them directly anytime</p>
              </div>
            </div>
            <div className="table-responsive">
              <table className="roster-table">
                <thead>
                  <tr>
                    <th>Classroom Name</th>
                    <th>Username</th>
                    <th>Enrolled</th>
                    <th>Assign to Department</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {unassignedClasses.map((uc) => (
                    <tr key={uc.id}>
                      <td><strong>{uc.branch_name}</strong></td>
                      <td><code>{uc.username}</code></td>
                      <td>{uc.total_headcount || 0}</td>
                      <td>
                        {departments.length > 0 ? (
                          <select
                            className="payroll-input"
                            defaultValue=""
                            onChange={(e) => {
                              if (e.target.value) handleAssignClassToDept(uc.id, e.target.value);
                            }}
                          >
                            <option value="">-- Select Department --</option>
                            {departments.map((d) => (
                              <option key={d.id} value={String(d.id)}>{d.name}</option>
                            ))}
                          </select>
                        ) : (
                          <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}>Create a department above first</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '8px' }}>
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '4px 10px', fontSize: '0.78rem', color: '#4F46E5', borderColor: '#C7D2FE', background: '#EEF2FF' }}
                            onClick={() => openClassWorkspace(uc, '/app/dashboard')}
                          >
                            Open →
                          </button>
                          <button type="button" className="btn-outline" style={{ padding: '4px 10px', fontSize: '0.78rem' }} onClick={() => handleOpenEditBranch(uc)}>
                            Edit
                          </button>
                          <button type="button" className="btn-outline" style={{ padding: '4px 10px', fontSize: '0.78rem', color: '#DC2626', borderColor: '#FECACA' }} onClick={() => handleDeleteBranch(uc.id, uc.branch_name)}>
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  // NON-CLASSROOM FLOWS: COLLEGE INTERNSHIP & CORPORATE OFFICE (UNCHANGED)
  return (
    <div className="mb-hub-container">
      <div className="mb-hub-header">
        <div className="mb-hub-header-left">
          <h2>{isCollege ? 'Internship & Partner Hub' : 'Multi-Branch & Campus Network'}</h2>
          <p>
            {isCollege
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
                  ? 'Add Partner / Dept'
                  : 'Add New Branch / Location'}
            </span>
          </button>
        </div>
      </div>

      <div className="payroll-kpi-grid">
        <div className="payroll-kpi-card">
          <div className="payroll-kpi-info">
            <span className="payroll-kpi-label">{isCollege ? 'Active Sites' : 'Active Locations'}</span>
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
            <span className="payroll-kpi-val">{networkPunches}</span>
          </div>
        </div>

        <div className="payroll-kpi-card">
          <div className="payroll-kpi-info">
            <span className="payroll-kpi-label">{isCollege ? 'Campus Attendance' : 'Network Attendance'}</span>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span className="payroll-kpi-val">{networkAttendanceRate}%</span>
              <span className="payroll-status-badge calculated">Live Sync</span>
            </div>
          </div>
        </div>
      </div>

      {showAddBranchForm && (
        <div>
          {branchShareData ? (
            <div className="mb-share-card">
              <div className="mb-share-badge">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span>{isCollege ? 'Partner Ready to Deploy' : 'Branch Ready to Deploy'}</span>
              </div>
              <h3 style={{ margin: '0 0 6px 0', fontSize: '1.2rem', color: '#0F172A', fontWeight: 700 }}>
                {branchShareData.branch_name} is Created!
              </h3>
              <p style={{ margin: 0, fontSize: '0.88rem', color: '#475569' }}>
                Share these credentials with the coordinator / branch manager. They can log in immediately or open their dedicated portal.
              </p>

              <div className="mb-share-grid">
                <div>
                  <div className="mb-share-item-label">{isCollege ? 'Site Name' : 'Branch Name'}</div>
                  <div className="mb-share-item-val">{branchShareData.branch_name}</div>
                </div>
                <div>
                  <div className="mb-share-item-label">Username</div>
                  <div className="mb-share-item-val">{branchShareData.username}</div>
                </div>
                <div>
                  <div className="mb-share-item-label">Access Password</div>
                  <div className="mb-share-item-val">{branchShareData.temporary_password || branchForm.password}</div>
                </div>
                <div>
                  <div className="mb-share-item-label">Email Setup</div>
                  <div className="mb-share-item-val" style={{ fontSize: '0.84rem', color: '#D97706' }}>
                    Verified by Manager on 1st Login
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginTop: '16px' }}>
                <button
                  type="button"
                  className="mb-btn-whatsapp"
                  onClick={() => handleCopyBranchCredentials(branchShareData)}
                >
                  <span>{copiedShareText ? 'Copied to Clipboard!' : 'Copy WhatsApp / Email Access Details'}</span>
                </button>

                <a
                  href={branchShareData.slug ? `/kiosk/${branchShareData.slug}` : `/kiosk/${encodeURIComponent(branchShareData.company_name || '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mb-btn-outline"
                >
                  <span>Open Portal Link</span>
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
                  + Add Another
                </button>
              </div>
            </div>
          ) : (
            <div className="mb-form-card">
              <div className="mb-form-header">
                <h3>{isCollege ? 'Register New Internship Site / Partner' : 'Register New Branch / Campus Partner'}</h3>
                <p>Creates isolated attendance records and immediate manager credentials in seconds.</p>
              </div>

              {branchFormError && (
                <div style={{ background: '#FEE2E2', color: '#B91C1C', padding: '10px 14px', borderRadius: '8px', fontSize: '0.86rem', marginBottom: '16px' }}>
                  {branchFormError}
                </div>
              )}

              <form onSubmit={handleCreateBranch}>
                <div className="mb-form-grid">
                  <div className="mb-input-group">
                    <label>{isCollege ? 'Partner / Site Name *' : 'Branch or Campus Name *'}</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Pune Hub, Infosys Center"
                      value={branchForm.branch_name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBranchForm((prev) => {
                          const autoUser = val.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 15);
                          return { ...prev, branch_name: val, username: prev.username || autoUser };
                        });
                      }}
                    />
                  </div>

                  <div className="mb-input-group">
                    <label>Manager Login Username *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. pune_hub_admin"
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
                        style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: '#64748B', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600 }}
                      >
                        {showBranchPassword ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="mb-form-actions">
                  <button type="button" className="mb-btn-outline" onClick={() => setShowAddBranchForm(false)} disabled={creatingBranch}>
                    Cancel
                  </button>
                  <button type="submit" className="mb-btn-primary" disabled={creatingBranch}>
                    {creatingBranch ? 'Creating...' : 'Create & Generate Access →'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#0F172A', margin: 0 }}>
            {isCollege ? `Active Partner Sites (${branches.length})` : `Active Network Hubs (${branches.length + 1})`}
          </h3>
          <span style={{ fontSize: '0.82rem', color: '#64748B' }}>Live roll-up sync enabled</span>
        </div>

        <div className="mb-branches-grid">
          {!isCollege && (
            <div className="mb-branch-card is-hq">
              <span className="mb-hq-pill">Headquarters</span>
              <div className="mb-card-top">
                <div className="mb-card-avatar" style={{ background: '#F5F3FF', color: '#6857DF' }}>HQ</div>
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
                  <span>HQ Portal Link</span>
                </a>
                <span style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 500 }}>Master HQ</span>
              </div>
            </div>
          )}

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
                    {b.username} • {b.email ? (b.email_verified ? b.email : `${b.email} (Unverified)`) : 'Pending Manager Email'}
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
                <a href={b.slug ? `/kiosk/${b.slug}` : '#'} target="_blank" rel="noreferrer" className="mb-kiosk-btn">
                  <span>{isCollege ? 'Site Portal Link' : 'Branch Portal Link'}</span>
                </a>
                <button
                  type="button"
                  className="mb-delete-btn"
                  style={{ color: '#4F46E5', borderColor: '#E0E7FF', background: '#EEF2FF' }}
                  title="Edit"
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
                  title="Remove"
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
  );
}
