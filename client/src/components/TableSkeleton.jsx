/**
 * Placeholder rows rendered into a real <tbody> while a table's data is in
 * flight, so the table keeps its actual header/column layout and nothing
 * jumps when the rows land (a bare <Spinner /> collapsed the page to a
 * single line and then re-expanded it).
 *
 * Render it INSIDE the page's own <table>, and put `aria-busy` on that
 * table — the rows themselves are aria-hidden decoration.
 *
 * @param {number} rows     how many placeholder rows (match the page size
 *                          you actually expect, not the max)
 * @param {number|Array<{width?: string, className?: string}>} columns
 *                          column count, or per-column widths/classNames to
 *                          mirror the real row's alignment
 */
export default function TableSkeleton({ rows = 6, columns = 5 }) {
  const cols = typeof columns === 'number' ? Array.from({ length: columns }, () => ({})) : columns;

  return (
    <>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <tr key={rowIndex} className="skeleton-row" aria-hidden="true">
          {cols.map((col, colIndex) => (
            <td key={colIndex} className={col.className}>
              <span
                className="skeleton-bar"
                style={{
                  width: col.width || '70%',
                  // Stagger the shimmer down the table so it reads as one
                  // sweep rather than every cell pulsing in lockstep.
                  animationDelay: `${rowIndex * 90}ms`,
                }}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
