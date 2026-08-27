/**
 * Real spinner (this used to render the literal text "Loading…" and nothing
 * else). Pure CSS keyframes — no animation library, and the ring degrades to
 * a static dashed circle under `prefers-reduced-motion` (see index.css).
 *
 * For table-shaped content prefer <TableSkeleton>, which holds the real
 * column layout while data loads instead of collapsing the page and then
 * jumping when it lands. This component is for everything else: drawers
 * mid-load, the full-page session bootstrap, inline card sections.
 */
export default function Spinner({ label = 'Loading…', size = 20, inline = false }) {
  return (
    <div className={inline ? 'spinner spinner-inline' : 'spinner'} role="status">
      <span className="spinner-ring" style={{ '--spinner-size': `${size}px` }} aria-hidden="true" />
      {label ? <span className="spinner-label">{label}</span> : <span className="sr-only">Loading</span>}
    </div>
  );
}
