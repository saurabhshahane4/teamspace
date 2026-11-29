import Link from "next/link";

// AC-65 (Q-S14-1): a non-admin who opens Workspace or Members gets the not-found state of AC-37,
// status 404, with nothing that says the section exists. A wrong section address gets it too.
export default function SettingsNotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-300 p-600 text-center">
      <h1 className="title">This page doesn&apos;t exist or you can&apos;t see it.</h1>
      <Link
        href="/"
        className="body-strong text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        Go to workspace home
      </Link>
    </div>
  );
}
