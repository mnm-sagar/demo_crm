const express = require('express');

const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const resolveTenantContext = require('../middleware/tenantContext');
const requireRole = require('../middleware/requireRole');
const { createRateLimiter } = require('../middleware/rateLimiter');
const { ROLES } = require('../utils/constants');
const { createOrderSchema, verifyPaymentSchema, listPaymentsQuerySchema } = require('../validators/billing.validator');
const billingController = require('../controllers/billing.controller');

/**
 * Owned by billing-razorpay (docs/ARCHITECTURE.md §6):
 *   POST /create-order    auth + resolveTenantContext + requireRole(TENANT_OWNER)
 *   POST /verify           auth + resolveTenantContext, rate-limited (payment-abuse vector)
 *   GET  /subscription      auth + resolveTenantContext (any tenant role)
 *   GET  /payments          auth + resolveTenantContext + requireRole(TENANT_OWNER)
 *
 * No requireFeature anywhere here — billing itself is what grants features,
 * gating it behind a feature would be circular.
 */
const router = express.Router();

// Reuses the shared createRateLimiter factory (middleware/rateLimiter.js)
// instead of a second express-rate-limit setup — payment-abuse vector per
// docs/ARCHITECTURE.md §8 Ambiguities Resolved #11.
const verifyRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many payment verification attempts, please try again later.',
});

router.post(
  '/create-order',
  ...authenticate,
  resolveTenantContext,
  requireRole(ROLES.TENANT_OWNER),
  validate(createOrderSchema),
  billingController.createOrder
);

router.post(
  '/verify',
  ...authenticate,
  resolveTenantContext,
  verifyRateLimiter,
  validate(verifyPaymentSchema),
  billingController.verifyPayment
);

router.get('/subscription', ...authenticate, resolveTenantContext, billingController.getSubscription);

router.get(
  '/payments',
  ...authenticate,
  resolveTenantContext,
  requireRole(ROLES.TENANT_OWNER),
  validate(listPaymentsQuerySchema, 'query'),
  billingController.listPayments
);

module.exports = router;
