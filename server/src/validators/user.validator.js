const { z } = require('zod');

/**
 * POST /api/users (tenant user creation). Deliberately has NO `role` or
 * `tenantId` field — this endpoint only ever creates `role: TENANT_USER`
 * scoped to `req.user.tenantId`, hardcoded server-side in the controller
 * (docs/ARCHITECTURE.md §8 Ambiguities Resolved #4: "attempts to create
 * TENANT_OWNER or SUPER_ADMIN via that endpoint are rejected"). Omitting
 * the fields from the schema entirely closes the elevation vector at
 * validation time rather than accepting then rejecting a client-supplied
 * role/tenantId.
 */
const createUserSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(200),
  email: z.string().trim().toLowerCase().email('email must be a valid email'),
  password: z.string().min(8, 'password must be at least 8 characters').max(200),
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
 */
const updateUserSchema = z
  .object({
    name: z.string().trim().min(1, 'name cannot be empty').max(200).optional(),
    email: z.string().trim().toLowerCase().email('email must be a valid email').optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field must be provided' });

/** PATCH /api/users/:id/status. */
const statusSchema = z.object({
  isActive: z.boolean(),
});

module.exports = { createUserSchema, listUsersQuerySchema, idParamSchema, updateUserSchema, statusSchema };
