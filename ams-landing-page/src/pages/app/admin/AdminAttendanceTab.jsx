import React, { useState } from 'react';
import { formatTimeIST } from '../../../utils/timeUtils';
import { useAdmin } from './AdminContext';
import { resolveImageUrl, StudentAvatarThumb } from './adminUtils';

export default function AdminAttendanceTab() {
  const [attSubTab, setAttSubTab] = useState('matrix'); // 'matrix' | 'rollcall' | 'logs'
  const {
    user,
    isMasterAdmin,
    isClassroomMode,
    downloading,
    handleDownloadExcel,
    classroomSummary,
    classroomSubjects,
    companyInfo,
    totalStudents,
    selectedSubjectCard,
    setSelectedSubjectCard,
    classroomTodayRecords,
    activeLecture,
    classroomViewFilter,
    setClassroomViewFilter,
    searchQuery,
    setSearchQuery,
    setModalImage,
    rosterSessionId,
    setRosterSessionId,
    lectureBusy,
    todayLectures,
    handleDeleteLectureSession,
    manualReasonDraft,
    setManualReasonDraft,
    sessionRoster,
    rosterLoading,
    adjustingStudentKey,
    handleManualAdjust,
    lectureSessionFilter,
    setLectureSessionFilter,
    roster,
    filteredRoster,
    presentStudents,
    absentStudents,
    attHalfDayCount,
    attMissedCount,
    activeFilter,
    setActiveFilter,
    handleForceCheckin,
    handleForceCheckout,
    todayIso,
    selectedAttendanceDate,
    setSelectedAttendanceDate,
    activeAttData,
    dateLoading,
    loadAttendanceForDate,
    openRegularizeModal,
    renderBranchFilterPills,
    renderLectureControlBar,
  } = useAdmin();

  if (isClassroomMode) {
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

        {/* CLEAN 3-TAB NAVIGATION + STUDENT SEARCH */}
        <div className="payroll-filter-bar" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div className="filter-buttons-group" style={{ gap: '8px' }}>
            {[
              { key: 'matrix', label: `Subjects & Matrix (${subjectCardsList.length})` },
              { key: 'rollcall', label: 'Manual Roll-Call & OD' },
              { key: 'logs', label: `Today's Scan Log (${classroomTodayRecords.length})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`btn-outline roster-filter-btn ${attSubTab === tab.key ? 'active' : ''}`}
                onClick={() => setAttSubTab(tab.key)}
                style={{
                  borderColor: attSubTab === tab.key ? '#5B50E5' : undefined,
                  background: attSubTab === tab.key ? '#EEF2FF' : undefined,
                  color: attSubTab === tab.key ? '#4338CA' : undefined,
                  fontWeight: attSubTab === tab.key ? 700 : 500,
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div className="member-search-wrap" style={{ minWidth: '220px' }}>
              <svg className="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                placeholder="Search student..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="member-search-input"
              />
            </div>

            {isMasterAdmin && (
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

        {attSubTab === 'matrix' && (
          <>
            {/* SUBJECT-WISE ATTENDANCE SUMMARY CARDS */}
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

        {/* SUBJECT-SPECIFIC STUDENT ROSTER OR FULL MATRIX */}
        {activeSubjectCard ? (
          <div className="att-table-section">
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
                              <StudentAvatarThumb
                                name={stu.name}
                                imageUrl={scanToday?.snapshot_url || null}
                                onPreview={setModalImage}
                              />
                              <div>
                                <div className="name">{stu.name}</div>
                                <div className="sub">{stu.branch_name}</div>
                              </div>
                            </div>
                          </td>
                          <td>
                            {scanToday ? (
                              <span className={`status-chip ${scanToday.status === 'Absent' ? 'absent' : 'present'}`}>
                                {scanToday.status || 'Present'} • {scanToday.marked_at}
                              </span>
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
            <div className="att-table-section">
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
                              <StudentAvatarThumb
                                name={stu.name}
                                imageUrl={stu.snapshot_url || stu.avatar_url}
                                onPreview={setModalImage}
                              />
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

            <div className="att-table-section">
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
          </>
        )}
          </>
        )}

        {/* LECTURE ROLL-CALL & MANUAL ADJUSTMENT */}
        {attSubTab === 'rollcall' && (
        <div className="att-table-section">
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
                    <th>Photo Proof</th>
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
                          <td>
                            <div className="member-cell">
                              <StudentAvatarThumb
                                name={st.name}
                                imageUrl={st.snapshot_url}
                                onPreview={setModalImage}
                              />
                              <div className="name">{st.name}</div>
                            </div>
                          </td>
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
                          <td>
                            {st.snapshot_url ? (
                              <button
                                type="button"
                                className="btn-outline"
                                style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                                onClick={() => setModalImage(resolveImageUrl(st.snapshot_url))}
                              >
                                View Photo
                              </button>
                            ) : (
                              <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}>—</span>
                            )}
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
                      <td colSpan="5" style={{ textAlign: 'center', padding: '20px 0', color: '#94A3B8' }}>
                        No students enrolled in this classroom yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
        )}

        {/* TODAY'S SUBJECT SCANS */}
        {attSubTab === 'logs' && (
        <div className="att-table-section">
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
                  <th>Photo Proof</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {classroomTodayRecords
                  .filter((r) => !lectureSessionFilter || String(r.session_id) === lectureSessionFilter)
                  .map((r) => (
                    <tr key={r.id}>
                      <td>
                        <div className="member-cell">
                          <StudentAvatarThumb
                            name={r.name}
                            imageUrl={r.snapshot_url}
                            onPreview={setModalImage}
                          />
                          <div>
                            <div className="name">{r.name}</div>
                            <div className="sub">{r.branch_name}</div>
                          </div>
                        </div>
                      </td>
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
                        {r.snapshot_url ? (
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                            onClick={() => setModalImage(resolveImageUrl(r.snapshot_url))}
                          >
                            View Photo
                          </button>
                        ) : (
                          <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}>—</span>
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
                    <td colSpan="6" style={{ textAlign: 'center', padding: '24px 0', color: '#94A3B8' }}>
                      No lecture attendance scans recorded today yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        )}
      </div>
    );
  }

  return (
    <div>
      {renderBranchFilterPills()}

      <div className="att-table-section">
        <div className="card-header-flex roster-header-flex" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h3 className="card-title">
              {selectedAttendanceDate === todayIso
                ? 'Live Attendance Roster (Today)'
                : `Attendance Roster — ${activeAttData?.date || selectedAttendanceDate}`}
            </h3>
            <p className="card-subtitle">
              Real-time contactless check-in/out records &amp; regularization
              {dateLoading ? ' • Refreshing...' : ''}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <input
              type="date"
              className="payroll-input"
              style={{ width: 'auto', minWidth: '148px' }}
              max={todayIso}
              value={selectedAttendanceDate}
              onChange={(e) => {
                const nextDate = e.target.value || todayIso;
                setSelectedAttendanceDate(nextDate);
                loadAttendanceForDate(nextDate);
              }}
            />
            <div className="filter-buttons-group">
              {[
                { key: 'all', label: `All (${roster.length})`, variant: 'roster-filter-all' },
                { key: 'present', label: `Present (${presentStudents})`, variant: 'roster-filter-present' },
                { key: 'half_day', label: `Half Day (${attHalfDayCount})`, variant: 'roster-filter-all' },
                { key: 'missed_checkout', label: `Missed Checkout (${attMissedCount})`, variant: 'roster-filter-absent' },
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
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                      <span className="dept-pill">
                        {r.day_status === 'Half Day' && r.checkin_flag === 'Late'
                          ? 'Half Day (Late)'
                          : (r.day_status || 'Absent')}
                      </span>
                      {r.checkout_status === 'Missed Checkout' && (
                        <span style={{ fontSize: '0.70rem', fontWeight: 600, color: '#D97706' }}>
                          Missed Checkout
                        </span>
                      )}
                      {r.checkout_status === 'Admin Regularized' && (
                        <span style={{ fontSize: '0.70rem', fontWeight: 600, color: '#6857DF' }}>
                          Admin Regularized
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      {selectedAttendanceDate === todayIso && r.allow_checkout ? (
                        <button
                          className="btn-table-action checkout"
                          onClick={() => handleForceCheckout(r.name, r.company_id)}
                        >
                          Force Checkout
                        </button>
                      ) : selectedAttendanceDate === todayIso && !r.checkin ? (
                        <button
                          className="btn-table-action checkin"
                          onClick={() => handleForceCheckin(r.name, r.company_id)}
                        >
                          Check In
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="payroll-btn-action edit-salary"
                        onClick={() => openRegularizeModal(r)}
                      >
                        {r.checkout_status === 'Missed Checkout' ? 'Fix Checkout' : 'Regularize'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
