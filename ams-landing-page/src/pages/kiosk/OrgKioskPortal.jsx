import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import MemberAuthCard from '../../components/MemberAuthCard';
import '../auth/Signup.css';

export default function OrgKioskPortal() {
  const { orgSlug } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const slug = (orgSlug || '').trim().toLowerCase();

  const [orgData, setOrgData] = useState(null);
  const [loadingOrg, setLoadingOrg] = useState(true);
  const [orgError, setOrgError] = useState('');
  const [error, setError] = useState('');
  const [cardState, setCardState] = useState({ authTab: 'signup', memberStep: 'form' });

  // Clear any legacy direct kiosk tokens if present
  useEffect(() => {
    if (slug) {
      localStorage.removeItem(`ams_kiosk_token_${slug}`);
    }
  }, [slug]);

  // If a member is already authenticated, go straight to their personal dashboard
  useEffect(() => {
    if (user?.role === 'member') {
      navigate('/app/dashboard', { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    if (!slug) {
      setOrgError('No organization kiosk link provided.');
      setLoadingOrg(false);
      return;
    }

    const fetchOrg = async () => {
      setLoadingOrg(true);
      setOrgError('');
      try {
        const res = await api.request(`/kiosk/org/${slug}`);
        setOrgData(res);
      } catch (err) {
        setOrgError(err.message || 'Organization not found. Please verify the link shared by your administrator.');
      } finally {
        setLoadingOrg(false);
      }
    };

    fetchOrg();
  }, [slug]);

  const cardTitle = cardState.authTab === 'signin'
    ? 'Sign In'
    : cardState.memberStep === 'biometrics'
    ? 'Face Setup'
    : cardState.memberStep === 'otp'
    ? 'Verify Email'
    : 'Member Join';

  return (
    <div className="attendify-signup-page">
      <div className="signup-hero-container">
        <img
          src="/images/693f7a801b0f40ebff9c2e56_Mask%20group%20%284%29.png"
          alt=""
          className="signup-hero-texture"
          loading="lazy"
        />
        <div className="signup-hero-top-glow" />

        <nav className="signup-top-nav" aria-label="Main Navigation">
          <Link to="/" className="signup-nav-logo" title="Attendify Home">
            <img src="/attendify-logo.png" alt="Attendify" />
          </Link>
          <div className="signup-nav-right">
            <Link to="/" className="signup-nav-link">
              <span>Home</span>
            </Link>
            <Link to="/login" className="signup-nav-pill-btn">
              <span>Sign In →</span>
            </Link>
          </div>
        </nav>

        {loadingOrg ? (
          <main className="signup-card-container" style={{ textAlign: 'center', color: '#FFFFFF', padding: '44px 24px' }}>
            <p style={{ margin: 0, fontSize: '0.95rem' }}>Connecting to organization portal...</p>
          </main>
        ) : orgError ? (
          <main className="signup-card-container" style={{ textAlign: 'center', color: '#FFFFFF', padding: '36px 24px' }}>
            <h2 style={{ margin: '0 0 8px 0', fontSize: '1.25rem' }}>Kiosk Link Not Found</h2>
            <p style={{ margin: '0 0 18px 0', fontSize: '0.88rem', color: 'rgba(255,255,255,0.85)' }}>{orgError}</p>
            <Link to="/login" className="signup-submit-btn" style={{ textDecoration: 'none' }}>
              Go to Sign In
            </Link>
          </main>
        ) : (
          <main className="signup-card-container">
            <div className="card-inner-header">
              <h1 className="card-inner-title">{cardTitle}</h1>
              <div className="signup-signin-footer" style={{ fontSize: '13px', opacity: 0.92 }}>
                {orgData?.branch_name
                  ? `${orgData.company_name} • ${orgData.branch_name}`
                  : orgData?.company_name}
              </div>
            </div>

            {error && (
              <div className="signup-alert-error" role="alert">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                  <circle cx="12" cy="12" r="10"></circle>
                  <line x1="12" y1="8" x2="12" y2="12"></line>
                  <line x1="12" y1="16" x2="12.01" y2="16"></line>
                </svg>
                <div style={{ flex: 1 }}>{error}</div>
              </div>
            )}

            <MemberAuthCard
              kioskOrg={orgData}
              initialKioskLink={slug}
              showSignInOption={true}
              onStepChange={setCardState}
              onError={setError}
            />
          </main>
        )}
      </div>
    </div>
  );
}
