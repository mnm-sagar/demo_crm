const express = require('express');

const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const resolveTenantContext = require('../middleware/tenantContext');
const requireRole = require('../middleware/requireRole');
const requireFeature = require('../middleware/requireFeature');
const { ROLES, FEATURES } = require('../utils/constants');
const {
  createUserSchema,
  listUsersQuerySchema,
  idParamSchema,
  updateUserSchema,
  statusSchema,
} = require('../validators/user.validator');
const usersController = require('../controllers/users.controller');

/**
 * Tenant-scoped user management (docs/ARCHITECTURE.md §6/§9). Middleware
 * chain matches the API map exactly:
 *   authenticate + resolveTenantContext + requireRole(TENANT_OWNER)
 *   + requireFeature(USER_MANAGEMENT) + validate + controller
 *
 * PATCH/status/DELETE reuse utils/tenantScope.js's atomic
 * { _id, tenantId } helpers exclusively — never find-by-id-then-compare.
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

router.get('/:id', ...tenantOwnerUserManagement, validate(idParamSchema, 'params'), usersController.getUser);
router.patch(
  '/:id',
  ...tenantOwnerUserManagement,
  validate(idParamSchema, 'params'),
  validate(updateUserSchema),
  usersController.updateUser
);
router.patch(
  '/:id/status',
  ...tenantOwnerUserManagement,
  validate(idParamSchema, 'params'),
  validate(statusSchema),
  usersController.updateUserStatus
);
router.delete('/:id', ...tenantOwnerUserManagement, validate(idParamSchema, 'params'), usersController.deleteUser);

module.exports = router;
