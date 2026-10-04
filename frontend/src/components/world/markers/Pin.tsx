// Layered premium marker — halo (interaction/glow), ring (white frame), core
// (solid indigo circle with an off-center glint), editorial/architectural
// rather than a stock map-pin teardrop.
export default function Pin({ selected }: { selected: boolean }) {
  return (
    <span className={`explore-marker ${selected ? "explore-marker--selected" : ""}`}>
      <span className="explore-marker__halo" aria-hidden />
      <span className="explore-marker__ring" aria-hidden>
        <span className="explore-marker__core" aria-hidden />
      </span>
    </span>
  );
}
