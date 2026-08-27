/**
 * The "*" beside a required field label.
 *
 * A real element rather than a "*" typed into the label string, so (a) it's
 * styled once in one place instead of inheriting the label's colour, and
 * (b) it's aria-hidden with a spoken equivalent — the input's own `required`
 * attribute is what actually announces the requirement, so reading a bare
 * asterisk aloud would just be noise.
 */
export default function RequiredMark() {
  return (
    <>
      <span className="required-marker" aria-hidden="true">
        *
      </span>
      <span className="sr-only"> (required)</span>
    </>
  );
}
