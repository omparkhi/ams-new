import React from 'react';
import { useAdmin } from './AdminContext';
import { resolveImageUrl } from './adminUtils';

export default function AdminRecordsTab() {
  const {
    user,
    isMasterAdmin,
    isChildTeacherAdmin,
    isCollege,
    students,
    setShowAddUserModal,
    avatarErrors,
    setAvatarErrors,
    handleDeleteUser,
    handleCancelDeletionRequest,
    approvalNotice,
    setApprovalNotice,
    setActiveTab,
    renderBranchFilterPills,
  } = useAdmin();

  return (
    <div>
      {renderBranchFilterPills()}

      {approvalNotice.text && (
        <div
          style={{
            marginBottom: '14px',
            padding: '12px 16px',
            borderRadius: '10px',
            fontSize: '0.86rem',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: approvalNotice.type === 'error' ? '#FEF2F2' : '#F0FDF4',
            border: `1px solid ${approvalNotice.type === 'error' ? '#FECACA' : '#BBF7D0'}`,
            color: approvalNotice.type === 'error' ? '#B91C1C' : '#15803D',
          }}
        >
          <span>{approvalNotice.text}</span>
          <button
            type="button"
            onClick={() => setApprovalNotice({ text: '', type: '' })}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: '0 4px' }}
          >
            ×
          </button>
        </div>
      )}

      <div className="att-table-section">
        <div className="card-header-flex records-header-flex">
          <div>
            <h3 className="card-title">{isCollege ? `Enrolled Students & Faculty (${students.length})` : `Enrolled Members (${students.length})`}</h3>
            <p className="card-subtitle">
              {isCollege
                ? (isChildTeacherAdmin
                  ? 'Manage department student roster • Student deletion requests require Super Admin approval'
                  : 'Manage campus biometric database & department student roster')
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
                <tr key={`${s.company_id || 'self'}_${s.name}`}>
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
                    {s.pending_deletion ? (
                      <span
                        className="status-chip"
                        style={{ background: '#FEF3C7', color: '#B45309', border: '1px solid #FDE68A' }}
                      >
                        Pending Super Admin Approval
                      </span>
                    ) : (
                      <span className="status-chip present">
                        ✓ Enrolled
                      </span>
                    )}
                  </td>
                  <td>
                    {s.pending_deletion ? (
                      isMasterAdmin ? (
                        <button
                          type="button"
                          className="btn-outline"
                          style={{ padding: '5px 10px', fontSize: '0.76rem' }}
                          onClick={() => setActiveTab('approvals')}
                        >
                          Review in Approvals →
                        </button>
                      ) : (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '0.76rem', color: '#B45309', fontWeight: 600 }}>Awaiting Approval</span>
                          {s.pending_deletion_request?.id && (
                            <button
                              type="button"
                              className="btn-outline"
                              style={{ padding: '4px 8px', fontSize: '0.74rem' }}
                              onClick={() => handleCancelDeletionRequest(s.pending_deletion_request.id)}
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      )
                    ) : (
                      <button
                        className="btn-table-action checkout"
                        onClick={() => handleDeleteUser(s.name)}
                        style={{ color: '#EF4444' }}
                      >
                        {isChildTeacherAdmin ? 'Request Delete' : 'Delete Student'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}

              {students.length === 0 && (
                <tr>
                  <td colSpan="4" style={{ textAlign: 'center', padding: '32px 0', color: '#94A3B8' }}>
                    No students enrolled yet. Click &quot;Enroll New Student&quot; to get started.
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
