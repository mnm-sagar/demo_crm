import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { plansApi } from '../api/plans';
import PricingCard from '../components/PricingCard';
import { buttonClass } from '../components/Button';
import Spinner from '../components/Spinner';
import ErrorBanner from '../components/ErrorBanner';
import { IconArrowRight, IconCreditCard, IconLogoMark, IconShield, IconLeads, IconTeam } from '../components/icons';
import { hasFeature } from '../utils/format';
import { FEATURES } from '../utils/constants';

const FEATURE_BLOCKS = [
  {
    icon: IconShield,
    title: 'True tenant isolation',
    body: 'Every company\'s data is scoped server-side from the authenticated user\'s tenant — never from a client-supplied id — so one company can never read or modify another\'s records.',
  },
  {
    icon: IconLeads,
    title: 'Lead management',
    body: 'Track leads end to end with search, status/source filters, pagination, assignment, and status changes — all tenant-scoped and audit-friendly.',
  },
  {
    icon: IconTeam,
    title: 'Team & user management',
    body: 'Full CRM tenants can invite teammates, assign them leads, and activate/deactivate or remove accounts — enforced independently on the backend, not just hidden in the UI.',
  },
  {
    icon: IconCreditCard,
    title: 'Secure billing',
    body: 'Razorpay Test Mode checkout with real backend HMAC signature verification — a subscription only activates once the server independently confirms the payment.',
  },
];

/**
 * Public marketing landing page (CLAUDE.md Part C). Only reachable by
 * unauthenticated visitors — RootRedirect sends an authenticated session
 * straight to its dashboard instead.
 */
export default function HomePage() {
  const navigate = useNavigate();
  const [plans, setPlans] = useState([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState(null);

  useEffect(() => {
    plansApi
      .list()
      .then((data) => setPlans(data.plans))
      .catch((err) => setPlansError(err))
      .finally(() => setPlansLoading(false));
  }, []);

  function handleSelect(plan) {
    navigate('/register', { state: { planId: plan._id, plan } });
  }

  return (
    <div className="marketing-page">
      <header className="marketing-header">
        <Link to="/" className="brand-mark">
          <IconLogoMark size={22} />
          <span>Warrgyizmorsch</span>
        </Link>
        <nav className="marketing-nav">
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
          <Link to="/login">Login</Link>
        </nav>
        <Link to="/pricing" className={`${buttonClass({ variant: 'primary' })} marketing-header-cta`}>
          Get started
        </Link>
      </header>

      <section className="marketing-hero">
        <h1>Run your sales team on one tenant-safe CRM.</h1>
        <p>
          Warrgyizmorsch is a multi-tenant CRM built around strict tenant isolation, database-backed subscription
          plans, and real payment verification — leads, teams, and billing in one focused product.
        </p>
        <div className="marketing-hero-actions">
          <Link to="/pricing" className={`${buttonClass({ variant: 'primary' })} marketing-hero-cta`}>
            Get started
            <IconArrowRight size={16} strokeWidth={2} />
          </Link>
          <a href="#pricing" className="marketing-hero-secondary">
            View pricing
          </a>
        </div>
      </section>

      <section id="features" className="marketing-features">
        <h2>Built for real multi-tenant SaaS</h2>
        <div className="marketing-features-grid">
          {FEATURE_BLOCKS.map(({ icon: FeatureIcon, title, body }) => (
            <div className="feature-block" key={title}>
              <div className="feature-block-icon">
                <FeatureIcon size={22} />
              </div>
              <h3>{title}</h3>
              <p>{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="pricing" className="marketing-pricing">
        <h2>Simple, transparent pricing</h2>
        <p className="muted">Pick the plan that fits — upgrade any time.</p>

        {plansLoading && <Spinner label="Loading plans…" />}
        <ErrorBanner error={plansError} />

        {!plansLoading && !plansError && (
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

        <Link to="/pricing" className="marketing-pricing-link">
          Compare plans in detail
          <IconArrowRight size={14} strokeWidth={2} />
        </Link>
      </section>

      <footer className="marketing-footer">
        <span className="brand-mark">
          <IconLogoMark size={18} />
          <span>Warrgyizmorsch</span>
        </span>
        <nav className="marketing-footer-links">
          <Link to="/pricing">Pricing</Link>
          <Link to="/login">Login</Link>
        </nav>
      </footer>
    </div>
  );
}
