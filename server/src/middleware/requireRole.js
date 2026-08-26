/**
 * Role allow-list guard (CLAUDE.md §1/§4, docs/ARCHITECTURE.md §3: role
 * check runs before any feature/subscription check, and SUPER_ADMIN routes
 * never pass through requireFeature at all).
 *
 * Must run after the `authenticate` chain (middleware/auth.js) so req.user
 * is the DB-reloaded document — role is read from there, never from
 * req.tokenPayload or any client-supplied value.
 *
 * Usage: router.get('/x', ...authenticate, requireRole('SUPER_ADMIN'), handler)
 *
 * @param {...string} allowedRoles
 */
const ApiError = require('../utils/ApiError');

function requireRole(...allowedRoles) {
  return function requireRoleMiddleware(req, res, next) {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return next(new ApiError(403, 'You do not have permission to perform this action', 'FORBIDDEN'));
    }
    next();
  };
}

module.exports = requireRole;
