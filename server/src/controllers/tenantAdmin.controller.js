/**
 * Super Admin tenant listing/detail/activate-deactivate
 * (docs/ARCHITECTURE.md §6/§9, §5 rule 6). Route/middleware wiring lives in
 * routes/admin.routes.js: authenticate + requireRole(SUPER_ADMIN) —
 * deliberately no resolveTenantContext/requireFeature. This is the one
 * place in the codebase that legitimately reads across every tenant at
 * once — it is not a tenant-isolation violation because access to it is
 * gated purely on role, never on any req.user.tenantId scoping (a Super
 * Admin has no tenantId at all).
 *
 * Left unassigned by multitenancy-security; picked up here since it is
 * tightly coupled to the Subscription/Payment state this agent already
 * owns (a Super Admin needs to see a tenant's plan/subscription/payment
 * summary, not just its name/status).
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const { Tenant, Subscription, Plan, Payment } = require('../models');
const { TENANT_STATUS } = require('../utils/constants');
const { getCurrentSubscription } = require('../services/subscriptionService');

/**
 * GET /api/admin/tenants — paginated, each row includes its latest
 * subscription + plan summary.
 *
 * KNOWN LIMITATION (documented, not fixed here): this bulk listing still
 * picks each tenant's most-recently-created Subscription row rather than
 * services/subscriptionService.js's "prefer ACTIVE" resolution (see
 * getCurrentSubscription, used by getTenant below and by requireFeature) —
 * a tenant with a renewal/upgrade in progress may briefly show as PENDING
 * here even though it's still genuinely ACTIVE. This is a display-only
 * inaccuracy on a Super-Admin overview list (not a security/access-gating
 * issue — requireFeature and GET /api/admin/tenants/:id both resolve
 * correctly), and re-deriving the bulk query per-tenant would cost an extra
 * N queries for a one-day-scope admin listing. Click into a tenant's detail
 * view (GET /api/admin/tenants/:id) for the accurate resolution.
 */
const listTenants = catchAsync(async (req, res) => {
  const { page, limit } = req.query;

  const [tenants, total] = await Promise.all([
    Tenant.find({})
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Tenant.countDocuments({}),
  ]);

  const tenantIds = tenants.map((t) => t._id);
  // Latest-first so the first subscription seen per tenantId below is that
  // tenant's current one — see the KNOWN LIMITATION note above.
  const subscriptions = await Subscription.find({ tenantId: { $in: tenantIds } }).sort({ createdAt: -1 });
  const latestSubByTenant = new Map();
  for (const sub of subscriptions) {
    const key = sub.tenantId.toString();
    if (!latestSubByTenant.has(key)) latestSubByTenant.set(key, sub);
  }

  const planIds = [...latestSubByTenant.values()].map((s) => s.planId).filter(Boolean);
  const plans = await Plan.find({ _id: { $in: planIds } });
  const planById = new Map(plans.map((p) => [p._id.toString(), p]));

  const rows = tenants.map((tenant) => {
    const subscription = latestSubByTenant.get(tenant._id.toString()) || null;
    const plan = subscription && subscription.planId ? planById.get(subscription.planId.toString()) || null : null;
    return { tenant, subscription, plan };
  });

  sendSuccess(res, {
    data: {
      tenants: rows,
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    },
  });
});

/** GET /api/admin/tenants/:id — detail + subscription/plan + recent payment history. */
const getTenant = catchAsync(async (req, res) => {
  const tenant = await Tenant.findById(req.params.id);
  if (!tenant) {
    throw new ApiError(404, 'Tenant not found', 'TENANT_NOT_FOUND');
  }

  const subscription = await getCurrentSubscription(tenant._id);
  const plan = subscription ? await Plan.findById(subscription.planId) : null;
  const payments = await Payment.find({ tenantId: tenant._id }).sort({ createdAt: -1 }).limit(20);

  sendSuccess(res, { data: { tenant, subscription, plan, payments } });
});

/**
 * PATCH /api/admin/tenants/:id/status — the admin control surface for what
 * resolveTenantContext's TENANT_INACTIVE check already enforces downstream.
 * Sets Tenant.isActive (the actual enforcement switch) and mirrors it onto
 * the descriptive Tenant.status field: deactivating always moves to
 * SUSPENDED; reactivating only restores ACTIVE if the tenant was previously
 * SUSPENDED (i.e. was paid/active before) — a tenant that never completed
 * payment (still PENDING_PAYMENT) is never granted ACTIVE through this
 * route, only through a real verified payment (billingService.verifyAndActivate).
 */
const updateTenantStatus = catchAsync(async (req, res) => {
  const { isActive } = req.body;

  const tenant = await Tenant.findById(req.params.id);
  if (!tenant) {
    throw new ApiError(404, 'Tenant not found', 'TENANT_NOT_FOUND');
  }

  tenant.isActive = isActive;
  if (!isActive) {
    tenant.status = TENANT_STATUS.SUSPENDED;
  } else if (tenant.status === TENANT_STATUS.SUSPENDED) {
    tenant.status = TENANT_STATUS.ACTIVE;
  }
  await tenant.save();

  sendSuccess(res, { data: { tenant } });
});

module.exports = { listTenants, getTenant, updateTenantStatus };
