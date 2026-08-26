/**
 * Billing controllers (docs/ARCHITECTURE.md §4/§6). Route/middleware wiring
 * lives in routes/billing.routes.js. All business logic (order creation,
 * signature verification, activation) lives in services/billingService.js
 * — these handlers only translate HTTP <-> service calls, using
 * `req.user.tenantId` as the ONLY source of tenant identity, never
 * anything from req.body/req.query/req.params.
 */
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const billingService = require('../services/billingService');
const { getActiveSubscriptionContext } = require('../services/subscriptionService');
const { Payment } = require('../models');
const { listTenantScoped, countTenantScoped } = require('../utils/tenantScope');

/**
 * POST /api/billing/create-order (auth + resolveTenantContext +
 * requireRole(TENANT_OWNER)). Renewal/upgrade path for an already-
 * registered tenant — calls the exact same billingService.createOrderForPlan
 * register-company uses, so there is one order-creation code path total.
 */
const createOrder = catchAsync(async (req, res) => {
  const { planId } = req.body;
  const tenantId = req.user.tenantId;

  const order = await billingService.createOrderForPlan({ tenantId, planId });
  sendSuccess(res, { statusCode: 201, data: { order } });
});

/**
 * POST /api/billing/verify (auth + resolveTenantContext, rate-limited).
 * tenantId is always req.user.tenantId — the request body only ever
 * carries Razorpay's three opaque identifiers, never a plan/amount/tenant
 * selector.
 */
const verifyPayment = catchAsync(async (req, res) => {
  const {
    razorpay_order_id: razorpayOrderId,
    razorpay_payment_id: razorpayPaymentId,
    razorpay_signature: razorpaySignature,
  } = req.body;
  const tenantId = req.user.tenantId;

  const result = await billingService.verifyAndActivate({
    tenantId,
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
  });

  sendSuccess(res, {
    data: {
      alreadyVerified: result.alreadyVerified,
      payment: result.payment,
      subscription: result.subscription,
      plan: result.plan,
    },
  });
});

/**
 * GET /api/billing/subscription (auth + resolveTenantContext, any tenant
 * role — no requireFeature/requireRole gate, matching docs/ARCHITECTURE.md
 * §6). Reuses the same getActiveSubscriptionContext requireFeature itself
 * uses, so "what counts as active" has exactly one definition.
 */
const getSubscription = catchAsync(async (req, res) => {
  const { subscription, plan, isActive } = await getActiveSubscriptionContext(req.user.tenantId);
  sendSuccess(res, { data: { subscription, plan, isActive } });
});

/**
 * GET /api/billing/payments (auth + resolveTenantContext +
 * requireRole(TENANT_OWNER)). Tenant-scoped payment history via
 * utils/tenantScope.js — never a raw Payment.find({...}).
 */
const listPayments = catchAsync(async (req, res) => {
  const { page, limit } = req.query;
  const tenantId = req.user.tenantId;

  const [payments, total] = await Promise.all([
    listTenantScoped(Payment, tenantId)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    countTenantScoped(Payment, tenantId),
  ]);

  sendSuccess(res, {
    data: {
      payments,
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    },
  });
});

module.exports = { createOrder, verifyPayment, getSubscription, listPayments };
