import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { ROLES } from '../utils/constants';
import HomePage from '../pages/HomePage';

/**
 * Sends "/" to the most useful place for the current session. An
 * authenticated visitor is sent straight to their dashboard (Super Admin ->
 * plan management, everyone else -> the tenant dashboard); an
 * unauthenticated visitor sees the public marketing Home page instead of
 * being force-redirected to /login (CLAUDE.md Part A #6).
 */
export default function RootRedirect() {
  const { isAuthenticated, user } = useAuth();

  if (!isAuthenticated) return <HomePage />;
  if (user.role === ROLES.SUPER_ADMIN) return <Navigate to="/admin/plans" replace />;
  return <Navigate to="/dashboard" replace />;
}
