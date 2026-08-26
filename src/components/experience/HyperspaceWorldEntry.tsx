"use client";

import { Suspense, use, useState, useSyncExternalStore } from "react";
import type { OpportunityViewModel } from "@/lib/api/adapters/opportunity";
import type { ExperienceCatalogStatus } from "@/lib/experience/loadExperienceData";
import type { CommunityFeedItem } from "@/lib/feed/types";
import type { GeoMarker } from "@/lib/world/types";
import HyperspacePreloader from "@/components/preloader/HyperspacePreloader";
import WorldFeedExperience from "./WorldFeedExperience";
import styles from "./hyperspace-entry.module.css";

export type PrimaryExperienceData = {
  catalogStatus: ExperienceCatalogStatus;
  markers: GeoMarker[];
  opportunities: OpportunityViewModel[];
  communityItems: CommunityFeedItem[];
};

type EntryPhase = "covering" | "revealing" | "complete";

// Preserve the existing once-per-browser-session behavior. sessionStorage naturally
// resets in a future session, while World/Feed switches and history navigation within
// this mounted shell never replay the entry transition.
const INTRO_SEEN_KEY = "dp-intro-seen";

function subscribeIntroSeen() {
  return () => {};
}

function getIntroSeenSnapshot() {
  try {
    return sessionStorage.getItem(INTRO_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function getIntroSeenServerSnapshot() {
  return false;
}

function markIntroSeen() {
  try {
    sessionStorage.setItem(INTRO_SEEN_KEY, "1");
  } catch {
    // Storage can be unavailable in privacy-restricted contexts. The only fallback
    // cost is replaying the intro on a later visit in the same browser session.
  }
}

function PendingWorld({ visible }: { visible: boolean }) {
  return (
    <div className="world-atmosphere absolute inset-0 flex items-center justify-center text-white">
      {visible && (
        <p role="status" className="rounded-full bg-white/5 px-4 py-2 text-[12px] font-medium text-white/55">
          Preparing the World…
        </p>
      )}
    </div>
  );
}

function ResolvedWorld({
  experience,
  interactive,
}: {
  experience: Promise<PrimaryExperienceData>;
  interactive: boolean;
}) {
  const data = use(experience);

  return (
    <WorldFeedExperience
      initialMode="world"
      interactive={interactive}
      catalogStatus={data.catalogStatus}
      markers={data.markers}
      opportunities={data.opportunities}
      communityItems={data.communityItems}
    />
  );
}

export default function HyperspaceWorldEntry({
  experience,
}: {
  experience: Promise<PrimaryExperienceData>;
}) {
  const introAlreadySeen = useSyncExternalStore(
    subscribeIntroSeen,
    getIntroSeenSnapshot,
    getIntroSeenServerSnapshot
  );
  const [phase, setPhase] = useState<EntryPhase>("covering");

  const introVisible = !introAlreadySeen && phase !== "complete";
  const destinationRevealed = introAlreadySeen || phase !== "covering";
  const interactive = introAlreadySeen || phase === "complete";

  return (
    <div className={styles.entry} data-entry-phase={introAlreadySeen ? "skipped" : phase}>
      <div
        className={`${styles.destination} ${destinationRevealed ? styles.destinationRevealed : ""} ${
          introAlreadySeen ? styles.destinationSkipped : ""
        }`}
      >
        <Suspense fallback={<PendingWorld visible={interactive} />}>
          <ResolvedWorld experience={experience} interactive={interactive} />
        </Suspense>
      </div>

      {introVisible && (
        <HyperspacePreloader
          onExit={() => {
            setPhase("revealing");
          }}
          onComplete={() => {
            markIntroSeen();
            setPhase("complete");
          }}
        />
      )}
    </div>
  );
}
