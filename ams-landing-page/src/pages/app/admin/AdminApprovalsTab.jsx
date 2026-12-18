import React, { useState } from 'react';
import { useAdmin } from './AdminContext';

function formatReqDate(isoStr) {
  if (!isoStr) return '—';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch (e) {
    return isoStr;
  }
}

export default function AdminApprovalsTab() {
  const {
    isMasterAdmin,
    deletionRequests,
    pendingApprovalsCount,
    approvalBusyId,
    approvalNotice,
    setApprovalNotice,
    handleApproveDeletion,
    handleRejectDeletion,
    handleCancelDeletionRequest,
    renderBranchFilterPills,
  } = useAdmin();

  const [statusFilter, setStatusFilter] = useState('pending'); // 'pending' | 'approved' | 'rejected' | 'all'

  const pendingList = deletionRequests.filter((r) => r.status === 'pending');
  const approvedList = deletionRequests.filter((r) => r.status === 'approved');
  const rejectedList = deletionRequests.filter((r) => r.status === 'rejected');

  const visibleRows = statusFilter === 'all'
    ? deletionRequests
    : deletionRequests.filter((r) => r.status === statusFilter);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {renderBranchFilterPills()}

      {approvalNotice.text && (
        <div
          style={{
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

      <div className="payroll-kpi-grid">
        <div className="payroll-kpi-card">
          <div className="payroll-kpi-info">
            <span className="payroll-kpi-label">Pending Approval</span>
            <span className="payroll-kpi-val" style={{ color: pendingApprovalsCount > 0 ? '#D97706' : undefined }}>
              {pendingList.length}
            </span>
            <span style={{ fontSize: '0.78rem', color: '#64748B' }}>Awaiting Super Admin review</span>
          </div>
        </div>
        <div className="payroll-kpi-card">
          <div className="payroll-kpi-info">
            <span className="payroll-kpi-label">Approved &amp; Removed</span>
            <span className="payroll-kpi-val" style={{ color: '#16A34A' }}>{approvedList.length}</span>
            <span style={{ fontSize: '0.78rem', color: '#64748B' }}>Permanently deleted entries</span>
          </div>
        </div>
        <div className="payroll-kpi-card">
          <div className="payroll-kpi-info">
            <span className="payroll-kpi-label">Rejected Requests</span>
            <span className="payroll-kpi-val">{rejectedList.length}</span>
            <span style={{ fontSize: '0.78rem', color: '#64748B' }}>Students kept enrolled</span>
          </div>
        </div>
      </div>

      <div className="payroll-filter-bar" style={{ flexWrap: 'wrap', gap: '10px' }}>
        <div className="filter-buttons-group" style={{ gap: '8px' }}>
          {[
            { key: 'pending', label: `Pending (${pendingList.length})` },
            { key: 'approved', label: `Approved (${approvedList.length})` },
            { key: 'rejected', label: `Rejected (${rejectedList.length})` },
            { key: 'all', label: `All (${deletionRequests.length})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`btn-outline roster-filter-btn ${statusFilter === tab.key ? 'active' : ''}`}
              onClick={() => setStatusFilter(tab.key)}
              style={{
                borderColor: statusFilter === tab.key ? '#5B50E5' : undefined,
                background: statusFilter === tab.key ? '#EEF2FF' : undefined,
                color: statusFilter === tab.key ? '#4338CA' : undefined,
                fontWeight: statusFilter === tab.key ? 700 : 500,
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="att-table-section">
        <div className="card-header-flex roster-header-flex">
          <div>
            <h3 className="card-title">Student Deletion Approvals ({visibleRows.length})</h3>
            <p className="card-subtitle">
              {isMasterAdmin
                ? 'Review teacher requests to permanently delete a student profile, biometric face data, and attendance history'
                : 'Track student deletion requests sent to Super Admin for final approval'}
            </p>
          </div>
        </div>

        <div className="table-responsive">
          <table className="roster-table">
            <thead>
              <tr>
                <th>Student Name</th>
                <th>Class / Department</th>
                <th>Requested By</th>
                <th>Reason</th>
                <th>Requested At</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((req) => {
                const isPending = req.status === 'pending';
                const isBusy = approvalBusyId === req.id;
                return (
                  <tr key={req.id}>
                    <td>
                      <div className="member-cell">
                        <div className="avatar">{(req.target_label || 'S')[0].toUpperCase()}</div>
                        <div>
                          <div className="name">{req.target_label}</div>
                          <div className="sub">Student Entry</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="dept-pill">{req.class_label}</span>
                    </td>
                    <td><strong>{req.requested_by}</strong></td>
                    <td style={{ color: '#475569', maxWidth: '240px' }}>
                      {req.reason || <span style={{ color: '#94A3B8' }}>No reason specified</span>}
                      {req.review_note && (
                        <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '3px' }}>
                          Note: {req.review_note}
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: '0.78rem', color: '#64748B' }}>{formatReqDate(req.created_at)}</td>
                    <td>
                      {isPending ? (
                        <span
                          className="status-chip"
                          style={{ background: '#FEF3C7', color: '#B45309', border: '1px solid #FDE68A' }}
                        >
                          Pending Approval
                        </span>
                      ) : req.status === 'approved' ? (
                        <span className="status-chip present">Approved</span>
                      ) : (
                        <span className="status-chip absent">Rejected</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {isPending ? (
                        isMasterAdmin ? (
                          <div style={{ display: 'inline-flex', gap: '8px', alignItems: 'center', justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="btn-solid-primary"
                              disabled={isBusy}
                              onClick={() => handleApproveDeletion(req.id)}
                              style={{ padding: '5px 11px', fontSize: '0.78rem', background: '#DC2626', borderColor: '#DC2626' }}
                            >
                              {isBusy ? 'Processing...' : 'Approve & Delete'}
                            </button>
                            <button
                              type="button"
                              className="btn-outline"
                              disabled={isBusy}
                              onClick={() => handleRejectDeletion(req.id)}
                              style={{ padding: '5px 11px', fontSize: '0.78rem' }}
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn-outline"
                            disabled={isBusy}
                            onClick={() => handleCancelDeletionRequest(req.id)}
                            style={{ padding: '5px 11px', fontSize: '0.78rem' }}
                          >
                            Cancel Request
                          </button>
                        )
                      ) : (
                        <span style={{ fontSize: '0.76rem', color: '#64748B' }}>
                          {req.reviewed_by ? `By ${req.reviewed_by}` : 'Reviewed'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}

              {visibleRows.length === 0 && (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '32px 0', color: '#94A3B8' }}>
                    {statusFilter === 'pending'
                      ? 'No pending student deletion requests right now.'
                      : 'No deletion requests found for this filter.'}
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
