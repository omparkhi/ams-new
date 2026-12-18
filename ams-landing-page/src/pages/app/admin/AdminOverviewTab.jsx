import React, { useState, useEffect } from 'react';
import { formatTimeIST, formatShiftTime } from '../../../utils/timeUtils';
import { useAdmin } from './AdminContext';
import { resolveImageUrl, StudentAvatarThumb } from './adminUtils';

function buildSmoothMonotonePath(points, minY = 20, maxY = 175) {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x} ${points[0].y}`;
  if (n === 2) {
    const midX = (points[0].x + points[1].x) / 2;
    return `M ${points[0].x} ${points[0].y} C ${midX.toFixed(1)} ${points[0].y}, ${midX.toFixed(1)} ${points[1].y}, ${points[1].x} ${points[1].y}`;
  }

  const dx = [];
  const dy = [];
  const slopes = [];
  for (let i = 0; i < n - 1; i++) {
    const h = Math.max(1, points[i + 1].x - points[i].x);
    dx.push(h);
    const v = points[i + 1].y - points[i].y;
    dy.push(v);
    slopes.push(v / h);
  }

  const tangents = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const sumSq = a * a + b * b;
      if (sumSq > 9) {
        const scale = 3 / Math.sqrt(sumSq);
        tangents[i] = scale * a * slopes[i];
        tangents[i + 1] = scale * b * slopes[i];
      }
    }
  }

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    const cp1x = points[i].x + h / 3;
    const cp1y = Math.min(maxY, Math.max(minY, points[i].y + (tangents[i] * h) / 3));
    const cp2x = points[i + 1].x - h / 3;
    const cp2y = Math.min(maxY, Math.max(minY, points[i + 1].y - (tangents[i + 1] * h) / 3));
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${points[i + 1].x} ${points[i + 1].y}`;
  }
  return d;
}

