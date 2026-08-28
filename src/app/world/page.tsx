import { redirect } from "next/navigation";

// The standalone World/Feed swipeable shell this route used to render was
// retired when `/` was rebuilt as the Populous-reference Explore experience
// (real markers now live in Explore's "Events" tab) — this route stays live
// as a redirect since it's still linked from FloatingDock/FullScreenMenu/Footer's
// "Map" item.
export default function WorldPage() {
  redirect("/");
}
