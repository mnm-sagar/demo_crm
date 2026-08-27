/**
 * Canonical enum-like constants shared across the backend.
 *
 * Every later agent (auth-rbac, multitenancy-security, billing-razorpay,
 * leads) MUST import these instead of re-declaring the same magic strings
 * — this is the single source of truth referenced by docs/ARCHITECTURE.md
 * and CLAUDE.md.
 */

const ROLES = Object.freeze({
  SUPER_ADMIN: 'SUPER_ADMIN',
  TENANT_OWNER: 'TENANT_OWNER',
  TENANT_USER: 'TENANT_USER',
});

// CLAUDE.md §3 "Recommended feature constants".
const FEATURES = Object.freeze({
  LEAD_MANAGEMENT: 'LEAD_MANAGEMENT',
  USER_MANAGEMENT: 'USER_MANAGEMENT',
});

// Per-user permission layer (User.permissions: [String], docs/ARCHITECTURE.md
// §2/§8 ambiguity #5 — revised by multitenancy-security per the original
// assignment brief's "Role/permission-based authorization middleware" and
// "assign allowed roles/permissions" requirements).
//
// A module-wise CRUD matrix: one permission per (module, action) pair, so a
// Tenant Owner can grant a TENANT_USER exactly the operations they need
// rather than an all-or-nothing module toggle. Naming is `<MODULE>_<ACTION>`
// so PERMISSION_GROUPS below can be rendered as a checkbox matrix without
// the frontend hardcoding anything.
//
// Layering (unchanged, and the reason a permission can never be an
// escalation vector): requireFeature (plan-level — does the TENANT'S PLAN
// include this module at all?) always runs FIRST; requirePermission
// (user-level, within that already-granted plan access) runs after it. A
// permission can therefore only ever NARROW a TENANT_USER inside what the
// plan already allows — granting USERS_CREATE to a user whose tenant is on
// the Lead-Management-only plan still yields 403 FEATURE_NOT_AVAILABLE.
// TENANT_OWNER bypasses requirePermission entirely and unconditionally (the
// owner IS the tenant account); `permissions` exists to restrict its
// TENANT_USERs, never to gate the owner itself.
const PERMISSIONS = Object.freeze({
  // Lead Management module (requires FEATURES.LEAD_MANAGEMENT in the plan).
  LEADS_READ: 'LEADS_READ',
  LEADS_CREATE: 'LEADS_CREATE',
  LEADS_UPDATE: 'LEADS_UPDATE',
  LEADS_DELETE: 'LEADS_DELETE',
  LEADS_ASSIGN: 'LEADS_ASSIGN',
  // Not a CRUD verb — a SCOPE widener. Without it, a TENANT_USER's every
  // lead read/write is additionally scoped to `assignedUserId === self`
  // (docs/ARCHITECTURE.md §8 Ambiguities Resolved #7); with it, the same
  // operations span the whole tenant. Still tenant-scoped either way —
  // this can never cross a tenant boundary, only widen within one.
  LEADS_READ_ALL: 'LEADS_READ_ALL',

  // User Management module (requires FEATURES.USER_MANAGEMENT in the plan).
  USERS_READ: 'USERS_READ',
  USERS_CREATE: 'USERS_CREATE',
  USERS_UPDATE: 'USERS_UPDATE',
  USERS_DELETE: 'USERS_DELETE',
});

/**
 * Module-grouped view of PERMISSIONS, for rendering the Tenant Owner's
 * "assign allowed permissions" checkbox matrix. The frontend mirrors this
 * shape (client/src/utils/constants.js) exactly the way it already mirrors
 * ROLES/FEATURES — display/UX only, never authorization: the backend's
 * requirePermission remains the sole enforcement point.
 *
 * `module` intentionally matches a FEATURES key, so a UI can grey out (or
 * omit) a whole group when the tenant's plan doesn't include that feature —
 * which is exactly what the backend enforces via requireFeature anyway.
 *
 * `label` is cosmetic; `permissions` is the authoritative ordering.
 */
const PERMISSION_GROUPS = Object.freeze([
  Object.freeze({
    module: FEATURES.LEAD_MANAGEMENT,
    label: 'Lead Management',
    permissions: Object.freeze([
      PERMISSIONS.LEADS_READ,
      PERMISSIONS.LEADS_CREATE,
      PERMISSIONS.LEADS_UPDATE,
      PERMISSIONS.LEADS_DELETE,
      PERMISSIONS.LEADS_ASSIGN,
      PERMISSIONS.LEADS_READ_ALL,
    ]),
  }),
  Object.freeze({
    module: FEATURES.USER_MANAGEMENT,
    label: 'User Management',
    permissions: Object.freeze([
      PERMISSIONS.USERS_READ,
      PERMISSIONS.USERS_CREATE,
      PERMISSIONS.USERS_UPDATE,
      PERMISSIONS.USERS_DELETE,
    ]),
  }),
]);

/**
 * Least-privilege default applied by POST /api/users when the Tenant Owner
 * omits `permissions` entirely — read + update on the leads assigned to
 * them, and nothing else. Exactly reproduces the effective behavior of the
 * superseded single `MANAGE_LEADS` permission, which is also what the live
 * data backfill mapped `['MANAGE_LEADS']` onto. An explicitly supplied
 * array (including `[]`) is always respected verbatim instead.
 */
const DEFAULT_TENANT_USER_PERMISSIONS = Object.freeze([PERMISSIONS.LEADS_READ, PERMISSIONS.LEADS_UPDATE]);

// docs/ARCHITECTURE.md §2 addition — mirrors CLAUDE.md §7's stated
// PENDING_PAYMENT -> ACTIVE state machine; SUSPENDED is reserved for
// Super Admin deactivation (PATCH /api/admin/tenants/:id/status).
const TENANT_STATUS = Object.freeze({
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
});

const SUBSCRIPTION_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
  PENDING: 'PENDING',
});

// docs/ARCHITECTURE.md §4 payment flow — Payment.status is not explicitly
// enumerated in CLAUDE.md §3, but the architecture's payment flow names
// these three states explicitly.
const PAYMENT_STATUS = Object.freeze({
  CREATED: 'CREATED',
  VERIFIED: 'VERIFIED',
  FAILED: 'FAILED',
});

// Not specified by CLAUDE.md/ARCHITECTURE.md beyond "status" being a
// required Lead field. A sensible default CRM pipeline is provided here
// so the schema has real validation; the `leads` agent owns this list and
// may extend/rename values if the assignment's UI needs differ.
const LEAD_STATUS = Object.freeze({
  NEW: 'NEW',
  CONTACTED: 'CONTACTED',
  QUALIFIED: 'QUALIFIED',
  CONVERTED: 'CONVERTED',
  LOST: 'LOST',
});

module.exports = {
  ROLES,
  FEATURES,
  PERMISSIONS,
  PERMISSION_GROUPS,
  DEFAULT_TENANT_USER_PERMISSIONS,
  TENANT_STATUS,
  SUBSCRIPTION_STATUS,
  PAYMENT_STATUS,
  LEAD_STATUS,
};
