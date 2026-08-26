const { z } = require('zod');

/** GET /api/admin/tenants (Super Admin only). */
const listTenantsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
});

/**
 * PATCH /api/admin/tenants/:id/status (Super Admin only). This is the
 * enforcement switch resolveTenantContext's TENANT_INACTIVE check reads
 * (Tenant.isActive) — see controllers/tenantAdmin.controller.js for how it
 * also mirrors this onto the descriptive Tenant.status field.
 */
const tenantStatusSchema = z.object({
  isActive: z.boolean(),
});

module.exports = { listTenantsQuerySchema, tenantStatusSchema };
