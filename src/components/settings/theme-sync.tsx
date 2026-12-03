"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { Density, Theme } from "@/lib/contracts/settings";
import { applyThemeColor } from "@/lib/device/theme-color";
import {
  DENSITY_COOKIE,
  THEME_COOKIE,
  applyToDocument,
  cookieString,
  resolveTheme,
} from "@/lib/settings/theme";

/** Writes a choice to the cookies and the live document, at once, without a reload (AC-68). */
export function applyPreferences(theme: Theme, density: Density) {
  try {
    document.cookie = cookieString(THEME_COOKIE, theme);
    document.cookie = cookieString(DENSITY_COOKIE, density);
  } catch {
    // Cookies blocked: the choice still applies to this page and is saved on the profile.
  }
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyToDocument(document.documentElement, theme, density, systemDark);
  // AC-109: the browser's colour follows the theme that shows.
  applyThemeColor(document, resolveTheme(theme, systemDark));
}

const REFRESH_AFTER_MS = 30_000;

/**
 * ADR-0021 · keeps this browser in step with the profile. The workspace layout renders it with
 * the saved choice: if the cookies (or the page) differ, because it was changed on another device,
 * they are rewritten and applied. While the choice is Match system it follows the system setting,
 * and on window focus the layout is read again so a change made elsewhere shows up without a
 * reload. Renders nothing.
 */
export function ThemeSync({ theme, density }: { theme: Theme; density: Density }) {
  const router = useRouter();

  useEffect(() => {
    applyPreferences(theme, density);
    if (theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyPreferences("system", density);
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [theme, density]);

  useEffect(() => {
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last < REFRESH_AFTER_MS) return;
      last = Date.now();
      router.refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [router]);

  return null;
}
