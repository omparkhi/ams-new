import React from 'react';

/**
 * Custom SVG Icons for Attendify Sidebars
 * - Uniform 1.6 stroke weight, rounded caps/joins, and 24x24 viewBox across all items
 * - Supports currentColor for automatic theme inheritance (active, hover, muted)
 */

const SHARED_SVG_PROPS = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: '1.6',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': 'true'
};

// 1. Dashboard House Icon
export const DashboardHouseIcon = ({ size = 20, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <path d="M3 10.5L12 3l9 7.5" />
    <path d="M5 9.5V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9.5" />
    <path d="M9.5 21v-5.5a2.5 2.5 0 0 1 5 0V21" />
  </svg>
);

// 2. Multi-Branch Hub Icon
export const MultiBranchHubIcon = ({ size = 20, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <path d="M3 21h18" />
    <path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16" />
    <path d="M9 8h1.5" />
    <path d="M9 12h1.5" />
    <path d="M9 16h1.5" />
    <path d="M13.5 8H15" />
    <path d="M13.5 12H15" />
    <path d="M13.5 16H15" />
  </svg>
);

// 3. Attendance Icon: Person with checkmark badge
export const AttendanceBadgeIcon = ({ size = 20, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <circle cx="9.5" cy="7" r="3.5" />
    <path d="M3 19.5v-.5a5.5 5.5 0 0 1 5.5-5.5h2a5.5 5.5 0 0 1 1.8.3" />
    <circle cx="17" cy="16.5" r="4" />
    <polyline points="15.3 16.5 16.5 17.7 18.8 15.4" />
  </svg>
);

// 4. Camera / Scanner Kiosk Icon: 4-corner rounded viewfinder
export const ScanViewfinderIcon = ({ size = 20, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <path d="M4 8V6a2 2 0 0 1 2-2h2" />
    <path d="M16 4h2a2 2 0 0 1 2 2v2" />
    <path d="M20 16v2a2 2 0 0 1-2 2h-2" />
    <path d="M8 20H6a2 2 0 0 1-2-2v-2" />
    <circle cx="12" cy="11" r="2.2" />
    <path d="M8.5 16.5a3.5 3.5 0 0 1 7 0" />
  </svg>
);

// 5. Students / Records Icon: Head & rounded shoulders
export const StudentAvatarIcon = ({ size = 20, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <circle cx="12" cy="7.5" r="3.5" />
    <path d="M5 19.5a7 7 0 0 1 14 0" />
  </svg>
);

// 6. Payroll / Wallet Icon: Sleek rounded modern wallet with card slot
export const PayrollWalletIcon = ({ size = 20, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <path d="M19 7V5.5A2.5 2.5 0 0 0 16.5 3h-9A2.5 2.5 0 0 0 5 5.5V7" />
    <rect x="3" y="7" width="18" height="13.5" rx="3" />
    <path d="M15.5 11.75H21v3.5h-5.5a1.5 1.5 0 0 1-1.5-1.5v-.5a1.5 1.5 0 0 1 1.5-1.5z" />
    <circle cx="17.25" cy="13.5" r="0.6" fill="currentColor" stroke="none" />
  </svg>
);

// 7. Shift Settings Icon: Smooth rounded configuration gear
export const ShiftSettingsIcon = ({ size = 20, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

// 8. Department Sub-Nav Icon: Clean folder outline
export const DepartmentFolderIcon = ({ size = 15, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
  </svg>
);

// 9. Year / Class Sub-Nav Icon: Sleek graduation cap outline
export const ClassYearIcon = ({ size = 14, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <path d="M22 10L12 5 2 10l10 5 10-5z" />
    <path d="M6 12v4.5c0 1.6 2.7 3 6 3s6-1.4 6-3V12" />
  </svg>
);

// 10. Clean Back Arrow Icon (line-art matching 1.6 stroke weight)
export const BackArrowIcon = ({ size = 16, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <path d="M19 12H5" />
    <path d="M12 19l-7-7 7-7" />
  </svg>
);

// 11. Approvals / Shield Check Icon (line-art matching 1.6 stroke weight)
export const ApprovalCheckIcon = ({ size = 20, className = '', style = {} }) => (
  <svg width={size} height={size} {...SHARED_SVG_PROPS} className={className} style={{ flexShrink: 0, ...style }}>
    <path d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z" />
    <polyline points="9 12 11.2 14.2 15.5 9.8" />
  </svg>
);

export default {
  DashboardHouseIcon,
  MultiBranchHubIcon,
  AttendanceBadgeIcon,
  ScanViewfinderIcon,
  StudentAvatarIcon,
  PayrollWalletIcon,
  ShiftSettingsIcon,
  DepartmentFolderIcon,
  ClassYearIcon,
  BackArrowIcon,
  ApprovalCheckIcon
};
