import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { billingApi } from '../api/billing';
import { loadRazorpayCheckout } from '../utils/loadRazorpay';
import OnboardingLayout from '../layouts/OnboardingLayout';
import ErrorBanner from '../components/ErrorBanner';
import Spinner from '../components/Spinner';
import { formatMoney, isSubscriptionActive } from '../utils/format';
import { ROLES } from '../utils/constants';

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
        <div className="banner banner-error">Only the company owner can manage billing.</div>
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
        // there's nothing real to prefill it with).
        prefill: { name: user?.name, email: user?.email, contact: '9876543210' },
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
      <div className="auth-card">
        <h1>Complete payment</h1>

        {plan ? (
          <p className="payment-plan-summary">
            Plan: <strong>{plan.name}</strong> — {formatMoney(plan.price, plan.currency)} for {plan.validityDays}{' '}
            days
          </p>
        ) : (
          <p>Loading plan details…</p>
        )}

        <ErrorBanner error={error} />

        {verifying && <Spinner label="Verifying payment…" />}

        {!verifying && (
          <>
            {order ? (
              <button type="button" onClick={handlePay} disabled={payingWithRazorpay}>
                {payingWithRazorpay ? 'Waiting for Razorpay…' : `Pay ${formatMoney(plan?.price, plan?.currency)}`}
              </button>
            ) : (
              <>
                <p className="muted">
                  A payment order hasn't been created yet (billing may have been briefly unavailable during
                  registration).
                </p>
                <button type="button" onClick={handleCreateOrder} disabled={creatingOrder || !plan}>
                  {creatingOrder ? 'Creating order…' : 'Create payment order'}
                </button>
              </>
            )}
          </>
        )}

        <p className="muted small">
          Test Mode — use card 4111 1111 1111 1111, any future expiry, any CVV.
        </p>
      </div>
    </OnboardingLayout>
  );
}
