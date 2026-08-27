import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import OnboardingLayout from '../layouts/OnboardingLayout';
import Button from '../components/Button';
import { IconArrowRight, IconCheckCircle } from '../components/icons';
import { formatDate, formatMoney, isSubscriptionActive } from '../utils/format';

/**
 * Step 4 — confirmation screen after a verified payment (CLAUDE.md Part A
 * #4). PaymentPage already calls refreshMe() before navigating here, so
 * subscription/plan in context reflect the just-activated subscription.
 * Guard: someone navigating here directly without an active subscription
 * (e.g. a bookmarked URL, or payment that never completed) is sent back to
 * /payment instead of seeing a fake success screen — this is UX only, the
 * backend never activated anything it didn't independently verify.
 */
export default function PaymentSuccessPage() {
  const { plan, subscription } = useAuth();
  const navigate = useNavigate();

  if (!isSubscriptionActive(subscription)) {
    return <Navigate to="/payment" replace />;
  }

  return (
    <OnboardingLayout step="done">
      <div className="auth-card success-card">
        <div className="success-icon">
          <IconCheckCircle size={40} strokeWidth={1.5} />
        </div>
        <h1>Payment successful</h1>
        <p className="muted">Your subscription is now active.</p>

        <dl className="success-summary">
          <div>
            <dt>Plan</dt>
            <dd>{plan?.name || '—'}</dd>
          </div>
          <div>
            <dt>Amount paid</dt>
            <dd>{formatMoney(plan?.price, plan?.currency)}</dd>
          </div>
          <div>
            <dt>Subscription ends</dt>
            <dd>{formatDate(subscription?.endDate)}</dd>
          </div>
        </dl>

        <Button block onClick={() => navigate('/dashboard')}>
          Go to Dashboard
          <IconArrowRight size={16} strokeWidth={2} />
        </Button>
      </div>
    </OnboardingLayout>
  );
}
