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
 * CRUD/search/filter/pagination/assignment/status. Middleware chain matches
 * the API map, extended by multitenancy-security with the per-user
 * permission layer:
 *   authenticate + resolveTenantContext
 *   + requireRole(TENANT_OWNER, TENANT_USER)
 *   + requireFeature(LEAD_MANAGEMENT)       (plan-level: does the tenant's
 *                                            subscription include Leads at
 *                                            all?)
 *   + requirePermission(MANAGE_LEADS)       (user-level: within that plan
 *                                            access, is *this* TENANT_USER
 *                                            allowed to use it? TENANT_OWNER
 *                                            always passes unconditionally)
 *   + validate + controller
 *
 * Both tenant roles are still eligible for Leads at the role/feature layer
 * (docs/ARCHITECTURE.md §8 Ambiguities Resolved #7: no "assigned-to-me only"
 * restriction — that would be inventing a requirement not in CLAUDE.md §1);
 * `requirePermission` only adds an optional, owner-controlled per-TENANT_USER
 * restriction on top, it does not change which roles are eligible.
 */
const router = express.Router();

const leadAccess = [
  ...authenticate,
  resolveTenantContext,
  requireRole(ROLES.TENANT_OWNER, ROLES.TENANT_USER),
  requireFeature(FEATURES.LEAD_MANAGEMENT),
  requirePermission(PERMISSIONS.MANAGE_LEADS),
];

router.get('/', ...leadAccess, validate(listLeadsQuerySchema, 'query'), leadsController.listLeads);
router.post('/', ...leadAccess, validate(createLeadSchema), leadsController.createLead);

router.get('/:id', ...leadAccess, validate(idParamSchema, 'params'), leadsController.getLead);
router.patch(
  '/:id',
  ...leadAccess,
  validate(idParamSchema, 'params'),
  validate(updateLeadSchema),
  leadsController.updateLead
);
router.delete('/:id', ...leadAccess, validate(idParamSchema, 'params'), leadsController.deleteLead);

router.patch(
  '/:id/assignment',
  ...leadAccess,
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
