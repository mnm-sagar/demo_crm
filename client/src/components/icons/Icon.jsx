/**
 * Shared SVG shell for every hand-authored icon in this app (no icon
 * library dependency — CLAUDE.md/§Part B). Every icon in icons/index.jsx
 * renders through this so stroke width, caps, and viewBox stay identical
 * across the whole set.
 */
export default function Icon({ size = 18, strokeWidth = 1.75, className, children, ...rest }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `icon ${className}` : 'icon'}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}
