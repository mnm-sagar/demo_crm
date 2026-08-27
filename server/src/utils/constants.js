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
// "assign allowed roles/permissions" requirements). Deliberately minimal:
// User Management stays TENANT_OWNER-only (unchanged) — this only gates
// whether a TENANT_USER can reach the Leads module their tenant's plan
// already includes. requireFeature (plan-level) always runs first;
// requirePermission (user-level, within that plan) runs after it and can
// only narrow a TENANT_USER's access, never widen it beyond the plan.
const PERMISSIONS = Object.freeze({
  MANAGE_LEADS: 'MANAGE_LEADS',
});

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
  TENANT_STATUS,
  SUBSCRIPTION_STATUS,
  PAYMENT_STATUS,
  LEAD_STATUS,
};
