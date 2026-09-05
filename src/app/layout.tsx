import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Inter } from "next/font/google";
import RegisterServiceWorker from "@/components/pwa/RegisterServiceWorker";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
});

// Editorial headline face for the Explore intro screen only — everything else
// (buttons, tabs, rail cards) stays on Inter.
const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "Democratic Pulse — Discover Europe in motion",
  description:
    "Discover events, communities, and opportunities driving change across Europe — one city, one initiative at a time.",
  appleWebApp: {
    capable: true,
    title: "Democratic Pulse",
    statusBarStyle: "black-translucent",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#003399",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${bricolage.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-page text-ink font-sans">
        {children}
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
