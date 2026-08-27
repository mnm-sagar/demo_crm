/**
 * Tenant user-management controllers (docs/ARCHITECTURE.md §6/§9).
 * Route/middleware wiring lives in routes/users.routes.js:
 *   authenticate + resolveTenantContext
 *   + requireRole(TENANT_OWNER, TENANT_USER) + requireFeature(USER_MANAGEMENT)
 *   + requirePermission(USERS_READ | USERS_CREATE | USERS_UPDATE | USERS_DELETE)
 *
 * Every tenant-owned lookup/write below goes through utils/tenantScope.js's
 * atomic { _id, tenantId } helpers — never find-by-id-then-compare-then-write
 * (the same pattern proven by leads/billing).
 *
 * TWO guards make this module safe now that a TENANT_USER (not just the
 * owner) can reach it via a granted permission:
 *
 *   assertPermissionsGrantAllowed — ONLY a TENANT_OWNER may set or modify
 *     the `permissions` field, on create or on update. This is the
 *     privilege-escalation boundary of the whole permission model: a
 *     TENANT_USER holding USERS_UPDATE can now reach PATCH /api/users/:id
 *     for ANY tenant member INCLUDING THEMSELVES, so without this they
 *     could simply PATCH their own id with the full permission matrix and
 *     self-promote. Rejected explicitly with 403 rather than silently
 *     stripped, so the attempt is visible and auditable instead of
 *     succeeding-but-doing-nothing.
 *
 *   assertNotOwner — the sole TENANT_OWNER per tenant
 *     (docs/ARCHITECTURE.md §8 Ambiguities Resolved #4) is protected from
 *     this endpoint's mutating actions (PATCH/status/DELETE). A tenant only
 *     ever has one owner, fixed at registration, so allowing it to be
 *     deactivated/deleted/edited through generic "user management" would
 *     risk an accidental tenant lockout with no recovery path in this
 *     assignment's scope — and now also stops a granted TENANT_USER from
 *     locking the owner out of their own tenant. Unchanged. GET (list/read)
 *     still includes the owner for visibility.
 *
 * Role elevation is additionally closed at the schema level: createUserSchema
 * has no `role` field and createUser hardcodes ROLES.TENANT_USER, so no
 * caller — granted TENANT_USER or owner — can mint a TENANT_OWNER or
 * SUPER_ADMIN here.
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const sanitizeUser = require('../utils/sanitizeUser');
const { User } = require('../models');
const { ROLES, DEFAULT_TENANT_USER_PERMISSIONS } = require('../utils/constants');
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
 * Only a TENANT_OWNER may grant/modify permissions. Called by BOTH
 * createUser and updateUser, before any write.
 *
 * Deliberately keyed on `Object.prototype.hasOwnProperty` of the VALIDATED
 * body, not on truthiness: supplying `permissions: []` is still an attempt
 * to set the field and is rejected for a non-owner just the same (silently
 * accepting a "harmless" empty array would make the rule inconsistent and
 * invite a bypass by degrees). Zod has already stripped unknown keys and
 * rejected any value that isn't an array of known PERMISSIONS, so by the
 * time this runs the only question left is WHO is asking.
 *
 * Note this fires even when the payload is a no-op (`permissions` identical
 * to what the target already has) — refusing the request is cheaper to
 * reason about, and safer, than diffing intent.
 *
 * @param {object} req      the authenticated request (req.user is the
 *                          DB-reloaded user — never client-supplied)
 * @param {object} body     the validated request body
 */
function assertPermissionsGrantAllowed(req, body) {
  if (!Object.prototype.hasOwnProperty.call(body, 'permissions')) return;
  if (req.user.role === ROLES.TENANT_OWNER) return;
  throw new ApiError(
    403,
    'Only the tenant owner can assign or modify user permissions',
    'PERMISSION_GRANT_DENIED'
  );
}

