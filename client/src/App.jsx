import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './routes/ProtectedRoute';
import RoleRoute from './routes/RoleRoute';
import FeatureRoute from './routes/FeatureRoute';
import RootRedirect from './routes/RootRedirect';
import AppLayout from './layouts/AppLayout';

import LoginPage from './pages/LoginPage';
import PricingPage from './pages/PricingPage';
import RegisterPage from './pages/RegisterPage';
import PaymentPage from './pages/PaymentPage';
import PaymentSuccessPage from './pages/PaymentSuccessPage';
import DashboardPage from './pages/DashboardPage';
import BillingPage from './pages/BillingPage';
import LeadListPage from './pages/leads/LeadListPage';
import LeadNewPage from './pages/leads/LeadNewPage';
import LeadDetailPage from './pages/leads/LeadDetailPage';
import UserListPage from './pages/users/UserListPage';
import UserNewPage from './pages/users/UserNewPage';
import UserDetailPage from './pages/users/UserDetailPage';
import AdminDashboardPage from './pages/admin/AdminDashboardPage';
import AdminPlansPage from './pages/admin/AdminPlansPage';
import AdminTenantsPage from './pages/admin/AdminTenantsPage';
import AdminPaymentsPage from './pages/admin/AdminPaymentsPage';

import { FEATURES, PERMISSIONS, ROLES } from './utils/constants';

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/register" element={<RegisterPage />} />

        <Route element={<ProtectedRoute />}>
          {/* Deliberately outside AppLayout: the owner may land here with a
              PENDING_PAYMENT tenant, before any module nav makes sense. */}
          <Route path="/payment" element={<PaymentPage />} />
          <Route path="/payment/success" element={<PaymentSuccessPage />} />

          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />

            {/* Nested under /leads (Part C): LeadListPage renders an
                <Outlet/> that "new"/":id" render into as a side drawer
                overlaying the still-mounted list, instead of replacing the
                whole page. Closing the drawer navigates back to the bare
                /leads URL. */}
            <Route element={<FeatureRoute feature={FEATURES.LEAD_MANAGEMENT} permission={PERMISSIONS.LEADS_READ} />}>
              <Route path="/leads" element={<LeadListPage />}>
                <Route path="new" element={<LeadNewPage />} />
                <Route path=":id" element={<LeadDetailPage />} />
              </Route>
            </Route>

            <Route element={<RoleRoute roles={[ROLES.TENANT_OWNER]} />}>
              {/* Deliberately NOT behind a FeatureRoute: billing is what
                  grants features in the first place, so gating it behind one
                  would be circular (mirrors the backend, which mounts no
                  requireFeature on /api/billing/* for the same reason). An
                  owner whose subscription lapsed must still be able to reach
                  this page to see what happened and pay again. */}
              <Route path="/billing" element={<BillingPage />} />

            </Route>

            {/* User Management is no longer TENANT_OWNER-only: an Owner can
                grant USERS_* permissions to a TENANT_USER, so this sits
                outside the RoleRoute above and gates on USERS_READ (which a
                TENANT_OWNER always passes). Mirrors the backend, whose
                /api/users chain is
                requireRole(TENANT_OWNER, TENANT_USER) + requireFeature +
                requirePermission(USERS_*). */}
            <Route element={<FeatureRoute feature={FEATURES.USER_MANAGEMENT} permission={PERMISSIONS.USERS_READ} />}>
              <Route path="/users" element={<UserListPage />}>
                <Route path="new" element={<UserNewPage />} />
                <Route path=":id" element={<UserDetailPage />} />
              </Route>
            </Route>

            <Route element={<RoleRoute roles={[ROLES.SUPER_ADMIN]} />}>
              <Route path="/admin" element={<AdminDashboardPage />} />
              <Route path="/admin/plans" element={<AdminPlansPage />} />
              <Route path="/admin/tenants" element={<AdminTenantsPage />} />
              <Route path="/admin/payments" element={<AdminPaymentsPage />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
