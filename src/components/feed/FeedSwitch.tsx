export type FeedTab = "foryou" | "community";

// Deliberately a different visual language from the WORLD/FEED text switch above it —
// a small filled-pill segmented control — so the two-level hierarchy (major surface vs
// feed sub-mode) reads without needing two stacked tab bars (Phase 3 brief §16).
export default function FeedSwitch({ tab, onChange }: { tab: FeedTab; onChange: (tab: FeedTab) => void }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 p-1">
      <button
        type="button"
        onClick={() => onChange("foryou")}
        aria-pressed={tab === "foryou"}
        className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors ${
          tab === "foryou" ? "bg-white text-[#05060d]" : "text-white/60 hover:text-white"
        }`}
      >
        For You
      </button>
      <button
        type="button"
        onClick={() => onChange("community")}
        aria-pressed={tab === "community"}
        className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors ${
          tab === "community" ? "bg-white text-[#05060d]" : "text-white/60 hover:text-white"
        }`}
      >
        Community
      </button>
    </div>
  );
}
