import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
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
 *
 * Two entry paths land here:
 *
 *   1. Finishing onboarding — no router state. The plan is the tenant's own
 *      (still PENDING) plan from context, and the order usually already
 *      exists, created by register-company.
 *   2. Changing plan — /pricing passes the chosen plan in router state. That
 *      plan, NOT the tenant's current one, is what gets charged, and a fresh
 *      order is created for it on arrival.
 */
export default function PaymentPage() {
  const { user, plan, subscription, order, createOrder, refreshMe } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  // Present only on the change-plan path. Its presence — not a comparison
  // against the current plan — is what marks this as a deliberate purchase,
  // so renewing the same plan works exactly like switching to another one.
  const selectedPlan = location.state?.plan || null;
  const isPlanChange = Boolean(selectedPlan);
  const targetPlan = selectedPlan || plan;

  // The order in context may be left over from a different plan (or from
  // registration). Paying with it would charge that plan's amount, so it is
  // only usable when it was created for the plan on screen.
  const orderMatchesTarget =
    Boolean(order) && Boolean(targetPlan) && String(order.planId) === String(targetPlan._id);

  const [creatingOrder, setCreatingOrder] = useState(false);
  const [payingWithRazorpay, setPayingWithRazorpay] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState(null);

  // Re-buying the plan the tenant is already actively subscribed to. /pricing
  // disables that tile, so this is only reachable by a stale link or the back
  // button after a completed payment — both of which would otherwise land on
  // a "pay again" screen for something already paid for.
  const isRenewal = isPlanChange && String(targetPlan?._id) === String(plan?._id);

  // Set the instant a payment verifies, before navigating to the success
  // screen. Without it the bounce below fires on the way out: refreshMe()
  // makes the just-bought plan the CURRENT plan, which turns `isRenewal`
  // true and the subscription active — so the guard would race the success
  // navigation and could land the payer on the dashboard instead.
  const paymentCompleted = useRef(false);

  useEffect(() => {
    if (paymentCompleted.current) return;
    // A genuine plan CHANGE must not be bounced: the caller has an active
    // subscription by definition, and bouncing on that alone is exactly what
    // made an upgrade impossible to reach. Everything else — finishing
    // onboarding, or re-selecting the still-active current plan — has nothing
    // left to pay for.
    if (isSubscriptionActive(subscription) && (!isPlanChange || isRenewal)) {
      navigate('/dashboard', { replace: true });
    }
  }, [isPlanChange, isRenewal, subscription, navigate]);

  // Arriving from /pricing, create the order straight away so the page opens
  // on a "Pay ₹x" button rather than making the user click "create order"
  // first — the point of routing here directly.
  //
  // Keyed to the plan id rather than a plain "already ran" boolean: React
  // can reuse this component instance when /pricing sends it here a second
  // time with a different plan, and a boolean would then refuse to create
  // that plan's order — stranding the page on its failure message with no
  // way out but "Try again". It still collapses React 18 StrictMode's
  // double-invoke in dev, which is what the guard is for.
  const autoOrderedFor = useRef(null);
  useEffect(() => {
    if (!isPlanChange || !targetPlan || orderMatchesTarget) return;
    if (autoOrderedFor.current === targetPlan._id) return;
    autoOrderedFor.current = targetPlan._id;

    setError(null);
    setCreatingOrder(true);
    createOrder(targetPlan._id)
      .catch((err) => setError(err))
      .finally(() => setCreatingOrder(false));
  }, [isPlanChange, targetPlan, orderMatchesTarget, createOrder]);

  // "No order yet" is not the same as "creating an order failed", and the
  // difference is invisible from `creatingOrder` alone: useEffect runs AFTER
  // paint, so on arrival there is a render where no order exists, nothing is
  // in flight, and nothing has gone wrong — the request has simply not been
  // made yet. Treating that as failure is what put "We couldn't prepare a
  // payment order" on screen during a perfectly healthy plan change.
  const autoOrderPending =
    isPlanChange && !orderMatchesTarget && !error && autoOrderedFor.current !== targetPlan?._id;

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
      await createOrder(targetPlan._id);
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
        description: targetPlan ? `${targetPlan.name} subscription` : 'Subscription',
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
            // Before refreshMe(), which is what flips this page's own guard
            // into thinking there is nothing left to pay for.
            paymentCompleted.current = true;
            await refreshMe();
            // Only fires after the BACKEND verified the signature — never
            // off Razorpay's client-side success alone (CLAUDE.md §8).
            toast.success(
              isPlanChange ? `You're now on ${targetPlan.name}` : 'Payment verified — your subscription is active'
            );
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
      // Razorpay hands back a structured reason here — code, description,
      // reason, and which step it died at. Throwing that away left a failed
      // payment looking like nothing happened: the button simply reset, with
      // no explanation anywhere on screen and nothing to act on.
      checkout.on('payment.failed', (response) => {
        setPayingWithRazorpay(false);
        const failure = response?.error || {};
        // eslint-disable-next-line no-console
        console.error('[razorpay] payment.failed', failure);
        const detail = [failure.description, failure.reason && `(${failure.reason})`].filter(Boolean).join(' ');
        setError({
          message: detail
            ? `Razorpay could not complete this payment — ${detail}`
            : 'Razorpay could not complete this payment. Try again, or use a different method.',
        });
      });
      checkout.open();
    } catch (err) {
      setError({ message: err.message || 'Could not open Razorpay checkout.' });
      setPayingWithRazorpay(false);
    }
  }


  return (
    <OnboardingLayout step={isPlanChange ? null : 'payment'}>
      <div className="auth-card payment-card">
        <div className="payment-card-icon">
          <IconCreditCard size={26} strokeWidth={1.5} />
        </div>
        <h1>{isPlanChange ? (isRenewal ? 'Renew your plan' : 'Confirm your new plan') : 'Complete your payment'}</h1>
        <p className="muted payment-card-subtitle">
          {!targetPlan
            ? 'Loading your plan…'
            : isRenewal
              ? `Extend ${targetPlan.name} by another ${targetPlan.validityDays} days.`
              : isPlanChange
                ? `${targetPlan.name} activates as soon as your payment is verified.`
                : `You're one step away from activating ${targetPlan.name}.`}
        </p>

        {targetPlan && (
          <div className="payment-summary">
            <div className="payment-summary-row">
              <span>Plan</span>
              <strong>{targetPlan.name}</strong>
            </div>
            {/* On a switch, name what is being replaced — the amount alone
                doesn't make it obvious which plan you end up on. */}
            {isPlanChange && !isRenewal && plan && (
              <div className="payment-summary-row">
                <span>Replaces</span>
                <strong>{plan.name}</strong>
              </div>
            )}
            <div className="payment-summary-row">
              <span>Billing cycle</span>
              <strong>{targetPlan.validityDays} days</strong>
            </div>
            <div className="payment-summary-row payment-summary-total">
              <span>Total</span>
              <strong>{formatMoney(targetPlan.price, targetPlan.currency)}</strong>
            </div>
          </div>
        )}

        <ErrorBanner error={error} />

        {verifying && <Spinner label="Verifying payment…" />}

        {!verifying && (
          <>
            {orderMatchesTarget ? (
              <Button block onClick={handlePay} loading={payingWithRazorpay}>
                {payingWithRazorpay
                  ? 'Waiting for Razorpay…'
                  : `Pay ${formatMoney(targetPlan?.price, targetPlan?.currency)}`}
              </Button>
            ) : creatingOrder || autoOrderPending ? (
              <Spinner label="Preparing your payment…" />
            ) : (
              <>
                <p className="muted small">
                  {isPlanChange
                    ? "We couldn't prepare a payment order for this plan. Try again."
                    : "A payment order hasn't been created yet (billing may have been briefly unavailable during registration)."}
                </p>
                <Button block onClick={handleCreateOrder} loading={creatingOrder} disabled={!targetPlan}>
                  {isPlanChange ? 'Try again' : 'Create payment order'}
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
          Test Mode (India) — card 4100 2800 0000 1007, any future expiry, any CVV.
        </p>

        {/* Without this a plan change is a dead end: the onboarding chrome has
            no app navigation, and the tenant's existing subscription is still
            perfectly usable if they change their mind. */}
        {isPlanChange && (
          <p className="muted small">
            <Link to="/billing">← Cancel and keep my current plan</Link>
          </p>
        )}
      </div>
    </OnboardingLayout>
  );
}
