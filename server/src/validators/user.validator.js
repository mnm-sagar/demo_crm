const { z } = require('zod');
const { PERMISSIONS } = require('../utils/constants');

/**
 * Shared by createUserSchema/updateUserSchema. Explicit enum of
 * utils/constants.js PERMISSIONS values only — the same closed-at-
 * validation-layer pattern as the role/tenantId elevation-prevention design
 * below: there is no way to submit a permission string that isn't one of
 * the ones this codebase actually defines and checks in
 * middleware/requirePermission.js.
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
 * `permissions` is optional (multitenancy-security addition, per-user
 * permission layer — see utils/constants.js PERMISSIONS and
 * middleware/requirePermission.js). When omitted, users.controller.js's
 * createUser defaults it to `[MANAGE_LEADS]` so existing/default behavior
 * (every TENANT_USER could already reach Leads) is preserved for callers
 * who don't explicitly customize it; an owner may pass `[]` or a specific
 * subset to consciously restrict a new TENANT_USER at creation time.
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
 * `permissions` (optional) lets an owner update a TENANT_USER's permission
 * set later, validated identically to createUserSchema's. The existing
 * `assertNotOwner` guard in users.controller.js already blocks targeting
 * the tenant owner through this endpoint at all, so there is no risk of
 * this field being used to gate/ungate the owner's own access (which
 * requirePermission.js never checks for TENANT_OWNER regardless).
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
