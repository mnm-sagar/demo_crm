/**
 * ONE semantic colour scale for every status shown anywhere in the app.
 *
 * Before this, each surface invented its own mapping inline (payment rows
 * reused `badge-active`/`badge-inactive`, lead status had no colour at all,
 * user active/inactive rendered "inactive" in alarm-red), so the same idea
 * was five different colours depending on where you looked. Domains now map
 * onto a fixed five-tone scale and nothing picks a colour by hand:
 *
 *   neutral  — a real, unremarkable state (inactive, cancelled, unknown)
 *   info     — informational / just-started (a brand-new lead)
 *   success  — the good terminal state (active, verified, converted)
 *   warning  — in flight, needs attention, not yet settled (pending)
 *   danger   — failed or lost
 *
 * Deliberately NOT used for authorization of any kind — these functions
 * only pick a CSS class.
 */

export const TONES = ['neutral', 'info', 'success', 'warning', 'danger'];

/** "PENDING_PAYMENT" -> "Pending payment". Display only. */
export function statusLabel(value) {
  if (!value) return '—';
  const words = String(value).replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Lead pipeline (utils/constants.js LEAD_STATUS). */
export function leadStatusTone(status) {
  switch (status) {
    case 'NEW':
      return 'info';
    case 'CONTACTED':
      return 'neutral';
    case 'QUALIFIED':
      return 'warning';
    case 'CONVERTED':
      return 'success';
    case 'LOST':
      return 'danger';
    default:
      return 'neutral';
  }
}

/** Payment.status (server/src/models/Payment.js). */
export function paymentStatusTone(status) {
  switch (status) {
    case 'VERIFIED':
      return 'success';
    case 'FAILED':
      return 'danger';
    case 'CREATED':
    case 'PENDING':
      return 'warning';
    default:
      return 'neutral';
  }
}

/** Subscription.status (CLAUDE.md §3). */
export function subscriptionStatusTone(status) {
  switch (status) {
    case 'ACTIVE':
      return 'success';
    case 'PENDING':
      return 'warning';
    case 'EXPIRED':
      return 'danger';
    case 'CANCELLED':
      return 'neutral';
    default:
      return 'neutral';
  }
}

/** Tenant.status (PENDING_PAYMENT -> ACTIVE, per CLAUDE.md §7). */
export function tenantStatusTone(status) {
  switch (status) {
    case 'ACTIVE':
      return 'success';
    case 'PENDING_PAYMENT':
      return 'warning';
    case 'SUSPENDED':
    case 'CANCELLED':
      return 'danger';
    default:
      return 'neutral';
  }
}
