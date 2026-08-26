const express = require('express');

const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const resolveTenantContext = require('../middleware/tenantContext');
const requireRole = require('../middleware/requireRole');
const requireFeature = require('../middleware/requireFeature');
const { ROLES, FEATURES } = require('../utils/constants');
const { createUserSchema, listUsersQuerySchema } = require('../validators/user.validator');
const usersController = require('../controllers/users.controller');

/**
 * Owned by multitenancy-security (docs/ARCHITECTURE.md §6/§9): tenant-scoped
 * user management. Middleware chain matches the API map exactly:
 *   authenticate + resolveTenantContext + requireRole(TENANT_OWNER)
 *   + requireFeature(USER_MANAGEMENT) + validate + controller
 *
 * Implemented here: GET / (list, tenant-scoped) and POST / (create
 * TENANT_USER only). NOT implemented (left for a later step — see this
 * agent's final report): GET /:id, PATCH /:id, PATCH /:id/status,
 * DELETE /:id. When those land they MUST reuse utils/tenantScope.js's
 * `findByIdTenantScoped` / `updateByIdTenantScoped` / `deleteByIdTenantScoped`
 * (atomic { _id, tenantId } filters) — never find-by-id-then-compare.
 */
const router = express.Router();

const tenantOwnerUserManagement = [
  ...authenticate,
  resolveTenantContext,
  requireRole(ROLES.TENANT_OWNER),
  requireFeature(FEATURES.USER_MANAGEMENT),
];

router.get('/', ...tenantOwnerUserManagement, validate(listUsersQuerySchema, 'query'), usersController.listUsers);
router.post('/', ...tenantOwnerUserManagement, validate(createUserSchema), usersController.createUser);

module.exports = router;
