/**
 * Tenant-scoped lead-management controllers (CLAUDE.md §1 Leads,
 * docs/ARCHITECTURE.md §6/§9). Route/middleware wiring lives in
 * routes/leads.routes.js:
 *   authenticate + resolveTenantContext + requireRole(TENANT_OWNER, TENANT_USER)
 *   + requireFeature(LEAD_MANAGEMENT)
 *
 * Every tenant-owned read/write here goes through utils/tenantScope.js's
 * atomic { _id, tenantId } helpers — never `Lead.findById()` followed by a
 * manual tenant comparison and a separate write (the TOCTOU gap
 * docs/ARCHITECTURE.md §5 rule 3 / CLAUDE.md §4 forbid). `tenantId` is
 * always `req.user.tenantId` (the DB-reloaded, JWT-authenticated user) —
 * never read from req.body/req.query/req.params.
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const { Lead, User } = require('../models');
const {
  listTenantScoped,
  countTenantScoped,
  findByIdTenantScoped,
  updateByIdTenantScoped,
  deleteByIdTenantScoped,
} = require('../utils/tenantScope');

/** Escapes regex metacharacters in user-supplied search text before it's
 * used to build a RegExp — the `search` query param is untrusted input and
 * must never be interpreted as a regex pattern itself. */
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * POST /api/leads
 *
 * tenantId is always req.user.tenantId — the validated request body
 * (validators/lead.validator.js's createLeadSchema) has no tenantId or
 * assignedUserId field at all, so there is nothing to strip/reject, the
 * vector doesn't exist at the schema level.
 */
const createLead = catchAsync(async (req, res) => {
  const tenantId = req.user.tenantId;
  const lead = await Lead.create({ ...req.body, tenantId });
  sendSuccess(res, { statusCode: 201, data: { lead } });
});

/**
 * GET /api/leads — tenant-scoped list with search, filter, and pagination.
 *
 * Query params (all optional, validated by listLeadsQuerySchema):
 *   page            default 1
 *   limit           default 20, max 100
 *   search          case-insensitive substring match against
 *                   name / email / phone / company
 *   status          exact match, one of LEAD_STATUS
 *   source          exact match, case-insensitive
 *   assignedUserId  exact match against Lead.assignedUserId (a Mongo
 *                   ObjectId string) — NOT a tenant selector; the tenant
 *                   filter is always applied separately and first via
 *                   listTenantScoped, so this can never be used to read
 *                   another tenant's leads even if it happened to name a
 *                   real cross-tenant user id.
 *
 * Only these known, explicitly-named params are read from req.query — the
 * raw query object is never spread into the Mongo filter, so a stray
 * req.query.tenantId (or any other unrecognized key) can never reach the
 * database query.
 */
const listLeads = catchAsync(async (req, res) => {
  const tenantId = req.user.tenantId;
  const { page, limit, search, status, source, assignedUserId } = req.query;

  const filter = {};
  if (status) filter.status = status;
  if (source) filter.source = new RegExp(`^${escapeRegex(source)}$`, 'i');
  if (assignedUserId) filter.assignedUserId = assignedUserId;
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: pattern }, { email: pattern }, { phone: pattern }, { company: pattern }];
  }

  const [leads, total] = await Promise.all([
    listTenantScoped(Lead, tenantId, filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    countTenantScoped(Lead, tenantId, filter),
  ]);

  sendSuccess(res, {
    data: {
      leads,
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    },
  });
});

/**
 * GET /api/leads/:id
 *
 * findByIdTenantScoped returns null both when the id doesn't exist at all
 * and when it belongs to another tenant — the two cases are deliberately
 * indistinguishable (a single 404), so a caller can never use this endpoint
 * to fingerprint another tenant's real ids.
 */
const getLead = catchAsync(async (req, res) => {
  const lead = await findByIdTenantScoped(Lead, req.params.id, req.user.tenantId);
  if (!lead) {
    throw new ApiError(404, 'Lead not found', 'LEAD_NOT_FOUND');
  }
  sendSuccess(res, { data: { lead } });
});

/**
 * PATCH /api/leads/:id — general edit (name/email/phone/company/source/notes
 * only; see updateLeadSchema for why status/assignedUserId are excluded).
 * Atomic tenant-scoped update — the tenant constraint is part of the same
 * Mongo operation as the write, not a separate check.
 */
const updateLead = catchAsync(async (req, res) => {
  const lead = await updateByIdTenantScoped(Lead, req.params.id, req.user.tenantId, req.body);
  if (!lead) {
    throw new ApiError(404, 'Lead not found', 'LEAD_NOT_FOUND');
  }
  sendSuccess(res, { data: { lead } });
});

/**
 * DELETE /api/leads/:id — atomic tenant-scoped delete.
 */
const deleteLead = catchAsync(async (req, res) => {
  const lead = await deleteByIdTenantScoped(Lead, req.params.id, req.user.tenantId);
  if (!lead) {
    throw new ApiError(404, 'Lead not found', 'LEAD_NOT_FOUND');
  }
  sendSuccess(res, { data: { lead } });
});

/**
 * PATCH /api/leads/:id/assignment
 *
 * The single highest-risk handler in this module: `assignedUserId` names
 * another document (a User) that must independently be proven to belong to
 * the same tenant — a valid ObjectId shape alone (already checked by
 * assignmentSchema) proves nothing about ownership. This re-verifies via
 * findByIdTenantScoped(User, ..., tenantId) at write time, every time —
 * never trusting that the client only ever sends same-tenant ids.
 * `assignedUserId: null` unassigns the lead and skips the user lookup.
 */
const assignLead = catchAsync(async (req, res) => {
  const tenantId = req.user.tenantId;
  const { assignedUserId } = req.body;

  if (assignedUserId !== null) {
    const targetUser = await findByIdTenantScoped(User, assignedUserId, tenantId);
    if (!targetUser) {
      // Deliberately the same message/shape whether the id doesn't exist at
      // all or belongs to another tenant — no cross-tenant existence signal.
      throw new ApiError(400, 'assignedUserId must belong to a user in your tenant', 'INVALID_ASSIGNEE');
    }
    if (!targetUser.isActive) {
      throw new ApiError(400, 'Cannot assign a lead to a deactivated user', 'INVALID_ASSIGNEE');
    }
  }

  // The Lead write itself is also an atomic tenant-scoped update, so a
  // Tenant-B lead id can't be reassigned by a Tenant-A caller either.
  const lead = await updateByIdTenantScoped(Lead, req.params.id, tenantId, { assignedUserId });
  if (!lead) {
    throw new ApiError(404, 'Lead not found', 'LEAD_NOT_FOUND');
  }
  sendSuccess(res, { data: { lead } });
});

/**
 * PATCH /api/leads/:id/status — atomic tenant-scoped update. `status` is
 * already restricted to LEAD_STATUS's values by statusSchema before this
 * handler runs.
 */
const changeLeadStatus = catchAsync(async (req, res) => {
  const lead = await updateByIdTenantScoped(Lead, req.params.id, req.user.tenantId, { status: req.body.status });
  if (!lead) {
    throw new ApiError(404, 'Lead not found', 'LEAD_NOT_FOUND');
  }
  sendSuccess(res, { data: { lead } });
});

module.exports = {
  createLead,
  listLeads,
  getLead,
  updateLead,
  deleteLead,
  assignLead,
  changeLeadStatus,
};
