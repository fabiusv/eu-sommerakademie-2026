// Deliberately distinct from an individual Pin — a soft filled disc with a count,
// rather than a pile of overlapping dots. Size grows gently (sqrt, not linear) with
// count so a 60-event cluster doesn't dwarf the globe it sits on.
export default function ClusterMarker({ count }: { count: number }) {
  const size = Math.round(Math.min(42, Math.max(24, 16 + Math.sqrt(count) * 5)));
  return (
    <span
      className="flex items-center justify-center rounded-full border border-white/20 bg-[#0d1a3d]/85 font-semibold text-white shadow-[0_2px_12px_rgba(0,0,0,0.5)] backdrop-blur-sm transition-transform duration-150 ease-out group-hover:scale-[1.06]"
      style={{ width: size, height: size, fontSize: count > 99 ? 10 : 11.5 }}
    >
      {count}
    </span>
  );
}
