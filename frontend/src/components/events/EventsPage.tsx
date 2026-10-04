"use client";

import { useRef, useState } from "react";
import Container from "@/components/home/Container";
import { useHeroIntro } from "@/components/home/HeroIntroProvider";
import type { OpportunityFilterState } from "@/lib/api/filters";
import type { OpportunityListViewModel } from "@/lib/api/adapters/opportunity";
import EventSearch from "./EventSearch";
import EventFilterBar from "./EventFilterBar";
import ActiveFilters from "./ActiveFilters";
import EventsResultsHeader from "./EventsResultsHeader";
import EventCard from "./EventCard";
import EmptyState from "./EmptyState";
import BackendUnavailable from "./BackendUnavailable";
import MobileFilters from "./MobileFilters";
import { useEventFilters } from "./useEventFilters";

export default function EventsPage({
  initialFilters,
  initialResult,
  serverError,
}: {
  initialFilters: OpportunityFilterState;
  initialResult: OpportunityListViewModel;
  serverError: string | null;
}) {
  const { headlineVisible, copyVisible, ctaVisible } = useHeroIntro();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const mobileFiltersTriggerRef = useRef<HTMLButtonElement>(null);

  const {
    filters,
    setFilter,
    clearFilters,
    activeChips,
    removeChip,
    items,
    totalCount,
    hasMore,
    loadMore,
    loadingMore,
    loadMoreError,
    savedIds,
    toggleSaved,
  } = useEventFilters({ initialFilters, initialResult });

  const isEmpty = !serverError && totalCount === 0;

  return (
    <>
      <section id="hero" className="bg-page pt-10 pb-8 lg:pt-16 lg:pb-10">
        <Container>
          <p
            className={`hero-intro-fade text-[13px] font-semibold tracking-[0.08em] text-eu-blue uppercase ${
              headlineVisible ? "hero-intro-fade-visible" : ""
            }`}
          >
            Events across Europe
          </p>
          <h1
            style={{ transitionDelay: "40ms" }}
            className={`hero-intro-fade mt-4 max-w-2xl text-[34px] font-semibold leading-[1.1] tracking-tight text-ink sm:text-[42px] lg:text-[clamp(48px,calc(1.43vw_+_31px),64px)] ${
              headlineVisible ? "hero-intro-fade-visible" : ""
            }`}
          >
            Find something worth showing up for.
          </h1>
          <p
            className={`hero-intro-fade mt-5 max-w-[540px] text-[16px] leading-relaxed text-ink-secondary lg:text-[clamp(17px,calc(0.18vw_+_14.4px),19px)] ${
              copyVisible ? "hero-intro-fade-visible" : ""
            }`}
          >
            Meetups, workshops, civic initiatives, volunteering, and cultural gatherings — find
            what&rsquo;s happening near you or across the continent.
          </p>

          <div className={`hero-intro-fade mt-8 lg:mt-10 ${ctaVisible ? "hero-intro-fade-visible" : ""}`}>
            <EventSearch value={filters.q} onChange={(value) => setFilter("q", value, { debounce: true })} />
          </div>
        </Container>
      </section>

      <section className="bg-page pb-24 lg:pb-32">
        <Container>
          {/* relative z-10: `.hero-intro-fade-visible`'s `transform` makes this and the
              results section below each their own stacking context — without an explicit
              z-index here, the later (results) one would win paint/hit-test order for any
              overlap, silently swallowing clicks on this section's filter popovers. */}
          <div
            className={`hero-intro-fade relative z-10 flex flex-col gap-4 ${ctaVisible ? "hero-intro-fade-visible" : ""}`}
            style={{ transitionDelay: "80ms" }}
          >
            <EventFilterBar
              filters={filters}
              setFilter={setFilter}
              onOpenMobileFilters={() => setMobileFiltersOpen(true)}
              mobileTriggerRef={mobileFiltersTriggerRef}
            />
            <ActiveFilters chips={activeChips} onRemove={removeChip} onClearAll={clearFilters} />
          </div>

          <div
            className={`hero-intro-fade ${ctaVisible ? "hero-intro-fade-visible" : ""}`}
            style={{ transitionDelay: "160ms" }}
          >
            <div className="mt-8 border-t border-line pt-6 lg:mt-10 lg:pt-8">
              <EventsResultsHeader count={totalCount} />
            </div>

            {serverError ? (
              <div className="mt-8 lg:mt-10">
                <BackendUnavailable message={serverError} />
              </div>
            ) : isEmpty ? (
              <EmptyState onClear={clearFilters} />
            ) : (
              <div className="mt-8 lg:mt-10">
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-[clamp(24px,calc(0.71vw_+_13.7px),32px)]">
                  {items.map((opportunity, i) => (
                    <EventCard
                      key={opportunity.id}
                      opportunity={opportunity}
                      index={i}
                      saved={savedIds.has(opportunity.id)}
                      onToggleSave={toggleSaved}
                    />
                  ))}
                </div>

                {loadMoreError && (
                  <p role="alert" className="mt-6 text-center text-[14px] text-ink-secondary">
                    {loadMoreError}
                  </p>
                )}

                {hasMore && (
                  <div className="mt-10 flex justify-center lg:mt-14">
                    <button
                      type="button"
                      onClick={loadMore}
                      disabled={loadingMore}
                      className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-7 py-3.5 text-[14px] font-medium text-ink transition-all hover:border-eu-blue/40 hover:text-eu-blue disabled:cursor-wait disabled:opacity-60"
                    >
                      {loadingMore ? "Loading…" : "Load more events"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </Container>
      </section>

      <MobileFilters
        open={mobileFiltersOpen}
        onClose={() => setMobileFiltersOpen(false)}
        filters={filters}
        setFilter={setFilter}
        clearFilters={clearFilters}
        resultCount={totalCount}
        triggerRef={mobileFiltersTriggerRef}
      />
    </>
  );
}
