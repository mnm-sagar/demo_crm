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
// server/src/utils/constants.js's PERMISSIONS. Currently only MANAGE_LEADS
// exists; see utils/format.js's hasPermission().
export const PERMISSIONS = {
  MANAGE_LEADS: 'MANAGE_LEADS',
};

export const LEAD_STATUS = ['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST'];
