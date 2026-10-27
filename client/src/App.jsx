import React, { Suspense, lazy } from "react";
import { Routes, Route } from "react-router-dom";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import NotFound from "./pages/NotFound";

// Authenticated pages are code-split: visitors to the landing/login pages
// don't download the dashboard, charts (recharts) or appeal editor up front.
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Claims = lazy(() => import("./pages/Claims"));
const ClaimDetail = lazy(() => import("./pages/ClaimDetail"));
const Policies = lazy(() => import("./pages/Policies"));
const ClinicalDocuments = lazy(() => import("./pages/ClinicalDocuments"));
const Appeals = lazy(() => import("./pages/Appeals"));
const AppealReview = lazy(() => import("./pages/AppealReview"));
const Analytics = lazy(() => import("./pages/Analytics"));
const Settings = lazy(() => import("./pages/Settings"));
const AuditLogs = lazy(() => import("./pages/AuditLogs"));
const UserManagement = lazy(() => import("./pages/UserManagement"));
import ProtectedRoute from "./components/ProtectedRoute";
import ErrorBoundary from "./components/ErrorBoundary";

function PageLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-live="polite">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

function Protected({ children }) {
  return (
    <ErrorBoundary>
      <ProtectedRoute>
        <Suspense fallback={<PageLoader />}>{children}</Suspense>
      </ProtectedRoute>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />

      <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
      <Route path="/claims" element={<Protected><Claims /></Protected>} />
      <Route path="/claims/:id" element={<Protected><ClaimDetail /></Protected>} />
      <Route path="/policies" element={<Protected><Policies /></Protected>} />
      <Route path="/clinical-documents" element={<Protected><ClinicalDocuments /></Protected>} />
      <Route path="/appeals" element={<Protected><Appeals /></Protected>} />
      <Route path="/appeals/:claimId/review" element={<Protected><AppealReview /></Protected>} />
      <Route path="/analytics" element={<Protected><Analytics /></Protected>} />
      <Route path="/users" element={<Protected><UserManagement /></Protected>} />
      <Route path="/audit-logs" element={<Protected><AuditLogs /></Protected>} />
      <Route path="/settings" element={<Protected><Settings /></Protected>} />

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

