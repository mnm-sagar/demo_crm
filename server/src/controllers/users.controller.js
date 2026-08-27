/**
 * Tenant user-management controllers (docs/ARCHITECTURE.md §6/§9).
 * Route/middleware wiring lives in routes/users.routes.js:
 *   authenticate + resolveTenantContext + requireRole(TENANT_OWNER) +
 *   requireFeature(USER_MANAGEMENT)
 *
 * Every tenant-owned lookup/write below goes through utils/tenantScope.js's
 * atomic { _id, tenantId } helpers — never find-by-id-then-compare-then-write
 * (the same pattern proven by leads/billing).
 *
 * The sole TENANT_OWNER per tenant (docs/ARCHITECTURE.md §8 Ambiguities
 * Resolved #4) is deliberately protected from this endpoint's mutating
 * actions (PATCH/status/DELETE): a tenant only ever has one owner, fixed at
 * registration, so allowing it to deactivate/delete/edit itself (or, in
 * principle, any other owner) through generic "user management" would risk
 * an accidental tenant lockout with no recovery path in this assignment's
 * scope. GET (list/read) still includes the owner for visibility.
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const sanitizeUser = require('../utils/sanitizeUser');
const { User } = require('../models');
const { ROLES, PERMISSIONS } = require('../utils/constants');
const {
  listTenantScoped,
  countTenantScoped,
  findByIdTenantScoped,
  updateByIdTenantScoped,
  deleteByIdTenantScoped,
} = require('../utils/tenantScope');

/** Shared guard for the mutating endpoints below — see file header comment. */
function assertNotOwner(user) {
  if (user.role === ROLES.TENANT_OWNER) {
    throw new ApiError(403, 'The tenant owner account cannot be modified through this endpoint', 'CANNOT_MODIFY_OWNER');
  }
}

/**
 * GET /api/users
 *
 * tenantId is ALWAYS req.user.tenantId (from the authenticated,
 * DB-reloaded user) — never accepted from query/body/params. Pagination
 * params are the only thing read from req.query.
 */
const listUsers = catchAsync(async (req, res) => {
  const { page, limit } = req.query;
  const tenantId = req.user.tenantId;

  const [users, total] = await Promise.all([
    listTenantScoped(User, tenantId)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    countTenantScoped(User, tenantId),
  ]);

  sendSuccess(res, {
    data: {
      users: users.map(sanitizeUser),
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    },
  });
});

/**
 * POST /api/users
 *
 * Always creates role: TENANT_USER under req.user.tenantId — the request
 * body cannot supply role or tenantId at all (validators/user.validator.js
 * has no such fields), so there is nothing to "reject", the elevation
 * vector doesn't exist at the schema level.
 *
 * `permissions` (multitenancy-security addition — see utils/constants.js
 * PERMISSIONS, middleware/requirePermission.js): when the caller omits it,
 * default to `[MANAGE_LEADS]` so a Tenant Owner who doesn't think about
 * permissions at all gets exactly today's pre-existing behavior (every
 * TENANT_USER could already reach Leads) — this is a backward-compatibility
 * default, not a privilege grant. An owner who passes an explicit array
 * (including `[]`) gets exactly that array, unmodified.
 */
const createUser = catchAsync(async (req, res) => {
  const { name, email, password, permissions } = req.body;
  const tenantId = req.user.tenantId;

  const existing = await User.findOne({ email }).select('_id');
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists', 'EMAIL_TAKEN');
  }

  const passwordHash = await User.hashPassword(password);

  let user;
  try {
    user = await User.create({
      name,
      email,
      passwordHash,
      role: ROLES.TENANT_USER,
      tenantId,
      permissions: permissions === undefined ? [PERMISSIONS.MANAGE_LEADS] : permissions,
      isActive: true,
    });
  } catch (err) {
    if (err && err.code === 11000) {
      throw new ApiError(409, 'An account with this email already exists', 'EMAIL_TAKEN');
    }
    throw err;
  }

  sendSuccess(res, { statusCode: 201, data: { user: sanitizeUser(user) } });
});

/**
 * GET /api/users/:id — tenant-scoped single read. findByIdTenantScoped
 * returns null both when the id doesn't exist at all and when it belongs to
 * another tenant — deliberately indistinguishable (a single 404).
 */
const getUser = catchAsync(async (req, res) => {
  const user = await findByIdTenantScoped(User, req.params.id, req.user.tenantId);
  if (!user) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }
  sendSuccess(res, { data: { user: sanitizeUser(user) } });
});

/**
 * PATCH /api/users/:id — general edit (name/email/permissions; see
 * validators/user.validator.js's updateUserSchema for why role/tenantId/
 * password are excluded). Owner-protected (see assertNotOwner) — the target
 * can never be the tenant owner, so this can never be used to gate/ungate
 * the owner's own access (requirePermission.js never checks permissions for
 * TENANT_OWNER anyway). `req.body.permissions`, when present, passes
 * straight through updateByIdTenantScoped like any other field.
 */
const updateUser = catchAsync(async (req, res) => {
  const target = await findByIdTenantScoped(User, req.params.id, req.user.tenantId);
  if (!target) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }
  assertNotOwner(target);

  if (req.body.email) {
    const existing = await User.findOne({ email: req.body.email, _id: { $ne: target._id } }).select('_id');
    if (existing) {
      throw new ApiError(409, 'An account with this email already exists', 'EMAIL_TAKEN');
    }
  }

  const user = await updateByIdTenantScoped(User, req.params.id, req.user.tenantId, req.body);
  if (!user) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }
  sendSuccess(res, { data: { user: sanitizeUser(user) } });
});

/**
 * PATCH /api/users/:id/status — activate/deactivate. Owner-protected. An
 * atomic tenant-scoped update — the tenant constraint is part of the same
 * Mongo operation as the write.
 */
const updateUserStatus = catchAsync(async (req, res) => {
  const target = await findByIdTenantScoped(User, req.params.id, req.user.tenantId);
  if (!target) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }
  assertNotOwner(target);

  const user = await updateByIdTenantScoped(User, req.params.id, req.user.tenantId, {
    isActive: req.body.isActive,
  });
  if (!user) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }
  sendSuccess(res, { data: { user: sanitizeUser(user) } });
});

/**
 * DELETE /api/users/:id — owner-protected, atomic tenant-scoped delete.
 */
const deleteUser = catchAsync(async (req, res) => {
  const target = await findByIdTenantScoped(User, req.params.id, req.user.tenantId);
  if (!target) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }
  assertNotOwner(target);

  const user = await deleteByIdTenantScoped(User, req.params.id, req.user.tenantId);
  if (!user) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }
  sendSuccess(res, { data: { user: sanitizeUser(user) } });
});

module.exports = { listUsers, createUser, getUser, updateUser, updateUserStatus, deleteUser };
