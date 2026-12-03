// Shared classes for the single-column auth forms (SCR-01, the set-new-password step, SCR-03).
export const inputClass =
  "h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink read-only:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

export const primaryButtonClass =
  "flex h-control items-center justify-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

// AC-116 (SCR-01): the sign-in frame's larger fields and button (44 px, 48 px on a phone).
export const authInputClass =
  "h-touch max-tablet:h-1200 w-full rounded-lg border border-ink-muted bg-surface px-300 text-ink read-only:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

export const authPrimaryClass =
  "flex h-touch max-tablet:h-1200 w-full items-center justify-center gap-100 rounded-lg bg-accent px-300 body-strong text-on-accent disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

export const authLinkClass =
  "flex min-h-touch items-center self-center rounded-sm px-100 body font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

export const linkButtonClass =
  "self-start rounded-sm body text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
