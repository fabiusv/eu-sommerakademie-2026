import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Democratic Pulse",
    short_name: "Democratic Pulse",
    description:
      "Discover events, communities, and opportunities driving change across Europe — one city, one initiative at a time.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f8faff",
    theme_color: "#003399",
    lang: "en",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
