/**
 * Auth controllers (docs/ARCHITECTURE.md §3): register-company, login,
 * logout, me. Routes/middleware wiring lives in routes/auth.routes.js.
 */
const mongoose = require('mongoose');

const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const sanitizeUser = require('../utils/sanitizeUser');
const { signAccessToken } = require('../utils/jwt');
const billingService = require('../services/billingService');
const { getCurrentSubscription } = require('../services/subscriptionService');
const { User, Tenant, Plan, Subscription } = require('../models');
const { ROLES, TENANT_STATUS, SUBSCRIPTION_STATUS } = require('../utils/constants');

/**
 * POST /api/auth/register-company
 *
 * Creates Tenant{PENDING_PAYMENT} + User{TENANT_OWNER} + Subscription{PENDING}
 * inside one Mongo transaction (requires MONGO_URI to point at a replica
 * set — see docs/ARCHITECTURE.md §10 risk #1). Does NOT create a Razorpay
 * order itself; it calls billingService.createOrderForPlan as the
 * integration point for billing-razorpay (see services/billingService.js).
 */
const registerCompany = catchAsync(async (req, res) => {
  const { companyName, ownerName, ownerEmail, password, planId } = req.body;

  const plan = await Plan.findById(planId);
  if (!plan || !plan.isActive) {
    throw new ApiError(400, 'Selected plan is not available', 'INVALID_PLAN');
  }

  // Friendlier pre-check than letting the transaction abort on the unique
  // index — the unique index on User.email remains the actual source of
  // truth under a race (handled via the E11000 catch below).
  const existingUser = await User.findOne({ email: ownerEmail }).select('_id');
  if (existingUser) {
    throw new ApiError(409, 'An account with this email already exists', 'EMAIL_TAKEN');
  }

  const passwordHash = await User.hashPassword(password);

  const session = await mongoose.startSession();
  let tenant;
  let owner;
  let subscription;
  try {
    await session.withTransaction(async () => {
      const [tenantDoc] = await Tenant.create(
        [{ name: companyName, status: TENANT_STATUS.PENDING_PAYMENT }],
        { session }
      );
      tenant = tenantDoc;

      const [ownerDoc] = await User.create(
        [
          {
            name: ownerName,
            email: ownerEmail,
            passwordHash,
            role: ROLES.TENANT_OWNER,
            tenantId: tenant._id,
            isActive: true,
          },
        ],
        { session }
      );
      owner = ownerDoc;

      tenant.ownerId = owner._id;
      await tenant.save({ session });

      const [subscriptionDoc] = await Subscription.create(
        [
          {
            tenantId: tenant._id,
            planId: plan._id,
            status: SUBSCRIPTION_STATUS.PENDING,
            startDate: null,
            endDate: null,
          },
        ],
        { session }
      );
      subscription = subscriptionDoc;
    });
  } catch (err) {
    if (err && err.code === 11000) {
      throw new ApiError(409, 'An account with this email already exists', 'EMAIL_TAKEN');
    }
    throw err;
  } finally {
    await session.endSession();
  }

  const token = signAccessToken(owner);

  // TODO(billing-razorpay): this is the integration point — createOrderForPlan
  // is currently a stub that always resolves null. Once billing-razorpay
  // implements it (Razorpay order + Payment{CREATED} + Subscription.razorpayOrderId),
  // `order` below starts carrying real { orderId, amount, currency, keyId }
  // with no change needed in this controller.
  let order = null;
  try {
    order = await billingService.createOrderForPlan({ tenantId: tenant._id, planId: plan._id });
  } catch (err) {
    // Registration itself already committed (Tenant/User/Subscription
    // exist) — a billing-side failure must not fail the whole request.
    // billing-razorpay should also expose POST /api/billing/create-order
    // as a retry path for exactly this case.
    order = null;
  }

  sendSuccess(res, {
    statusCode: 201,
    data: {
      token,
      user: sanitizeUser(owner),
      tenant,
      subscription,
      plan,
      order,
    },
  });
});

/**
 * POST /api/auth/login
 *
 * Order matches docs/ARCHITECTURE.md §3 exactly: find by email (any role,
 * global uniqueness) -> reject !isActive -> compare password -> issue JWT.
 */
const login = catchAsync(async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }
  if (!user.isActive) {
    throw new ApiError(403, 'This account has been deactivated', 'INACTIVE_USER');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const token = signAccessToken(user);
  sendSuccess(res, { data: { token, user: sanitizeUser(user) } });
});

/**
 * POST /api/auth/logout (authenticated)
 *
 * Atomically bumps tokenVersion so every previously issued access token for
 * this user fails ensureActiveUser's tokenVersion check on its very next
 * use — see docs/ARCHITECTURE.md §3/§8 Ambiguities Resolved #1 for the
 * documented tradeoff (this invalidates all sessions, not just one device).
 */
const logout = catchAsync(async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  sendSuccess(res, { data: { message: 'Logged out successfully' } });
});

/**
 * GET /api/auth/me (authenticated)
 *
 * Subscription/plan lookup here is display-only (this endpoint doesn't gate
 * anything — full ACTIVE/expiry enforcement is multitenancy-security's
 * requireFeature), but it must still resolve "the tenant's current
 * subscription" the same way requireFeature does — see
 * services/subscriptionService.js's getCurrentSubscription for why a naive
 * "most recently created row" pick is wrong (a renewal/upgrade in progress
 * would otherwise show as if the tenant's paid plan disappeared). The plan
 * is still fetched even when the resolved subscription isn't ACTIVE (e.g.
 * PENDING right after registration), so the dashboard can say "you selected
 * Full CRM, payment pending" rather than showing nothing.
 */
const me = catchAsync(async (req, res) => {
  const { user } = req;
  let tenant = null;
  let subscription = null;
  let plan = null;

  if (user.tenantId) {
    tenant = await Tenant.findById(user.tenantId);
    subscription = await getCurrentSubscription(user.tenantId);
    if (subscription) {
      plan = await Plan.findById(subscription.planId);
    }
  }

  sendSuccess(res, { data: { user: sanitizeUser(user), tenant, subscription, plan } });
});

module.exports = { registerCompany, login, logout, me };
