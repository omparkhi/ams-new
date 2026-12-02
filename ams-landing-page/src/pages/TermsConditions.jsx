import React from 'react';
import LegalPageLayout from '../components/LegalPageLayout';

export default function TermsConditions() {
  return (
    <LegalPageLayout
      title={<>Terms &amp; Conditions</>}
      badgeText="Last Updated: December 2026 | Attendify Platform Terms"
      subtitle="Platform licensing, biometric enrollment compliance, shift audit guarantees, and tenant lifecycle terms."
    >
      <div className="singel-privacy-content">
        <p className="privacy-title-main">1. Platform License &amp; Permitted Use</p>
        <p className="privacy-text">
          AMS grants subscribing educational institutions, colleges, and enterprise organizations a non-exclusive, multi-tenant license to operate contactless biometric attendance systems, manage student and employee rosters, and generate attendance compliance audits.
        </p>
      </div>

      <div className="singel-privacy-content">
        <p className="privacy-title-main">2. Biometric Consent &amp; Compliance</p>
        <p className="privacy-text">
          Subscribing institutions are responsible for obtaining appropriate enrollment consent from participating students, interns, or employees in accordance with their local educational and employment regulations. AMS processes facial vectors solely for identity verification during active shifts.
        </p>
      </div>

      <div className="singel-privacy-content">
        <p className="privacy-title-main">3. Shift Accuracy &amp; System Availability</p>
        <p className="privacy-text">
          AMS provides automated calculation of working hours, grace periods, and shift duration down to the minute. In the event of temporary local network interruptions at an entrance check-in screen, administrative force check-out overrides are provided for managers to maintain audit continuity.
        </p>
      </div>

      <div className="singel-privacy-content">
        <p className="privacy-title-main">4. Subscription Billing &amp; Data Cascade</p>
        <p className="privacy-text">
          Subscriptions are billed monthly or annually per enrolled cohort tier. Upon subscription termination or tenant deletion, all associated facial encodings and attendance logs are cascade-deleted permanently.
        </p>
      </div>
    </LegalPageLayout>
  );
}
