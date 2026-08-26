import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { ROLES } from '../utils/constants';

/** Sends "/" to the most useful place for the current session. */
export default function RootRedirect() {
  const { isAuthenticated, user } = useAuth();

  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user.role === ROLES.SUPER_ADMIN) return <Navigate to="/admin/plans" replace />;
  return <Navigate to="/dashboard" replace />;
}
