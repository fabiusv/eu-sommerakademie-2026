// A compact civic "signal" built from the same core-and-orbit geometry as PulseMark.
// Gold remains reserved for selection; normal and hover states use the shared cobalt
// accent without introducing map-pin or neon-globe conventions.
export default function Pin({ selected }: { selected: boolean }) {
  return (
    <span className={`world-pin ${selected ? "world-pin--selected" : ""}`}>
      <span className="world-pin__orbit" aria-hidden />
      <span className="world-pin__core" aria-hidden />
    </span>
  );
}
