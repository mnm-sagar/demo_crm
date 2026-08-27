import { statusLabel } from '../utils/status';

/**
 * Pill badge on the shared five-tone semantic scale (see utils/status.js —
 * neutral / info / success / warning / danger). Every status pill in the app
 * goes through here so the same idea is the same colour everywhere.
 */
export default function Badge({ tone = 'neutral', className, children, ...rest }) {
  return (
    <span className={`badge badge-${tone}${className ? ` ${className}` : ''}`} {...rest}>
      {children}
    </span>
  );
}

/**
 * Convenience for the common case: a raw server enum ("PENDING_PAYMENT",
 * "VERIFIED") plus the domain's tone mapper.
 */
export function StatusPill({ value, tone, fallback = '—', ...rest }) {
  if (!value) return <span className="muted small">{fallback}</span>;
  return (
    <Badge tone={tone} {...rest}>
      {statusLabel(value)}
    </Badge>
  );
}
