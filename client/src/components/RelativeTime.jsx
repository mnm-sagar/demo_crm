import { formatAbsolute, formatRelative } from '../utils/format';

/**
 * "3h ago" / "Yesterday" / "12 Aug 2026" with the full absolute timestamp on
 * hover, as a real <time> element.
 *
 * The ONLY thing that should call formatRelative — keeping the relative
 * label and its absolute `title` tied together in one component is what
 * stops precision from being lost anywhere it's used. See the date-format
 * convention note in utils/format.js for when to reach for this vs. the
 * absolute formatters.
 */
export default function RelativeTime({ value, className }) {
  if (!value) return <span className={className}>—</span>;

  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return <span className={className}>—</span>;

  return (
    <time dateTime={d.toISOString()} title={formatAbsolute(value)} className={className}>
      {formatRelative(value)}
    </time>
  );
}
