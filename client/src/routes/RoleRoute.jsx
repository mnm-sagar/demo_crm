import { Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { IconAlertCircle } from '../components/icons';

/**
 * UX-only gate (see ProtectedRoute.jsx's header comment) — hides a
 * role-restricted page and shows a friendly message instead of a blank
 * screen. The backend's requireRole middleware is what actually enforces
 * this; a user could bypass this component entirely and every API call
 * would still be rejected server-side.
 */
export default function RoleRoute({ roles }) {
  const { user } = useAuth();

  if (!user || !roles.includes(user.role)) {
    return (
      <div className="page-narrow">
        <div className="banner banner-error" role="alert">
          <IconAlertCircle size={17} />
          <span className="banner-text">You do not have permission to view this page.</span>
        </div>
      </div>
    );
  }

  return <Outlet />;
}
