import { redirect } from "next/navigation";

// See src/app/world/page.tsx — the standalone World/Feed shell this route
// used to render was retired along with the `/` rebuild.
export default function FeedPage() {
  redirect("/");
}
