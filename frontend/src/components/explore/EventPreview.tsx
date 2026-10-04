"use client";

import type { GeoMarker } from "@/lib/world/types";
import PreviewCard from "./PreviewCard";

export default function EventPreview({ marker, onClose }: { marker: GeoMarker; onClose: () => void }) {
  return (
    <PreviewCard
      key={marker.id}
      kicker={marker.kindLabel}
      title={marker.title}
      metaLines={[marker.whenLabel, marker.locationLabel]}
      imageKind={marker.kind}
      imageUrl={marker.imageUrl}
      href={marker.detailHref ?? undefined}
      onClose={onClose}
    />
  );
}
