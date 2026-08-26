/**
 * GET /api/plans (public, no auth) — active plans only, for the
 * pricing/registration page. Admin Plan CRUD lives in
 * controllers/planAdmin.controller.js under /api/admin/plans.
 */
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const { Plan } = require('../models');

const listPublicPlans = catchAsync(async (req, res) => {
  const plans = await Plan.find({ isActive: true }).sort({ price: 1 });
  sendSuccess(res, { data: { plans } });
});

module.exports = { listPublicPlans };