/**
 * GET /api/users — requires USERS_READ.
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
 * POST /api/users — requires USERS_CREATE.
 *
 * Always creates role: TENANT_USER under req.user.tenantId — the request
 * body cannot supply role or tenantId at all (validators/user.validator.js
 * has no such fields), so there is nothing to "reject", the elevation
 * vector doesn't exist at the schema level. This is what stops a granted
 * TENANT_USER from creating an owner or a Super Admin.
 *
 * `permissions` (module-wise CRUD matrix — see utils/constants.js
 * PERMISSIONS/PERMISSION_GROUPS, middleware/requirePermission.js):
 *   - Supplied by a non-owner        -> 403 PERMISSION_GRANT_DENIED
 *     (assertPermissionsGrantAllowed — otherwise a TENANT_USER with
 *     USERS_CREATE could mint a fully-privileged peer and log in as it,
 *     escalating indirectly).
 *   - Omitted                        -> DEFAULT_TENANT_USER_PERMISSIONS
 *     (`[LEADS_READ, LEADS_UPDATE]`): least privilege, and exactly the
 *     effective behavior of the superseded single MANAGE_LEADS permission.
 *   - Supplied explicitly by the owner -> used verbatim, including `[]`
 *     (a deliberately access-less account).
 */
const createUser = catchAsync(async (req, res) => {
  assertPermissionsGrantAllowed(req, req.body);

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
      permissions: permissions === undefined ? [...DEFAULT_TENANT_USER_PERMISSIONS] : permissions,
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
 * GET /api/users/:id — requires USERS_READ. Tenant-scoped single read.
 * findByIdTenantScoped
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
 * PATCH /api/users/:id — requires USERS_UPDATE. General edit
 * (name/email/permissions; see validators/user.validator.js's
 * updateUserSchema for why role/tenantId/password are excluded).
 *
 * THE self-escalation boundary. A TENANT_USER granted USERS_UPDATE can now
 * reach this route for any member of their tenant — including their own id,
 * which was structurally unreachable when the module was owner-only. So
 * `permissions` is gated FIRST, before the target is even looked up:
 * assertPermissionsGrantAllowed rejects a non-owner who supplies the field
 * with 403 PERMISSION_GRANT_DENIED, whoever the target is. Checking before
 * the lookup also means the rejection is identical for a real teammate's id,
 * their own id, a cross-tenant id, and a nonexistent one — no probing.
 *
 * A non-owner may still edit name/email (that is what USERS_UPDATE grants);
 * only the privilege field itself is owner-reserved. For the owner,
 * `req.body.permissions` passes straight through updateByIdTenantScoped like
 * any other field.
 *
 * Owner-protected as before (assertNotOwner) — the TARGET can never be the
 * tenant owner, so this can never be used to gate/ungate the owner's own
 * access either (requirePermission.js never checks permissions for a
 * TENANT_OWNER anyway).
 */
const updateUser = catchAsync(async (req, res) => {
  assertPermissionsGrantAllowed(req, req.body);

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
 * PATCH /api/users/:id/status — requires USERS_UPDATE (activate/deactivate
 * IS an edit, so it deliberately shares a permission with PATCH /:id rather
 * than getting one of its own). Owner-protected. An atomic tenant-scoped
 * update — the tenant constraint is part of the same Mongo operation as the
 * write.
 *
 * No `permissions` gate is needed here: statusSchema accepts `isActive`
 * only, so this route cannot touch the privilege field at all.
 *
 * A granted TENANT_USER may deactivate a peer, or themselves — that is the
 * power USERS_UPDATE grants, and self-deactivation is a recoverable
 * self-inflicted lockout (the owner can reactivate them), not an
 * escalation. The owner account itself remains unreachable via
 * assertNotOwner, so the tenant can never be locked out entirely.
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
 * DELETE /api/users/:id — requires USERS_DELETE. Owner-protected, atomic
 * tenant-scoped delete.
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
