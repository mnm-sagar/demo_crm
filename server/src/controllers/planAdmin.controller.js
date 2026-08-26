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

module.exports = { createPlan, updatePlan, updatePlanStatus };
