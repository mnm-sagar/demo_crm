/**
 * express-rate-limit wiring (CLAUDE.md §2/§13, docs/ARCHITECTURE.md §8
 * Ambiguities Resolved #11: apply only to /api/auth/* and
 * POST /api/billing/verify — brute-force and payment-abuse vectors — not
 * globally.
 *
 * No shared instance existed from backend-core (checked routes/middleware
 * before adding this), so auth-rbac adds it here. billing-razorpay should
 * reuse `createRateLimiter` (or `authRateLimiter` directly, if the same
 * budget is appropriate) on POST /api/billing/verify instead of adding a
 * second express-rate-limit setup.
 */
const rateLimit = require('express-rate-limit');
const ApiError = require('../utils/ApiError');

/**
 * @param {{ windowMs: number, max: number, message?: string }} opts
 */
function createRateLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    // Keep the same { success, message, code } envelope as the rest of the
    // API (CLAUDE.md §17) instead of express-rate-limit's default plain text.
    handler: (req, res, next) => {
      next(new ApiError(429, message || 'Too many requests, please try again later.', 'RATE_LIMITED'));
    },
  });
}

// Shared limiter for auth endpoints (register/login brute-force, logout/me
// abuse). Deliberately generous (30 requests / 15 min per IP) since it
// covers register-company + login + logout + me for a whole demo session,
// not just login.
const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many auth requests from this IP, please try again later.',
});

module.exports = { createRateLimiter, authRateLimiter };
