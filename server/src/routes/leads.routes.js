const express = require('express');

const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const resolveTenantContext = require('../middleware/tenantContext');
const requireRole = require('../middleware/requireRole');
const requireFeature = require('../middleware/requireFeature');
const requirePermission = require('../middleware/requirePermission');
const { ROLES, FEATURES, PERMISSIONS } = require('../utils/constants');
const {
  createLeadSchema,
  updateLeadSchema,
  assignmentSchema,
  statusSchema,
  idParamSchema,
  listLeadsQuerySchema,
} = require('../validators/lead.validator');
const leadsController = require('../controllers/leads.controller');

/**
 * Owned by the leads agent (docs/ARCHITECTURE.md §6/§9): tenant-scoped lead
 * CRUD/search/filter/pagination/assignment/status.
 *
 * ONE shared base chain, then ONE per-route `requirePermission` step
 * (docs/ARCHITECTURE.md §8 Ambiguities Resolved #5, revised — module-wise
 * CRUD permission matrix). The previous `leadAccess` / `ownerOnlyLeadAccess`
 * split is gone: create/delete/assignment are no longer hard-coded to
 * `requireRole(TENANT_OWNER)`, because a Tenant Owner must be able to GRANT
 * those individual operations to a TENANT_USER. They are permission-gated
 * instead, which is strictly at least as strict — an ungranted TENANT_USER
 * is still rejected before any controller logic runs, just with
 * 403 PERMISSION_DENIED rather than 403 FORBIDDEN.
 *
 *   leadAccess (base, every route):
 *     authenticate + resolveTenantContext
 *     + requireRole(TENANT_OWNER, TENANT_USER)  (SUPER_ADMIN has no tenant
 *                                                context and is rejected
 *                                                earlier, by
 *                                                resolveTenantContext)
 *     + requireFeature(LEAD_MANAGEMENT)         (plan-level: does the
 *                                                tenant's subscription
 *                                                include Leads at all?)
 *
 *   per route, LAST:
 *     + requirePermission(LEADS_<ACTION>)       (user-level, within that
 *                                                already-granted plan
 *                                                access. TENANT_OWNER
 *                                                always passes,
 *                                                unconditionally)
 *
 * Route -> permission map:
 *   GET    /                 LEADS_READ
 *   POST   /                 LEADS_CREATE
 *   GET    /:id              LEADS_READ
 *   PATCH  /:id              LEADS_UPDATE
 *   DELETE /:id              LEADS_DELETE
 *   PATCH  /:id/assignment   LEADS_ASSIGN
 *   PATCH  /:id/status       LEADS_UPDATE   (a status change IS an edit —
 *                                            deliberately not a separate
 *                                            permission)
 *
 * On top of ALL of the above, the controller (leads.controller.js) layers a
 * further, non-bypassable row-level restriction for a TENANT_USER: every
 * query is additionally scoped to `assignedUserId === req.user._id` unless
 * they hold LEADS_READ_ALL. That scope filter applies to writes too, so e.g.
 * LEADS_DELETE without LEADS_READ_ALL means "may delete leads assigned to
 * me", not "may delete any lead in the tenant".
 */
const router = express.Router();

const leadAccess = [
  ...authenticate,
  resolveTenantContext,
  requireRole(ROLES.TENANT_OWNER, ROLES.TENANT_USER),
  requireFeature(FEATURES.LEAD_MANAGEMENT),
];

router.get(
  '/',
  ...leadAccess,
  requirePermission(PERMISSIONS.LEADS_READ),
  validate(listLeadsQuerySchema, 'query'),
  leadsController.listLeads
);
router.post(
  '/',
  ...leadAccess,
  requirePermission(PERMISSIONS.LEADS_CREATE),
  validate(createLeadSchema),
  leadsController.createLead
);

router.get(
  '/:id',
  ...leadAccess,
  requirePermission(PERMISSIONS.LEADS_READ),
  validate(idParamSchema, 'params'),
  leadsController.getLead
);
router.patch(
  '/:id',
  ...leadAccess,
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  validate(idParamSchema, 'params'),
  validate(updateLeadSchema),
  leadsController.updateLead
);
router.delete(
  '/:id',
  ...leadAccess,
  requirePermission(PERMISSIONS.LEADS_DELETE),
  validate(idParamSchema, 'params'),
  leadsController.deleteLead
);

router.patch(
  '/:id/assignment',
  ...leadAccess,
  requirePermission(PERMISSIONS.LEADS_ASSIGN),
  validate(idParamSchema, 'params'),
  validate(assignmentSchema),
  leadsController.assignLead
);
router.patch(
  '/:id/status',
  ...leadAccess,
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  validate(idParamSchema, 'params'),
  validate(statusSchema),
  leadsController.changeLeadStatus
);

module.exports = router;
