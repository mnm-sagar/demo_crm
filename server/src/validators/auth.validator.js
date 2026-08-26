const { z } = require('zod');

/**
 * POST /api/auth/register-company (CLAUDE.md §7, docs/ARCHITECTURE.md §3).
 * `planId` must be a valid Mongo ObjectId string; existence/active-status of
 * the Plan is checked in the controller (a DB lookup, not a Zod concern).
 */
const registerCompanySchema = z.object({
  companyName: z.string().trim().min(1, 'companyName is required').max(200),
  ownerName: z.string().trim().min(1, 'ownerName is required').max(200),
  ownerEmail: z.string().trim().toLowerCase().email('ownerEmail must be a valid email'),
  password: z.string().min(8, 'password must be at least 8 characters').max(200),
  planId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'planId must be a valid id'),
});

/**
 * POST /api/auth/login. Deliberately does not accept a tenant/role selector
 * — email is globally unique (docs/ARCHITECTURE.md §2 note #6).
 */
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('email must be a valid email'),
  password: z.string().min(1, 'password is required'),
});

module.exports = { registerCompanySchema, loginSchema };
