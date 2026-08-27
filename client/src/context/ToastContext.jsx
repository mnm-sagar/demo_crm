import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconAlertCircle, IconCheckCircle, IconInfo, IconX } from '../components/icons';

export const ToastContext = createContext(null);

const DEFAULT_DURATION = 4000;

const TONE_ICONS = {
  success: IconCheckCircle,
  error: IconAlertCircle,
  info: IconInfo,
};

/**
 * Transient confirmation of an action that succeeded — "Lead created",
 * "User deactivated". Before this the app mutated silently and you had to
 * infer from the table whether anything happened.
 *
 * Division of labour with <ErrorBanner>, so nothing is ever double-reported:
 *   ErrorBanner — the INLINE, persistent mechanism for form/field/load
 *                 errors, rendered next to the thing that failed and
 *                 offering Retry. Anything a user has to read and act on.
 *   toast       — the TRANSIENT confirmation that a fire-and-forget action
 *                 landed. `toast.error` is only for actions with no natural
 *                 inline home (a row-level toggle in a table), never
 *                 alongside a banner reporting the same failure.
 *
 * No dependency: a context + a fixed stack + CSS keyframes.
 */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback((tone, message, options = {}) => {
    const id = ++nextId.current;
    setToasts((prev) => [
      // Cap the stack — a burst of row actions shouldn't paper over the page.
      ...prev.slice(-3),
      { id, tone, message, duration: options.duration ?? DEFAULT_DURATION },
    ]);
    return id;
  }, []);

  const value = useMemo(
    () => ({
      success: (message, options) => push('success', message, options),
      error: (message, options) => push('error', message, options),
      info: (message, options) => push('info', message, options),
      dismiss,
    }),
    [push, dismiss]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-viewport" role="region" aria-label="Notifications">
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function Toast({ toast, onDismiss }) {
  const { id, tone, message, duration } = toast;

  useEffect(() => {
    if (!duration) return undefined;
    const timer = setTimeout(() => onDismiss(id), duration);
    return () => clearTimeout(timer);
  }, [id, duration, onDismiss]);

  const ToneIcon = TONE_ICONS[tone] || IconInfo;

  return (
    <div
      className={`toast toast-${tone}`}
      // An error is assertive so a screen reader interrupts for it; a
      // success confirmation politely waits its turn.
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
    >
      <span className="toast-icon" aria-hidden="true">
        <ToneIcon size={17} />
      </span>
      <span className="toast-message">{message}</span>
      <button type="button" className="toast-close" onClick={() => onDismiss(id)} aria-label="Dismiss notification">
        <IconX size={14} />
      </button>
    </div>
  );
}
