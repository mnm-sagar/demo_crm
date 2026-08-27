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

// ── Date presentation convention (applies app-wide) ──────────────────────
//   formatRelative  → list/table "Created"/"Updated" columns and drawer
//                     subtitles, where recency is what the reader is
//                     actually scanning for. Always paired with
//                     formatAbsolute in a `title` so precision is one hover
//                     away (see components/RelativeTime.jsx, which is the
//                     only thing that should call formatRelative directly).
//   formatDateTime  → audit-ish contexts where the exact moment IS the
//                     information: payment rows, verification timestamps.
//   formatDate      → calendar-level facts with no meaningful time-of-day:
//                     subscription start/end dates, plan validity.
// Anything date-shaped should use one of these three deliberately rather
// than inventing another format inline.

const MS_PER_DAY = 86400000;

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * Unambiguous absolute timestamp, for `title` tooltips behind a relative
 * label. Spells out the weekday so a hover leaves no doubt which day a
 * "3d ago" actually was.
 */
export function formatAbsolute(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Human "how long ago" label: "Just now" / "5m ago" / "3h ago" /
 * "Yesterday" / "3d ago", falling back to the absolute date past a week
 * (beyond which "23d ago" stops being easier to read than "4 Aug 2026").
 *
 * Clock skew between the server-issued createdAt and the browser can put a
 * timestamp slightly in the future; anything within a minute either way
 * reads as "Just now" rather than a nonsense negative, and anything
 * genuinely in the future falls through to the absolute date.
 */
export function formatRelative(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';

  const diffMs = Date.now() - d.getTime();
  const seconds = Math.round(diffMs / 1000);

  if (seconds < -60) return formatDate(value);
  if (seconds < 60) return 'Just now';

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const dayDiff = Math.round((startOfDay(new Date()) - startOfDay(d)) / MS_PER_DAY);
  if (dayDiff <= 1) return 'Yesterday';
  if (dayDiff < 7) return `${dayDiff}d ago`;

  return formatDate(value);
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

// "TENANT_OWNER" -> "Tenant Owner". Same transform as featureLabel, named for
// its own domain so call sites read correctly. Used wherever a role appears
// as body text (table cells, drawer subtitles); the topbar's `.role-tag` pill
// keeps its all-caps treatment, which is a typographic choice made in CSS
// rather than in the string. Display only — ROLES constants remain the only
// thing any logic compares against.
export function roleLabel(role) {
  return featureLabel(role);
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
