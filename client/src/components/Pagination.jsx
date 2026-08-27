import Button from './Button';

export default function Pagination({ pagination, onPageChange }) {
  if (!pagination) return null;
  const { page, pages, total } = pagination;
  if (!pages || pages <= 1) return null;

  return (
    <nav className="pagination" aria-label="Pagination">
      <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        Previous
      </Button>
      {/* aria-live so a screen reader hears where it landed after paging —
          the table itself gives no spoken cue that anything changed. */}
      <span className="pagination-status" aria-live="polite">
        Page {page} of {pages} · {total} total
      </span>
      <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>
        Next
      </Button>
    </nav>
  );
}
