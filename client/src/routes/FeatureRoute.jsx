import { Link, Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { buttonClass } from '../components/Button';
import { IconAlertCircle } from '../components/icons';
import { hasFeature, hasPermission, isSubscriptionActive } from '../utils/format';
import { ROLES } from '../utils/constants';

/**
 * UX-only gate (see ProtectedRoute.jsx's header comment) — hides a
 * module the tenant's current plan doesn't include and explains why,
 * instead of letting the user hit a wall of 403s from the API. The
 * backend's requireFeature middleware re-derives the active subscription
 * from the DB on every request and is the actual enforcement point (a
 * downgraded/expired subscription is rejected there even if this component
 * is bypassed).
 *
 * IMPORTANT: GET /api/auth/me returns `plan` even while the tenant's
 * subscription is still PENDING (pre-payment) or EXPIRED — plan.features is
 * "what this plan grants once active", not "what you can call right now".
 * So this must check subscription activity too, not just plan.features,
 * or a tenant that never finished payment would see Leads/Users as
 * unlocked in the UI while the backend correctly 403s every call.
 *
 * `permission` (optional) mirrors the backend's per-user narrowing layer —
 * requirePermission runs AFTER requireFeature server-side (docs/
 * ARCHITECTURE.md §6, middleware/requirePermission.js), so it's checked
 * here only once the plan-level checks above have already passed. A
 * TENANT_OWNER is always unaffected (hasPermission short-circuits true for
 * it); a TENANT_USER whose own `permissions` array lacks it is redirected
 * to /dashboard instead of shown a banner — unlike the plan-level failures
 * above (which an owner can self-serve fix via /payment or /pricing), a
 * TENANT_USER has no self-service fix for an owner-granted permission, and
 * the sidebar already explains why the module is locked (AppLayout's "Ask
 * your admin for access" tooltip), so a dedicated error page here would
 * just be a confusing dead end for a direct-URL visit.
 */
export default function FeatureRoute({ feature, permission }) {
  const { plan, subscription, user } = useAuth();

  if (!isSubscriptionActive(subscription)) {
    return (
      <div className="page-narrow">
        <div className="banner banner-error" role="alert">
          <IconAlertCircle size={17} />
          <span className="banner-text">An active subscription is required to use this module.</span>
        </div>
        {user?.role === ROLES.TENANT_OWNER && (
          <Link to="/payment" className={buttonClass({ variant: 'primary' })}>
            Complete payment
          </Link>
        )}
      </div>
    );
  }

  if (!hasFeature(plan, feature)) {
    return (
      <div className="page-narrow">
        <div className="banner banner-error" role="alert">
          <IconAlertCircle size={17} />
          <span className="banner-text">
            This module ({feature.replace('_', ' ').toLowerCase()}) is not included in your current plan. Upgrade to
            Full CRM to unlock it.
          </span>
        </div>
        {user?.role === ROLES.TENANT_OWNER && (
          <Link to="/pricing" className={buttonClass({ variant: 'primary' })}>
            View plans
          </Link>
        )}
      </div>
    );
  }

  if (permission && !hasPermission(user, permission)) {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}
