import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { ROLES } from '../utils/constants';
import HomePage from '../pages/HomePage';
import FullPageSpinner from '../components/FullPageSpinner';

/**
 * Sends "/" to the most useful place for the current session. An
 * authenticated visitor is sent straight to their dashboard (Super Admin ->
 * platform overview at /admin, everyone else -> the tenant dashboard); an
 * unauthenticated visitor sees the public marketing Home page instead of
 * being force-redirected to /login (CLAUDE.md Part A #6).
 */
export default function RootRedirect() {
  const { isAuthenticated, isBootstrapping, user } = useAuth();

  // A stored session is still being re-validated (see AuthContext) — avoid
  // flashing the marketing page for a visitor who's actually still logged in.
  if (isBootstrapping) return <FullPageSpinner />;
  if (!isAuthenticated) return <HomePage />;
  if (user.role === ROLES.SUPER_ADMIN) return <Navigate to="/admin" replace />;
  return <Navigate to="/dashboard" replace />;
}
