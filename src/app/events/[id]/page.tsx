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
    const opportunity = await getOpportunity(numericId);
    if (!opportunity) return { title: "Event — Democratic Pulse" };
    return {
      title: `${opportunity.title} — Democratic Pulse`,
      description: opportunity.summary || undefined,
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
