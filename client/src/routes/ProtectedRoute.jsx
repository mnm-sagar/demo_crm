import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import FullPageSpinner from '../components/FullPageSpinner';

/**
 * IMPORTANT: this is a UX convenience only, NOT a security boundary.
 * It just avoids rendering pages the user obviously can't use yet and sends
 * them somewhere sane. The real authorization boundary is the backend
 * middleware chain (server/src/middleware/auth.js + tenantContext.js) — every
 * API call is independently authorized server-side regardless of what this
 * component decides to render. Never add logic here that the backend
 * doesn't already enforce.
 */
export default function ProtectedRoute() {
  const { isAuthenticated, isBootstrapping } = useAuth();
  const location = useLocation();

  // A stored session (see AuthContext's bootstrap effect) is still being
  // re-validated against the server — don't redirect to /login yet, that
  // would flash a login screen for someone who's actually still logged in.
  if (isBootstrapping) {
    return <FullPageSpinner />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
