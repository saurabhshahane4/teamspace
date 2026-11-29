import type { Metadata } from "next";
import { cookies } from "next/headers";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import {
  DENSITY_COOKIE,
  THEME_COOKIE,
  documentAttributes,
  parseDensity,
  parseTheme,
} from "@/lib/settings/theme";
import { themeScript } from "./theme-script";

// ADR-0011 (A18): next/font downloads IBM Plex at build time and serves it from our own domain.
// It declares the families as "IBM Plex Sans" and "IBM Plex Mono", the names the --font-sans and
// --font-mono token stacks start with. The variable classes put the @font-face rules on the page.
const plexSans = IBM_Plex_Sans({
  weight: ["400", "600", "700"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-plex-sans",
});

const plexMono = IBM_Plex_Mono({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  variable: "--font-plex-mono",
});

export const metadata: Metadata = {
  title: "teamspace",
  description: "Team messaging with channels, threads, mentions and strict access rules.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // ADR-0021: the person's choice is mirrored in cookies, so a chosen Light or Dark is written into
  // the first HTML (no flash); Match system (the default) is left to themeScript, which runs
  // before first paint and sets data-theme from the system setting.
  const store = await cookies();
  const attributes = documentAttributes(
    parseTheme(store.get(THEME_COOKIE)?.value),
    parseDensity(store.get(DENSITY_COOKIE)?.value),
  );
  return (
    // For Match system, themeScript sets data-theme before React hydrates, so it differs from the server render.
    <html
      lang="en"
      className={`${plexSans.variable} ${plexMono.variable}`}
      suppressHydrationWarning
      {...attributes}
    >
      <head>
        <script>{themeScript}</script>
      </head>
      <body className="body bg-surface text-ink antialiased">{children}</body>
    </html>
  );
}
