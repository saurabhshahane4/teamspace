import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-theme is set by themeScript before React hydrates, so the attribute differs from the server render.
    <html
      lang="en"
      className={`${plexSans.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script>{themeScript}</script>
      </head>
      <body className="body bg-surface text-ink antialiased">{children}</body>
    </html>
  );
}
