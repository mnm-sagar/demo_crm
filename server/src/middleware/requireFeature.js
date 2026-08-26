/**
 * `requireFeature(featureName)` middleware factory (CLAUDE.md §5,
 * docs/ARCHITECTURE.md §1/§5 rule 7/§9).
 *
 * Must run AFTER `authenticate` + `resolveTenantContext` + `requireRole`
 * (ARCHITECTURE.md §1 pipeline / §3 "role check runs before feature
 * check"). Loads the tenant's active Subscription + Plan FRESH from the DB
 * on every single request — no JWT-cached plan/feature data, ever
 * (ARCHITECTURE.md §5 rule 7) — via services/subscriptionService.js, which
 * also lazily flips a stale ACTIVE-but-expired Subscription to EXPIRED.
 *
 * Rejects with 403 if there is no active subscription (missing, pending,
 * cancelled, or lazily-expired) or if the resolved Plan does not include
 * `featureName`. On success it attaches `req.subscription` and `req.plan`
 * for controllers to use (e.g. to read plan.validityDays or echo the plan
 * back), still never trusting any client-supplied plan/feature claim.
 *
 * Usage:
 *   router.get('/x', ...authenticate, resolveTenantContext,
 *     requireRole('TENANT_OWNER'), requireFeature('USER_MANAGEMENT'), handler)
 *
 * @param {string} featureName one of utils/constants.js FEATURES
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { getActiveSubscriptionContext } = require('../services/subscriptionService');

function requireFeature(featureName) {
  return catchAsync(async (req, res, next) => {
    if (!req.user || !req.user.tenantId) {
      // Same defensive posture as resolveTenantContext — this middleware
      // must never be reached by a SUPER_ADMIN or tenant-less user, but
      // fails closed rather than crashing if it is.
      return next(new ApiError(403, 'This account has no tenant context', 'NO_TENANT_CONTEXT'));
    }

    const { subscription, plan, isActive } = await getActiveSubscriptionContext(req.user.tenantId);

    if (!isActive) {
      return next(
        new ApiError(403, 'An active subscription is required for this action', 'SUBSCRIPTION_REQUIRED')
      );
    }

    if (!plan.features.includes(featureName)) {
      return next(
        new ApiError(403, `Your current plan does not include ${featureName}`, 'FEATURE_NOT_AVAILABLE')
      );
    }

    req.subscription = subscription;
    req.plan = plan;
    next();
  });
}

module.exports = requireFeature;
