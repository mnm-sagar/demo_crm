const { z } = require('zod');
const { FEATURES } = require('../utils/constants');

const featureValues = Object.values(FEATURES);
const featureEnum = z.enum(featureValues);

/** POST /api/admin/plans (Super Admin only). */
const createPlanSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(200),
  price: z.coerce.number().min(0, 'price must be >= 0'),
  currency: z.string().trim().min(1).max(10).optional().default('INR'),
  validityDays: z.coerce.number().int().min(1, 'validityDays must be >= 1'),
  features: z.array(featureEnum).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

/** PATCH /api/admin/plans/:id (Super Admin only) — partial update. */
const updatePlanSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    price: z.coerce.number().min(0).optional(),
    currency: z.string().trim().min(1).max(10).optional(),
    validityDays: z.coerce.number().int().min(1).optional(),
    features: z.array(featureEnum).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field must be provided' });

/** PATCH /api/admin/plans/:id/status (Super Admin only) — activate/deactivate. */
const planStatusSchema = z.object({
  isActive: z.boolean(),
});

module.exports = { createPlanSchema, updatePlanSchema, planStatusSchema };
