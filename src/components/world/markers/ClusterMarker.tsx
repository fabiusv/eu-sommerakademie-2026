// Same layered marker as an individual Pin, sized up slightly with a count badge at
// the corner — deliberately restrained rather than a big filled disc, so a dense area
// still reads as "the same marker language, just more of it."
export default function ClusterMarker({ count }: { count: number }) {
  const size = Math.round(Math.min(42, Math.max(30, 28 + Math.sqrt(count) * 3.2)));
  return (
    <span className="explore-marker explore-marker--cluster" style={{ "--marker-size": `${size}px` } as React.CSSProperties}>
      <span className="explore-marker__halo" aria-hidden />
      <span className="explore-marker__ring" aria-hidden>
        <span className="explore-marker__core" aria-hidden />
      </span>
      <span className="explore-marker__count">{count}</span>
    </span>
  );
}
