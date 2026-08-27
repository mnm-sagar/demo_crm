import { useEffect } from 'react';
import Button from './Button';
import { IconX } from './icons';

/**
 * Generic slide-in side drawer (CLAUDE.md Part C). Presentation-only — it
 * knows nothing about leads/users/routing. The route that renders one of
 * these is responsible for deciding what `onClose` does (in this app,
 * always `navigate('/leads')` / `navigate('/users')` so the URL falls back
 * to the parent list — see LeadNewPage/LeadDetailPage/UserNewPage/
 * UserDetailPage).
 *
 * No portal: a fixed-position overlay renders correctly regardless of where
 * in the DOM tree it mounts, and the app doesn't need to escape any
 * transformed/overflow-hidden ancestor, so createPortal would add
 * indirection without benefit here.
 */
export default function Drawer({ title, subtitle, onClose, children, width = 480, headerActions }) {
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKeyDown);

    // Prevent the list page behind the drawer from scrolling while it's open.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  // Click-outside-to-close: only fires when the mousedown actually landed on
  // the backdrop itself, not something inside the panel that bubbled up.
  function handleOverlayMouseDown(e) {
    if (e.target === e.currentTarget) onClose();
  }

  return (
    <div className="drawer-overlay" onMouseDown={handleOverlayMouseDown}>
      <div
        className="drawer-panel"
        style={{ '--drawer-width': typeof width === 'number' ? `${width}px` : width }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="drawer-header">
          <div className="drawer-header-text">
            <h2 className="drawer-title">{title}</h2>
            {subtitle && <p className="drawer-subtitle">{subtitle}</p>}
          </div>
          <div className="drawer-header-actions">
            {headerActions}
            <Button variant="ghost" iconOnly onClick={onClose} aria-label="Close" title="Close">
              <IconX size={16} />
            </Button>
          </div>
        </div>
        <div className="drawer-body">{children}</div>
      </div>
    </div>
  );
}
