import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { plansApi } from '../api/plans';
import OnboardingLayout from '../layouts/OnboardingLayout';
import PricingCard from '../components/PricingCard';
import ErrorBanner from '../components/ErrorBanner';
import Spinner from '../components/Spinner';
import { hasFeature } from '../utils/format';
import { FEATURES } from '../utils/constants';

/**
 * Public plan-selection step (CLAUDE.md Part A #1). Plans always come from
 * GET /api/plans (public, active-only, DB-backed) — never hardcoded here.
 * Selecting a plan carries it forward to /register via router state only
 * (never the URL/localStorage — this app is deliberately no-persistence,
 * see docs/ARCHITECTURE.md §8 #10), consistent with the rest of the app.
 */
export default function PricingPage() {
  const navigate = useNavigate();
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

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
    navigate('/register', { state: { planId: plan._id, plan } });
  }

  return (
    <OnboardingLayout step="plan" wide>
      <div className="pricing-intro">
        <h1>Choose your plan</h1>
        <p className="muted">Start with the module you need — upgrade any time.</p>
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
            />
          ))}
        </div>
      )}
    </OnboardingLayout>
  );
}
