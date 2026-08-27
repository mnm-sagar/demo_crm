/**
 * Super Admin platform overview stats (multitenancy-security addition, per
 * the original assignment brief: Super Admin panel must "View total
 * tenants, users and active subscriptions"). Route/middleware wiring lives
 * in routes/admin.routes.js: authenticate + requireRole(SUPER_ADMIN) —
 * deliberately no resolveTenantContext/requireFeature, same as every other
 * handler in this router (docs/ARCHITECTURE.md §5 rule 6): this is a
 * platform-wide read, not scoped to any single tenant, and must never
 * accidentally inherit a tenant filter.
 */
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const { Tenant, User, Subscription } = require('../models');
const { SUBSCRIPTION_STATUS } = require('../utils/constants');

/**
 * GET /api/admin/stats
 *
 * - totalTenants: every Tenant row, regardless of status.
 * - totalUsers: every User with a non-null tenantId — excludes SUPER_ADMIN
 *   accounts, which always have tenantId: null (see models/User.js).
 * - activeSubscriptions: count of DISTINCT TENANTS whose CURRENT
 *   subscription is genuinely active right now (status ACTIVE and
 *   endDate in the future). A tenant accumulates one Subscription row per
 *   renewal/upgrade over its lifetime (services/subscriptionService.js), so
 *   a raw `Subscription.countDocuments({status: 'ACTIVE'})` would both
 *   double-count a tenant with more than one ACTIVE-looking row and could
 *   count a superseded row — this aggregation instead $matches genuinely
 *   active rows and $groups by tenantId first, so each tenant contributes
 *   at most once, then counts the resulting groups. A single aggregation
 *   is used (rather than looping getActiveSubscriptionContext per tenant)
 *   because this is a platform-wide count, not a per-tenant access
 *   decision — the semantics (status ACTIVE + unexpired) match
 *   services/subscriptionService.js's definition of "active", just
 *   evaluated set-wise instead of one tenant at a time. This does not
 *   perform the lazy stale-ACTIVE-to-EXPIRED flip that
 *   getCurrentSubscription does on read — a subscription whose endDate has
 *   passed but whose status hasn't yet been lazily flipped by some other
 *   request is correctly excluded here anyway by the `endDate: { $gt: now }`
 *   clause, so the count is accurate regardless of whether that flip has
 *   run.
 */
const getStats = catchAsync(async (req, res) => {
  const now = new Date();

  const [totalTenants, totalUsers, activeSubscriptionGroups] = await Promise.all([
    Tenant.countDocuments({}),
    User.countDocuments({ tenantId: { $ne: null } }),
    Subscription.aggregate([
      { $match: { status: SUBSCRIPTION_STATUS.ACTIVE, endDate: { $gt: now } } },
      { $group: { _id: '$tenantId' } },
      { $count: 'count' },
    ]),
  ]);

  const activeSubscriptions = activeSubscriptionGroups[0] ? activeSubscriptionGroups[0].count : 0;

  sendSuccess(res, { data: { totalTenants, totalUsers, activeSubscriptions } });
});

module.exports = { getStats };
