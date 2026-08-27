import { useEffect, useRef } from 'react';
import Button from './Button';
import { IconAlertTriangle } from './icons';

const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Styled replacement for window.confirm() on destructive actions (lead
 * delete, user delete). Native dialogs can't be styled, can't carry the
 * app's language, and look like a browser bug in a screenshot.
 *
 * Same visual/interaction contract as <Drawer>: dimmed backdrop, Escape to
 * cancel, click-outside to cancel, aria-modal.
 *
 * Two details that matter for a destructive prompt specifically:
 *  - CANCEL takes initial focus, not Confirm, so a stray Enter/Space on an
 *    unread dialog is the safe outcome.
 *  - Escape is handled in the CAPTURE phase and stops propagation. These
 *    dialogs open from inside a <Drawer>, whose own Escape handler is a
 *    bubble-phase listener on `document`; without capturing first, one
 *    Escape would both cancel the delete AND close the drawer behind it.
 *
 * `busy` keeps the dialog open with a spinner in the confirm button while
 * the request is in flight, so the row doesn't vanish before the server has
 * actually agreed.
 */
export default function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const panelRef = useRef(null);
  const cancelRef = useRef(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    cancelRef.current?.focus();

    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;

      // Keep Tab inside the dialog — otherwise focus walks off into the
      // list/drawer behind the backdrop, which is inert to the eye but not
      // to the keyboard.
      const focusable = Array.from(panelRef.current.querySelectorAll(FOCUSABLE));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown, true);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, [onCancel]);

  function handleBackdropMouseDown(e) {
    if (e.target === e.currentTarget && !busy) onCancel();
  }

  return (
    <div className="confirm-overlay" onMouseDown={handleBackdropMouseDown}>
      <div
        className="confirm-panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={message ? 'confirm-dialog-message' : undefined}
        ref={panelRef}
      >
        <div className="confirm-body">
          <span className={`confirm-icon confirm-icon-${variant}`}>
            <IconAlertTriangle size={20} />
          </span>
          <div className="confirm-text">
            <h2 className="confirm-title" id="confirm-dialog-title">
              {title}
            </h2>
            {message && (
              <p className="confirm-message" id="confirm-dialog-message">
                {message}
              </p>
            )}
          </div>
        </div>

        <div className="confirm-actions">
          <Button variant="secondary" onClick={onCancel} disabled={busy} ref={cancelRef}>
            {cancelLabel}
          </Button>
          <Button variant={variant} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
