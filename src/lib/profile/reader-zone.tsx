"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { dayKey, readerZone } from "@/lib/messages/layout";
import { browserTimeZone } from "./time";

// AC-79 (AC-59): message days and times are the reader's. The zone is the one on their profile;
// until they have one (DefaultTimeZone saves the browser's on the first visit) it's the browser's.
// The server renders in the profile's zone or UTC, and the browser takes over after hydration, so
// a person without a saved zone never gets a hydration mismatch.

const ReaderZoneContext = createContext<string | null>(null);

export function ReaderZoneProvider({
  zone,
  children,
}: {
  zone: string | null;
  children: ReactNode;
}) {
  return <ReaderZoneContext.Provider value={zone}>{children}</ReaderZoneContext.Provider>;
}

const noSubscription = () => () => {};

/** The zone to show message days and times in; always one Intl accepts. */
export function useReaderZone(): string {
  const saved = useContext(ReaderZoneContext);
  const browser = useSyncExternalStore(
    noSubscription,
    () => browserTimeZone(),
    () => null,
  );
  return readerZone(saved ?? browser);
}

/**
 * "Now", moved on when the reader's day changes (checked every minute), so "Today" becomes
 * "Yesterday" at midnight without a reload (AC-79).
 */
export function useToday(zone: string): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      const next = new Date();
      setNow((current) => (dayKey(current, zone) === dayKey(next, zone) ? current : next));
    }, 60_000);
    return () => clearInterval(timer);
  }, [zone]);
  return now;
}

/** "14:05" in the reader's zone and locale. */
export function useTimeFormat(): (iso: string) => string {
  const zone = useReaderZone();
  return useMemo(() => {
    const format = new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: zone,
    });
    return (iso: string) => format.format(new Date(iso));
  }, [zone]);
}
