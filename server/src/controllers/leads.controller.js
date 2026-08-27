/**
 * Tenant-scoped lead-management controllers (CLAUDE.md §1 Leads,
 * docs/ARCHITECTURE.md §6/§9, Ambiguities Resolved #7 revised). Route/
 * middleware wiring lives in routes/leads.routes.js, split into two chains:
 *   leadAccess (list/get/edit/status, both roles):
 *     authenticate + resolveTenantContext
 *     + requireRole(TENANT_OWNER, TENANT_USER) + requireFeature(LEAD_MANAGEMENT)
 *     + requirePermission(MANAGE_LEADS)
 *   ownerOnlyLeadAccess (create/delete/assignment, TENANT_OWNER only):
 *     authenticate + resolveTenantContext
 *     + requireRole(TENANT_OWNER) + requireFeature(LEAD_MANAGEMENT)
 *
 * TENANT_OWNER retains full control of every lead in the tenant. TENANT_USER
 * (reachable only on the leadAccess chain) is additionally restricted, in
 * every handler below, to leads where `assignedUserId === req.user._id` —
 * computed as `scopeFilter` and threaded into the tenantScope helper call so
 * the restriction is part of the same atomic query as the tenant check, not
 * a separate read-then-reject.
 *
 * Every tenant-owned read/write here goes through utils/tenantScope.js's
 * atomic { _id, tenantId, ...scopeFilter } helpers — never `Lead.findById()`
 * followed by a manual tenant/assignee comparison and a separate write (the
 * TOCTOU gap docs/ARCHITECTURE.md §5 rule 3 / CLAUDE.md §4 forbid).
 * `tenantId` and the TENANT_USER's own id are always read from `req.user`
 * (the DB-reloaded, JWT-authenticated user) — never from
 * req.body/req.query/req.params.
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const { Lead, User } = require('../models');
const { ROLES } = require('../utils/constants');
const {
  listTenantScoped,
  countTenantScoped,
  findByIdTenantScoped,
  updateByIdTenantScoped,
  deleteByIdTenantScoped,
} = require('../utils/tenantScope');

/**
 * A TENANT_USER only ever sees/touches leads assigned to themselves; a
 * TENANT_OWNER has no such restriction. Always derived from `req.user`
 * (DB-reloaded, JWT-authenticated) — never from client input.
 */
function assignedToSelfFilter(req) {
  return req.user.role === ROLES.TENANT_USER ? { assignedUserId: req.user._id } : {};
}

/** Escapes regex metacharacters in user-supplied search text before it's
 * used to build a RegExp — the `search` query param is untrusted input and
 * must never be interpreted as a regex pattern itself. */
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * POST /api/leads — TENANT_OWNER only (ownerOnlyLeadAccess; a TENANT_USER
 * cannot reach this route at all, regardless of MANAGE_LEADS — see module
 * header). No role branching needed here as a result.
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
 *                   real cross-tenant user id. For a TENANT_USER, this
 *                   client-supplied value is overwritten below by their own
 *                   id — they can never widen their own list by naming
 *                   someone else's id here.
 *
 * Only these known, explicitly-named params are read from req.query — the
 * raw query object is never spread into the Mongo filter, so a stray
 * req.query.tenantId (or any other unrecognized key) can never reach the
 * database query.
 *
 * TENANT_OWNER sees every tenant lead. TENANT_USER sees only leads with
 * `assignedUserId === req.user._id` — applied LAST (after any client
 * `assignedUserId` query param) so the server-trusted restriction always
 * wins and can only narrow, never be widened by client input.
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
  Object.assign(filter, assignedToSelfFilter(req));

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
 * findByIdTenantScoped returns null both when the id doesn't exist at all,
 * when it belongs to another tenant, AND (for a TENANT_USER) when it exists
 * in-tenant but isn't assigned to them — all three cases are deliberately
 * indistinguishable (a single 404), so a caller can never use this endpoint
 * to fingerprint another tenant's real ids or another teammate's leads.
 */
const getLead = catchAsync(async (req, res) => {
  const lead = await findByIdTenantScoped(Lead, req.params.id, req.user.tenantId, assignedToSelfFilter(req));
  if (!lead) {
    throw new ApiError(404, 'Lead not found', 'LEAD_NOT_FOUND');
  }
  sendSuccess(res, { data: { lead } });
});

/**
 * PATCH /api/leads/:id — general edit (name/email/phone/company/source/notes
 * only; see updateLeadSchema for why status/assignedUserId are excluded).
 * Atomic tenant-scoped update — the tenant constraint (and, for a
 * TENANT_USER, the assigned-to-self constraint) is part of the same Mongo
 * operation as the write, not a separate check: a TENANT_USER's PATCH on a
 * lead not assigned to them fails this single query exactly like a
 * cross-tenant id does, never a read-then-reject.
 */
const updateLead = catchAsync(async (req, res) => {
  const lead = await updateByIdTenantScoped(
    Lead,
    req.params.id,
    req.user.tenantId,
    req.body,
    {},
    assignedToSelfFilter(req)
  );
  if (!lead) {
    throw new ApiError(404, 'Lead not found', 'LEAD_NOT_FOUND');
  }
  sendSuccess(res, { data: { lead } });
});

/**
 * DELETE /api/leads/:id — TENANT_OWNER only (ownerOnlyLeadAccess; see
 * module header). Atomic tenant-scoped delete.
 */
const deleteLead = catchAsync(async (req, res) => {
  const lead = await deleteByIdTenantScoped(Lead, req.params.id, req.user.tenantId);
  if (!lead) {
    throw new ApiError(404, 'Lead not found', 'LEAD_NOT_FOUND');
  }
  sendSuccess(res, { data: { lead } });
});

/**
 * PATCH /api/leads/:id/assignment — TENANT_OWNER only (ownerOnlyLeadAccess;
 * see module header) — a TENANT_USER can never assign/reassign leads,
 * including their own.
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
 * PATCH /api/leads/:id/status — atomic tenant-scoped update (and, for a
 * TENANT_USER, assigned-to-self scoped — see updateLead's doc for the same
 * atomic-single-query rationale). `status` is already restricted to
 * LEAD_STATUS's values by statusSchema before this handler runs.
 */
const changeLeadStatus = catchAsync(async (req, res) => {
  const lead = await updateByIdTenantScoped(
    Lead,
    req.params.id,
    req.user.tenantId,
    { status: req.body.status },
    {},
    assignedToSelfFilter(req)
  );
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
