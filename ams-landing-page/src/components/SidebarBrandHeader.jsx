import React from 'react';
import AMS from '../assets/ams2.png';
import AMSCompact from '../assets/ams-logo.png';

/**
 * Shared sidebar top brand header showing the full Attendify logo when expanded
 * and the compact 'A' mark alongside the expand/collapse chevron when collapsed.
 */
export default function SidebarBrandHeader({
  sidebarCollapsed,
  onToggleCollapse,
  onCloseMobile,
  href = '#/app',
}) {
  return (
    <div className="sidebar-brand-row">
      <a
        href={href}
        className="sidebar-brand-link"
        onClick={onCloseMobile}
        title="Attendify Dashboard"
      >
        <img
          src={AMS}
          alt="Attendify"
          className="sidebar-brand-logo sidebar-brand-logo-full"
        />
        <img
          src={AMSCompact}
          alt="Attendify"
          className="sidebar-brand-logo sidebar-brand-logo-compact"
        />
      </a>

      <button
        type="button"
        className="sidebar-collapse-btn"
        onClick={onToggleCollapse}
        aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        <svg
          className="collapse-chevron"
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="15 18 9 12 15 6" />
        </svg>
      </button>

      <button
        type="button"
        className="sidebar-close-btn"
        onClick={onCloseMobile}
        aria-label="Close menu"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  );
}
