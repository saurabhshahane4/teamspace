"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { MAX_TITLE } from "@/lib/contracts/profile";
import { browserTimeZone } from "@/lib/profile/time";
import { useSupabase } from "@/lib/realtime/provider";

const INPUT =
  "h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/** The browser's IANA zone names (plus UTC) for the time zone field's suggestions. */
function zoneNames(): string[] {
  try {
    const all = (
      Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf?.("timeZone");
    return all?.includes("UTC") ? all : ["UTC", ...(all ?? [])];
  } catch {
    return ["UTC"];
  }
}

/**
 * SCR-10 · About you (AC-59; docs/plans/slice-13.md Q-S13-6, Q-S13-7): the title and time zone
 * others see on the profile card. The zone starts as the browser's when none is saved. Saved
 * through `PATCH /api/me/profile`; the display name stays with Slice 14.
 */
export function AboutYou({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const id = useId();
  const zones = useMemo(() => zoneNames(), []);
  const [title, setTitle] = useState("");
  const [zone, setZone] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase
        .from("profile")
        .select("title, time_zone")
        .eq("id", userId)
        .maybeSingle();
      if (cancelled) return;
      setTitle(data?.title ?? "");
      setZone(data?.time_zone ?? browserTimeZone() ?? "");
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, userId]);

  async function save() {
    if (!zone.trim()) return setMessage({ ok: false, text: "Choose a time zone." });
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/me/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: title.trim() || null, timeZone: zone.trim() }),
      });
      if (response.ok) setMessage({ ok: true, text: "Saved" });
      else
        setMessage({
          ok: false,
          text:
            response.status === 400
              ? "That isn't a time zone we know, or the title is too long."
              : "Couldn't save your profile. Try again.",
        });
    } catch {
      setMessage({ ok: false, text: "Couldn't save your profile. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="flex flex-col gap-200" disabled={busy}>
      <legend className="small mb-200 text-ink-muted">About you</legend>
      <div className="flex flex-col gap-100">
        <label htmlFor={`${id}-title`} className="body">
          Title
        </label>
        <input
          id={`${id}-title`}
          className={INPUT}
          value={title}
          maxLength={MAX_TITLE}
          autoComplete="off"
          onChange={(event) => {
            setTitle(event.target.value);
            setMessage(null);
          }}
        />
      </div>
      <div className="flex flex-col gap-100">
        <label htmlFor={`${id}-zone`} className="body">
          Time zone
        </label>
        <input
          id={`${id}-zone`}
          className={INPUT}
          value={zone}
          list={`${id}-zones`}
          autoComplete="off"
          onChange={(event) => {
            setZone(event.target.value);
            setMessage(null);
          }}
        />
        <datalist id={`${id}-zones`}>
          {zones.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </div>
      <div className="flex items-center gap-200">
        <button
          type="button"
          onClick={() => void save()}
          className="flex h-control items-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          {busy && <Loader2 aria-hidden size={16} className="animate-spin" />}
          Save profile
        </button>
        <p
          role="status"
          className={`small ${message?.ok === false ? "text-danger" : "text-ink-muted"}`}
        >
          {message?.text}
        </p>
      </div>
    </fieldset>
  );
}
