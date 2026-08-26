const express = require('express');

const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const resolveTenantContext = require('../middleware/tenantContext');
const requireRole = require('../middleware/requireRole');
const requireFeature = require('../middleware/requireFeature');
const { ROLES, FEATURES } = require('../utils/constants');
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
 * the API map exactly:
 *   authenticate + resolveTenantContext
 *   + requireRole(TENANT_OWNER, TENANT_USER) + requireFeature(LEAD_MANAGEMENT)
 *   + validate + controller
 *
 * Both tenant roles share identical access here (docs/ARCHITECTURE.md §8
 * Ambiguities Resolved #7: no "assigned-to-me only" restriction — that
 * would be inventing a requirement not in CLAUDE.md §1).
 */
const router = express.Router();

const leadAccess = [
  ...authenticate,
  resolveTenantContext,
  requireRole(ROLES.TENANT_OWNER, ROLES.TENANT_USER),
  requireFeature(FEATURES.LEAD_MANAGEMENT),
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
