/**
 * Tenant-scoped lead-management controllers (CLAUDE.md §1 Leads,
 * docs/ARCHITECTURE.md §6/§9, Ambiguities Resolved #5 + #7 revised). Route/
 * middleware wiring lives in routes/leads.routes.js — one shared base chain
 * plus a per-route permission:
 *   authenticate + resolveTenantContext
 *   + requireRole(TENANT_OWNER, TENANT_USER) + requireFeature(LEAD_MANAGEMENT)
 *   + requirePermission(LEADS_READ | LEADS_CREATE | LEADS_UPDATE |
 *                       LEADS_DELETE | LEADS_ASSIGN)
 *
 * That middleware decides WHICH OPERATIONS a caller may perform. This file
 * decides WHICH ROWS those operations may touch — an orthogonal, row-level
 * restriction the middleware cannot express:
 *
 *   TENANT_OWNER                      -> every lead in the tenant.
 *   TENANT_USER with LEADS_READ_ALL   -> every lead in the tenant.
 *   TENANT_USER without it            -> only leads where
 *                                        `assignedUserId === req.user._id`.
 *
 * The two axes compose, and the row scope is NOT limited to reads despite
 * the permission's name — it is threaded into EVERY handler below,
 * including delete and assignment. So `LEADS_DELETE` without
 * `LEADS_READ_ALL` means "may delete leads assigned to me"; adding
 * `LEADS_READ_ALL` widens the same grant to the whole tenant. A row outside
 * the caller's scope is 404 LEAD_NOT_FOUND — deliberately indistinguishable
 * from "doesn't exist" and from "belongs to another tenant", so the
 * endpoint can never be used to fingerprint ids.
 *
 * Every tenant-owned read/write here goes through utils/tenantScope.js's
 * atomic { ...scopeFilter, _id, tenantId } helpers — never `Lead.findById()`
 * followed by a manual tenant/assignee comparison and a separate write (the
 * TOCTOU gap docs/ARCHITECTURE.md §5 rule 3 / CLAUDE.md §4 forbid).
 * `tenantId`, the caller's own id, and their permissions are always read
 * from `req.user` (the DB-reloaded, JWT-authenticated user) — never from
 * req.body/req.query/req.params.
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const { Lead, User } = require('../models');
const { ROLES, PERMISSIONS } = require('../utils/constants');
const {
  listTenantScoped,
  countTenantScoped,
  findByIdTenantScoped,
  updateByIdTenantScoped,
  deleteByIdTenantScoped,
} = require('../utils/tenantScope');

/**
 * The row-level scope filter merged into every tenant-scoped query below.
 *
 *   TENANT_OWNER                     -> {}  (whole tenant; the owner's own
 *                                            access is never mediated by
 *                                            `permissions` — see
 *                                            middleware/requirePermission.js)
 *   TENANT_USER with LEADS_READ_ALL  -> {}  (whole tenant — still tenant-
 *                                            scoped by the caller, this only
 *                                            widens WITHIN one tenant and can
 *                                            never cross a tenant boundary)
 *   TENANT_USER without it           -> { assignedUserId: <their own _id> }
 *
 * Everything it reads — role, _id, permissions — comes from `req.user`, the
 * DB-reloaded JWT-authenticated user, never from client input. Any other
 * role reaching here is structurally unreachable (requireRole already ran)
 * but falls into the restrictive branch, i.e. fails closed.
 */
function assignedToSelfFilter(req) {
  if (req.user.role === ROLES.TENANT_OWNER) return {};
  if (
    req.user.role === ROLES.TENANT_USER &&
    Array.isArray(req.user.permissions) &&
    req.user.permissions.includes(PERMISSIONS.LEADS_READ_ALL)
  ) {
    return {};
  }
  return { assignedUserId: req.user._id };
}

