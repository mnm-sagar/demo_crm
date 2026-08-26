/**
 * Super Admin Plan CRUD/activate-deactivate (docs/ARCHITECTURE.md §6/§9,
 * §5 rule 6). Route/middleware wiring lives in routes/admin.routes.js:
 *   authenticate + requireRole(SUPER_ADMIN) — deliberately no
 *   resolveTenantContext/requireFeature (Plan is a platform-level
 *   resource, not tenant-owned).
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const { Plan } = require('../models');

/**
 * GET /api/admin/plans — ALL plans, active and inactive, sorted newest
 * first. Distinct from the public GET /api/plans (active-only, for the
 * registration/pricing page): a Super Admin who deactivates a plan must
 * still be able to see and reactivate it, which the public endpoint can't
 * support since it filters inactive plans out entirely.
 */
const listAllPlans = catchAsync(async (req, res) => {
  const plans = await Plan.find({}).sort({ createdAt: -1 });
  sendSuccess(res, { data: { plans } });
});

/** POST /api/admin/plans */
const createPlan = catchAsync(async (req, res) => {
  const plan = await Plan.create(req.body);
  sendSuccess(res, { statusCode: 201, data: { plan } });
});

/** PATCH /api/admin/plans/:id — partial update (name/price/currency/validityDays/features/isActive). */
const updatePlan = catchAsync(async (req, res) => {
  const plan = await Plan.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!plan) {
    throw new ApiError(404, 'Plan not found', 'PLAN_NOT_FOUND');
  }
  sendSuccess(res, { data: { plan } });
});

/** PATCH /api/admin/plans/:id/status — activate/deactivate. */
const updatePlanStatus = catchAsync(async (req, res) => {
  const { isActive } = req.body;
  const plan = await Plan.findByIdAndUpdate(req.params.id, { isActive }, { new: true });
  if (!plan) {
    throw new ApiError(404, 'Plan not found', 'PLAN_NOT_FOUND');
  }
  sendSuccess(res, { data: { plan } });
});

module.exports = { listAllPlans, createPlan, updatePlan, updatePlanStatus };
