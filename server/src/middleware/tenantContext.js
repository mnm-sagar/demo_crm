/**
 * `resolveTenantContext` (CLAUDE.md §4, docs/ARCHITECTURE.md §1/§5/§9).
 *
 * Must run AFTER the `authenticate` chain (middleware/auth.js), so
 * `req.user` is already the DB-reloaded, active, JWT-verified Mongoose
 * User document. This middleware's ONLY source of tenant identity is
 * `req.user.tenantId` — never req.body/req.query/req.params/headers. It
 * loads the corresponding Tenant document fresh from the DB and sets
 * `req.tenant`, which — together with `req.user.tenantId` — is the single
 * source of truth every downstream tenant-scoped query must use (see
 * utils/tenantScope.js).
 *
 * SUPER_ADMIN has `tenantId === null` and must never reach this middleware
 * at all: Super Admin routes are structurally separate under `/api/admin/*`
 * with their own `requireRole('SUPER_ADMIN')` guard and never mount
 * `resolveTenantContext` (ARCHITECTURE.md §5 rule 6). This is defense in
 * depth for the case where it's wired onto a route by mistake anyway: it
 * rejects cleanly with a 403 instead of crashing on `Tenant.findById(null)`
 * (which would actually resolve to `null` and could otherwise be mistaken
 * for "tenant not found" — an ambiguous, unsafe state) or, worse, silently
 * proceeding with an undefined tenant scope.
 *
 * Usage: router.get('/x', ...authenticate, resolveTenantContext, handler)
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { Tenant } = require('../models');

const resolveTenantContext = catchAsync(async (req, res, next) => {
  if (!req.user) {
    // Defensive only — every real usage runs this after `authenticate`,
    // which would already have rejected an unauthenticated request.
    return next(new ApiError(401, 'Authentication required', 'UNAUTHENTICATED'));
  }

  if (!req.user.tenantId) {
    // Covers SUPER_ADMIN (tenantId is always null) and any other user with
    // no tenant membership. Reject cleanly rather than querying Tenant with
    // a null id or letting a tenant-scoped query downstream silently run
    // with tenantId=null (which could match nothing, or — worse — be
    // mistaken for "no filter").
    return next(new ApiError(403, 'This account has no tenant context', 'NO_TENANT_CONTEXT'));
  }

  const tenant = await Tenant.findById(req.user.tenantId);
  if (!tenant) {
    // Data-integrity edge case (e.g. a Tenant was deleted out from under a
    // still-valid user) — should not happen in normal operation, but must
    // fail closed, not crash.
    return next(new ApiError(404, 'Tenant not found', 'TENANT_NOT_FOUND'));
  }

  if (!tenant.isActive) {
    // Super Admin deactivation switch (Tenant.isActive, docs/ARCHITECTURE.md
    // §3/§9 admin tenant-status endpoint). A suspended tenant's members are
    // rejected here, before any role/feature check runs.
    return next(new ApiError(403, 'This tenant account has been deactivated', 'TENANT_INACTIVE'));
  }

  req.tenant = tenant;
  next();
});

module.exports = resolveTenantContext;
