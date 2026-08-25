"use client";

import { useState } from "react";
import FilterPopover from "./FilterPopover";
import MoreFiltersDrawer from "./MoreFiltersDrawer";
import { FiltersIcon } from "./icons";
import {
  DEFAULT_FILTER_STATE,
  KIND_FILTER_OPTIONS,
  LANGUAGE_FILTER_OPTIONS,
  PARTICIPATION_MODE_FILTER_OPTIONS,
  WHEN_FILTER_OPTIONS,
  type OpportunityFilterState,
} from "@/lib/api/filters";

type PrimaryKey = "when" | "mode" | "kind" | "lang" | null;

export default function EventFilterBar({
  filters,
  setFilter,
  onOpenMobileFilters,
}: {
  filters: OpportunityFilterState;
  setFilter: <K extends keyof OpportunityFilterState>(key: K, value: OpportunityFilterState[K]) => void;
  onOpenMobileFilters: () => void;
}) {
  const [openKey, setOpenKey] = useState<PrimaryKey>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  const moreCount = [filters.country, filters.city, filters.ended].filter(Boolean).length;
  const anyPrimaryActive =
    filters.when !== DEFAULT_FILTER_STATE.when ||
    filters.mode !== DEFAULT_FILTER_STATE.mode ||
    filters.kind !== DEFAULT_FILTER_STATE.kind ||
    filters.lang !== DEFAULT_FILTER_STATE.lang;

  return (
    <>
      <div className="hidden flex-wrap items-center gap-2.5 lg:flex">
        <FilterPopover
          label="When"
          options={WHEN_FILTER_OPTIONS}
          value={filters.when}
          onChange={(v) => setFilter("when", v)}
          open={openKey === "when"}
          onOpenChange={(o) => setOpenKey(o ? "when" : null)}
          active={filters.when !== DEFAULT_FILTER_STATE.when}
        />
        <FilterPopover
          label="Format"
          options={PARTICIPATION_MODE_FILTER_OPTIONS}
          value={filters.mode}
          onChange={(v) => setFilter("mode", v)}
          open={openKey === "mode"}
          onOpenChange={(o) => setOpenKey(o ? "mode" : null)}
          active={filters.mode !== DEFAULT_FILTER_STATE.mode}
        />
        <FilterPopover
          label="Kind"
          options={KIND_FILTER_OPTIONS}
          value={filters.kind}
          onChange={(v) => setFilter("kind", v)}
          open={openKey === "kind"}
          onOpenChange={(o) => setOpenKey(o ? "kind" : null)}
          active={filters.kind !== DEFAULT_FILTER_STATE.kind}
        />
        <FilterPopover
          label="Language"
          options={LANGUAGE_FILTER_OPTIONS}
          value={filters.lang}
          onChange={(v) => setFilter("lang", v)}
          open={openKey === "lang"}
          onOpenChange={(o) => setOpenKey(o ? "lang" : null)}
          active={filters.lang !== DEFAULT_FILTER_STATE.lang}
        />

        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className={`flex items-center gap-2 rounded-full border px-4 py-2.5 text-[13.5px] font-medium transition-colors ${
            moreCount > 0
              ? "border-eu-blue/30 bg-eu-blue/[0.06] text-eu-blue"
              : "border-line bg-surface text-ink-secondary hover:border-eu-blue/30 hover:text-eu-blue"
          }`}
        >
          More filters
          {moreCount > 0 && (
            <span className="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-eu-blue text-[10px] font-semibold text-white">
              {moreCount}
            </span>
          )}
        </button>
      </div>

      <div className="flex items-center gap-2.5 lg:hidden">
        <button
          type="button"
          onClick={onOpenMobileFilters}
          className={`flex flex-1 items-center justify-center gap-2 rounded-full border px-4 py-3 text-[14px] font-medium transition-colors ${
            anyPrimaryActive || moreCount > 0
              ? "border-eu-blue/30 bg-eu-blue/[0.06] text-eu-blue"
              : "border-line bg-surface text-ink-secondary"
          }`}
        >
          <FiltersIcon />
          Filters
          {(anyPrimaryActive || moreCount > 0) && <span className="size-1.5 rounded-full bg-eu-yellow" />}
        </button>
      </div>

      <MoreFiltersDrawer open={moreOpen} onClose={() => setMoreOpen(false)} filters={filters} setFilter={setFilter} />
    </>
  );
}
