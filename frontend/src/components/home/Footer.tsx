import Link from "next/link";
import Container from "./Container";
import PulseMark from "./PulseMark";
import { SECONDARY_NAV_ITEMS } from "./navItems";

// Every link here must resolve to a real route — no "#" placeholders. This
// mirrors the burger menu's SECONDARY_NAV_ITEMS plus the one other real
// destination (sign in) rather than inventing About/FAQ/legal/social pages
// that don't exist yet.
const FOOTER_LINKS = [...SECONDARY_NAV_ITEMS, { label: "Sign in", href: "/sign-in" }];

export default function Footer() {
  return (
    <footer className="bg-page-secondary pt-16 pb-12 lg:pt-20 lg:pb-16">
      <Container>
        <div className="flex flex-col gap-8 sm:flex-row sm:items-center sm:justify-between">
          <Link href="/" className="flex w-fit items-center gap-2">
            <PulseMark className="size-2.5 text-eu-blue" />
            <span className="text-[15px] font-semibold tracking-tight text-ink lg:text-[clamp(15px,calc(0.18vw_+_12.4px),17px)]">
              Democratic Pulse
            </span>
          </Link>

          <ul className="flex flex-wrap gap-x-6 gap-y-3 text-[14px] text-ink-secondary lg:text-[clamp(14px,calc(0.18vw_+_11.4px),16px)]">
            {FOOTER_LINKS.map((link) => (
              <li key={link.label}>
                <Link href={link.href} className="transition-colors hover:text-eu-blue">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </footer>
  );
}
