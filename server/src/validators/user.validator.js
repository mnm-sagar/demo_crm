const { z } = require('zod');
const { PERMISSIONS } = require('../utils/constants');

/**
 * Shared by createUserSchema/updateUserSchema. Explicit enum of
 * utils/constants.js PERMISSIONS values only — the same closed-at-
 * validation-layer pattern as the role/tenantId elevation-prevention design
 * below: there is no way to submit a permission string that isn't one of
 * the ones this codebase actually defines and checks in
 * middleware/requirePermission.js. An unknown string (a typo, or an invented
 * `LEADS_SUPERUSER`-style value) is a 422 VALIDATION_ERROR, never a silently
 * stored no-op that looks granted in the UI.
 *
 * Derived from `Object.values(PERMISSIONS)` rather than a hand-written list,
 * so adding a permission to the module-wise matrix automatically makes it
 * assignable without touching this file.
 *
 * WHO may send this field at all is a separate question, and is NOT decided
 * here — only a TENANT_OWNER may set/modify permissions, enforced by
 * users.controller.js's assertPermissionsGrantAllowed (403
 * PERMISSION_GRANT_DENIED). Validation answers "is this a well-formed
 * grant"; the controller answers "is this caller allowed to grant".
 */
const permissionsSchema = z.array(z.enum(Object.values(PERMISSIONS)));

/**
 * POST /api/users (tenant user creation). Deliberately has NO `role` or
 * `tenantId` field — this endpoint only ever creates `role: TENANT_USER`
 * scoped to `req.user.tenantId`, hardcoded server-side in the controller
 * (docs/ARCHITECTURE.md §8 Ambiguities Resolved #4: "attempts to create
 * TENANT_OWNER or SUPER_ADMIN via that endpoint are rejected"). Omitting
 * the fields from the schema entirely closes the elevation vector at
 * validation time rather than accepting then rejecting a client-supplied
 * role/tenantId.
 *
 * `permissions` is optional (per-user module-wise CRUD permission matrix —
 * see utils/constants.js PERMISSIONS/PERMISSION_GROUPS and
 * middleware/requirePermission.js). When omitted, users.controller.js's
 * createUser defaults it to DEFAULT_TENANT_USER_PERMISSIONS
 * (`[LEADS_READ, LEADS_UPDATE]`) — least privilege, and the exact effective
 * behavior of the superseded single MANAGE_LEADS permission. An owner may
 * pass `[]` or any subset to consciously scope a new TENANT_USER at
 * creation time; a non-owner may not pass the field at all (403
 * PERMISSION_GRANT_DENIED).
 */
const createUserSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(200),
  email: z.string().trim().toLowerCase().email('email must be a valid email'),
  password: z.string().min(8, 'password must be at least 8 characters').max(200),
  permissions: permissionsSchema.optional(),
});

/**
 * GET /api/users query params. Pagination only — there is no tenant
 * selector here (or anywhere): the list is always scoped to
 * req.user.tenantId inside the controller.
 */
const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
});

/** Matches lead.validator.js's convention for Mongo ObjectId strings. */
const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'must be a valid id');

/** Shared :id route param validator — rejects a malformed id with 422
 * instead of letting it fall through to a Mongoose CastError (500). */
const idParamSchema = z.object({
  id: objectIdSchema,
});

/**
 * PATCH /api/users/:id — general edit. Deliberately has NO `role`,
 * `tenantId`, or `password` field — role/tenantId can never be changed
 * through this endpoint (same elevation-vector reasoning as
 * createUserSchema), and password changes are out of scope for this
 * assignment. isActive changes go through the dedicated
 * PATCH /:id/status endpoint instead of being mixed in here.
 *
 * `permissions` (optional) lets an OWNER update a TENANT_USER's permission
 * set later, validated identically to createUserSchema's. Two independent
 * controller guards bound it:
 *   - assertPermissionsGrantAllowed — a non-owner supplying this field is
 *     403 PERMISSION_GRANT_DENIED. Load-bearing: a TENANT_USER granted
 *     USERS_UPDATE can reach this route for their OWN id, so this is what
 *     stops self-escalation.
 *   - assertNotOwner — blocks targeting the tenant owner through this
 *     endpoint at all, so this field can never be used to gate/ungate the
 *     owner's own access (which requirePermission.js never checks for a
 *     TENANT_OWNER regardless).
 */
const updateUserSchema = z
  .object({
    name: z.string().trim().min(1, 'name cannot be empty').max(200).optional(),
    email: z.string().trim().toLowerCase().email('email must be a valid email').optional(),
    permissions: permissionsSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field must be provided' });

/** PATCH /api/users/:id/status. */
const statusSchema = z.object({
  isActive: z.boolean(),
});

module.exports = { createUserSchema, listUsersQuerySchema, idParamSchema, updateUserSchema, statusSchema };
