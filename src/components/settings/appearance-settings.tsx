"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { SaveStatus, sendJson, useAutosave } from "@/components/settings/autosave";
import { applyPreferences } from "@/components/settings/theme-sync";
import type { Density, Theme } from "@/lib/contracts/settings";

const THEME_CHOICES: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match system" },
];
const DENSITY_CHOICES: { value: Density; label: string }[] = [
  { value: "comfortable", label: "Comfortable" },
  { value: "compact", label: "Compact" },
];

/**
 * SCR-15 · Appearance (AC-68, ADR-0021): the choice applies at once (the attributes on <html> and
 * the cookies change in the click), then saves; if the save fails the previous choice is put back
 * (AC-72). The profile follows the person to other devices.
 */
export function AppearanceSettings({ theme, density }: { theme: Theme; density: Density }) {
  const router = useRouter();
  const id = useId();
  const [current, setCurrent] = useState({ theme, density });
  const saved = useRef({ theme, density });
  const { state, run } = useAutosave();

  async function choose(next: { theme: Theme; density: Density }) {
    setCurrent(next);
    applyPreferences(next.theme, next.density);
    const body =
      next.theme !== saved.current.theme ? { theme: next.theme } : { density: next.density };
    const result = await run(() => sendJson("PATCH", "/api/me/preferences", body));
    if (result.ok) {
      saved.current = next;
      router.refresh();
    } else {
      setCurrent(saved.current);
      applyPreferences(saved.current.theme, saved.current.density);
    }
  }

  return (
    <div className="flex max-w-md flex-col gap-500">
      <fieldset className="flex flex-col gap-200">
        <legend className="body-strong mb-100">Theme</legend>
        {THEME_CHOICES.map((choice) => (
          <label key={choice.value} className="flex items-center gap-200 body">
            <input
              type="radio"
              name={`${id}-theme`}
              value={choice.value}
              checked={current.theme === choice.value}
              onChange={() => void choose({ ...current, theme: choice.value })}
              className="size-400 accent-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            />
            {choice.label}
          </label>
        ))}
        <p className="small text-ink-muted">Match system follows your device and is the default.</p>
      </fieldset>

      <fieldset className="flex flex-col gap-200">
        <legend className="body-strong mb-100">Message spacing</legend>
        {DENSITY_CHOICES.map((choice) => (
          <label key={choice.value} className="flex items-center gap-200 body">
            <input
              type="radio"
              name={`${id}-density`}
              value={choice.value}
              checked={current.density === choice.value}
              onChange={() => void choose({ ...current, density: choice.value })}
              className="size-400 accent-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            />
            {choice.label}
          </label>
        ))}
      </fieldset>
      <SaveStatus state={state} />
    </div>
  );
}
