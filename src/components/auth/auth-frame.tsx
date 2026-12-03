import { MessageSquareText } from "lucide-react";
import type { ReactNode } from "react";

/**
 * AC-116 (SCR-01, TL-7) · the frame of every signed-out password screen: sign-in, its Reset
 * password state and the set-new-password page. From `tablet`, two columns: a brand panel on
 * `chrome` (logo mark, wordmark, a decorative picture of the app, the line and a subline) and the
 * form on the right. Below `tablet`, the brand band on top and the form in a sheet with rounded top
 * corners. Colours are tokens in both themes; nothing moves.
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div
      data-auth-frame
      className="flex min-h-dvh flex-col bg-chrome tablet:grid tablet:grid-cols-[7fr_6fr] tablet:bg-surface"
    >
      <section
        aria-label="About teamspace"
        className="brand-dots relative flex shrink-0 flex-col gap-500 overflow-hidden bg-chrome px-600 pt-[max(var(--space-1200),env(safe-area-inset-top,0px))] pb-1000 text-sidebar-strong tablet:justify-between tablet:gap-1000 tablet:p-1200"
      >
        <div className="flex items-center gap-300">
          <span
            aria-hidden
            className="flex size-1000 items-center justify-center rounded-lg bg-sidebar-focus text-chrome"
          >
            <MessageSquareText size={22} strokeWidth={2.4} />
          </span>
          <span className="title-lg font-bold">teamspace</span>
        </div>
        <AppPicture />
        <div className="flex max-w-[520px] flex-col gap-300">
          <p className="display tablet:text-[2.5rem] tablet:leading-[3rem]">
            Where your team talks it&nbsp;through.
          </p>
          <p className="hidden body text-sidebar-text tablet:block">
            Channels, threads and direct messages in one place, with clear rules on who can see
            what.
          </p>
        </div>
      </section>
      <main className="-mt-400 flex flex-1 flex-col rounded-t-xl bg-surface px-600 pt-[28px] pb-[max(var(--space-800),env(safe-area-inset-bottom,0px))] text-ink tablet:mt-0 tablet:items-center tablet:justify-center tablet:rounded-none tablet:p-1200">
        <div className="w-full tablet:max-w-[380px]">{children}</div>
      </main>
    </div>
  );
}

/**
 * A picture of the app for the brand panel: a sidebar, a message with reactions and a thread chip,
 * drawn with markup and tokens. Decorative, so it is hidden from assistive technology; the names in
 * it are examples, not data.
 */
function AppPicture() {
  return (
    <div aria-hidden data-app-picture className="relative h-[136px] select-none tablet:h-[330px]">
      <div className="absolute top-300 left-0 hidden w-[210px] flex-col gap-150 rounded-xl bg-sidebar p-400 shadow-modal tablet:flex">
        <span className="px-200 pb-150 caption font-semibold tracking-wider text-sidebar-focus uppercase">
          Channels
        </span>
        <span className="flex h-control-sm items-center rounded-lg px-200 small font-semibold text-sidebar-strong">
          # general
        </span>
        <span className="flex h-control-sm items-center rounded-lg bg-sidebar-active-bg px-200 small font-semibold text-sidebar-active-text">
          # design
        </span>
        <span className="flex h-control-sm items-center justify-between rounded-lg px-200 small text-sidebar-text">
          # launch
          <span className="rounded-pill bg-badge-bg px-150 micro text-badge-text">4</span>
        </span>
        <span className="flex h-control-sm items-center rounded-lg px-200 small text-sidebar-text">
          # random
        </span>
      </div>
      <div className="absolute top-0 left-0 flex w-[250px] gap-300 rounded-xl bg-surface px-400 py-300 text-ink shadow-modal tablet:top-[70px] tablet:left-[180px] tablet:w-[330px]">
        <span className="flex size-control shrink-0 items-center justify-center rounded-md bg-avatar-3 body-strong text-sidebar-strong">
          V
        </span>
        <span className="flex min-w-0 flex-col gap-100">
          <span className="small font-bold">
            Vikram <span className="caption font-normal text-ink-muted">10:05 AM</span>
          </span>
          <span className="small">
            Mock-ups for the launch page are up. Thoughts before Friday?
          </span>
          <span className="mt-100 hidden gap-150 tablet:flex">
            <span className="flex h-600 items-center rounded-pill border border-accent bg-accent/15 px-200 caption font-semibold text-accent">
              👍 3
            </span>
            <span className="flex h-600 items-center rounded-pill border border-ink-muted/30 px-200 caption font-semibold">
              🎉 2
            </span>
          </span>
        </span>
      </div>
      <div className="absolute top-[86px] right-0 flex items-center gap-200 rounded-xl bg-sidebar-hover px-300 py-200 shadow-modal tablet:top-[220px] tablet:right-auto tablet:left-[260px]">
        <span className="flex">
          <span className="size-500 rounded-md border-2 border-sidebar-hover bg-avatar-4" />
          <span className="-ml-200 size-500 rounded-md border-2 border-sidebar-hover bg-avatar-2" />
        </span>
        <span className="small font-semibold text-sidebar-focus">5 replies</span>
        <span className="small text-sidebar-text">in thread</span>
      </div>
    </div>
  );
}
