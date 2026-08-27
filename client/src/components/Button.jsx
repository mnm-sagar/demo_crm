import { forwardRef } from 'react';

/**
 * The single button primitive for the whole app.
 *
 * Before this there were five overlapping ways to render a clickable
 * action (`button-link`, `link-button`, `link-button.danger`,
 * `button.secondary`, and a global `button:not(...)` catch-all that made
 * every unclassed <button> primary). That catch-all is gone — every action
 * now opts in explicitly to `.btn` + exactly one variant:
 *
 *   primary      filled violet   the one main action of a view/form
 *   secondary    outlined        the alternative beside a primary (Cancel)
 *   ghost        transparent     low-emphasis toolbar/row action
 *   ghost-danger transparent     low-emphasis DESTRUCTIVE row action
 *   danger       filled red      a confirmed destructive action
 *   link         text only       inline in prose, reads as a link
 *
 * Modifiers: `size="sm"` (compact — table rows, pagination), `iconOnly`
 * (square; the caller MUST pass aria-label), `block` (full width).
 *
 * `loading` shows an in-button spinner AND disables the control, so async
 * submits stop having to swap their own label text to communicate state
 * (the label stays put, which also keeps the button from resizing
 * mid-request).
 *
 * A <Link> that should read as a button uses `buttonClass(...)` rather than
 * this component, so router links keep their real anchor semantics.
 */

export function buttonClass({ variant = 'primary', size, block, iconOnly, className } = {}) {
  return [
    'btn',
    `btn-${variant}`,
    size && size !== 'md' ? `btn-${size}` : null,
    block ? 'btn-block' : null,
    iconOnly ? 'btn-icon' : null,
    className,
  ]
    .filter(Boolean)
    .join(' ');
}

// forwardRef so callers can move focus to a specific button — ConfirmDialog
// focuses Cancel on open, which is the whole point of a destructive prompt.
const Button = forwardRef(function Button(
  {
    variant = 'primary',
    size,
    block = false,
    iconOnly = false,
    loading = false,
    disabled = false,
    className,
    type = 'button',
    children,
    ...rest
  },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass({ variant, size, block, iconOnly, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <span className="btn-spinner" aria-hidden="true" />}
      {/* An icon-only button has no room for a spinner NEXT to its glyph —
          the spinner replaces it for the duration instead of squeezing two
          marks into a fixed square. */}
      {iconOnly && loading ? null : children}
    </button>
  );
});

export default Button;
