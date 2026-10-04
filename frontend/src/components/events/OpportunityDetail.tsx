import Link from "next/link";
import Container from "@/components/home/Container";
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import EventArt from "./EventArt";
import { ArrowIcon, MapPinIcon } from "./icons";

export default function OpportunityDetail({ opportunity }: { opportunity: OpportunityViewModel }) {
  return (
    <section className="bg-page pb-24 lg:pb-32">
      <Container>
        <div className="pt-8 lg:pt-12">
          <Link
            href="/events"
            className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-muted transition-colors hover:text-eu-blue"
          >
            <ArrowIcon className="size-3 rotate-180" />
            Back to events
          </Link>
        </div>

        <div className="relative mt-6 min-h-[280px] overflow-hidden rounded-3xl shadow-card lg:min-h-[360px]">
          <EventArt
            kind={opportunity.kind}
            imageUrl={opportunity.imageUrl}
            index={0}
            featured
            className="absolute inset-0"
            alt={opportunity.imageUrl ? `Cover image for ${opportunity.title}` : ""}
          />
        </div>

        <div className="mt-8 grid grid-cols-1 gap-10 lg:mt-10 lg:grid-cols-[1fr_320px] lg:gap-14">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-eu-blue/[0.08] px-3 py-1 text-[12.5px] font-semibold text-eu-blue">
                {opportunity.kindLabel}
              </span>
              {opportunity.status === "WITHDRAWN" && (
                <span className="rounded-full bg-page-secondary px-3 py-1 text-[12.5px] font-semibold text-ink-muted">
                  No longer available
                </span>
              )}
            </div>

            <h1 className="mt-4 text-[28px] font-semibold leading-[1.15] text-ink sm:text-[34px] lg:text-[40px]">
              {opportunity.title}
            </h1>

            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[14.5px] font-medium text-ink-secondary">
              <span className="flex items-center gap-1.5">
                <MapPinIcon className="size-3.5" />
                {opportunity.locationLabel}
              </span>
              <span>{opportunity.whenLabel}</span>
              <span>{opportunity.participationModeLabel}</span>
              <span>{opportunity.languageLabel}</span>
            </div>

            {opportunity.descriptionText && (
              <p className="mt-8 whitespace-pre-line text-[15.5px] leading-relaxed text-ink-secondary lg:text-[16.5px]">
                {opportunity.descriptionText}
              </p>
            )}

            {opportunity.attributionLabel && opportunity.attributionUrl && (
              <p className="mt-10 text-[13px] text-ink-muted">
                Sourced from{" "}
                <a
                  href={opportunity.attributionUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="font-medium text-eu-blue hover:underline"
                >
                  {opportunity.attributionLabel}
                </a>
                .
              </p>
            )}
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-2xl border border-line bg-surface p-6 shadow-card">
              {opportunity.organizerName && (
                <p className="text-[13px] font-medium text-ink-muted">Organized by {opportunity.organizerName}</p>
              )}
              <dl className="mt-4 flex flex-col gap-3 text-[14px]">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">When</dt>
                  <dd className="text-right font-medium text-ink">{opportunity.whenLabel}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">Where</dt>
                  <dd className="text-right font-medium text-ink">{opportunity.locationLabel}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">Format</dt>
                  <dd className="text-right font-medium text-ink">{opportunity.participationModeLabel}</dd>
                </div>
              </dl>

              <a
                href={opportunity.actionUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-eu-blue px-6 py-3.5 text-[14.5px] font-medium text-white transition-all hover:brightness-110"
              >
                {opportunity.actionLabel}
                <ArrowIcon className="size-3.5" />
              </a>
            </div>
          </aside>
        </div>
      </Container>
    </section>
  );
}
