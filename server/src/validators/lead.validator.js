const { z } = require('zod');
const { LEAD_STATUS } = require('../utils/constants');

const LEAD_STATUS_VALUES = Object.values(LEAD_STATUS);

/** Matches auth.validator.js's `planId` convention for Mongo ObjectId strings. */
const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'must be a valid id');

/**
 * POST /api/leads. Deliberately has NO `tenantId` field — tenantId is always
 * req.user.tenantId, injected server-side in the controller
 * (docs/ARCHITECTURE.md §5 rule 1). Also deliberately has NO `assignedUserId`
 * field — assignment only ever happens through PATCH /api/leads/:id/assignment,
 * which independently re-verifies the target user's tenant membership at
 * write time. Allowing assignedUserId here (or on updateLeadSchema below)
 * would open a second, unvalidated path into that field.
 */
const createLeadSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(200),
  email: z.string().trim().toLowerCase().email('email must be a valid email').optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  company: z.string().trim().max(200).optional().nullable(),
  source: z.string().trim().max(100).optional().nullable(),
  status: z.enum(LEAD_STATUS_VALUES).optional(),
  notes: z.string().max(5000).optional(),
});

/**
 * PATCH /api/leads/:id — general edit. Deliberately excludes `status` and
 * `assignedUserId` (and `tenantId`, as above) — status changes go through
 * PATCH /:id/status and assignment through PATCH /:id/assignment, each with
 * its own dedicated validation/authorization. Keeping them out of this
 * schema means there is no second, less-guarded path into either field.
 */
const updateLeadSchema = z
  .object({
    name: z.string().trim().min(1, 'name cannot be empty').max(200).optional(),
    email: z.string().trim().toLowerCase().email('email must be a valid email').optional().nullable(),
    phone: z.string().trim().max(30).optional().nullable(),
    company: z.string().trim().max(200).optional().nullable(),
    source: z.string().trim().max(100).optional().nullable(),
    notes: z.string().max(5000).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field must be provided' });

/**
 * PATCH /api/leads/:id/assignment. `assignedUserId` must be provided
 * explicitly — either a valid Mongo ObjectId string (to assign) or `null`
 * (to unassign). The controller re-verifies at write time that this id
 * belongs to a User in the caller's own tenant; this schema only checks
 * shape.
 */
const assignmentSchema = z.object({
  assignedUserId: objectIdSchema.nullable(),
});

/** PATCH /api/leads/:id/status. */
const statusSchema = z.object({
  status: z.enum(LEAD_STATUS_VALUES),
});

/** Shared :id route param validator — rejects a malformed id with 422
 * instead of letting it fall through to a Mongoose CastError (500). */
const idParamSchema = z.object({
  id: objectIdSchema,
});

/**
 * GET /api/leads query params — search + filter + pagination. There is no
 * tenant selector here (or anywhere): the list is always scoped to
 * req.user.tenantId inside the controller.
 */
const listLeadsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  // Case-insensitive substring match against name/email/phone/company.
  search: z.string().trim().min(1).max(200).optional(),
  status: z.enum(LEAD_STATUS_VALUES).optional(),
  source: z.string().trim().min(1).max(100).optional(),
  assignedUserId: objectIdSchema.optional(),
});

module.exports = {
  createLeadSchema,
  updateLeadSchema,
  assignmentSchema,
  statusSchema,
  idParamSchema,
  listLeadsQuerySchema,
};
