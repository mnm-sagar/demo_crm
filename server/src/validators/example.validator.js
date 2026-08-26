const { z } = require('zod');

/**
 * Sample schema demonstrating the convention later agents should follow:
 * one Zod schema per request shape, colocated in this folder, imported by
 * the route file and passed to validate() from middleware/validate.js.
 *
 * This file is not wired to any route (backend-core adds no business
 * routes) — see tests/validate.test.js for it exercised end-to-end
 * against a throwaway Express app.
 */
const exampleBodySchema = z.object({
  name: z.string().min(1, 'name is required'),
});

module.exports = { exampleBodySchema };
