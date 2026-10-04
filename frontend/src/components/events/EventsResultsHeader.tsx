import { GridIcon, MapPinIcon } from "./icons";

// No sort control here on purpose: the backend has no `sort`/`ordering`
// query parameter (docs/backend-integration.md §10) — its default order is a
// fixed, deterministic rule (ongoing first, then upcoming by start date).
// A "Most popular"/"Recently added" picker would look functional without
// being able to change anything, which is exactly what we're told not to ship.
export default function EventsResultsHeader({ count }: { count: number }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <p className="text-[14.5px] font-medium text-ink-secondary lg:text-[15px]">
        <span className="font-semibold text-ink">{count}</span> {count === 1 ? "event" : "events"}
      </p>

      <div className="hidden items-center gap-3 lg:flex">
        <div
          role="group"
          aria-label="Layout"
          className="flex items-center gap-0.5 rounded-full border border-line bg-surface p-1"
        >
          <span className="flex items-center gap-1.5 rounded-full bg-page-secondary px-3.5 py-2 text-[13px] font-medium text-ink">
            <GridIcon />
            Grid
          </span>
          <span
            aria-disabled
            title="Map view is coming soon"
            className="flex cursor-not-allowed items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium text-ink-muted/70"
          >
            <MapPinIcon />
            Map
          </span>
        </div>
      </div>
    </div>
  );
}
