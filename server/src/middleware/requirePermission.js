/**
 * `requirePermission(permission)` middleware factory (multitenancy-security's
 * revision of docs/ARCHITECTURE.md §8 ambiguity #5, per the original
 * assignment brief's "Role/permission-based authorization middleware" and
 * User Management's "assign allowed roles/permissions" requirements).
 *
 * Generic by design and UNCHANGED by the move from a single coarse
 * `MANAGE_LEADS` permission to the module-wise CRUD matrix
 * (utils/constants.js PERMISSIONS): it takes whichever permission string a
 * route names, so leads.routes.js and users.routes.js now apply it per
 * route (LEADS_READ / LEADS_CREATE / LEADS_UPDATE / LEADS_DELETE /
 * LEADS_ASSIGN, USERS_READ / USERS_CREATE / USERS_UPDATE / USERS_DELETE)
 * with no change here.
 *
 * NOTE: `LEADS_READ_ALL` is deliberately NOT enforced through this
 * middleware — it widens which ROWS a caller may touch rather than which
 * OPERATIONS they may perform, so no route requires it. It is read directly
 * by leads.controller.js's `assignedToSelfFilter`, which merges the row
 * scope into the same atomic tenant-scoped query as the tenant check.
 *
 * This is the most specific, cheapest-to-be-wrong-LAST check in the tenant
 * pipeline — it must run AFTER `authenticate` + `resolveTenantContext` +
 * `requireRole` + `requireFeature`, never before or in place of any of
 * those. `requireFeature` already established that the tenant's PLAN
 * includes the module being accessed; this middleware only decides whether
 * THIS particular user, within that already-granted plan access, is allowed
 * to use it. A permission can never widen what a plan allows — only narrow
 * what an individual TENANT_USER (never the owner) may do within it.
 *
 * `TENANT_OWNER` always passes, unconditionally, regardless of what its
 * `permissions` array happens to contain — the owner IS the tenant account,
 * and `permissions` exists to let an owner restrict its TENANT_USERs, not
 * to gate the owner itself (mirrors users.controller.js's `assertNotOwner`:
 * the owner's own access is never mediated by this field).
 *
 * `TENANT_USER` passes only if `req.user.permissions` (read fresh off the
 * DB-reloaded user set by `loadAuthenticatedUser` — never a client-supplied
 * or cached value) includes `permission`; otherwise 403 PERMISSION_DENIED.
 *
 * Any other role reaching this point (SUPER_ADMIN, or anything unexpected)
 * should be structurally unreachable — `requireRole` already ran and would
 * have rejected it — but this fails closed (403), never crashes, if it
 * somehow is reached anyway. Same defensive posture as
 * requireFeature.js/tenantContext.js's "must never be reached by X, but
 * fails closed if it is" comments.
 *
 * Usage:
 *   router.get('/x', ...authenticate, resolveTenantContext,
 *     requireRole(ROLES.TENANT_OWNER, ROLES.TENANT_USER),
 *     requireFeature(FEATURES.LEAD_MANAGEMENT),
 *     requirePermission(PERMISSIONS.LEADS_READ), handler)
 *
 * @param {string} permission one of utils/constants.js PERMISSIONS
 */
const ApiError = require('../utils/ApiError');
const { ROLES } = require('../utils/constants');

function requirePermission(permission) {
  return function requirePermissionMiddleware(req, res, next) {
    if (!req.user) {
      // Defensive only — every real usage runs this after `authenticate`,
      // which would already have rejected an unauthenticated request.
      return next(new ApiError(401, 'Authentication required', 'UNAUTHENTICATED'));
    }

    if (req.user.role === ROLES.TENANT_OWNER) {
      return next();
    }

    if (req.user.role === ROLES.TENANT_USER && Array.isArray(req.user.permissions) && req.user.permissions.includes(permission)) {
      return next();
    }

    return next(new ApiError(403, 'You do not have permission to perform this action', 'PERMISSION_DENIED'));
  };
}

module.exports = requirePermission;
