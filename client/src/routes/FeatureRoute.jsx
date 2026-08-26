import { Link, Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { hasFeature, isSubscriptionActive } from '../utils/format';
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
 */
export default function FeatureRoute({ feature }) {
  const { plan, subscription, user } = useAuth();

  if (!isSubscriptionActive(subscription)) {
    return (
      <div className="page-narrow">
        <div className="banner banner-error">
          <span>An active subscription is required to use this module.</span>
        </div>
        {user?.role === ROLES.TENANT_OWNER && <Link to="/payment">Complete payment</Link>}
      </div>
    );
  }

  if (!hasFeature(plan, feature)) {
    return (
      <div className="page-narrow">
        <div className="banner banner-error">
          <span>
            This module ({feature.replace('_', ' ').toLowerCase()}) is not included in your current plan. Upgrade to
            Full CRM to unlock it.
          </span>
        </div>
      </div>
    );
  }

  return <Outlet />;
}
