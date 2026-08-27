/**
 * Shared tenant-scoped query helpers (docs/ARCHITECTURE.md §5 rules 2-3,
 * §10 risk #3; CLAUDE.md §4 "Tenant isolation rule").
 *
 * Every tenant-owned Mongoose query — leads, users, and any future
 * tenant-owned resource — MUST go through one of these instead of
 * hand-rolling `Model.findById()` followed by a manual tenant comparison
 * and then a separate write. That "find, then compare, then write" pattern
 * is exactly the TOCTOU (time-of-check/time-of-use) gap CLAUDE.md §4 and
 * ARCHITECTURE.md §5 rule 3 forbid: between the read and the write, nothing
 * stops the document (or its tenantId) from changing, and the write itself
 * carries no tenant guarantee of its own.
 *
 * `tenantId` must always come from `req.user.tenantId` — the DB-reloaded,
 * JWT-authenticated user set by middleware/auth.js and re-validated by
 * middleware/tenantContext.js. Callers must NEVER source it from
 * req.body/req.query/req.params/headers.
 *
 * Every helper below places `tenantId` LAST when merging a caller-supplied
 * filter object (`{ ...filter, tenantId }`), so even if a caller's filter
 * object happens to carry a `tenantId` key (e.g. a spread of raw query
 * params that a controller forgot to strip), the authoritative value from
 * the trusted `tenantId` argument always wins and can never be overridden.
 *
 * The single-document helpers (`findByIdTenantScoped`,
 * `updateByIdTenantScoped`, `deleteByIdTenantScoped`) additionally accept an
 * optional `extraFilter` object, merged the same way — spread FIRST, with
 * `_id`/`tenantId` applied after — so `extraFilter` can layer on an
 * additional server-trusted restriction (e.g. leads.controller.js's
 * TENANT_USER `{ assignedUserId: req.user._id }` scoping) but can never
 * override the id/tenant the caller actually asked for. It defaults to `{}`
 * and is backward-compatible: every pre-existing 3/4-arg call site
 * (users.controller.js, leads.controller.js) keeps working unchanged.
 */

/**
 * Merge an arbitrary filter object with the authoritative tenantId, with
 * tenantId always winning.
 * @param {object} filter
 * @param {string|import('mongoose').Types.ObjectId} tenantId
 */
function withTenant(filter = {}, tenantId) {
  return { ...filter, tenantId };
}

/**
 * Tenant-scoped `find`. Always injects tenantId as an unconditional filter
 * clause (ARCHITECTURE.md §5 rule 5: tenantId first/always, before any
 * search/filter/pagination params layered on top by the caller).
 * @returns {import('mongoose').Query}
 */
function listTenantScoped(Model, tenantId, filter = {}) {
  return Model.find(withTenant(filter, tenantId));
}

/** Tenant-scoped `countDocuments`, for pagination totals. */
function countTenantScoped(Model, tenantId, filter = {}) {
  return Model.countDocuments(withTenant(filter, tenantId));
}

/** Tenant-scoped `findOne` for an arbitrary (non-_id) filter. */
function findOneTenantScoped(Model, tenantId, filter = {}) {
  return Model.findOne(withTenant(filter, tenantId));
}

/**
 * Tenant-scoped single-document read by id. NEVER `Model.findById(id)`
 * followed by a manual `doc.tenantId === req.user.tenantId` check — that a
 * Tenant-B document simply doesn't match the filter, so a Tenant-A caller
 * gets `null` (→ 404), not the document to inspect and then reject.
 *
 * @param {object} [extraFilter] optional additional server-trusted filter
 *   (e.g. `{ assignedUserId: req.user._id }`), spread BEFORE `_id`/`tenantId`
 *   so those two can never be overridden by it. Defaults to `{}`.
 */
function findByIdTenantScoped(Model, id, tenantId, extraFilter = {}) {
  return Model.findOne({ ...extraFilter, _id: id, tenantId });
}

/**
 * Atomic tenant-scoped update by id — the tenant constraint is part of the
 * lookup+write in a single Mongo operation, closing the TOCTOU gap that a
 * separate find-then-save would open (ARCHITECTURE.md §5 rule 3).
 * Returns the updated document (or null if no matching Tenant-A-owned doc
 * exists — including when the id belongs to another tenant).
 *
 * @param {object} [extraFilter] optional additional server-trusted filter,
 *   merged into the same atomic query as `_id`/`tenantId` (see
 *   `findByIdTenantScoped`'s doc for the merge order/rationale) — e.g. a
 *   TENANT_USER's PATCH on a lead not assigned to them fails this single
 *   query the same way a cross-tenant id does, never a separate read+reject.
 */
function updateByIdTenantScoped(Model, id, tenantId, update, options = {}, extraFilter = {}) {
  return Model.findOneAndUpdate(
    { ...extraFilter, _id: id, tenantId },
    update,
    { new: true, runValidators: true, ...options }
  );
}

/**
 * Atomic tenant-scoped delete by id. Returns the deleted document (or null
 * if no matching Tenant-A-owned doc exists, including a real Tenant-B id).
 *
 * @param {object} [extraFilter] optional additional server-trusted filter,
 *   same merge order/rationale as `findByIdTenantScoped`.
 */
function deleteByIdTenantScoped(Model, id, tenantId, extraFilter = {}) {
  return Model.findOneAndDelete({ ...extraFilter, _id: id, tenantId });
}

module.exports = {
  withTenant,
  listTenantScoped,
  countTenantScoped,
  findOneTenantScoped,
  findByIdTenantScoped,
  updateByIdTenantScoped,
  deleteByIdTenantScoped,
};
