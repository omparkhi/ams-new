import React, { useState, useEffect, useRef } from 'react';

export const resolveImageUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const apiOrigin = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000/api').replace(/\/api\/?$/, '');
  const fullUrl = `${apiOrigin}${url.startsWith('/') ? '' : '/'}${url}`;
  if (url.includes('/api/attendance/snapshot/')) {
    const token = localStorage.getItem('ams_token');
    if (token) {
      const sep = fullUrl.includes('?') ? '&' : '?';
      return `${fullUrl}${sep}token=${encodeURIComponent(token)}`;
    }
  }
  return fullUrl;
};

export function StudentAvatarThumb({ name, imageUrl, onPreview }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [imageUrl]);

  const resolvedUrl = imageUrl && !failed ? resolveImageUrl(imageUrl) : '';
  const initial = (name || 'S')[0].toUpperCase();

  return (
    <div
      className="avatar"
      style={{
        overflow: 'hidden',
        padding: 0,
        flexShrink: 0,
        cursor: resolvedUrl && onPreview ? 'pointer' : undefined,
      }}
      onClick={() => {
        if (resolvedUrl && onPreview) {
          onPreview(resolvedUrl);
        }
      }}
      title={resolvedUrl ? `View ${name}'s photo` : name}
    >
      {resolvedUrl ? (
        <img
          src={resolvedUrl}
          alt={name || 'Student'}
          onError={() => setFailed(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        initial
      )}
    </div>
  );
}

export function CustomPayrollSelect({ value, options, onChange, minWidth = '130px' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const selectedOption = options.find((o) => o.value === value) || options[0];

  return (
    <div className="payroll-custom-select-wrap" ref={ref}>
      <button
        type="button"
        className={`payroll-custom-select-btn ${open ? 'open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        style={{ minWidth }}
      >
        <span>{selectedOption?.label || value}</span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`select-chevron ${open ? 'rotate' : ''}`}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div className="payroll-custom-select-dropdown">
          {options.map((opt) => (
            <div
              key={opt.value}
              className={`payroll-select-option ${opt.value === value ? 'selected' : ''}`}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
            >
              <span>{opt.label}</span>
              {opt.value === value && (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
