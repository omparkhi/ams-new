import React, { useState } from 'react';
import { ShiftSettingsIcon } from '../../../components/CustomNavIcons';
import { formatShiftTime } from '../../../utils/timeUtils';
import { GeofenceMapModal } from '../../../components/GeofenceMapPicker';
import { useAdmin } from './AdminContext';
import { CustomPayrollSelect } from './adminUtils';

export default function AdminSettingsTab() {
  const {
    user,
    isCollege,
    isClassroomMode,
    settingsSubTab,
    setSettingsSubTab,
    settingsSaving,
    settingsAlert,
    setSettingsAlert,
    companyInfo,
    setCompanyInfo,
    kioskInfo,
    setKioskInfo,
    classroomSubjects,
    classroomStats,
    todayLectures,
    newSubjectForm,
    setNewSubjectForm,
    lectureBusy,
    classroomLocations,
    newLocationForm,
    setNewLocationForm,
    detectingRoomLoc,
    detectingAdminLoc,
    adminLocMsg,
    regeneratingPin,
    loadDashboardData,
    handleSaveSettings,
    handleAddClassroomSubject,
    handleDeleteClassroomSubject,
    handleRegeneratePin,
    handleDetectAdminLocation,
    handleDetectRoomLocation,
    handleAddClassroomLocation,
    handleDeleteClassroomLocation,
  } = useAdmin();

  const [geoMapModalTarget, setGeoMapModalTarget] = useState(null);

  const collegeRadiusPresets = [
    { value: 10, label: '10m (Tight Room)' },
    { value: 15, label: '15m (Small Classroom)' },
    { value: 25, label: '25m (Classroom / Wing)' },
    { value: 50, label: '50m (Department Block)' },
    { value: 100, label: '100m (Campus Zone)' }
  ];
  const corpRadiusPresets = [
    { value: 25, label: '25m (Tight Building)' },
    { value: 50, label: '50m (Strict Building)' },
    { value: 100, label: '100m (Standard)' },
    { value: 250, label: '250m (Large Office)' },
    { value: 500, label: '500m (Large Campus)' }
  ];
  const baseRadiusOptions = isCollege ? collegeRadiusPresets : corpRadiusPresets;
  const currentPrimaryRadius = Number(companyInfo.geofence_radius || (isCollege ? 25 : 100));
  const primaryRadiusOptions = baseRadiusOptions.some((o) => o.value === currentPrimaryRadius)
    ? baseRadiusOptions
    : [{ value: currentPrimaryRadius, label: `${currentPrimaryRadius}m (Custom Map)` }, ...baseRadiusOptions];

  const roomBaseValues = [10, 15, 25, 30, 50, 100];
  const currentNewRoomRadius = Number(newLocationForm.radius || 30);
  const newRoomRadiusOptions = roomBaseValues.includes(currentNewRoomRadius)
    ? roomBaseValues
    : [currentNewRoomRadius, ...roomBaseValues];

  return (
    <form id="company-settings-form" onSubmit={handleSaveSettings} className="payroll-layout-wrapper">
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
            <span className="payroll-sec-label">Location &amp; Wi-Fi</span>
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

        {/* SUB-TAB 1 */}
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
                    <CustomPayrollSelect
                      minWidth="235px"
                      value={companyInfo.eligibility_mode}
                      options={[
                        { value: 'individual', label: `Each Subject >= ${companyInfo.min_attendance_pct || 75}%` },
                        { value: 'overall', label: `Overall Average >= ${companyInfo.min_attendance_pct || 75}%` }
                      ]}
                      onChange={(val) => setCompanyInfo({ ...companyInfo, eligibility_mode: val })}
                    />
                  </div>
                  <div className="payroll-control-group">
                    <label className="payroll-control-label">Default Punch Window:</label>
                    <CustomPayrollSelect
                      minWidth="175px"
                      value={Number(companyInfo.default_buffer_minutes ?? 0)}
                      options={[
                        { value: 0, label: 'Unlimited (No Lock)' },
                        { value: 2, label: '2 Minutes Buffer' },
                        { value: 3, label: '3 Minutes Buffer' },
                        { value: 5, label: '5 Minutes Buffer' },
                        { value: 10, label: '10 Minutes Buffer' }
                      ]}
                      onChange={(val) => setCompanyInfo({ ...companyInfo, default_buffer_minutes: Number(val) })}
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="btn-solid-primary"
                  disabled={settingsSaving}
                  style={{ padding: '7px 14px', fontSize: '0.82rem' }}
                >
                  {settingsSaving ? 'Saving...' : 'Save Policy Rules'}
                </button>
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

                        <tr>
                          <td><strong>Late Grace Period (Mins)</strong></td>
                          <td style={{ color: '#64748B' }}>Minutes allowed after shift start before check-in locks as Half Day</td>
                          <td style={{ textAlign: 'right' }}>
                            <input
                              type="number"
                              min="0"
                              max="360"
                              className="payroll-input"
                              style={{ width: '90px' }}
                              value={companyInfo.grace_minutes ?? 30}
                              onChange={(e) => setCompanyInfo({ ...companyInfo, grace_minutes: Number(e.target.value) })}
                            />
                          </td>
                        </tr>

                        <tr>
                          <td><strong>Half-Day Min Hours</strong></td>
                          <td style={{ color: '#64748B' }}>Minimum hours required for Half Day (below this = Short Attendance / 0 Pay)</td>
                          <td style={{ textAlign: 'right' }}>
                            <input
                              type="number"
                              step="0.5"
                              min="0.5"
                              max="12"
                              className="payroll-input"
                              style={{ width: '90px' }}
                              value={companyInfo.half_day_min_hours ?? '3.5'}
                              onChange={(e) => setCompanyInfo({ ...companyInfo, half_day_min_hours: e.target.value })}
                            />
                          </td>
                        </tr>

                        <tr>
                          <td><strong>Check-Out Cooldown (Mins)</strong></td>
                          <td style={{ color: '#64748B' }}>Minimum gap after check-in to prevent accidental double-scan check-outs</td>
                          <td style={{ textAlign: 'right' }}>
                            <input
                              type="number"
                              min="0"
                              max="480"
                              className="payroll-input"
                              style={{ width: '90px' }}
                              value={companyInfo.min_checkout_cooldown ?? 15}
                              onChange={(e) => setCompanyInfo({ ...companyInfo, min_checkout_cooldown: Number(e.target.value) })}
                            />
                          </td>
                        </tr>

                        <tr>
                          <td><strong>If Check-Out Missed</strong></td>
                          <td style={{ color: '#64748B' }}>Automatic fallback grade when check-out is missing after day ends</td>
                          <td style={{ textAlign: 'right' }}>
                            <CustomPayrollSelect
                              minWidth="205px"
                              value={companyInfo.missed_checkout_rule || 'half_day'}
                              options={[
                                { value: 'half_day', label: 'Mark Half Day (0.5 Pay)' },
                                { value: 'absent', label: 'Mark Pending / Absent (0)' }
                              ]}
                              onChange={(val) => setCompanyInfo({ ...companyInfo, missed_checkout_rule: val })}
                            />
                          </td>
                        </tr>

                        <tr>
                          <td><strong>Strict Half-Day Lock</strong></td>
                          <td style={{ color: '#64748B' }}>Lock biometric check-out with countdown until Half-Day Min Hours finish</td>
                          <td style={{ textAlign: 'right' }}>
                            <CustomPayrollSelect
                              minWidth="150px"
                              value={companyInfo.strict_half_day_lock ? 'locked' : 'cooldown'}
                              options={[
                                { value: 'cooldown', label: 'Cooldown Only' },
                                { value: 'locked', label: 'Timer Locked' }
                              ]}
                              onChange={(val) => setCompanyInfo({ ...companyInfo, strict_half_day_lock: val === 'locked' })}
                            />
                          </td>
                        </tr>

                        <tr>
                          <td><strong>After-Shift Check-In Cutoff</strong></td>
                          <td style={{ color: '#64748B' }}>Block new biometric check-ins once shift window closes</td>
                          <td style={{ textAlign: 'right' }}>
                            <CustomPayrollSelect
                              minWidth="150px"
                              value={companyInfo.block_after_shift_end !== false ? 'block' : 'allow'}
                              options={[
                                { value: 'block', label: 'Block After Shift' },
                                { value: 'allow', label: 'Allow Anytime' }
                              ]}
                              onChange={(val) => setCompanyInfo({ ...companyInfo, block_after_shift_end: val === 'block' })}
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

        {/* SUB-TAB 2 */}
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

        {/* SUB-TAB 3 */}
        {settingsSubTab === 'security' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="modern-card">
              <div className="card-header-flex">
                <div>
                  <h3 className="card-title">
                    {isCollege ? 'Classroom Geofencing & Campus Wi-Fi Lock (5)' : 'Geofencing & Office Wi-Fi Lock (5)'}
                  </h3>
                  <p className="card-subtitle">
                    GPS perimeter &amp; IP verification rules {adminLocMsg ? `• ✓ ${adminLocMsg}` : ''}
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setGeoMapModalTarget({ type: 'primary' })}
                    className="btn-outline"
                    title="Visualize and adjust geofence circle on satellite map"
                  >
                    Map Visualizer
                  </button>
                  <button
                    type="button"
                    onClick={handleDetectAdminLocation}
                    disabled={detectingAdminLoc}
                    className="btn-outline"
                  >
                    {detectingAdminLoc ? 'Detecting GPS...' : 'Detect Current Location'}
                  </button>
                </div>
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
                          value={currentPrimaryRadius}
                          options={primaryRadiusOptions}
                          onChange={(val) => setCompanyInfo({ ...companyInfo, geofence_radius: Number(val) })}
                        />
                      </td>
                    </tr>

                    {!isCollege && (
                      <tr>
                        <td><strong>Admin Reception Kiosk GPS</strong></td>
                        <td style={{ color: '#64748B' }}>Allow desktop Admin Kiosk tab without GPS while keeping Member phones strict</td>
                        <td style={{ textAlign: 'right' }}>
                          <CustomPayrollSelect
                            minWidth="165px"
                            value={companyInfo.bypass_geofence_admin_kiosk !== false ? 1 : 0}
                            options={[
                              { value: 1, label: 'Skip on Admin Tab' },
                              { value: 0, label: 'Require Everywhere' }
                            ]}
                            onChange={(val) => setCompanyInfo({ ...companyInfo, bypass_geofence_admin_kiosk: Boolean(val) })}
                          />
                        </td>
                      </tr>
                    )}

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
                    <h3 className="card-title">Saved Rooms, Labs &amp; Campus Zones ({classroomLocations.length})</h3>
                    <p className="card-subtitle">
                      Add multiple rooms or practical labs so faculty can switch lecture locations without breaking student GPS
                    </p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setGeoMapModalTarget({ type: 'new_room' })}
                      className="btn-outline"
                    >
                      Adjust on Map
                    </button>
                    <button
                      type="button"
                      onClick={handleDetectRoomLocation}
                      disabled={detectingRoomLoc}
                      className="btn-outline"
                    >
                      {detectingRoomLoc ? 'Capturing...' : 'Capture Current GPS'}
                    </button>
                  </div>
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
                      value={currentNewRoomRadius}
                      onChange={(e) => setNewLocationForm({ ...newLocationForm, radius: Number(e.target.value) })}
                    >
                      {newRoomRadiusOptions.map((val) => (
                        <option key={val} value={val}>{val}m</option>
                      ))}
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
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              <button
                                type="button"
                                className="btn-outline"
                                style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                                onClick={() => setGeoMapModalTarget({ type: 'saved_room', loc })}
                              >
                                View Map
                              </button>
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
                            </div>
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

      <GeofenceMapModal
        isOpen={Boolean(geoMapModalTarget)}
        onClose={() => setGeoMapModalTarget(null)}
        title={
          geoMapModalTarget?.type === 'saved_room'
            ? `${geoMapModalTarget.loc?.name || 'Saved Room'} — Map Boundary`
            : geoMapModalTarget?.type === 'new_room'
              ? `Room / Lab Boundary (${newLocationForm.name || 'New Room'})`
              : `${isCollege ? 'Campus' : 'Office'} Geofence Boundary`
        }
        subtitle={
          geoMapModalTarget?.type === 'saved_room'
            ? 'Preview the registered perimeter circle on satellite view (load into editor above to modify & re-save).'
            : 'Drag the purple pin onto the exact center of the classroom/building roof and slide the radius so it stops before the door or road.'
        }
        latitude={
          geoMapModalTarget?.type === 'saved_room'
            ? geoMapModalTarget.loc?.latitude
            : geoMapModalTarget?.type === 'new_room'
              ? (newLocationForm.latitude || companyInfo.latitude)
              : companyInfo.latitude
        }
        longitude={
          geoMapModalTarget?.type === 'saved_room'
            ? geoMapModalTarget.loc?.longitude
            : geoMapModalTarget?.type === 'new_room'
              ? (newLocationForm.longitude || companyInfo.longitude)
              : companyInfo.longitude
        }
        radius={
          geoMapModalTarget?.type === 'saved_room'
            ? (geoMapModalTarget.loc?.radius || 30)
            : geoMapModalTarget?.type === 'new_room'
              ? currentNewRoomRadius
              : currentPrimaryRadius
        }
        minRadius={3}
        maxRadius={isCollege ? 200 : 500}
        onCoordinatesChange={
          geoMapModalTarget?.type === 'saved_room'
            ? undefined
            : (lat, lon) => {
                if (geoMapModalTarget?.type === 'primary') {
                  setCompanyInfo((prev) => ({ ...prev, latitude: lat, longitude: lon, geofence_enabled: true }));
                } else if (geoMapModalTarget?.type === 'new_room') {
                  setNewLocationForm((prev) => ({ ...prev, latitude: lat, longitude: lon }));
                }
              }
        }
        onRadiusChange={
          geoMapModalTarget?.type === 'saved_room'
            ? undefined
            : (val) => {
                if (geoMapModalTarget?.type === 'primary') {
                  setCompanyInfo((prev) => ({ ...prev, geofence_radius: val }));
                } else if (geoMapModalTarget?.type === 'new_room') {
                  setNewLocationForm((prev) => ({ ...prev, radius: val }));
                }
              }
        }
      />
    </form>
  );
}
