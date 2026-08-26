// Distinctive Democratic Pulse marker — a restrained dot, not a Google Maps teardrop,
// a glowing sphere, or a neon crypto-dot. White core (reads on both the pale land tone
// and the dark ocean tone from Globe.tsx) with a dark ring for edge contrast; the
// selected state is the one place brand gold appears, kept rare on purpose.
export default function Pin({ selected }: { selected: boolean }) {
  return (
    <span className="relative flex size-5 items-center justify-center">
      {selected && (
        <span className="absolute size-5 animate-[pin-pop_0.32s_ease-out] rounded-full bg-[#ffcc00]/25 motion-reduce:hidden" />
      )}
      <span
        className={`block rounded-full ring-1 transition-all duration-150 ease-out ${
          selected
            ? "size-3 bg-[#ffcc00] shadow-[0_1px_5px_rgba(0,0,0,0.55)] ring-[#0a1128]/70"
            : "size-2 bg-white shadow-[0_1px_4px_rgba(0,0,0,0.5)] ring-[#0a1128]/60 group-hover:size-2.5 group-hover:bg-[#eef2ff]"
        }`}
      />
    </span>
  );
}
