import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Header from "@/components/home/Header";
import Footer from "@/components/home/Footer";
import FloatingDock from "@/components/home/FloatingDock";
import { NavVisibilityProvider } from "@/components/home/NavVisibility";
import { HeroIntroProvider } from "@/components/home/HeroIntroProvider";
import OpportunityDetail from "@/components/events/OpportunityDetail";
import BackendUnavailable from "@/components/events/BackendUnavailable";
import Container from "@/components/home/Container";
import { getOpportunity } from "@/lib/api/opportunities";
import { toOpportunityViewModel } from "@/lib/api/adapters/opportunity";
import { ApiError } from "@/lib/api/errors";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId)) return { title: "Event — Democratic Pulse" };

  try {
    const dto = await getOpportunity(numericId);
    if (!dto) return { title: "Event — Democratic Pulse" };
    // Uses the same summary -> truncated-description fallback as the rest of
    // the UI (toOpportunityViewModel) rather than the raw DTO's `summary`
    // field directly - the live backend has been observed returning `summary:
    // null` for every record, which would otherwise leave every event page
    // without a description meta tag.
    const opportunity = toOpportunityViewModel(dto);
    const description = opportunity.summaryText
      ? `${opportunity.summaryText} — ${opportunity.whenLabel}, ${opportunity.locationLabel}.`
      : undefined;
    return {
      title: `${opportunity.title} — Democratic Pulse`,
      description,
    };
  } catch {
    return { title: "Event — Democratic Pulse" };
  }
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) notFound();

  let opportunityDTO;
  let serverError: string | null = null;
  try {
    opportunityDTO = await getOpportunity(numericId);
  } catch (error) {
    serverError =
      error instanceof ApiError ? error.message : "Something went wrong while loading this event. Please try again shortly.";
  }

  if (serverError) {
    return (
      <HeroIntroProvider instant>
        <NavVisibilityProvider>
          <Header />
          <main>
            <section className="bg-page py-16 lg:py-24">
              <Container>
                <BackendUnavailable message={serverError} />
              </Container>
            </section>
          </main>
          <Footer />
          <FloatingDock />
        </NavVisibilityProvider>
      </HeroIntroProvider>
    );
  }

  if (!opportunityDTO) notFound();

  const opportunity = toOpportunityViewModel(opportunityDTO);

  return (
    <HeroIntroProvider instant>
      <NavVisibilityProvider>
        <Header />
        <main>
          <OpportunityDetail opportunity={opportunity} />
        </main>
        <Footer />
        <FloatingDock />
      </NavVisibilityProvider>
    </HeroIntroProvider>
  );
}