/** Escapes regex metacharacters in user-supplied search text before it's
 * used to build a RegExp — the `search` query param is untrusted input and
 * must never be interpreted as a regex pattern itself. */
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * POST /api/leads — requires LEADS_CREATE (TENANT_OWNER always passes; a
 * TENANT_USER needs the grant). No row scope applies: a brand-new lead has
 * no existing row to be in or out of the caller's scope. Note the lead is
 * created UNASSIGNED (createLeadSchema has no assignedUserId field), so a
 * TENANT_USER with LEADS_CREATE but not LEADS_READ_ALL will not see the
 * lead they just created in their own list until someone with LEADS_ASSIGN
 * assigns it to them — correct and intended: creating is not owning.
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
 *                   real cross-tenant user id. For a row-scoped TENANT_USER
 *                   this client-supplied value is overwritten below by their
 *                   own id — they can never widen their own list by naming
 *                   someone else's id here. For a caller whose scope is the
 *                   whole tenant (Owner, or a TENANT_USER with
 *                   LEADS_READ_ALL) it is honoured as an ordinary filter,
 *                   still under the unconditional tenantId clause.
 *
 * Only these known, explicitly-named params are read from req.query — the
 * raw query object is never spread into the Mongo filter, so a stray
 * req.query.tenantId (or any other unrecognized key) can never reach the
 * database query.
 *
 * The row scope (assignedToSelfFilter) is applied LAST, after any client
 * `assignedUserId` query param, so the server-trusted restriction always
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
 * DELETE /api/leads/:id — requires LEADS_DELETE.
 *
 * Previously TENANT_OWNER-only, so it needed no row scope. Now that an Owner
 * can grant LEADS_DELETE to a TENANT_USER, the scope filter MUST be threaded
 * here too, or a user granted delete-but-not-LEADS_READ_ALL could destroy
 * leads they cannot even read — a strictly worse leak than the read one this
 * codebase already guards. Merged into the same single atomic
 * findOneAndDelete as the tenant check, never a read-then-reject.
 */
const deleteLead = catchAsync(async (req, res) => {
  const lead = await deleteByIdTenantScoped(Lead, req.params.id, req.user.tenantId, assignedToSelfFilter(req));
  if (!lead) {
    throw new ApiError(404, 'Lead not found', 'LEAD_NOT_FOUND');
  }
  sendSuccess(res, { data: { lead } });
});

/**
 * PATCH /api/leads/:id/assignment — requires LEADS_ASSIGN. Previously
 * TENANT_OWNER-only; an Owner can now delegate it.
 *
 * The single highest-risk handler in this module — it touches THREE
 * independent trust boundaries, all enforced here:
 *
 * 1. The ASSIGNEE (`req.body.assignedUserId`) names another document (a
 *    User) that must independently be proven to belong to the same tenant —
 *    a valid ObjectId shape alone (already checked by assignmentSchema)
 *    proves nothing about ownership. Re-verified via
 *    findByIdTenantScoped(User, ..., tenantId) at write time, every time.
 * 2. The LEAD must be in the caller's TENANT — the write is an atomic
 *    tenant-scoped update, so a Tenant-B lead id can't be reassigned by a
 *    Tenant-A caller.
 * 3. The LEAD must be in the caller's ROW SCOPE — newly load-bearing now
 *    that a TENANT_USER can hold LEADS_ASSIGN. Without the scope filter, a
 *    user granted assign-but-not-LEADS_READ_ALL could reassign any lead in
 *    the tenant (including quietly assigning a teammate's lead to
 *    themselves, which would then also hand them read/update/delete on it —
 *    a self-widening loop). With it, they may only reassign leads already
 *    assigned to them; LEADS_READ_ALL widens that to the whole tenant.
 *
 * `assignedUserId: null` unassigns the lead and skips the user lookup —
 * note a scoped TENANT_USER unassigning their own lead thereby drops it out
 * of their own scope, which is correct (they gave it up).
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

  const lead = await updateByIdTenantScoped(
    Lead,
    req.params.id,
    tenantId,
    { assignedUserId },
    {},
    assignedToSelfFilter(req)
  );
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
