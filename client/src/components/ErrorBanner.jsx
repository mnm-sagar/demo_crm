// Renders a normalized API error (see api/client.js's response interceptor).
// Gives a friendlier, specific message for the plan-gating error codes the
// backend uses so a locked-module attempt reads clearly instead of as a
// generic failure (assignment brief: "show a clear 'this needs a different
// plan' message rather than a generic error").
const FEATURE_MESSAGES = {
  FEATURE_NOT_AVAILABLE: 'Your current plan does not include this feature. Upgrade your plan to unlock it.',
  SUBSCRIPTION_REQUIRED: 'An active subscription is required for this action.',
};

export default function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  const message = FEATURE_MESSAGES[error.code] || error.message;

  return (
    <div className="banner banner-error" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="link-button" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}
