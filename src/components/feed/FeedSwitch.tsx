export type FeedTab = "foryou" | "community";

// Secondary navigation uses a quiet editorial rule, keeping it visibly subordinate to
// the primary World/Feed switch without reverting to a generic segmented pill.
export default function FeedSwitch({ tab, onChange }: { tab: FeedTab; onChange: (tab: FeedTab) => void }) {
  return (
    <div className="feed-switch" aria-label="Feed view">
      <button
        type="button"
        onClick={() => onChange("foryou")}
        aria-pressed={tab === "foryou"}
        className="feed-switch__button"
      >
        <span className="feed-switch__signal" aria-hidden />
        For You
      </button>
      <button
        type="button"
        onClick={() => onChange("community")}
        aria-pressed={tab === "community"}
        className="feed-switch__button"
      >
        <span className="feed-switch__signal" aria-hidden />
        Community
      </button>
    </div>
  );
}
