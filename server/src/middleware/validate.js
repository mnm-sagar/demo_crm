const ApiError = require('../utils/ApiError');

/**
 * Request validation middleware factory, built on Zod (the validation
 * library chosen for this project — every later agent should reuse this
 * instead of adding express-validator/Joi/its own ad-hoc checks).
 *
 * Usage:
 *   const { z } = require('zod');
 *   const validate = require('../middleware/validate');
 *   const createLeadSchema = z.object({ name: z.string().min(1), ... });
 *   router.post('/leads', validate(createLeadSchema), catchAsync(createLead));
 *
 * On success, req[source] is replaced with the parsed (and thus
 * type-coerced/defaulted) value. On failure it forwards a 422 ApiError
 * with a VALIDATION_ERROR code and a field-level details array — see
 * tests/validate.test.js for a worked example.
 *
 * @param {import('zod').ZodTypeAny} schema
 * @param {'body'|'query'|'params'} [source='body']
 */
function validate(schema, source = 'body') {
  return function validateMiddleware(req, res, next) {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(new ApiError(422, 'Validation failed', 'VALIDATION_ERROR', details));
    }
    req[source] = result.data;
    next();
  };
}

module.exports = validate;
