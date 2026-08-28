const TABS = [
  { id: "events", label: "Events" },
  { id: "news", label: "News" },
  { id: "institutions", label: "Institutions" },
] as const;

export type ExploreTab = (typeof TABS)[number]["id"];

export default function ExploreTopNav({
  active,
  onChange,
  counts,
}: {
  active: ExploreTab;
  onChange: (tab: ExploreTab) => void;
  counts: Record<ExploreTab, number>;
}) {
  return (
    <nav aria-label="Explore sections" className="explore-bottom-tabs">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          aria-current={active === tab.id ? "page" : undefined}
          className="explore-bottom-tab"
          data-active={active === tab.id}
        >
          <span>{tab.label}</span>
          <span className="explore-bottom-tab-count" aria-label={`${counts[tab.id]} items`}>
            {String(counts[tab.id]).padStart(2, "0")}
          </span>
        </button>
      ))}
    </nav>
  );
}
