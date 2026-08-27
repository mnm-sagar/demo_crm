import { ROLES } from './constants';

export function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatMoney(amount, currency = 'INR') {
  if (amount === null || amount === undefined) return '—';
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

export function hasFeature(plan, feature) {
  return Boolean(plan && Array.isArray(plan.features) && plan.features.includes(feature));
}

// Display-only label for a plan's raw feature constant (e.g. "LEAD_MANAGEMENT"
// -> "Lead Management"). Purely cosmetic — never used for authorization.
export function featureLabel(feature) {
  if (!feature) return '';
  return feature
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

// Whole days between now and `value` (negative once past). Display-only —
// used for the dashboard's "expires in N days" countdown, never for any
// activation/gating decision (isSubscriptionActive above, backed by the
// server-derived subscription record, remains the only source of truth
// for whether a subscription is actually usable).
export function daysUntil(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.ceil((d.getTime() - Date.now()) / msPerDay);
}

// Per-user permission check (User.permissions: [string]) — mirrors
// server/src/middleware/requirePermission.js exactly, so the sidebar,
// dashboard, and route guards never disagree with each other or with the
// backend: a TENANT_OWNER always passes unconditionally (the owner IS the
// tenant account — its own `permissions` array is never consulted), a
// TENANT_USER passes only if its own `permissions` array includes
// `permission`. This is UX-only, same as hasFeature/isSubscriptionActive
// above — the backend's requirePermission is the real enforcement point
// regardless of what this returns.
export function hasPermission(user, permission) {
  if (!user) return false;
  if (user.role === ROLES.TENANT_OWNER) return true;
  return Array.isArray(user.permissions) && user.permissions.includes(permission);
}

export function isSubscriptionActive(subscription) {
  if (!subscription) return false;
  if (subscription.status !== 'ACTIVE') return false;
  if (!subscription.endDate) return true;
  return new Date(subscription.endDate).getTime() > Date.now();
}
