import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { plansApi } from '../api/plans';
import { useAuth } from '../hooks/useAuth';
import OnboardingLayout from '../layouts/OnboardingLayout';
import PricingCard from '../components/PricingCard';
import ErrorBanner from '../components/ErrorBanner';
import Spinner from '../components/Spinner';
import { hasFeature, isSubscriptionActive } from '../utils/format';
import { FEATURES, ROLES } from '../utils/constants';

/**
 * Plan selection. Plans always come from GET /api/plans (public, active-only,
 * DB-backed) — never hardcoded here. The chosen plan is carried forward via
 * router state only (never the URL/localStorage — this app is deliberately
 * no-persistence, see docs/ARCHITECTURE.md §8 #10).
 *
 * This page serves two audiences, which is why `handleSelect` branches:
 *
 *   - a visitor signing up      -> /register  (step 1 of the wizard)
 *   - someone already inside a  -> /payment   (straight to checkout)
 *     tenant, changing plans
 *
 * The second case used to fall through to /register too, which dead-ended an
 * upgrade: that page asks for a company name, owner name, email and password
 * the caller already has, and submitting it would try to register a SECOND
 * company rather than change the current one's plan. A tenant member has
 * nothing left to fill in, so the details step is skipped entirely.
 */
export default function PricingPage() {
  const navigate = useNavigate();
  const { isAuthenticated, user, plan: currentPlan, subscription } = useAuth();
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // A Super Admin has no tenantId and no subscription to change — they are
  // treated as a visitor here (they have no business buying a plan, and
  // /payment would reject them at resolveTenantContext anyway).
  const isTenantMember = isAuthenticated && Boolean(user?.tenantId);

  function load() {
    setLoading(true);
    setError(null);
    plansApi
      .list()
      .then((data) => setPlans(data.plans))
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  function handleSelect(plan) {
    navigate(isTenantMember ? '/payment' : '/register', { state: { planId: plan._id, plan } });
  }

  // A TENANT_USER is sent to /payment as well rather than being blocked here:
  // that page states plainly that only the owner can manage billing, which is
  // a better answer than a registration form. The backend rejects them either
  // way (create-order is TENANT_OWNER-only).

  const isCurrentPlan = (plan) => plan._id === currentPlan?._id;
  // Not "does a subscription row exist" — it must be ACTIVE and unexpired.
  // The same check the dashboard and route guards use.
  const currentPlanIsActive = isSubscriptionActive(subscription);

  // Paying again for a plan that is already active buys nothing the tenant
  // does not already have, so that tile is state, not an offer. The moment
  // it lapses — expired, cancelled, or never paid for — the same tile turns
  // into a real renewal action.
  const isUnavailable = (plan) => isTenantMember && isCurrentPlan(plan) && currentPlanIsActive;

  function ctaFor(plan) {
    if (!isTenantMember) return 'Choose this plan';
    if (!isCurrentPlan(plan)) return 'Switch to this plan';
    if (currentPlanIsActive) return 'Current plan';
    // Not active, but for two different reasons. A tenant that never
    // completed onboarding has a PENDING subscription and has nothing to
    // "renew" — they are still finishing the first payment. Anything else
    // (EXPIRED, CANCELLED) genuinely is a renewal.
    return subscription?.status === 'PENDING' ? 'Complete payment' : 'Renew this plan';
  }

  return (
    <OnboardingLayout step={isTenantMember ? null : 'plan'} wide>
      <div className="pricing-intro">
        <h1>{isTenantMember ? 'Change your plan' : 'Choose your plan'}</h1>
        <p className="muted">
          {isTenantMember
            ? 'Pick a plan and continue straight to checkout. Your new plan starts once payment is verified.'
            : 'Start with the module you need — upgrade any time.'}
        </p>
        {/* /billing is TENANT_OWNER-only (RoleRoute in App.jsx), so a
            TENANT_USER gets sent back to the dashboard instead. */}
        {isTenantMember && (
          <p className="muted small">
            <Link to={user?.role === ROLES.TENANT_OWNER ? '/billing' : '/dashboard'}>← Back</Link>
          </p>
        )}
      </div>

      {loading && <Spinner label="Loading plans…" />}
      <ErrorBanner error={error} onRetry={load} />

      {!loading && !error && (
        <div className="pricing-grid">
          {plans.map((plan) => (
            <PricingCard
              key={plan._id}
              plan={plan}
              highlight={hasFeature(plan, FEATURES.USER_MANAGEMENT)}
              onSelect={handleSelect}
              ctaLabel={ctaFor(plan)}
              disabled={isUnavailable(plan)}
            />
          ))}
        </div>
      )}
    </OnboardingLayout>
  );
}
