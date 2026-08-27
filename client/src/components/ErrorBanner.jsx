import Button from './Button';
import { IconAlertCircle } from './icons';

// Renders a normalized API error (see api/client.js's response interceptor).
// Gives a friendlier, specific message for the plan-gating error codes the
// backend uses so a locked-module attempt reads clearly instead of as a
// generic failure (assignment brief: "show a clear 'this needs a different
// plan' message rather than a generic error").
//
// This is the app's INLINE, persistent error mechanism — it sits next to the
// thing that failed and can offer Retry. Transient "that worked" feedback
// goes through useToast() instead; the two never report the same event (see
// context/ToastContext.jsx).
const FEATURE_MESSAGES = {
  FEATURE_NOT_AVAILABLE: 'Your current plan does not include this feature. Upgrade your plan to unlock it.',
  SUBSCRIPTION_REQUIRED: 'An active subscription is required for this action.',
};

export default function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  const message = FEATURE_MESSAGES[error.code] || error.message;

  return (
    <div className="banner banner-error" role="alert">
      <IconAlertCircle size={17} />
      <span className="banner-text">{message}</span>
      {onRetry && (
        <Button variant="link" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
