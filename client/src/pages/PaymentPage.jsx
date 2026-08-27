import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { billingApi } from '../api/billing';
import { loadRazorpayCheckout } from '../utils/loadRazorpay';
import OnboardingLayout from '../layouts/OnboardingLayout';
import Button from '../components/Button';
import ErrorBanner from '../components/ErrorBanner';
import Spinner from '../components/Spinner';
import { IconCheck, IconCreditCard } from '../components/icons';
import { useToast } from '../hooks/useToast';
import { formatMoney, isSubscriptionActive } from '../utils/format';
import { ROLES } from '../utils/constants';

const TRUST_POINTS = [
  'The amount is fixed server-side from your plan — never something the browser can change.',
  "Your subscription only activates after Razorpay's signature is verified on our backend.",
  'Test Mode — this is a simulated payment, no real money moves.',
];

/**
 * Razorpay Test Mode checkout. The backend never trusts this page's idea of
 * "success" — it always re-verifies the HMAC signature server-side
 * (POST /api/billing/verify) before activating anything (CLAUDE.md §8).
 * This page's job is only to open Checkout and forward whatever Razorpay
 * hands back to that endpoint.
 */
export default function PaymentPage() {
  const { user, plan, subscription, order, createOrder, refreshMe } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [creatingOrder, setCreatingOrder] = useState(false);
  const [payingWithRazorpay, setPayingWithRazorpay] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (isSubscriptionActive(subscription)) {
      navigate('/dashboard', { replace: true });
    }
  }, [subscription, navigate]);

  if (user && user.role !== ROLES.TENANT_OWNER) {
    return (
      <div className="page-narrow">
        <div className="banner banner-error" role="alert">
          <span className="banner-text">Only the company owner can manage billing.</span>
        </div>
      </div>
    );
  }

  async function handleCreateOrder() {
    setError(null);
    setCreatingOrder(true);
    try {
      await createOrder(plan._id);
    } catch (err) {
      setError(err);
    } finally {
      setCreatingOrder(false);
    }
  }

  async function handlePay() {
    setError(null);
    setPayingWithRazorpay(true);
    try {
      const Razorpay = await loadRazorpayCheckout();
      const checkout = new Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        order_id: order.orderId,
        name: 'Warrgyizmorsch CRM',
        description: plan ? `${plan.name} subscription` : 'Subscription',
        // Razorpay Checkout's own "Contact details" step otherwise makes the
        // payer type a mobile number by hand before it'll show payment
        // methods at all. Prefilling a validly-formatted Test Mode number
        // here lets it skip straight past that step (the field stays
        // editable — this isn't collected anywhere in our own signup form,
        // there's nothing real to prefill it with). Deliberately NOT
        // 9876543210 — that exact sequential placeholder gets rejected by
        // this Razorpay account's checkout as an invalid number; a
        // less-patterned number passes.
        prefill: { name: user?.name, email: user?.email, contact: '9123456789' },
        theme: { color: '#5b34d6' },
        handler: async (response) => {
          setVerifying(true);
          setError(null);
          try {
            await billingApi.verify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });
            await refreshMe();
            // Only fires after the BACKEND verified the signature — never
            // off Razorpay's client-side success alone (CLAUDE.md §8).
            toast.success('Payment verified — your subscription is active');
            navigate('/payment/success', { replace: true });
          } catch (err) {
            // INVALID_SIGNATURE (or any other verify failure) — the
            // subscription stays PENDING on the backend. Let the user retry.
            setError(err);
          } finally {
            setVerifying(false);
          }
        },
        modal: {
          ondismiss: () => setPayingWithRazorpay(false),
        },
      });
      checkout.on('payment.failed', () => setPayingWithRazorpay(false));
      checkout.open();
    } catch (err) {
      setError({ message: err.message || 'Could not open Razorpay checkout.' });
      setPayingWithRazorpay(false);
    }
  }

  return (
    <OnboardingLayout step="payment">
      <div className="auth-card payment-card">
        <div className="payment-card-icon">
          <IconCreditCard size={26} strokeWidth={1.5} />
        </div>
        <h1>Complete your payment</h1>
        <p className="muted payment-card-subtitle">
          {plan ? `You're one step away from activating ${plan.name}.` : 'Loading your plan…'}
        </p>

        {plan && (
          <div className="payment-summary">
            <div className="payment-summary-row">
              <span>Plan</span>
              <strong>{plan.name}</strong>
            </div>
            <div className="payment-summary-row">
              <span>Billing cycle</span>
              <strong>{plan.validityDays} days</strong>
            </div>
            <div className="payment-summary-row payment-summary-total">
              <span>Total</span>
              <strong>{formatMoney(plan.price, plan.currency)}</strong>
            </div>
          </div>
        )}

        <ErrorBanner error={error} />

        {verifying && <Spinner label="Verifying payment…" />}

        {!verifying && (
          <>
            {order ? (
              <Button block onClick={handlePay} loading={payingWithRazorpay}>
                {payingWithRazorpay ? 'Waiting for Razorpay…' : `Pay ${formatMoney(plan?.price, plan?.currency)}`}
              </Button>
            ) : (
              <>
                <p className="muted small">
                  A payment order hasn't been created yet (billing may have been briefly unavailable during
                  registration).
                </p>
                <Button block onClick={handleCreateOrder} loading={creatingOrder} disabled={!plan}>
                  Create payment order
                </Button>
              </>
            )}
          </>
        )}

        <ul className="payment-trust-list">
          {TRUST_POINTS.map((point) => (
            <li key={point}>
              <IconCheck size={13} strokeWidth={2.25} />
              <span>{point}</span>
            </li>
          ))}
        </ul>

        <p className="muted small payment-test-hint">
          Test Mode (India) — card 4012 8888 8888 1881, any future expiry, any CVV.
        </p>
      </div>
    </OnboardingLayout>
  );
}
