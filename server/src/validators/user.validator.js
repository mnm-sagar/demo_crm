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

module.exports = { createUserSchema, listUsersQuerySchema };
