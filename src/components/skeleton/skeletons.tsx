// AC-101 · loading placeholders shaped like what's coming (no spinner). Server components: each
// route's `loading.tsx` shows one while the page's reads run. The pulse is motion, so it only
// runs without the reduced-motion setting (`motion-safe:`). One polite status names what loads.

const BAR = "skeleton rounded-md bg-ink-muted/15 motion-safe:animate-pulse";

/** Fixed widths so the placeholder doesn't jump between renders. */
const WIDTHS = ["w-3/4", "w-1/2", "w-5/6", "w-2/3", "w-1/3", "w-4/5"] as const;

function Status({ label }: { label: string }) {
  return <span className="sr-only">{label}</span>;
}

/** The sidebar column, as the page's ChannelSidebar draws it from `tablet` up. */
export function SidebarSkeleton() {
  return (
    <div
      aria-hidden
      className="hidden w-sidebar shrink-0 flex-col gap-200 bg-sidebar p-300 tablet:flex"
    >
      {Array.from({ length: 9 }, (_, n) => (
        <span
          key={n}
          className={`h-row rounded-md bg-sidebar-hover motion-safe:animate-pulse ${n % 3 === 0 ? "w-1/2" : "w-4/5"}`}
        />
      ))}
    </div>
  );
}

/** SCR-04 / SCR-09: the header, message rows (avatar, name, lines) and the composer. */
export function ConversationSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      data-skeleton="conversation"
      className="flex min-h-0 flex-1 flex-col"
    >
      <Status label="Loading conversation" />
      <div
        aria-hidden
        className="flex h-header items-center gap-200 border-b border-ink-muted px-400"
      >
        <span className={`${BAR} h-400 w-40`} />
      </div>
      <div aria-hidden className="flex flex-1 flex-col justify-end gap-400 overflow-hidden p-400">
        {WIDTHS.map((width, n) => (
          <div key={n} className="flex gap-200">
            <span className={`${BAR} size-avatar shrink-0`} />
            <span className="flex flex-1 flex-col gap-100">
              <span className={`${BAR} h-300 w-24`} />
              <span className={`${BAR} h-300 ${width}`} />
            </span>
          </div>
        ))}
      </div>
      <div aria-hidden className="border-t border-ink-muted p-400">
        <span className={`${BAR} block h-input w-full`} />
      </div>
    </div>
  );
}

/**
 * Activity, Unreads, Threads, Saved, Search and Scheduled: a title row, then cards of a name, a
 * line of text and a time.
 */
export function ListSkeleton({ label, kind }: { label: string; kind: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      data-skeleton={kind}
      className="flex min-h-0 flex-1 flex-col"
    >
      <Status label={label} />
      <div aria-hidden className="flex h-header items-center border-b border-ink-muted px-400">
        <span className={`${BAR} h-400 w-32`} />
      </div>
      <div aria-hidden className="flex flex-col gap-300 overflow-hidden p-400">
        {WIDTHS.map((width, n) => (
          <div key={n} className="flex gap-200 rounded-lg border border-ink-muted/30 p-300">
            <span className={`${BAR} size-avatar shrink-0`} />
            <span className="flex flex-1 flex-col gap-100">
              <span className={`${BAR} h-300 w-32`} />
              <span className={`${BAR} h-300 ${width}`} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A whole workspace page while it loads: the sidebar's column and one of the shapes above. */
export function PageSkeleton({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1">
      <SidebarSkeleton />
      <main className="flex min-w-0 flex-1 flex-col">{children}</main>
    </div>
  );
}
