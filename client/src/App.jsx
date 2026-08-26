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
import LeadListPage from './pages/leads/LeadListPage';
import LeadNewPage from './pages/leads/LeadNewPage';
import LeadDetailPage from './pages/leads/LeadDetailPage';
import UserListPage from './pages/users/UserListPage';
import UserNewPage from './pages/users/UserNewPage';
import UserDetailPage from './pages/users/UserDetailPage';
import AdminPlansPage from './pages/admin/AdminPlansPage';
import AdminTenantsPage from './pages/admin/AdminTenantsPage';
import AdminPaymentsPage from './pages/admin/AdminPaymentsPage';

import { FEATURES, ROLES } from './utils/constants';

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

            <Route element={<FeatureRoute feature={FEATURES.LEAD_MANAGEMENT} />}>
              <Route path="/leads" element={<LeadListPage />} />
              <Route path="/leads/new" element={<LeadNewPage />} />
              <Route path="/leads/:id" element={<LeadDetailPage />} />
            </Route>

            <Route element={<RoleRoute roles={[ROLES.TENANT_OWNER]} />}>
              <Route element={<FeatureRoute feature={FEATURES.USER_MANAGEMENT} />}>
                <Route path="/users" element={<UserListPage />} />
                <Route path="/users/new" element={<UserNewPage />} />
                <Route path="/users/:id" element={<UserDetailPage />} />
              </Route>
            </Route>

            <Route element={<RoleRoute roles={[ROLES.SUPER_ADMIN]} />}>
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
