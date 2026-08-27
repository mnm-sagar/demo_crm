// Mirrors server/src/utils/constants.js's string values for UI purposes
// (dropdown options, nav gating). These are plain display/routing constants,
// not authorization logic — the backend is always the source of truth for
// what a request is actually allowed to do.
export const ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  TENANT_OWNER: 'TENANT_OWNER',
  TENANT_USER: 'TENANT_USER',
};

export const FEATURES = {
  LEAD_MANAGEMENT: 'LEAD_MANAGEMENT',
  USER_MANAGEMENT: 'USER_MANAGEMENT',
};

// Per-user permission layer (User.permissions: [string]) — mirrors
// server/src/utils/constants.js's PERMISSIONS exactly, the same way ROLES and
// FEATURES above do. One permission per (module, action) pair.
//
// See utils/format.js's hasPermission() for the check itself (a TENANT_OWNER
// always passes, mirroring middleware/requirePermission.js).
export const PERMISSIONS = {
  // Lead Management module
  LEADS_READ: 'LEADS_READ',
  LEADS_CREATE: 'LEADS_CREATE',
  LEADS_UPDATE: 'LEADS_UPDATE',
  LEADS_DELETE: 'LEADS_DELETE',
  LEADS_ASSIGN: 'LEADS_ASSIGN',
  // Not a CRUD verb — a scope widener. Without it the backend restricts a
  // TENANT_USER to leads assigned to them; with it they see the whole
  // tenant. Never across tenants.
  LEADS_READ_ALL: 'LEADS_READ_ALL',

  // User Management module
  USERS_READ: 'USERS_READ',
  USERS_CREATE: 'USERS_CREATE',
  USERS_UPDATE: 'USERS_UPDATE',
  USERS_DELETE: 'USERS_DELETE',
};

// Module-grouped view of PERMISSIONS, mirroring the server's
// PERMISSION_GROUPS. Render the Tenant Owner's "assign allowed permissions"
// checkbox matrix from THIS rather than hardcoding a list, so adding a
// permission server-side only needs the mirror above updated.
//
// `module` matches a FEATURES value, so a group can be greyed out or omitted
// when the tenant's plan doesn't include that feature — which is exactly what
// the backend enforces via requireFeature regardless.
export const PERMISSION_GROUPS = [
  {
    module: FEATURES.LEAD_MANAGEMENT,
    label: 'Lead Management',
    permissions: [
      PERMISSIONS.LEADS_READ,
      PERMISSIONS.LEADS_CREATE,
      PERMISSIONS.LEADS_UPDATE,
      PERMISSIONS.LEADS_DELETE,
      PERMISSIONS.LEADS_ASSIGN,
      PERMISSIONS.LEADS_READ_ALL,
    ],
  },
  {
    module: FEATURES.USER_MANAGEMENT,
    label: 'User Management',
    permissions: [
      PERMISSIONS.USERS_READ,
      PERMISSIONS.USERS_CREATE,
      PERMISSIONS.USERS_UPDATE,
      PERMISSIONS.USERS_DELETE,
    ],
  },
];

// What POST /api/users assigns when `permissions` is omitted — mirrors the
// server's DEFAULT_TENANT_USER_PERMISSIONS. Use it to pre-check the matrix
// for a new user so the form shows what would actually be saved.
export const DEFAULT_TENANT_USER_PERMISSIONS = [PERMISSIONS.LEADS_READ, PERMISSIONS.LEADS_UPDATE];

// Cosmetic label for a raw permission constant (e.g. "LEADS_READ_ALL" ->
// "Read all"). Display only — never used for authorization.
const PERMISSION_LABELS = {
  [PERMISSIONS.LEADS_READ]: 'View leads',
  [PERMISSIONS.LEADS_CREATE]: 'Create leads',
  [PERMISSIONS.LEADS_UPDATE]: 'Edit leads & change status',
  [PERMISSIONS.LEADS_DELETE]: 'Delete leads',
  [PERMISSIONS.LEADS_ASSIGN]: 'Assign leads',
  [PERMISSIONS.LEADS_READ_ALL]: 'See all tenant leads (not just their own)',
  [PERMISSIONS.USERS_READ]: 'View users',
  [PERMISSIONS.USERS_CREATE]: 'Create users',
  [PERMISSIONS.USERS_UPDATE]: 'Edit users & activate/deactivate',
  [PERMISSIONS.USERS_DELETE]: 'Delete users',
};

export function permissionLabel(permission) {
  return PERMISSION_LABELS[permission] ?? permission;
}

export const LEAD_STATUS = ['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST'];
