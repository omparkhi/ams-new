import React from 'react';
import ChangePasswordModal from '../../../components/ChangePasswordModal';
import { formatTimeIST } from '../../../utils/timeUtils';
import { useAdmin } from './AdminContext';

export default function AdminModals() {
  const {
    isCollege,
    isClassroomMode,
    isMasterAdmin,
    departments,
    showAddUserModal,
    setShowAddUserModal,
    enrollName,
    setEnrollName,
    enrollVideoRef,
    enrollCanvasRef,
    enrollCapturing,
    enrollProgress,
    enrollMsg,
    handleEnrollSubmit,
    modalImage,
    setModalImage,
    attendanceSuccessModal,
    setAttendanceSuccessModal,
    editingBranch,
    setEditingBranch,
    editBranchBusy,
    editBranchError,
    showEditBranchPassword,
    setShowEditBranchPassword,
    handleUpdateBranch,
    regularizeModal,
    setRegularizeModal,
    handleRegularizeSubmit,
    showChangePasswordModal,
    setShowChangePasswordModal,
  } = useAdmin();

  return (
    <>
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
                  {isClassroomMode ? 'Classroom Name *' : isCollege ? 'Department Name *' : 'Branch / Location Name *'}
                </label>
                <input
                  type="text"
                  required
                  className="payroll-input"
                  style={{ width: '100%', textAlign: 'left', padding: '9px 12px' }}
                  value={editingBranch.branch_name}
                  onChange={(e) => setEditingBranch({ ...editingBranch, branch_name: e.target.value })}
                  placeholder={isCollege ? 'e.g. CSE • 1st Year' : 'e.g. Pune Main Branch'}
                />
              </div>

              {isClassroomMode && isMasterAdmin && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                      Department
                    </label>
                    <select
                      className="payroll-input"
                      style={{ width: '100%', textAlign: 'left', padding: '8px 10px' }}
                      value={editingBranch.department_id || ''}
                      onChange={(e) => setEditingBranch({ ...editingBranch, department_id: e.target.value })}
                    >
                      <option value="">Unassigned</option>
                      {departments.map((d) => (
                        <option key={d.id} value={String(d.id)}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
                      Academic Year
                    </label>
                    <select
                      className="payroll-input"
                      style={{ width: '100%', textAlign: 'left', padding: '8px 10px' }}
                      value={editingBranch.academic_year || ''}
                      onChange={(e) => setEditingBranch({ ...editingBranch, academic_year: e.target.value })}
                    >
                      <option value="">Not specified</option>
                      <option value="1st Year">1st Year</option>
                      <option value="2nd Year">2nd Year</option>
                      <option value="3rd Year">3rd Year</option>
                      <option value="4th Year">4th Year</option>
                      <option value="PG / Other">PG / Other</option>
                    </select>
                  </div>
                </div>
              )}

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

      {regularizeModal?.open && (
        <div className="modern-modal-overlay" onClick={() => !regularizeModal.saving && setRegularizeModal((p) => ({ ...p, open: false }))}>
          <div className="modern-modal-dialog" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <div className="card-header-flex">
              <div>
                <h3 className="card-title">Regularize Attendance — {regularizeModal.name}</h3>
                <p className="card-subtitle">Date: {regularizeModal.date}</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                style={{ width: '32px', height: '32px' }}
                onClick={() => !regularizeModal.saving && setRegularizeModal((p) => ({ ...p, open: false }))}
              >
                ✕
              </button>
            </div>

            {regularizeModal.error && (
              <div style={{ marginBottom: '12px', padding: '8px 12px', borderRadius: '8px', background: '#FEF2F2', color: '#B91C1C', fontSize: '0.82rem' }}>
                {regularizeModal.error}
              </div>
            )}

            <form onSubmit={handleRegularizeSubmit}>
              <div className="modal-form-grid-2" style={{ marginBottom: '14px' }}>
                <div>
                  <label className="payroll-control-label" style={{ display: 'block', marginBottom: '6px' }}>Check-In Time</label>
                  <input
                    type="time"
                    className="payroll-input"
                    style={{ width: '100%', textAlign: 'left' }}
                    value={regularizeModal.checkinTime}
                    onChange={(e) => setRegularizeModal((p) => ({ ...p, checkinTime: e.target.value }))}
                    disabled={regularizeModal.dayStatus === 'Absent'}
                  />
                </div>
                <div>
                  <label className="payroll-control-label" style={{ display: 'block', marginBottom: '6px' }}>Check-Out Time</label>
                  <input
                    type="time"
                    className="payroll-input"
                    style={{ width: '100%', textAlign: 'left' }}
                    value={regularizeModal.checkoutTime}
                    onChange={(e) => setRegularizeModal((p) => ({ ...p, checkoutTime: e.target.value }))}
                    disabled={regularizeModal.dayStatus === 'Absent'}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '18px' }}>
                <label className="payroll-control-label" style={{ display: 'block', marginBottom: '6px' }}>Final Day Status</label>
                <select
                  className="payroll-input"
                  style={{ width: '100%', textAlign: 'left', padding: '9px 12px' }}
                  value={regularizeModal.dayStatus}
                  onChange={(e) => setRegularizeModal((p) => ({ ...p, dayStatus: e.target.value }))}
                >
                  <option value="Full Day">Full Day (1.0 Credit)</option>
                  <option value="Half Day">Half Day (0.5 Credit)</option>
                  <option value="Absent">Absent (0 Credit)</option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn-outline"
                  disabled={regularizeModal.saving}
                  onClick={() => setRegularizeModal((p) => ({ ...p, open: false }))}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-solid-primary"
                  disabled={regularizeModal.saving}
                >
                  {regularizeModal.saving ? 'Saving...' : 'Save Regularization'}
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
    </>
  );
}
