import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { hasFeature, isSubscriptionActive } from '../utils/format';
import { FEATURES, ROLES } from '../utils/constants';

/**
 * Feature-based navigation (CLAUDE.md §11/§12): links to modules the
 * tenant's plan doesn't include are not shown (rather than shown-but-broken)
 * — this is UX polish only, the backend independently rejects any direct
 * API call regardless of what nav we render.
 */
export default function AppLayout() {
  const { user, tenant, plan, subscription, logout } = useAuth();
  const navigate = useNavigate();

  const isSuperAdmin = user?.role === ROLES.SUPER_ADMIN;
  const isTenantOwner = user?.role === ROLES.TENANT_OWNER;
  // plan.features describes what the plan grants once active — GET /me
  // still returns it while a subscription is PENDING/EXPIRED, so nav
  // locking must also require an active subscription (see
  // routes/FeatureRoute.jsx's header comment for the same reasoning).
  const subscriptionActive = isSubscriptionActive(subscription);
  const canSeeLeads = subscriptionActive && hasFeature(plan, FEATURES.LEAD_MANAGEMENT);
  const canSeeUsers = isTenantOwner && subscriptionActive && hasFeature(plan, FEATURES.USER_MANAGEMENT);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-brand">
          <span className="brand">Warrgyizmorsch CRM</span>
          {tenant && <span className="tenant-name">{tenant.name}</span>}
        </div>

        {!isSuperAdmin && (
          <nav className="app-nav">
            <NavLink to="/dashboard">Dashboard</NavLink>
            {canSeeLeads ? (
              <NavLink to="/leads">Leads</NavLink>
            ) : (
              <span className="nav-locked" title="Not included in your current plan">
                Leads 🔒
              </span>
            )}
            {isTenantOwner &&
              (canSeeUsers ? (
                <NavLink to="/users">Users</NavLink>
              ) : (
                <span className="nav-locked" title="Requires the Full CRM plan">
                  Users 🔒
                </span>
              ))}
          </nav>
        )}

        {isSuperAdmin && (
          <nav className="app-nav">
            <NavLink to="/admin/plans">Plans</NavLink>
            <NavLink to="/admin/tenants">Tenants</NavLink>
            <NavLink to="/admin/payments">Payments</NavLink>
          </nav>
        )}

        <div className="app-header-user">
          {user && (
            <span className="user-summary">
              {user.name} <span className="role-tag">{user.role.replace('_', ' ')}</span>
            </span>
          )}
          <button type="button" className="link-button" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </header>

      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
