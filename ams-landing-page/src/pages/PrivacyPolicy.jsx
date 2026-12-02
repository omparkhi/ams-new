import React from 'react';
import LegalPageLayout from '../components/LegalPageLayout';

export default function PrivacyPolicy() {
  return (
    <LegalPageLayout
      title={<>Biometric &amp; Data Privacy Policy</>}
      badgeText="Last Updated: December 2026 | India DPDP Act, 2023 (dpdp-2026-v1)"
      subtitle="Transparent safeguards for facial biometric vectors, workspace isolation, and Data Principal rights."
    >
      <div className="singel-privacy-content">
        <p className="privacy-title-main">1. Biometric Data &amp; Mathematical Facial Encodings</p>
        <p className="privacy-text">
          AMS does not store continuous raw video streams or reconstructable face photos. During the 20-frame onboarding procedure, computer vision algorithms map facial landmarks into a non-reversible 128-dimensional numerical vector. These encrypted embeddings are used exclusively for mathematical distance comparisons (&lt;0.45 tolerance) during attendance verification.
        </p>
      </div>

      <div className="singel-privacy-content">
        <p className="privacy-title-main">2. Temporary Shift Snapshot Proofs</p>
        <p className="privacy-text">
          Upon a successful face check-in, a single timestamped verification photo is captured. This snapshot is held in temporary storage strictly to provide supervisor visual confirmation during the active shift window and is purged in accordance with institutional data retention schedules.
        </p>
      </div>

      <div className="singel-privacy-content">
        <p className="privacy-title-main">3. Multi-Tenant Architectural Isolation</p>
        <p className="privacy-text">
          Each organization, academic department, and partner company operates inside an isolated logical workspace. Facial encodings and attendance records associated with Company A can never be queried, accessed, or viewed by Company B or unauthorized third parties.
        </p>
      </div>

      <div className="singel-privacy-content">
        <p className="privacy-title-main">4. Security Measures &amp; Access Controls</p>
        <p className="privacy-text">
          We implement cryptographic protection, role-based access controls (Super Admin, Company Admin, and Student levels), and secure socket communication (TLS 1.3). Administrative access requires authenticated credentials and session management.
        </p>
      </div>

      <div className="singel-privacy-content">
        <p className="privacy-title-main">5. Data Principal Rights Under DPDP Act, 2023 (Access, Correction &amp; Erasure)</p>
        <p className="privacy-text">
          As a Data Principal under the Digital Personal Data Protection Act, 2023, you have the right to: (a) obtain confirmation and summary of your personal data processed on Attendify, (b) request correction or completion of inaccurate details, (c) withdraw consent at any time, and (d) request permanent erasure of your facial biometric embeddings and personal logs. When an organization offboards a member or deletes a workspace, all associated facial vectors, historical logs, and snapshots are cascade-deleted.
        </p>
      </div>

      <div className="singel-privacy-content">
        <p className="privacy-title-main">6. Explicit Consent &amp; Purpose Limitation</p>
        <p className="privacy-text">
          Before collecting any email address, organizational record, or facial biometric embedding, Attendify obtains free, specific, informed, and unambiguous consent via an affirmative opt-in checkbox. Your consent timestamp and policy version are securely logged for compliance verification, and data is never sold or shared with third-party advertisers.
        </p>
      </div>

      <div className="singel-privacy-content">
        <p className="privacy-title-main">7. Grievance Officer &amp; Compliance Contact</p>
        <p className="privacy-text">
          For consent withdrawal, data deletion requests, or privacy grievances under the DPDP Act, please contact your Organization Administrator or reach our Grievance &amp; Compliance Officer at <strong>privacy@amsplatform.io</strong> (queries are acknowledged within 48 business hours).
        </p>
      </div>
    </LegalPageLayout>
  );
}
