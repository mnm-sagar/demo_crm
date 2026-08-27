import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import Button from '../components/Button';
import { hasFeature, hasPermission, isSubscriptionActive } from '../utils/format';
import { FEATURES, PERMISSIONS, ROLES } from '../utils/constants';
import {
  IconDashboard,
  IconLeads,
  IconUsers,
  IconPlans,
  IconTenants,
  IconPayments,
  IconLogout,
  IconLock,
  IconLogoMark,
} from '../components/icons';

/**
 * Feature-based navigation (CLAUDE.md §11/§12): links to modules the
 * tenant's plan doesn't include render locked (with a lock icon), not
 * shown-but-broken — this is UX polish only, the backend independently
 * rejects any direct API call regardless of what nav we render.
 *
 * Both modules are additionally gated per-user (hasPermission): a
 * TENANT_OWNER is always unaffected, but a TENANT_USER whose own
 * `permissions` array lacks the module's READ permission sees that module
 * locked even on a plan that includes it — same visual treatment, a distinct
 * tooltip ("Ask your admin for access" vs. the plan-upgrade wording) so the
 * two lock reasons aren't conflated. Mirrors the backend's requirePermission
 * middleware exactly (see utils/format.js's hasPermission).
 *
 * Nav gates on the module's READ permission specifically, because that is
 * what the landing route of each module requires server-side
 * (GET /api/leads -> LEADS_READ, GET /api/users -> USERS_READ). Per-action
 * controls inside a module gate on their own permission.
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
  // Plan-level access (subscription + plan.features) is a separate axis from
  // per-user access (User.permissions) — mirrors the backend chain exactly:
  // requireFeature (plan-level) runs before requirePermission (user-level,
  // TENANT_OWNER always passes, TENANT_USER needs the specific permission).
  // Kept separate here (rather than one combined boolean) so the locked-state
  // tooltip below can tell the two failure reasons apart.
  const leadsIncludedInPlan = subscriptionActive && hasFeature(plan, FEATURES.LEAD_MANAGEMENT);
  const canSeeLeads = leadsIncludedInPlan && hasPermission(user, PERMISSIONS.LEADS_READ);
  // User Management is no longer TENANT_OWNER-only — an Owner can grant
  // USERS_* permissions to a TENANT_USER, so the gate is the permission
  // (which an Owner always passes), not the role.
  const usersIncludedInPlan = subscriptionActive && hasFeature(plan, FEATURES.USER_MANAGEMENT);
  const canSeeUsers = usersIncludedInPlan && hasPermission(user, PERMISSIONS.USERS_READ);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <div className="app-sidebar-brand">
          <IconLogoMark size={22} />
          <span>Warrgyizmorsch</span>
        </div>

        <nav className="app-sidebar-nav">
          {!isSuperAdmin && (
            <>
              <span className="app-nav-group-label">Workspace</span>
              <NavLink to="/dashboard" className="app-nav-link">
                <IconDashboard size={18} />
                <span className="app-nav-label">Dashboard</span>
              </NavLink>

              {canSeeLeads ? (
                <NavLink to="/leads" className="app-nav-link">
                  <IconLeads size={18} />
                  <span className="app-nav-label">Leads</span>
                </NavLink>
              ) : (
                <span
                  className="app-nav-link app-nav-link-locked"
                  title={leadsIncludedInPlan ? 'Ask your admin for access' : 'Not included in your current plan'}
                >
                  <IconLeads size={18} />
                  <span className="app-nav-label">Leads</span>
                  <IconLock size={13} className="app-nav-lock" />
                </span>
              )}

              {canSeeUsers ? (
                <NavLink to="/users" className="app-nav-link">
                  <IconUsers size={18} />
                  <span className="app-nav-label">Users</span>
                </NavLink>
              ) : (
                <span
                  className="app-nav-link app-nav-link-locked"
                  title={usersIncludedInPlan ? 'Ask your admin for access' : 'Requires the Full CRM plan'}
                >
                  <IconUsers size={18} />
                  <span className="app-nav-label">Users</span>
                  <IconLock size={13} className="app-nav-lock" />
                </span>
              )}

              {/* Owner-only, and never locked by plan/subscription state —
                  an owner whose subscription lapsed still needs to reach
                  billing to renew (see App.jsx's route comment). */}
              {isTenantOwner && (
                <NavLink to="/billing" className="app-nav-link">
                  <IconPayments size={18} />
                  <span className="app-nav-label">Billing</span>
                </NavLink>
              )}
            </>
          )}

          {isSuperAdmin && (
            <>
              <span className="app-nav-group-label">Platform</span>
              <NavLink to="/admin" end className="app-nav-link">
                <IconDashboard size={18} />
                <span className="app-nav-label">Dashboard</span>
              </NavLink>
              <NavLink to="/admin/plans" className="app-nav-link">
                <IconPlans size={18} />
                <span className="app-nav-label">Plans</span>
              </NavLink>
              <NavLink to="/admin/tenants" className="app-nav-link">
                <IconTenants size={18} />
                <span className="app-nav-label">Tenants</span>
              </NavLink>
              <NavLink to="/admin/payments" className="app-nav-link">
                <IconPayments size={18} />
                <span className="app-nav-label">Payments</span>
              </NavLink>
            </>
          )}
        </nav>
      </aside>

      <div className="app-body">
        <header className="app-topbar">
          <div className="app-topbar-tenant">{tenant ? tenant.name : isSuperAdmin ? 'Platform administration' : ''}</div>

          <div className="app-topbar-user">
            {user && (
              <span className="user-summary">
                {user.name}
                <span className="role-tag">{user.role.replace('_', ' ')}</span>
              </span>
            )}
            <Button variant="secondary" size="sm" onClick={handleLogout}>
              <IconLogout size={16} />
              Logout
            </Button>
          </div>
        </header>

        <main className="app-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
