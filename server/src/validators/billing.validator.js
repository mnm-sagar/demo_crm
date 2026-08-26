const { z } = require('zod');

const objectIdString = z.string().regex(/^[0-9a-fA-F]{24}$/, 'must be a valid id');

/**
 * POST /api/billing/create-order. Deliberately has NO amount/price field —
 * the client selects WHICH plan, never how much it costs. The server
 * re-derives the amount from Plan.price at order-creation time
 * (services/billingService.js), so an attacker-supplied amount/price here
 * would just be stripped by Zod (unknown keys are dropped by default) and
 * never reach the controller either way.
 */
const createOrderSchema = z.object({
  planId: objectIdString,
});

/**
 * POST /api/billing/verify. The three fields Razorpay Checkout returns to
 * the frontend on success — no plan/amount/tenant selector here at all;
 * the plan comes from the Payment row created at order time, and the
 * tenant comes from the authenticated caller.
 */
const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().trim().min(1, 'razorpay_order_id is required'),
  razorpay_payment_id: z.string().trim().min(1, 'razorpay_payment_id is required'),
  razorpay_signature: z.string().trim().min(1, 'razorpay_signature is required'),
});

const listPaymentsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
});

module.exports = { createOrderSchema, verifyPaymentSchema, listPaymentsQuerySchema };
