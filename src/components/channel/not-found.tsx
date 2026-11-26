import Link from "next/link";

/**
 * AC-37: one text for a deleted channel, a wrong link and a channel a guest isn't invited to
 * (docs/prd.md AC-37, SCR-04 "Not found"). Shared by the channel page and Browse.
 */
export function ChannelNotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-300 p-600 text-center">
      <h1 className="title">This channel doesn&apos;t exist or you can&apos;t see it.</h1>
      <Link
        href="/"
        className="body-strong text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        Go to workspace home
      </Link>
    </div>
  );
}
