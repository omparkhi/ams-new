import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import './styles/riveero.css';

// Auth Context & Protected Route
import { AuthProvider, useAuth } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';

// Lazy-loaded SaaS Auth & Application Pages
const Signup = lazy(() => import('./pages/auth/Signup'));
const Login = lazy(() => import('./pages/auth/Login'));
const OrgKioskPortal = lazy(() => import('./pages/kiosk/OrgKioskPortal'));
const UnifiedAdminPanel = lazy(() => import('./pages/app/UnifiedAdminPanel'));
const MemberDashboard = lazy(() => import('./pages/app/MemberDashboard'));

function RoleAwareDashboard() {
  const { user } = useAuth();
  if (user?.role === 'member') {
    return <MemberDashboard />;
  }
  return <UnifiedAdminPanel />;
}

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

function RouteLoader() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc' }}>
      <div style={{ width: '36px', height: '36px', borderRadius: '50%', border: '3px solid #e2e8f0', borderTopColor: '#635bff', animation: 'spin 0.8s linear infinite' }} />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<RouteLoader />}>
          <Routes>
          {/* Public SaaS Auth Routes */}
          <Route path="/signup" element={<Signup />} />
          <Route path="/signup/onboard" element={<Signup />} />
          <Route path="/login" element={<Login />} />

          {/* Public Dedicated Organization Kiosk Portal (Isolated from Admin) */}
          <Route path="/kiosk/:orgSlug" element={<OrgKioskPortal />} />
          <Route path="/:orgSlug/kiosk" element={<OrgKioskPortal />} />

          {/* Exact Unified Office Admin Panel or Scoped Member Dashboard */}
          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <RoleAwareDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/dashboard"
            element={
              <ProtectedRoute>
                <RoleAwareDashboard />
              </ProtectedRoute>
            }
          />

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

