const express = require('express');

const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const resolveTenantContext = require('../middleware/tenantContext');
const requireRole = require('../middleware/requireRole');
const requireFeature = require('../middleware/requireFeature');
const requirePermission = require('../middleware/requirePermission');
const { ROLES, FEATURES, PERMISSIONS } = require('../utils/constants');
const {
  createUserSchema,
  listUsersQuerySchema,
  idParamSchema,
  updateUserSchema,
  statusSchema,
} = require('../validators/user.validator');
const usersController = require('../controllers/users.controller');

/**
 * Tenant-scoped user management (docs/ARCHITECTURE.md §6/§9).
 *
 * REVISED (module-wise CRUD permission matrix, §8 Ambiguities Resolved #5):
 * this module was previously `requireRole(TENANT_OWNER)`-only. A Tenant
 * Owner must now be able to DELEGATE individual user-management operations
 * to a TENANT_USER (e.g. a team lead who may list and edit teammates but
 * never create or delete them), so the role gate widens to both tenant
 * roles and each route carries its own `requirePermission` step:
 *
 *   userManagementAccess (base, every route):
 *     authenticate + resolveTenantContext
 *     + requireRole(TENANT_OWNER, TENANT_USER)
 *     + requireFeature(USER_MANAGEMENT)   (plan-level — a Lead-Management-only
 *                                          tenant still gets 403
 *                                          FEATURE_NOT_AVAILABLE here, before
 *                                          any permission is consulted; a
 *                                          granted permission can NEVER buy
 *                                          access to a module the plan
 *                                          doesn't include)
 *   per route, LAST:
 *     + requirePermission(USERS_<ACTION>) (TENANT_OWNER always passes)
 *
 * Route -> permission map:
 *   GET    /              USERS_READ
 *   POST   /              USERS_CREATE
 *   GET    /:id           USERS_READ
 *   PATCH  /:id           USERS_UPDATE
 *   PATCH  /:id/status    USERS_UPDATE   (activate/deactivate IS an edit)
 *   DELETE /:id           USERS_DELETE
 *
 * Widening the role gate makes two controller-level guards load-bearing
 * rather than merely defensive — see users.controller.js:
 *   1. assertPermissionsGrantAllowed — only a TENANT_OWNER may set/modify
 *      the `permissions` field. A TENANT_USER with USERS_UPDATE can now
 *      reach PATCH /:id including their OWN id, so without this they could
 *      grant themselves every permission in the matrix. 403 PERMISSION_DENIED.
 *   2. createUser hardcodes role: TENANT_USER (the validator has no `role`
 *      field at all), so a granted TENANT_USER can never mint an owner or
 *      a Super Admin.
 * The pre-existing `assertNotOwner` guard on PATCH/status/DELETE is
 * unchanged and still blocks anyone — owner included — from editing,
 * deactivating, or deleting the tenant owner account.
 *
 * PATCH/status/DELETE reuse utils/tenantScope.js's atomic
 * { _id, tenantId } helpers exclusively — never find-by-id-then-compare.
 */
const router = express.Router();

const userManagementAccess = [
  ...authenticate,
  resolveTenantContext,
  requireRole(ROLES.TENANT_OWNER, ROLES.TENANT_USER),
  requireFeature(FEATURES.USER_MANAGEMENT),
];

router.get(
  '/',
  ...userManagementAccess,
  requirePermission(PERMISSIONS.USERS_READ),
  validate(listUsersQuerySchema, 'query'),
  usersController.listUsers
);
router.post(
  '/',
  ...userManagementAccess,
  requirePermission(PERMISSIONS.USERS_CREATE),
  validate(createUserSchema),
  usersController.createUser
);

router.get(
  '/:id',
  ...userManagementAccess,
  requirePermission(PERMISSIONS.USERS_READ),
  validate(idParamSchema, 'params'),
  usersController.getUser
);
router.patch(
  '/:id',
  ...userManagementAccess,
  requirePermission(PERMISSIONS.USERS_UPDATE),
  validate(idParamSchema, 'params'),
  validate(updateUserSchema),
  usersController.updateUser
);
router.patch(
  '/:id/status',
  ...userManagementAccess,
  requirePermission(PERMISSIONS.USERS_UPDATE),
  validate(idParamSchema, 'params'),
  validate(statusSchema),
  usersController.updateUserStatus
);
router.delete(
  '/:id',
  ...userManagementAccess,
  requirePermission(PERMISSIONS.USERS_DELETE),
  validate(idParamSchema, 'params'),
  usersController.deleteUser
);

module.exports = router;