export default function AdminOverviewTab() {
  const {
    user,
    isMasterAdmin,
    isClassroomMode,
    isInsideClassWorkspace,
    activeClassObj,
    activatingCreds,
    credError,
    setCredError,
    activatedShareMap,
    setActivatedShareMap,
    copiedActivatedId,
    handleActivateBranchCredentials,
    handleCopyActivatedCredentials,
    handleOpenEditBranch,
    setActiveTab,
    classroomSubjects,
    classroomSummary,
    classroomStats,
    activeLecture,
    todayLectures,
    classroomTodayRecords,
    companyInfo,
    totalStudents,
    presentStudents,
    absentStudents,
    fullDayCount,
    roster,
    filteredRoster,
    searchQuery,
    setSearchQuery,
    avatarErrors,
    setAvatarErrors,
    setShowAddUserModal,
    setModalImage,
    downloading,
    handleDownloadExcel,
    handleForceCheckin,
    handleForceCheckout,
    renderLectureControlBar,
  } = useAdmin();

  const [credUsername, setCredUsername] = useState('');
  const [credPassword, setCredPassword] = useState('');
  const [credEmail, setCredEmail] = useState('');
  const [showCredPass, setShowCredPass] = useState(false);
  const [showResetCredForm, setShowResetCredForm] = useState(false);
  const [hoveredChartIdx, setHoveredChartIdx] = useState(null);

  useEffect(() => {
    if (activeClassObj) {
      setCredUsername(activeClassObj.username || '');
      setCredPassword('');
      setCredEmail(activeClassObj.email || '');
      setShowResetCredForm(false);
      setCredError('');
    }
  }, [activeClassObj?.id]);

  const handleGenerateClassPassword = () => {
    const num = Math.floor(1000 + Math.random() * 9000);
    const prefix = (activeClassObj?.department_code || 'Cls').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4) || 'Cls';
    setCredPassword(`${prefix}@${num}`);
    setShowCredPass(true);
  };

  const handleSubmitClassCredentials = async (e) => {
    e.preventDefault();
    if (!activeClassObj) return;
    await handleActivateBranchCredentials(activeClassObj.id, {
      username: credUsername.trim(),
      password: credPassword.trim(),
      email: credEmail.trim(),
    });
    setShowResetCredForm(false);
  };

  if (isClassroomMode) {
    const subjNames = classroomSummary.subjects && classroomSummary.subjects.length > 0
      ? classroomSummary.subjects
      : classroomSubjects.map((s) => s.name);
    const subjectCardsMap = {};
    (classroomSummary.subject_cards || []).forEach((sc) => {
      subjectCardsMap[sc.name] = sc;
    });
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
      const scMeta = subjectCardsMap[sname];
      const totalStuInClass = scMeta?.total_students ?? stus.length ?? totalStudents;
      const presentToday = scMeta?.today_present ?? 0;
      const lecturesConducted = scMeta?.lectures_conducted ?? 0;
      return {
        name: sname,
        pct: tot > 0 ? Math.round((att / tot) * 100) : 0,
        hasData: tot > 0,
        present: presentToday,
        absent: Math.max(0, totalStuInClass - presentToday),
        totalStudents: totalStuInClass,
        lecturesConducted,
        attendedSum: att,
        conductedSum: tot,
      };
    });

    const eligibleCount = (classroomSummary.students || []).filter((s) => !s.below_75).length;
    const defaulterCount = classroomSummary.defaulter_count || 0;
    const minPct = Number(classroomSummary.min_attendance_pct || companyInfo.min_attendance_pct || 75);
    const eligMode = classroomSummary.eligibility_mode || companyInfo.eligibility_mode || 'individual';
    const activePresentCount = classroomStats?.active_session_present ?? 0;
    const avgPct = classroomSummary.avg_attendance_pct ?? 0;

    const ARC_LEN = 204.2;
    const eligibleFrac = totalStudents > 0 ? Math.min(1, Math.max(0, eligibleCount / totalStudents)) : 0;
    const eligibleLen = eligibleFrac * ARC_LEN;

    const hasAnyTrend = (classroomSummary.total_lectures || 0) > 0 && chartSubjects.length > 0;
    const plotPoints = chartSubjects.length === 1
      ? [
        {
          x: 60,
          y: 175,
          label: 'Start',
          fullName: 'Baseline',
          pct: 0,
          present: 0,
          absent: 0,
          lecturesConducted: 0,
          isBaseline: true,
        },
        {
          x: 600,
          y: 175 - (chartSubjects[0].pct / 100) * 155,
          label: chartSubjects[0].name,
          fullName: chartSubjects[0].name,
          pct: chartSubjects[0].pct,
          present: chartSubjects[0].present,
          absent: chartSubjects[0].absent,
          lecturesConducted: chartSubjects[0].lecturesConducted,
        }
      ]
      : chartSubjects.map((cs, idx) => {
        const stepX = chartSubjects.length > 1 ? 540 / (chartSubjects.length - 1) : 0;
        return {
          x: Math.round(60 + idx * stepX),
          y: Math.round(175 - (cs.pct / 100) * 155),
          label: cs.name.length > 10 ? `${cs.name.slice(0, 9)}…` : cs.name,
          fullName: cs.name,
          pct: cs.pct,
          present: cs.present,
          absent: cs.absent,
          lecturesConducted: cs.lecturesConducted,
        };
      });

    const linePathD = buildSmoothMonotonePath(plotPoints, 20, 175);
    const areaPathD = plotPoints.length > 0
      ? `${linePathD} L ${plotPoints[plotPoints.length - 1].x} 175 L ${plotPoints[0].x} 175 Z`
      : '';
    const lastPt = plotPoints[plotPoints.length - 1] || { x: 600, y: 175 };
    const hoveredPoint =
      hoveredChartIdx !== null && plotPoints[hoveredChartIdx] && !plotPoints[hoveredChartIdx].isBaseline
        ? plotPoints[hoveredChartIdx]
        : null;

    const miniSubjectBars = Array.from({ length: 7 }, (_, i) => {
      if (chartSubjects[i]) {
        return Math.max(15, chartSubjects[i].pct);
      }
      return [35, 50, 62, 48, 65, 72, Math.max(15, Math.round(avgPct))][i];
    });

    const activeShareCard = isInsideClassWorkspace && activeClassObj
      ? activatedShareMap[String(activeClassObj.id)] || null
      : null;

    return (
      <div>
        {isInsideClassWorkspace && activeClassObj && (activeShareCard || !activeClassObj.credential_active || showResetCredForm) && (
          <div style={{ marginBottom: '18px' }}>
            {activeShareCard ? (
              <div className="mb-share-card" style={{ marginBottom: 0 }}>
                <div className="mb-share-badge">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  <span>Coordinator Login Ready to Share</span>
                </div>
                <h3 style={{ margin: '0 0 4px 0', fontSize: '1.15rem', color: '#0F172A', fontWeight: 700 }}>
                  {activeShareCard.branch_name} Credentials Activated!
                </h3>
                <p style={{ margin: 0, fontSize: '0.86rem', color: '#475569' }}>
                  Share these login details with the class coordinator / HOD. They can sign in immediately and add subjects for this class.
                </p>

                <div className="mb-share-grid">
                  <div>
                    <div className="mb-share-item-label">Portal Login URL</div>
                    <div className="mb-share-item-val" style={{ fontSize: '0.85rem' }}>{window.location.origin}/login</div>
                  </div>
                  <div>
                    <div className="mb-share-item-label">Coordinator Username</div>
                    <div className="mb-share-item-val">{activeShareCard.username}</div>
                  </div>
                  <div>
                    <div className="mb-share-item-label">Password</div>
                    <div className="mb-share-item-val">{activeShareCard.temporary_password}</div>
                  </div>
                  <div>
                    <div className="mb-share-item-label">Student Portal &amp; PIN</div>
                    <div className="mb-share-item-val" style={{ fontSize: '0.84rem' }}>
                      /kiosk/{activeShareCard.slug} • PIN {activeShareCard.kiosk_pin}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginTop: '14px' }}>
                  <button
                    type="button"
                    className="mb-btn-whatsapp"
                    onClick={() => handleCopyActivatedCredentials(activeShareCard)}
                  >
                    <span>{copiedActivatedId === String(activeShareCard.id) ? 'Copied to Clipboard!' : 'Copy WhatsApp / Email Details'}</span>
                  </button>
                  <a
                    href={activeShareCard.slug ? `/kiosk/${activeShareCard.slug}` : '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="mb-btn-outline"
                  >
                    Open Student Link →
                  </a>
                  <button
                    type="button"
                    className="mb-btn-outline"
                    style={{ marginLeft: 'auto' }}
                    onClick={() => setActivatedShareMap((prev) => {
                      const next = { ...prev };
                      delete next[String(activeClassObj.id)];
                      return next;
                    })}
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (!activeClassObj.credential_active || showResetCredForm) ? (
              <div className="mb-form-card" style={{ marginBottom: 0, borderColor: '#DDD6FE', background: 'linear-gradient(180deg, #FAF9FF 0%, #FFFFFF 100%)' }}>
                <div className="mb-form-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                      <span className={`mb-cred-badge ${activeClassObj.credential_active ? 'active' : 'pending'}`}>
                        {activeClassObj.credential_active ? '● Reset Coordinator Login' : '● Credential Pending'}
                      </span>
                    </div>
                    <h3 style={{ margin: '0 0 4px 0' }}>
                      {showResetCredForm
                        ? `Issue New Password for ${activeClassObj.branch_name}`
                        : `Create Faculty Login for ${activeClassObj.branch_name}`}
                    </h3>
                    <p style={{ margin: 0 }}>
                      Assign a username and password for this year&apos;s coordinator, then copy &amp; share the login card in one click.
                    </p>
                  </div>
                </div>

                {credError && (
                  <div style={{ background: '#FEE2E2', color: '#B91C1C', padding: '10px 14px', borderRadius: '8px', fontSize: '0.85rem', marginBottom: '14px' }}>
                    {credError}
                  </div>
                )}

                <form onSubmit={handleSubmitClassCredentials}>
                  <div className="mb-form-grid">
                    <div className="mb-input-group">
                      <label>Coordinator Username *</label>
                      <input
                        type="text"
                        required
                        minLength={3}
                        placeholder="e.g. cse_1styear"
                        value={credUsername}
                        onChange={(e) => setCredUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ''))}
                      />
                    </div>

                    <div className="mb-input-group">
                      <label>Access Password *</label>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <div style={{ position: 'relative', flex: 1 }}>
                          <input
                            type={showCredPass ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            minLength={6}
                            placeholder="Min. 6 characters"
                            value={credPassword}
                            onChange={(e) => setCredPassword(e.target.value)}
                            style={{ paddingRight: '42px', width: '100%' }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowCredPass((p) => !p)}
                            tabIndex="-1"
                            style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', fontSize: '0.75rem', fontWeight: 600, color: '#64748B', cursor: 'pointer' }}
                          >
                            {showCredPass ? 'Hide' : 'Show'}
                          </button>
                        </div>
                        <button
                          type="button"
                          className="btn-outline"
                          onClick={handleGenerateClassPassword}
                          style={{ padding: '0 12px', fontSize: '0.78rem', whiteSpace: 'nowrap', color: '#5B4BD6', borderColor: '#DDD6FE', background: '#F5F3FF' }}
                        >
                          Generate
                        </button>
                      </div>
                    </div>

                    <div className="mb-input-group">
                      <label>Coordinator Email (Optional)</label>
                      <input
                        type="email"
                        placeholder="hod@college.edu (optional)"
                        value={credEmail}
                        onChange={(e) => setCredEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="mb-form-actions">
                    {showResetCredForm && (
                      <button
                        type="button"
                        className="mb-btn-outline"
                        onClick={() => { setShowResetCredForm(false); setCredError(''); }}
                        disabled={activatingCreds}
                      >
                        Cancel
                      </button>
                    )}
                    <button type="submit" className="mb-btn-primary" disabled={activatingCreds}>
                      {activatingCreds
                        ? 'Saving...'
                        : showResetCredForm
                          ? 'Update Password & Show Share Card →'
                          : 'Create Credential & Show Share Card →'}
                    </button>
                  </div>
                </form>
              </div>
            ) : null}
          </div>
        )}

        {renderLectureControlBar({ showExport: false })}

        {/* 4 CLASSROOM KPI CARDS */}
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
                  : (isMasterAdmin ? 'Started by class coordinator' : 'Select a subject above to start a lecture')}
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

        {/* TOP ROW */}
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
                ) : !isMasterAdmin && (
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
              <div
                className="area-chart-container"
                onMouseLeave={() => setHoveredChartIdx(null)}
              >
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

                  <line
                    x1={(hoveredPoint || lastPt).x}
                    y1={(hoveredPoint || lastPt).y}
                    x2={(hoveredPoint || lastPt).x}
                    y2="175"
                    stroke="#5B50E5"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                  />
                  {plotPoints.map((pt, idx) => {
                    const isHovered = hoveredChartIdx === idx;
                    return (
                      <g
                        key={idx}
                        style={{ cursor: pt.isBaseline ? 'default' : 'pointer' }}
                        onMouseEnter={() => !pt.isBaseline && setHoveredChartIdx(idx)}
                      >
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isHovered ? 6.5 : 5}
                          fill="#5B50E5"
                          stroke="#FFFFFF"
                          strokeWidth="2.5"
                        />
                        {!pt.isBaseline && (
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r="24"
                            fill="transparent"
                          />
                        )}
                        <text
                          x={pt.x}
                          y="195"
                          fill={isHovered ? '#5B50E5' : '#94A3B8'}
                          fontSize="11"
                          fontWeight={isHovered ? '600' : '500'}
                          textAnchor="middle"
                        >
                          {pt.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {hoveredPoint && (
                  <div
                    className="chart-tooltip-floating classroom-chart-tooltip"
                    style={{
                      left: `${Math.min(86, Math.max(14, (hoveredPoint.x / 650) * 100))}%`,
                      top: `${Math.max(18, (hoveredPoint.y / 200) * 100)}%`,
                    }}
                  >
                    <div className="tooltip-subject-head">
                      <span>{hoveredPoint.fullName}</span>
                      <strong>{hoveredPoint.pct}%</strong>
                    </div>
                    <div className="tooltip-stats-row">
                      <span className="tooltip-stat present">
                        <i className="dot" /> Present: <strong>{hoveredPoint.present}</strong>
                      </span>
                      <span className="tooltip-stat absent">
                        <i className="dot" /> Absent: <strong>{hoveredPoint.absent}</strong>
                      </span>
                    </div>
                    <div className="tooltip-sub-meta">
                      {hoveredPoint.lecturesConducted} lecture{hoveredPoint.lecturesConducted === 1 ? '' : 's'} conducted
                    </div>
                  </div>
                )}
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

        {/* BOTTOM ROW */}
        <div className="modern-card" style={{ marginTop: '20px' }}>
          <div className="card-header-flex">
            <div>
              <h3 className="card-title">Today&apos;s Lecture Attendance Feed ({classroomTodayRecords.length})</h3>
              <p className="card-subtitle">Real-time subject-wise scans (1 scan = Present)</p>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              {!isMasterAdmin && (
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setActiveTab('mark-attendance')}
                >
                  Open Classroom Kiosk
                </button>
              )}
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
                        <StudentAvatarThumb
                          name={rec.name}
                          imageUrl={rec.snapshot_url}
                          onPreview={setModalImage}
                        />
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
                    <td>
                      {rec.status === 'Absent' ? (
                        <span className="status-chip absent">Absent</span>
                      ) : rec.status === 'Excused' ? (
                        <span className="status-chip" style={{ background: '#EEF2FF', color: '#4338CA', border: '1px solid #C7D2FE' }}>
                          Excused
                        </span>
                      ) : (
                        <span className="status-chip present">{rec.status || 'Present'}</span>
                      )}
                    </td>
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
  }

  return (
    <div>
      {/* TOP ROW */}
      <div className="dashboard-grid-top">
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

                <path
                  d="M 60 145 Q 150 130, 240 140 T 410 120 T 500 90 T 600 80 L 600 175 L 60 175 Z"
                  fill="url(#areaGradient)"
                />
                <path
                  d="M 60 145 Q 150 130, 240 140 T 410 120 T 500 90 T 600 80"
                  fill="none"
                  stroke="#5B50E5"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />

                <circle cx="600" cy="80" r="5" fill="#5B50E5" stroke="#FFFFFF" strokeWidth="2.5" />
                <line x1="600" y1="80" x2="600" y2="175" stroke="#5B50E5" strokeWidth="1.5" strokeDasharray="3 3" />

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
                  <path
                    d="M 25 100 A 65 65 0 0 1 155 100"
                    fill="none"
                    stroke="#F1F5F9"
                    strokeWidth="14"
                    strokeLinecap="round"
                  />
                  {totalStudents > 0 && presentStudents > 0 && (
                    <path
                      d={presentStudents === totalStudents
                        ? 'M 25 100 A 65 65 0 0 1 155 100'
                        : 'M 25 100 A 65 65 0 0 1 125 45'}
                      fill="none"
                      stroke="#5B50E5"
                      strokeWidth="14"
                      strokeLinecap="round"
                    />
                  )}
                  {totalStudents > 0 && absentStudents > 0 && (
                    <path
                      d={presentStudents === 0
                        ? 'M 25 100 A 65 65 0 0 1 155 100'
                        : 'M 132 50 A 65 65 0 0 1 155 100'}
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

      {/* MIDDLE ROW */}
      <div className="dashboard-grid-mid">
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

      {/* BOTTOM ROW */}
      <div className="modern-card roster-card">
        <div className="card-header-flex">
          <div>
            <h3 className="card-title">List of Member</h3>
            <p className="card-subtitle">Daily attendance logs &amp; biometric verification status</p>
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

                <div className="member-col-shift">
                  <div className="shift-title">Fulltime</div>
                  <div className="shift-sub">
                    {companyInfo.required_hours || '8.0'}h ({formatShiftTime(companyInfo.check_in_time)} - {formatShiftTime(companyInfo.check_out_time)})
                  </div>
                </div>

                <div className="member-col-time">
                  <div className="time-title">
                    {r.checkin ? formatTimeIST(r.checkin) : <span className="time-empty">—</span>}
                  </div>
                  <div className="time-sub">
                    {r.checkout ? `Out: ${formatTimeIST(r.checkout)}` : r.checkin ? `Working: ${r.hours || '0'}h` : 'No Check-in'}
                  </div>
                </div>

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
  );
}
