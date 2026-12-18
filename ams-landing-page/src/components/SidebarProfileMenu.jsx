import React, { useState, useEffect, useRef } from 'react';

/**
 * Clean sidebar bottom profile pill with upward popover showing Logout & Email.
 * Shared across Admin, Multi-Branch Master, Branch, and Member dashboards.
 */
export default function SidebarProfileMenu({
  name,
  email,
  avatarUrl = '',
  onChangePassword,
  onLogout
}) {
  const [open, setOpen] = useState(false);
  const [imgErr, setImgErr] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const displayName = (name || 'Attendify').trim();
  const displayEmail = (email || displayName).trim();
  const initial = displayName.charAt(0).toUpperCase() || 'A';

  return (
    <div className="sp-menu-wrap" ref={wrapRef}>
      {open && (
        <div className="sp-popover" role="menu">
          {onChangePassword && (
            <>
              <button
                type="button"
                className="sp-popover-logout"
                style={{ color: '#334155' }}
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onChangePassword();
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
                <span>Change Password</span>
              </button>
              <div className="sp-popover-divider" />
            </>
          )}

          <button
            type="button"
            className="sp-popover-logout"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              if (onLogout) onLogout();
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>Logout</span>
          </button>

          <div className="sp-popover-divider" />

          <div className="sp-popover-email" title={displayEmail}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <polyline points="12 15 15 12 12 9" />
              <line x1="9" y1="12" x2="15" y2="12" />
            </svg>
            <span className="sp-popover-email-text">{displayEmail}</span>
          </div>
        </div>
      )}

      <button
        type="button"
        className={`sp-trigger-pill ${open ? 'open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        title={`${displayName} (${displayEmail})`}
        aria-expanded={open}
      >
        <span className="sp-avatar">
          {avatarUrl && !imgErr ? (
            <img
              src={avatarUrl}
              alt={displayName}
              onError={() => setImgErr(true)}
            />
          ) : (
            initial
          )}
        </span>
        <span className="sp-name">{displayName}</span>
        <svg
          className="sp-chevron"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="18 15 12 9 6 15" />
        </svg>
      </button>
    </div>
  );
}
