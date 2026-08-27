import { useContext } from 'react';
import { ToastContext } from '../context/ToastContext';

/**
 * `const toast = useToast()` -> `toast.success('Lead created')`,
 * `toast.error(...)`, `toast.info(...)`, `toast.dismiss(id)`.
 * See context/ToastContext.jsx for when a toast is the right mechanism and
 * when the error belongs inline in an <ErrorBanner> instead.
 */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
