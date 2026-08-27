import Badge from './Badge';

/**
 * Boolean active/inactive pill. Kept as its own component (rather than
 * folding every call site into <Badge>) because "is this thing switched on"
 * is genuinely the most common badge in the app.
 *
 * Default tones sit on the shared scale (utils/status.js): active =>
 * success, inactive => NEUTRAL, not danger — a deactivated user or an
 * unpublished plan is a normal state an admin chose, not an error, and
 * painting it alarm-red made every list look like something was broken.
 * Call sites where "inactive" really does mean a problem (an EXPIRED
 * subscription) pass `tone` explicitly.
 */
export default function StatusBadge({ active, activeLabel = 'Active', inactiveLabel = 'Inactive', tone }) {
  const resolvedTone = tone || (active ? 'success' : 'neutral');
  return <Badge tone={resolvedTone}>{active ? activeLabel : inactiveLabel}</Badge>;
}
