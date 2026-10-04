import type { Metadata } from "next";
import Header from "@/components/home/Header";
import Footer from "@/components/home/Footer";
import FloatingDock from "@/components/home/FloatingDock";
import { NavVisibilityProvider } from "@/components/home/NavVisibility";
import { HeroIntroProvider } from "@/components/home/HeroIntroProvider";
import EventsPage from "@/components/events/EventsPage";
import { getOpportunities } from "@/lib/api/opportunities";
import { toOpportunityListViewModel, type OpportunityListViewModel } from "@/lib/api/adapters/opportunity";
import { filterStateToApiQuery, parseFilterState } from "@/lib/api/filters";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = {
  title: "Events — Democratic Pulse",
  description:
    "Discover events, meetups, workshops, civic initiatives, volunteering, and cultural gatherings happening across Europe.",
};

const PAGE_SIZE = 9;

function toURLSearchParams(searchParams: { [key: string]: string | string[] | undefined }): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (value === undefined) continue;
    params.set(key, Array.isArray(value) ? (value[0] ?? "") : value);
  }
  return params;
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const resolvedSearchParams = await searchParams;
  const filters = parseFilterState(toURLSearchParams(resolvedSearchParams));

  let result: OpportunityListViewModel = { items: [], count: 0, limit: PAGE_SIZE, offset: 0 };
  let serverError: string | null = null;

  try {
    const page = await getOpportunities(filterStateToApiQuery(filters, { limit: PAGE_SIZE, offset: 0 }));
    result = toOpportunityListViewModel(page);
  } catch (error) {
    serverError =
      error instanceof ApiError
        ? error.message
        : "Something went wrong while loading events. Please try again shortly.";
  }

  return (
    <HeroIntroProvider instant>
      <NavVisibilityProvider>
        <Header />
        <main>
          <EventsPage
            key={JSON.stringify(filters)}
            initialFilters={filters}
            initialResult={result}
            serverError={serverError}
          />
        </main>
        <Footer />
        <FloatingDock />
      </NavVisibilityProvider>
    </HeroIntroProvider>
  );
}
