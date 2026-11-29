"use client";

import { useEffect } from "react";
import { browserTimeZone } from "@/lib/profile/time";

/**
 * AC-59 (docs/plans/slice-13.md Q-S13-7): the layout renders this only for a person with no saved
 * time zone. It saves the browser's once per tab session (`PATCH /api/me/profile`), so others can
 * see a local time for everyone who has opened the app. Changing or clearing it stays possible in
 * SCR-10; the zone is saved again only while it is null. Renders nothing.
 */
export function DefaultTimeZone() {
  useEffect(() => {
    const zone = browserTimeZone();
    if (!zone) return;
    try {
      if (sessionStorage.getItem("teamspace:default-time-zone")) return;
      sessionStorage.setItem("teamspace:default-time-zone", zone);
    } catch {
      // No session storage: it is tried again on the next page, which is harmless.
    }
    void fetch("/api/me/profile", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ timeZone: zone }),
    }).catch(() => {});
  }, []);
  return null;
}
