const express = require('express');

const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const { ROLES } = require('../utils/constants');
const { createPlanSchema, updatePlanSchema, planStatusSchema } = require('../validators/plan.validator');
const { listTenantsQuerySchema, tenantStatusSchema } = require('../validators/tenant.validator');
const { adminListPaymentsQuerySchema } = require('../validators/billing.validator');
const planAdminController = require('../controllers/planAdmin.controller');
const tenantAdminController = require('../controllers/tenantAdmin.controller');
const adminStatsController = require('../controllers/adminStats.controller');

/**
 * Owned by billing-razorpay (plan CRUD, and tenant management picked up
 * from multitenancy-security — see controllers/tenantAdmin.controller.js),
 * plus the platform overview stats endpoint (also multitenancy-security —
 * see controllers/adminStats.controller.js). requireRole('SUPER_ADMIN') on
 * every handler here, deliberately WITHOUT resolveTenantContext or
 * requireFeature (docs/ARCHITECTURE.md §5 rule 6) — this router must never
 * accidentally inherit a tenant filter, and no tenant role can ever reach
 * it (requireRole rejects before any handler code runs).
 */
const router = express.Router();

const superAdminOnly = [...authenticate, requireRole(ROLES.SUPER_ADMIN)];

router.get('/stats', ...superAdminOnly, adminStatsController.getStats);

router.get('/plans', ...superAdminOnly, planAdminController.listAllPlans);
router.post('/plans', ...superAdminOnly, validate(createPlanSchema), planAdminController.createPlan);
router.patch('/plans/:id', ...superAdminOnly, validate(updatePlanSchema), planAdminController.updatePlan);
router.patch('/plans/:id/status', ...superAdminOnly, validate(planStatusSchema), planAdminController.updatePlanStatus);

router.get('/tenants', ...superAdminOnly, validate(listTenantsQuerySchema, 'query'), tenantAdminController.listTenants);
router.get('/tenants/:id', ...superAdminOnly, tenantAdminController.getTenant);
router.patch(
  '/tenants/:id/status',
  ...superAdminOnly,
  validate(tenantStatusSchema),
  tenantAdminController.updateTenantStatus
);

// Platform-wide payment history (all tenants by default, ?tenantId= to
// filter). Lives beside the tenant routes because it reads the same
// cross-tenant Payment data — see the controller for why the query-string
// tenantId is safe on a SUPER_ADMIN-only route.
router.get(
  '/payments',
  ...superAdminOnly,
  validate(adminListPaymentsQuerySchema, 'query'),
  tenantAdminController.listPayments
);

module.exports = router;
