import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import './styles/riveero.css';

// Auth Context & Protected Route
import { AuthProvider, useAuth } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';

// Lazy-loaded SaaS Auth, Kiosk, Member & Admin Shell / Sidebar Tabs
const Signup = lazy(() => import('./pages/auth/Signup'));
const Login = lazy(() => import('./pages/auth/Login'));
const OrgKioskPortal = lazy(() => import('./pages/kiosk/OrgKioskPortal'));
const MemberDashboard = lazy(() => import('./pages/app/MemberDashboard'));
const AdminShell = lazy(() => import('./pages/app/admin/AdminShell'));
const AdminBranchesTab = lazy(() => import('./pages/app/admin/AdminBranchesTab'));
const AdminOverviewTab = lazy(() => import('./pages/app/admin/AdminOverviewTab'));
const AdminAttendanceTab = lazy(() => import('./pages/app/admin/AdminAttendanceTab'));
const AdminMarkAttendanceTab = lazy(() => import('./pages/app/admin/AdminMarkAttendanceTab'));
const AdminRecordsTab = lazy(() => import('./pages/app/admin/AdminRecordsTab'));
const AdminApprovalsTab = lazy(() => import('./pages/app/admin/AdminApprovalsTab'));
const AdminPayrollTab = lazy(() => import('./pages/app/admin/AdminPayrollTab'));
const AdminSettingsTab = lazy(() => import('./pages/app/admin/AdminSettingsTab'));

// Lazy-loaded Public / Marketing Pages
const Home = lazy(() => import('./pages/Home'));
const Features = lazy(() => import('./pages/Features'));
const PricingV1 = lazy(() => import('./pages/PricingV1'));
const PricingV2 = lazy(() => import('./pages/PricingV2'));
const About = lazy(() => import('./pages/About'));
const Blog = lazy(() => import('./pages/Blog'));
const BlogDetails = lazy(() => import('./pages/BlogDetails'));
const Contact = lazy(() => import('./pages/Contact'));
const CaseStudy = lazy(() => import('./pages/CaseStudy'));
const CaseStudyDetails = lazy(() => import('./pages/CaseStudyDetails'));
const Integration = lazy(() => import('./pages/Integration'));
const IntegrationDetails = lazy(() => import('./pages/IntegrationDetails'));
const Shop = lazy(() => import('./pages/Shop'));
const ProductDetails = lazy(() => import('./pages/ProductDetails'));
const BookDemo = lazy(() => import('./pages/BookDemo'));
const Review = lazy(() => import('./pages/Review'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));
const TermsConditions = lazy(() => import('./pages/TermsConditions'));
const License = lazy(() => import('./pages/License'));
const Changelog = lazy(() => import('./pages/Changelog'));
const Styleguide = lazy(() => import('./pages/Styleguide'));
const NotFound = lazy(() => import('./pages/NotFound'));

function RouteFallback() {
  return (
    <div style={{
      minHeight: '60vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#64748B',
      fontSize: '0.92rem',
      fontFamily: 'Inter, sans-serif'
    }}>
      Loading...
    </div>
  );
}

function RoleAwareAppEntry() {
  const { user } = useAuth();
  if (user?.role === 'member') {
    return <MemberDashboard />;
  }
  return <AdminShell />;
}

function AdminDefaultRedirect() {
  const { user } = useAuth();
  const isMasterAdmin = (
    user?.role === 'master_admin' ||
    user?.account_type === 'multi_branch' ||
    user?.details?.Role === 'master_admin' ||
    user?.details?.['Account Type'] === 'multi_branch'
  ) && !user?.parent_company_id && !user?.details?.['Parent Company ID'];
  return <Navigate to={isMasterAdmin ? '/app/branches' : '/app/dashboard'} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            {/* Public SaaS Auth Routes */}
            <Route path="/signup" element={<Signup />} />
            <Route path="/signup/onboard" element={<Signup />} />
            <Route path="/login" element={<Login />} />

            {/* Public Dedicated Organization Kiosk Portal (Isolated from Admin) */}
            <Route path="/kiosk/:orgSlug" element={<OrgKioskPortal />} />
            <Route path="/:orgSlug/kiosk" element={<OrgKioskPortal />} />

            {/* Protected Admin Sidebar Routes & Scoped Member Dashboard */}
            <Route
              path="/app"
              element={
                <ProtectedRoute>
                  <RoleAwareAppEntry />
                </ProtectedRoute>
              }
            >
              <Route index element={<AdminDefaultRedirect />} />
              <Route path="branches" element={<AdminBranchesTab />} />
              <Route path="branches/:deptSlug" element={<AdminBranchesTab />} />
              <Route path="branches/:deptSlug/:classSlug" element={<AdminOverviewTab />} />
              <Route path="branches/:deptSlug/:classSlug/attendance" element={<AdminAttendanceTab />} />
              <Route path="branches/:deptSlug/:classSlug/mark-attendance" element={<AdminMarkAttendanceTab />} />
              <Route path="branches/:deptSlug/:classSlug/students" element={<AdminRecordsTab />} />
              <Route path="branches/:deptSlug/:classSlug/approvals" element={<AdminApprovalsTab />} />
              <Route path="branches/:deptSlug/:classSlug/settings" element={<AdminSettingsTab />} />
              <Route path="dashboard" element={<AdminOverviewTab />} />
              <Route path="attendance" element={<AdminAttendanceTab />} />
              <Route path="mark-attendance" element={<AdminMarkAttendanceTab />} />
              <Route path="students" element={<AdminRecordsTab />} />
              <Route path="approvals" element={<AdminApprovalsTab />} />
              <Route path="records" element={<Navigate to="/app/students" replace />} />
              <Route path="payroll" element={<AdminPayrollTab />} />
              <Route path="settings" element={<AdminSettingsTab />} />
              <Route path="*" element={<AdminDefaultRedirect />} />
            </Route>

            {/* Marketing / Landing Page Routes */}
            <Route path="/" element={<Home />} />
            <Route path="/features" element={<Features />} />
            <Route path="/pricing-v1" element={<PricingV1 />} />
            <Route path="/pricing-v2" element={<PricingV2 />} />
            <Route path="/about" element={<About />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog-posts/:slug" element={<BlogDetails />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/case-study" element={<CaseStudy />} />
            <Route path="/case-study/:slug" element={<CaseStudyDetails />} />
            <Route path="/integration" element={<Integration />} />
            <Route path="/integrations/:slug" element={<IntegrationDetails />} />
            <Route path="/shop" element={<Shop />} />
            <Route path="/product/:slug" element={<ProductDetails />} />
            <Route path="/book-a-demo" element={<BookDemo />} />
            <Route path="/review" element={<Review />} />
            <Route path="/privacy-policy" element={<PrivacyPolicy />} />
            <Route path="/terms-conditions" element={<TermsConditions />} />
            <Route path="/license" element={<License />} />
            <Route path="/changelog" element={<Changelog />} />
            <Route path="/styleguide" element={<Styleguide />} />
            <Route path="/404" element={<NotFound />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}
