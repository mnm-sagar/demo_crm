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
 * Two separate middleware chains (docs/ARCHITECTURE.md §8 Ambiguities
 * Resolved #7, revised — a Tenant Owner has full control of the tenant's
 * leads; a Tenant User only works leads assigned to them by the Owner, and
 * can never create/delete/assign):
 *
 *   leadAccess — list/get/edit/status, BOTH roles:
 *     authenticate + resolveTenantContext
 *     + requireRole(TENANT_OWNER, TENANT_USER)
 *     + requireFeature(LEAD_MANAGEMENT)       (plan-level: does the tenant's
 *                                              subscription include Leads at
 *                                              all?)
 *     + requirePermission(MANAGE_LEADS)       (user-level: within that plan
 *                                              access, is *this* TENANT_USER
 *                                              allowed to use it at all?
 *                                              TENANT_OWNER always passes
 *                                              unconditionally)
 *     Unchanged from before. The controller (leads.controller.js) layers a
 *     further, non-bypassable restriction on top for TENANT_USER: every
 *     query is additionally scoped to `assignedUserId === req.user._id`, so
 *     even a TENANT_USER with MANAGE_LEADS only ever sees/edits their own
 *     assigned leads, never the rest of the tenant's.
 *
 *   ownerOnlyLeadAccess — create/delete/assignment, TENANT_OWNER only:
 *     authenticate + resolveTenantContext
 *     + requireRole(TENANT_OWNER)
 *     + requireFeature(LEAD_MANAGEMENT)
 *     No `requirePermission` step — only the Owner (who always passes it
 *     anyway) can reach these routes at all, so the check would be a no-op.
 *     A TENANT_USER hitting any of these three routes is rejected with
 *     403 FORBIDDEN at `requireRole`, before any permission/feature/
 *     controller logic runs — regardless of their MANAGE_LEADS permission.
 */
const router = express.Router();

const leadAccess = [
  ...authenticate,
  resolveTenantContext,
  requireRole(ROLES.TENANT_OWNER, ROLES.TENANT_USER),
  requireFeature(FEATURES.LEAD_MANAGEMENT),
  requirePermission(PERMISSIONS.MANAGE_LEADS),
];

const ownerOnlyLeadAccess = [
  ...authenticate,
  resolveTenantContext,
  requireRole(ROLES.TENANT_OWNER),
  requireFeature(FEATURES.LEAD_MANAGEMENT),
];

router.get('/', ...leadAccess, validate(listLeadsQuerySchema, 'query'), leadsController.listLeads);
router.post('/', ...ownerOnlyLeadAccess, validate(createLeadSchema), leadsController.createLead);

router.get('/:id', ...leadAccess, validate(idParamSchema, 'params'), leadsController.getLead);
router.patch(
  '/:id',
  ...leadAccess,
  validate(idParamSchema, 'params'),
  validate(updateLeadSchema),
  leadsController.updateLead
);
router.delete('/:id', ...ownerOnlyLeadAccess, validate(idParamSchema, 'params'), leadsController.deleteLead);

router.patch(
  '/:id/assignment',
  ...ownerOnlyLeadAccess,
  validate(idParamSchema, 'params'),
  validate(assignmentSchema),
  leadsController.assignLead
);
router.patch(
  '/:id/status',
  ...leadAccess,
  validate(idParamSchema, 'params'),
  validate(statusSchema),
  leadsController.changeLeadStatus
);

module.exports = router;
