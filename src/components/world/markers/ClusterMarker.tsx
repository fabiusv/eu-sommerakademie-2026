// Deliberately distinct from an individual Pin — a soft filled disc with a count,
// rather than a pile of overlapping dots. Size grows gently (sqrt, not linear) with
// count so a 60-event cluster doesn't dwarf the globe it sits on.
export default function ClusterMarker({ count }: { count: number }) {
  const size = Math.round(Math.min(40, Math.max(27, 19 + Math.sqrt(count) * 4.25)));
  return (
    <span
      className="world-cluster"
      style={{ "--marker-size": `${size}px`, fontSize: count > 99 ? 9.5 : 11 } as React.CSSProperties}
    >
      <span className="world-cluster__orbit" aria-hidden />
      <span className="world-cluster__count">{count}</span>
      <span className="world-cluster__signal" aria-hidden />
    </span>
  );
}
