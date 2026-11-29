"use client";

import { useRouter } from "next/navigation";
import { useMemo, useSyncExternalStore } from "react";
import { Avatar } from "@/components/channel/message-list";
import { AvatarEditor } from "@/components/settings/avatar-editor";
import { sendJson, TextSetting, type SettingResult } from "@/components/settings/autosave";
import { MAX_DISPLAY_NAME, MAX_TITLE } from "@/lib/contracts/profile";
import { browserTimeZone } from "@/lib/profile/time";

interface ProfileSettingsProps {
  userId: string;
  displayName: string;
  avatarColor: number;
  title: string;
  timeZone: string | null;
}

const noSubscribe = () => () => {};

/** The IANA zone names the browser knows, as suggestions for the time zone field (after mount). */
function useZoneNames(): { zones: string[]; detected: string } {
  const mounted = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  return useMemo(() => {
    if (!mounted) return { zones: [], detected: "" };
    let zones: string[] = [];
    try {
      const list = (
        Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
      ).supportedValuesOf?.("timeZone");
      zones = list ? [...list, "UTC"] : [];
    } catch {
      zones = [];
    }
    return { zones, detected: browserTimeZone() ?? "" };
  }, [mounted]);
}

/**
 * SCR-15 · Profile (AC-66): avatar, display name, title and time zone. Every field saves on its
 * own (AC-72). The name and the avatar are shown all over the app, so a saved change re-reads the
 * layout.
 */
export function ProfileSettings({
  userId,
  displayName,
  avatarColor,
  title,
  timeZone,
}: ProfileSettingsProps) {
  const router = useRouter();
  const { zones, detected } = useZoneNames();

  async function patch(body: Record<string, string | null>, key: string): Promise<SettingResult> {
    const result = await sendJson<Record<string, string | null>>("PATCH", "/api/me/profile", body);
    if (!result.ok) return result;
    router.refresh();
    return { ok: true, stored: result.data?.[key] ?? "" };
  }

  return (
    <div className="flex flex-col gap-500">
      <section aria-labelledby="avatar-title" className="flex flex-col gap-300">
        <h2 id="avatar-title" className="body-strong">
          Picture
        </h2>
        <div className="flex flex-wrap items-center gap-400">
          <span className="flex size-1000 items-center justify-center">
            <Avatar name={displayName} color={avatarColor} person={userId} />
          </span>
          <AvatarEditor userId={userId} />
        </div>
      </section>

      <TextSetting
        label="Display name"
        name="displayName"
        initial={displayName}
        maxLength={MAX_DISPLAY_NAME}
        hint="Shown on your messages. Up to 80 characters."
        save={(value) => patch({ displayName: value }, "displayName")}
      />
      <TextSetting
        label="Title"
        name="title"
        initial={title}
        maxLength={MAX_TITLE}
        allowEmpty
        hint="Optional, for example “Staff engineer”."
        save={(value) => patch({ title: value === "" ? null : value }, "title")}
      />
      <datalist id="time-zones">
        {zones.map((zone) => (
          <option key={zone} value={zone} />
        ))}
      </datalist>
      <TextSetting
        label="Time zone"
        name="timeZone"
        initial={timeZone ?? ""}
        maxLength={64}
        allowEmpty
        list="time-zones"
        placeholder={detected || "Asia/Kolkata"}
        hint="Colleagues see your local time. Your do-not-disturb schedule uses it too."
        save={(value) => patch({ timeZone: value === "" ? null : value }, "timeZone")}
      />
    </div>
  );
}
