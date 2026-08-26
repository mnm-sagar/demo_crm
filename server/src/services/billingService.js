/**
 * Owned by billing-razorpay (docs/ARCHITECTURE.md §3, §4, §8 Ambiguities
 * Resolved #2). `createOrderForPlan` is auth-rbac's integration point,
 * called by register-company immediately after its registration
 * transaction commits — no change needed in that controller.
 * `verifyAndActivate` backs POST /api/billing/verify.
 *
 * Both routes that create orders (register-company's inline call, and
 * POST /api/billing/create-order for renewals/upgrades) call this SAME
 * `createOrderForPlan` — there is exactly one order-creation code path.
 *
 * Security invariants enforced here (CLAUDE.md §8/§13):
 *   - The order amount is always `plan.price`, read from MongoDB at
 *     order-creation time. Nothing in this file's public functions accepts
 *     a client-supplied amount/price at all — there is no parameter for it.
 *   - RAZORPAY_KEY_SECRET never leaves this file (getRazorpayClient/
 *     verifyOrderSignature in utils/razorpay.js) — only RAZORPAY_KEY_ID is
 *     ever returned to a caller.
 *   - verifyAndActivate never activates a subscription without a valid,
 *     server-computed HMAC signature match, and is idempotent under
 *     concurrent/duplicate calls (atomic compare-and-swap on Payment.status,
 *     see below).
 */
const ApiError = require('../utils/ApiError');
const { Payment, Subscription, Plan, Tenant } = require('../models');
const { PAYMENT_STATUS, SUBSCRIPTION_STATUS, TENANT_STATUS } = require('../utils/constants');
const config = require('../config/env');
const { getRazorpayClient, verifyOrderSignature } = require('../utils/razorpay');

/**
 * Finds the tenant's current PENDING subscription row to attach this order
 * to, or creates one if none exists (renewal/upgrade path, where the
 * tenant's latest subscription is ACTIVE/EXPIRED/CANCELLED, not PENDING —
 * register-company's transaction always leaves a PENDING row in place
 * before this function is ever called, so that path just reuses it).
 * Updates `planId` too, so switching plans mid-checkout (before payment) is
 * reflected on the same pending row instead of orphaning it.
 */
async function findOrCreatePendingSubscription(tenantId, plan) {
  let subscription = await Subscription.findOne({ tenantId, status: SUBSCRIPTION_STATUS.PENDING }).sort({
    createdAt: -1,
  });

  if (!subscription) {
    subscription = await Subscription.create({
      tenantId,
      planId: plan._id,
      status: SUBSCRIPTION_STATUS.PENDING,
      startDate: null,
      endDate: null,
    });
  } else if (subscription.planId.toString() !== plan._id.toString()) {
    subscription.planId = plan._id;
    await subscription.save();
  }

  return subscription;
}

/**
 * Contract:
 *   createOrderForPlan({ tenantId, planId }) -> Promise<{
 *     orderId: string,
 *     amount: number,    // paise — the smallest INR currency unit, for the
 *                         // frontend's Razorpay Checkout `amount` option
 *     currency: string,
 *     keyId: string,      // RAZORPAY_KEY_ID only — never the secret
 *   }>
 *
 * Throws (never silently resolves null) on any failure — invalid plan,
 * missing Razorpay config, or a Razorpay API error — so a caller that
 * genuinely needs to know order creation failed (POST /api/billing/create-order)
 * gets a real error response. register-company is the one caller that
 * deliberately treats a thrown error as a soft "no order yet" (see its own
 * try/catch) — that's a decision made in the caller, not by this function
 * silently swallowing anything.
 *
 * @param {{ tenantId: string|import('mongoose').Types.ObjectId, planId: string|import('mongoose').Types.ObjectId }} params
 */
