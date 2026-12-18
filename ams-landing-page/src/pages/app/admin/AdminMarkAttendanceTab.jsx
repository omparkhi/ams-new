import React, { useState, useEffect, useRef } from 'react';
import api from '../../../services/api';
import { formatTimeIST, getLiveTimeIST } from '../../../utils/timeUtils';
import { getCurrentCoordinates, startGpsPrewarm } from '../../../utils/geoUtils';
import { acquireChallengeAndBurst } from '../../../utils/livenessCapture';
import { useAdmin } from './AdminContext';

export default function AdminMarkAttendanceTab() {
  const {
    isMasterAdmin,
    isClassroomMode,
    selectedSubjectId,
    setSelectedSubjectId,
    lectureBusy,
    classroomSubjects,
    classroomLocations,
    selectedLocationId,
    handleRoomSelectionChange,
    lectureBufferMinutes,
    setLectureBufferMinutes,
    handleStartLecture,
    activeLecture,
    activeBufferMin,
    isActiveBufferClosed,
    formatBufferMMSS,
    activeBufferRemSecs,
    handleExtendLectureBuffer,
    handleEndLecture,
    setAttendanceSuccessModal,
    loadDashboardData,
    getEffectiveClassBranchId,
  } = useAdmin();

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const livenessChallengeRef = useRef(null);
  const [livenessGlow, setLivenessGlow] = useState(null);
  const [streamActive, setStreamActive] = useState(false);
  const [webcamStatus, setWebcamStatus] = useState('Align face and click capture to mark attendance');
  const [recognizedName, setRecognizedName] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [webcamError, setWebcamError] = useState('');

  useEffect(() => {
    let stream = null;
    const stopGpsPrewarm = startGpsPrewarm();
    const branchScope = getEffectiveClassBranchId();
    api.getLivenessChallenge(branchScope)
      .then((chal) => {
        if (chal?.challenge_token) {
          livenessChallengeRef.current = { data: chal, fetchedAt: Date.now() };
        }
      })
      .catch(() => {});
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
        setWebcamError('Error accessing camera. Please check camera permissions.');
        console.error('Webcam error:', err);
      });

    return () => {
      stopGpsPrewarm();
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((t) => t.stop());
        videoRef.current.srcObject = null;
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      setStreamActive(false);
    };
  }, []);

  const handleCaptureAttendance = async () => {
    if (!videoRef.current || !canvasRef.current || isProcessing) return;

    setIsProcessing(true);
    setWebcamStatus('Verifying live face & matching biometrics...');
    setWebcamError('');
    setRecognizedName('');

    try {
      const branchScope = getEffectiveClassBranchId();
      const [coords, livenessData] = await Promise.all([
        getCurrentCoordinates(),
        acquireChallengeAndBurst({
          api,
          branchId: branchScope,
          challengeRef: livenessChallengeRef,
          videoEl: videoRef.current,
          canvasEl: canvasRef.current,
          onGlowChange: setLivenessGlow,
        }),
      ]);
      const result = await api.scanKiosk(livenessData.image, '', coords, branchScope, livenessData);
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
      loadDashboardData().catch(() => {});
    } catch (err) {
      setWebcamError(err.message || 'Error processing image.');
      setWebcamStatus('Recognition failed. Try again with clear lighting.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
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
        <div
          style={{
            maxWidth: '640px',
            margin: '0 auto 14px auto',
            padding: '10px 14px',
            borderRadius: '12px',
            background: '#F8FAFC',
            border: '1px solid #E2E8F0',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {!isMasterAdmin ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center', alignItems: 'center' }}>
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
              </div>

              {activeLecture && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center', alignItems: 'center', paddingTop: '6px', borderTop: '1px dashed #E2E8F0' }}>
                  <span className="payroll-status-badge approved">
                    Live: {activeLecture.subject_name}{activeLecture.location_name ? ` • ${activeLecture.location_name}` : ''} ({activeLecture.started_at_formatted})
                  </span>
                  {activeBufferMin > 0 && (
                    <span
                      className={`status-chip ${isActiveBufferClosed ? 'absent' : 'present'}`}
                      style={{ fontSize: '0.76rem', padding: '4px 9px' }}
                    >
                      {isActiveBufferClosed ? `Closed (${activeBufferMin}m)` : `Closes ${formatBufferMMSS(activeBufferRemSecs)}`}
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={lectureBusy}
                    onClick={() => handleExtendLectureBuffer(2)}
                    style={{ padding: '5px 10px', fontSize: '0.78rem', borderColor: '#5B50E5', color: '#5B50E5' }}
                  >
                    +2 Min
                  </button>
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={lectureBusy}
                    onClick={handleEndLecture}
                    style={{ padding: '5px 12px', fontSize: '0.78rem' }}
                  >
                    End Lecture
                  </button>
                </div>
              )}
            </>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center', alignItems: 'center' }}>
              {activeLecture ? (
                <span className="payroll-status-badge approved">
                  Live: {activeLecture.subject_name}{activeLecture.location_name ? ` • ${activeLecture.location_name}` : ''} ({activeLecture.started_at_formatted})
                </span>
              ) : (
                <span style={{ fontSize: '0.82rem', color: '#64748B', fontWeight: 500 }}>
                  Waiting for class coordinator to start a lecture
                </span>
              )}
            </div>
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
  );
}
