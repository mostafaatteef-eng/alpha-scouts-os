/**
 * The shape of the screen that is coming, in the space it will take.
 *
 * A line of text that says "loading" tells the person to wait and nothing else; a spinner does the same with a moving
 * dot. The bands are the design system's own (`.as-skeleton` in patterns.css): one sweep, still under reduced motion,
 * no pulse. The label is for a screen reader — the bands say nothing out loud.
 */
export function SkeletonStack({ rows = 3, label }: { rows?: number; label: string }) {
  return (
    <div className="as-skeleton-stack" role="status" aria-busy="true">
      <span className="as-visually-hidden">{label}</span>
      <span className="as-skeleton as-skeleton--title" style={{ inlineSize: '38%' }} />
      {Array.from({ length: rows }, (_, index) => (
        <span key={index} className="as-skeleton as-skeleton--row" />
      ))}
    </div>
  );
}