async function createOrderForPlan({ tenantId, planId }) {
  const plan = await Plan.findById(planId);
  if (!plan || !plan.isActive) {
    throw new ApiError(400, 'Selected plan is not available', 'INVALID_PLAN');
  }

  // Amount is derived from the DB plan only — no code path in this
  // function accepts a client-supplied amount to begin with.
  const amountInPaise = Math.round(plan.price * 100);

  const client = getRazorpayClient(); // throws RAZORPAY_NOT_CONFIGURED (logged loudly) if creds are missing

  let order;
  try {
    order = await client.orders.create({
      amount: amountInPaise,
      currency: plan.currency || 'INR',
      receipt: `tenant_${tenantId}_${Date.now()}`,
      notes: { tenantId: tenantId.toString(), planId: plan._id.toString() },
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[billingService] Razorpay order creation failed:', err && err.message ? err.message : err);
    throw new ApiError(502, 'Unable to create payment order at this time', 'RAZORPAY_ORDER_FAILED');
  }

  await Payment.create({
    tenantId,
    planId: plan._id,
    razorpayOrderId: order.id,
    // Stored in rupees (matches Plan.price) for admin-facing display;
    // note the value returned to the frontend below is in paise, as
    // Razorpay Checkout requires.
    amount: plan.price,
    currency: plan.currency || 'INR',
    status: PAYMENT_STATUS.CREATED,
  });

  const subscription = await findOrCreatePendingSubscription(tenantId, plan);
  subscription.razorpayOrderId = order.id;
  await subscription.save();

  return {
    orderId: order.id,
    amount: amountInPaise,
    currency: order.currency || plan.currency || 'INR',
    keyId: config.RAZORPAY_KEY_ID,
  };
}

/**
 * POST /api/billing/verify's implementation.
 *
 * Idempotent: looks up Payment by { tenantId, razorpayOrderId } — tenantId
 * always from the authenticated caller (req.user.tenantId), never from the
 * request body, so a tenant can never verify/claim another tenant's order.
 * If that Payment is already VERIFIED, returns the current state without
 * re-checking the signature or re-activating anything.
 *
 * On an invalid signature, the Payment is marked FAILED and the
 * Subscription is left untouched (still PENDING) — no exception to "never
 * activate from an unverified callback".
 *
 * On a valid signature, the transition to VERIFIED uses an atomic
 * findOneAndUpdate guarded on `status !== VERIFIED` (a compare-and-swap),
 * so two concurrent verify calls for the same payment can't both "win" and
 * double-activate/extend the subscription — the loser sees `claimed` come
 * back null and takes the same idempotent-return path as an explicit
 * repeat call.
 *
 * @param {{ tenantId: string|import('mongoose').Types.ObjectId, razorpayOrderId: string, razorpayPaymentId: string, razorpaySignature: string }} params
 */
async function verifyAndActivate({ tenantId, razorpayOrderId, razorpayPaymentId, razorpaySignature }) {
  if (!config.RAZORPAY_KEY_SECRET) {
    // Never fall back to verifying against an empty/missing secret — an
    // empty HMAC key would make a signature trivially forgeable by anyone.
    // eslint-disable-next-line no-console
    console.error('[billingService] RAZORPAY_KEY_SECRET is not configured — refusing to verify any payment.');
    throw new ApiError(500, 'Payment gateway is not configured', 'RAZORPAY_NOT_CONFIGURED');
  }

  const payment = await Payment.findOne({ tenantId, razorpayOrderId });
  if (!payment) {
    // Also covers an attacker-supplied order id belonging to a different
    // tenant: scoping this lookup by tenantId means it's simply not found,
    // never "found but belongs to someone else".
    throw new ApiError(404, 'Payment order not found for this account', 'PAYMENT_NOT_FOUND');
  }

  if (payment.status === PAYMENT_STATUS.VERIFIED) {
    const subscription = await Subscription.findOne({ tenantId, razorpayOrderId }).sort({ createdAt: -1 });
    return { alreadyVerified: true, payment, subscription, plan: await Plan.findById(payment.planId) };
  }

  const isValid = verifyOrderSignature({
    orderId: razorpayOrderId,
    paymentId: razorpayPaymentId,
    signature: razorpaySignature,
    secret: config.RAZORPAY_KEY_SECRET,
  });

  if (!isValid) {
    await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $ne: PAYMENT_STATUS.VERIFIED } },
      { status: PAYMENT_STATUS.FAILED, razorpaySignature }
    );
    throw new ApiError(400, 'Payment signature verification failed', 'INVALID_SIGNATURE');
  }

  // Atomic compare-and-swap: only the first concurrent caller to reach here
  // actually transitions the Payment; a racing duplicate gets `claimed === null`.
  const claimed = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $ne: PAYMENT_STATUS.VERIFIED } },
    {
      status: PAYMENT_STATUS.VERIFIED,
      razorpayPaymentId,
      razorpaySignature,
      verifiedAt: new Date(),
    },
    { new: true }
  );

  if (!claimed) {
    // Lost the race — another concurrent request already verified this
    // exact payment. Same idempotent response as an explicit repeat call.
    const currentPayment = await Payment.findOne({ tenantId, razorpayOrderId });
    const subscription = await Subscription.findOne({ tenantId, razorpayOrderId }).sort({ createdAt: -1 });
    return {
      alreadyVerified: true,
      payment: currentPayment,
      subscription,
      plan: currentPayment ? await Plan.findById(currentPayment.planId) : null,
    };
  }

  const plan = await Plan.findById(claimed.planId);
  if (!plan) {
    throw new ApiError(500, 'Plan associated with this payment no longer exists', 'PLAN_NOT_FOUND');
  }

  const now = new Date();
  const endDate = new Date(now.getTime() + plan.validityDays * 24 * 60 * 60 * 1000);

  const subscription = await Subscription.findOneAndUpdate(
    { tenantId, razorpayOrderId },
    {
      status: SUBSCRIPTION_STATUS.ACTIVE,
      startDate: now,
      endDate,
      planId: plan._id,
      razorpayPaymentId,
    },
    { new: true }
  );

  if (!subscription) {
    throw new ApiError(500, 'Subscription record not found for this payment', 'SUBSCRIPTION_NOT_FOUND');
  }

  // Business/subscription status only — deliberately never touches
  // Tenant.isActive, which is the Super Admin suspension switch
  // (resolveTenantContext's TENANT_INACTIVE check). A payment must not be
  // able to silently un-suspend a tenant a Super Admin deactivated.
  await Tenant.findByIdAndUpdate(tenantId, { status: TENANT_STATUS.ACTIVE });

  return { alreadyVerified: false, payment: claimed, subscription, plan };
}

module.exports = { createOrderForPlan, verifyAndActivate };
