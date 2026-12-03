import type { MetadataRoute } from "next";
import { ICON_SIZES } from "@/lib/device/icon";
import { themeColorFor } from "@/lib/device/theme-color";

/**
 * AC-109 · the web app manifest (ADR-0028): added to a home screen, teamspace opens at / without
 * browser chrome. Manifest and icons only: no service worker and no offline cache (MR-6).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "teamspace",
    short_name: "teamspace",
    description: "Team messaging with channels, threads, mentions and strict access rules.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: themeColorFor("light"),
    theme_color: themeColorFor("light"),
    icons: [
      ...ICON_SIZES.map((size) => ({
        src: `/icon/${size}`,
        sizes: `${size}x${size}`,
        type: "image/png",
        purpose: "any" as const,
      })),
      {
        src: `/icon/${ICON_SIZES[ICON_SIZES.length - 1]}`,
        sizes: `${ICON_SIZES[ICON_SIZES.length - 1]}x${ICON_SIZES[ICON_SIZES.length - 1]}`,
        type: "image/png",
        purpose: "maskable" as const,
      },
    ],
  };
}
