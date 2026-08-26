/**
 * Shared subscription/plan lookup (docs/ARCHITECTURE.md §5 rule 7, §8
 * Ambiguities Resolved #8, §10 risk #4). Owned by multitenancy-security;
 * billing-razorpay's `GET /api/billing/subscription` should reuse
 * `getActiveSubscriptionContext` instead of re-deriving this logic, so
 * "what counts as an active subscription" has exactly one definition in
 * the codebase.
 *
 * No caching anywhere, no reliance on JWT-embedded plan/feature data — every
 * call re-reads Subscription/Plan from Mongo, so a downgrade, cancellation,
 * expiry, or plan deactivation by Super Admin takes effect on the very next
 * request, not at next token refresh.
 */
const { Subscription, Plan } = require('../models');
const { SUBSCRIPTION_STATUS } = require('../utils/constants');

/**
 * Loads the tenant's current Subscription fresh from the DB, lazily flipping
 * a stale ACTIVE-but-past-endDate row to EXPIRED as it's observed (no
 * scheduler/cron needed for a one-day scope — ARCHITECTURE.md §8 #8).
 *
 * Resolution order (fixed after a live hostile security review found a real
 * bug here — see git history "fix: stop a renewal/upgrade order from
 * shadowing an already-ACTIVE subscription"): prefer a subscription that is
 * genuinely ACTIVE right now over a merely more-recently-created row.
 * Without this, calling POST /api/billing/create-order to renew/upgrade an
 * already-ACTIVE tenant creates a new PENDING Subscription row
 * (billingService.findOrCreatePendingSubscription) that — under a naive
 * "most recent by createdAt wins" rule — would shadow the real, paid,
 * unexpired ACTIVE row and instantly 403 a paying tenant out of every
 * feature until they complete (or abandon) the new payment. Only fall back
 * to "most recently created row overall" when there is genuinely no
 * currently-ACTIVE row (pre-first-payment registration, or truly
 * expired/cancelled/never paid).
 *
 * @param {string|import('mongoose').Types.ObjectId} tenantId
 * @returns {Promise<import('mongoose').Document|null>}
 */
async function getCurrentSubscription(tenantId) {
  let subscription = await Subscription.findOne({ tenantId, status: SUBSCRIPTION_STATUS.ACTIVE }).sort({
    createdAt: -1,
  });

  if (subscription) {
    const isStaleActive = subscription.endDate && subscription.endDate.getTime() < Date.now();
    if (isStaleActive) {
      subscription.status = SUBSCRIPTION_STATUS.EXPIRED;
      await subscription.save();
      subscription = null; // fall through — this tenant has no ACTIVE row anymore
    }
  }

  if (!subscription) {
    subscription = await Subscription.findOne({ tenantId }).sort({ createdAt: -1 });
  }

  return subscription;
}

/**
 * @param {string|import('mongoose').Types.ObjectId} tenantId
 * @returns {Promise<{
 *   subscription: import('mongoose').Document|null,
 *   plan: import('mongoose').Document|null,
 *   isActive: boolean, // true only if status===ACTIVE (post lazy-expiry)
 *                       // AND the associated Plan exists and is itself active
 * }>}
 */
async function getActiveSubscriptionContext(tenantId) {
  const subscription = await getCurrentSubscription(tenantId);

  if (!subscription) {
    return { subscription: null, plan: null, isActive: false };
  }

  if (subscription.status !== SUBSCRIPTION_STATUS.ACTIVE) {
    return { subscription, plan: null, isActive: false };
  }

  const plan = await Plan.findById(subscription.planId);
  if (!plan || !plan.isActive) {
    // Plan was deactivated by Super Admin after the subscription was
    // created — treat as no active access even though Subscription.status
    // still says ACTIVE.
    return { subscription, plan: plan || null, isActive: false };
  }

  return { subscription, plan, isActive: true };
}

module.exports = { getCurrentSubscription, getActiveSubscriptionContext };
