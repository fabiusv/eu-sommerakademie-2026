"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  DEFAULT_FILTER_STATE,
  KIND_FILTER_OPTIONS,
  LANGUAGE_FILTER_OPTIONS,
  PARTICIPATION_MODE_FILTER_OPTIONS,
  WHEN_FILTER_OPTIONS,
  filterStateToApiQuery,
  filterStateToSearchString,
  opportunityQueryToSearchParams,
  type OpportunityFilterState,
} from "@/lib/api/filters";
import { toOpportunityListViewModel, type OpportunityListViewModel, type OpportunityViewModel } from "@/lib/api/adapters/opportunity";

const PAGE_SIZE = 9;
const TEXT_COMMIT_DELAY_MS = 450;

export type ActiveChip = { key: keyof OpportunityFilterState; label: string };

function labelFor<T extends string>(options: { id: T; label: string }[], id: T): string {
  return options.find((option) => option.id === id)?.label ?? id;
}

export function useEventFilters({
  initialFilters,
  initialResult,
}: {
  initialFilters: OpportunityFilterState;
  initialResult: OpportunityListViewModel;
}) {
  const router = useRouter();
  const pathname = usePathname();

  const [filters, setFiltersState] = useState(initialFilters);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (commitTimer.current) clearTimeout(commitTimer.current);
    };
  }, []);

  const navigate = useCallback(
    (next: OpportunityFilterState) => {
      router.push(`${pathname}${filterStateToSearchString(next)}`, { scroll: false });
    },
    [router, pathname]
  );

  // Popovers/switches are discrete picks and navigate immediately (triggering a fresh
  // server-side fetch with the new filters). Free-text fields (search query,
  // country, city) debounce instead — navigating on every keystroke would spam the
  // backend with a request per character.
  function setFilter<K extends keyof OpportunityFilterState>(
    key: K,
    value: OpportunityFilterState[K],
    fieldOptions: { debounce?: boolean } = {}
  ) {
    // Router navigation must not happen inside the setState updater (React
    // warns — and it's genuinely unsafe — about triggering another
    // component's update while rendering this one). Compute `next` from the
    // current state first, then commit the state update and the navigation
    // as two separate, sequential calls in this event handler.
    const next = { ...filters, [key]: value };
    setFiltersState(next);
    if (commitTimer.current) clearTimeout(commitTimer.current);
    if (fieldOptions.debounce) {
      commitTimer.current = setTimeout(() => navigate(next), TEXT_COMMIT_DELAY_MS);
    } else {
      navigate(next);
    }
  }

  function clearFilters() {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    setFiltersState(DEFAULT_FILTER_STATE);
    navigate(DEFAULT_FILTER_STATE);
  }

  const isDefaultFilters = useMemo(
    () => JSON.stringify(filters) === JSON.stringify(DEFAULT_FILTER_STATE),
    [filters]
  );

  const activeChips: ActiveChip[] = useMemo(() => {
    const chips: ActiveChip[] = [];
    if (filters.when !== DEFAULT_FILTER_STATE.when) chips.push({ key: "when", label: labelFor(WHEN_FILTER_OPTIONS, filters.when) });
    if (filters.mode !== DEFAULT_FILTER_STATE.mode) chips.push({ key: "mode", label: labelFor(PARTICIPATION_MODE_FILTER_OPTIONS, filters.mode) });
    if (filters.kind !== DEFAULT_FILTER_STATE.kind) chips.push({ key: "kind", label: labelFor(KIND_FILTER_OPTIONS, filters.kind) });
    if (filters.lang !== DEFAULT_FILTER_STATE.lang) chips.push({ key: "lang", label: labelFor(LANGUAGE_FILTER_OPTIONS, filters.lang) });
    if (filters.country) chips.push({ key: "country", label: `Country: ${filters.country}` });
    if (filters.city) chips.push({ key: "city", label: `City: ${filters.city}` });
    if (filters.ended) chips.push({ key: "ended", label: "Ended" });
    return chips;
  }, [filters]);

  function removeChip(key: keyof OpportunityFilterState) {
    setFilter(key, DEFAULT_FILTER_STATE[key]);
  }

  // Server-rendered first page, extended client-side via the same-origin BFF proxy
  // (no CORS dependency — see src/app/api/opportunities/route.ts).
  const [items, setItems] = useState<OpportunityViewModel[]>(initialResult.items);
  const [count, setCount] = useState(initialResult.count);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const hasMore = items.length < count;

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const query = filterStateToApiQuery(filters, { limit: PAGE_SIZE, offset: items.length });
      const response = await fetch(`/api/opportunities?${opportunityQueryToSearchParams(query).toString()}`);
      if (!response.ok) throw new Error(`load-more failed with ${response.status}`);
      const page = await response.json();
      const mapped = toOpportunityListViewModel(page);
      setItems((prev) => [...prev, ...mapped.items]);
      setCount(mapped.count);
    } catch {
      setLoadMoreError("Couldn't load more opportunities. Please try again.");
    } finally {
      setLoadingMore(false);
    }
  }

  const [savedIds, setSavedIds] = useState<Set<number>>(new Set());
  function toggleSaved(id: number) {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return {
    filters,
    setFilter,
    clearFilters,
    isDefaultFilters,
    activeChips,
    removeChip,
    hasActiveFilters: activeChips.length > 0,
    items,
    totalCount: count,
    hasMore,
    loadMore,
    loadingMore,
    loadMoreError,
    savedIds,
    toggleSaved,
  };
}

export type UseEventFilters = ReturnType<typeof useEventFilters>;
