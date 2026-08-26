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

export function isSubscriptionActive(subscription) {
  if (!subscription) return false;
  if (subscription.status !== 'ACTIVE') return false;
  if (!subscription.endDate) return true;
  return new Date(subscription.endDate).getTime() > Date.now();
}
