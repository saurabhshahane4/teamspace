import { Hash, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { linkButtonClass } from "@/components/auth/form-styles";
import { JoinChannelButton, RequestInvitationForm } from "@/components/join/join-forms";
import { ApiFailure } from "@/lib/api/errors";
import { isTokenShape, tokenHashParam } from "@/lib/invitations/token";
import { channelPath, lookupInviteLink, type InviteLinkFound } from "@/lib/invite-links/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

// The link carries the token: never send it on as a referrer (as SCR-14, ADR-0009).
export const metadata: Metadata = {
  title: "Join channel · teamspace",
  referrer: "no-referrer",
};

const EXPIRED_TEXT = "This invite link has expired. Ask an admin for a new one.";

type State = { kind: "valid"; link: InviteLinkFound } | { kind: "expired" } | { kind: "invalid" };

/** invite_link_lookup, as GET /api/invite-links/lookup reads it (service client). */
async function readLink(token: string, actorId: string | null): Promise<State> {
  if (!isTokenShape(token)) return { kind: "invalid" };
  try {
    return {
      kind: "valid",
      link: await lookupInviteLink(createServiceClient(), tokenHashParam(token), actorId),
    };
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "invite_link_expired")
      return { kind: "expired" };
    if (error instanceof ApiFailure && error.code === "invite_link_not_found")
      return { kind: "invalid" };
    throw error;
  }
}

// SCR-18 · Join by invite link (Slice 15; AC-75 to AC-77; docs/screens.md). Signed out is fine
// (the proxy lets /join/ through). States: Join (signed in), Already in (straight to the
// channel), Signed out (sign in, or email me an invitation), Expired, Invalid; the client parts
// add Check your email, Access turned off, Workspace full and Too many tries. Neither error state
// names the workspace or channel. Identity from getUser() (security rule 5). Single column.
export default async function JoinPage({ params }: PageProps<"/join/[token]">) {
  const { token } = await params;
  const { data } = await (await createClient()).auth.getUser();
  const user = data.user;
  const state = await readLink(token, user?.id ?? null);

  if (state.kind === "valid" && state.link.inChannel)
    redirect(channelPath(state.link.workspaceId, state.link.channelId));

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[400px] flex-col justify-center gap-600 p-400">
      <p className="display" aria-hidden>
        teamspace
      </p>
      {state.kind === "invalid" && (
        <div className="flex flex-col gap-300">
          <h1 className="title">This invite link isn&apos;t valid</h1>
          <p className="body text-ink-muted">
            It may be incomplete, or an admin may have turned it off.
          </p>
          <Link href="/sign-in" className={linkButtonClass}>
            Sign in
          </Link>
        </div>
      )}
      {state.kind === "expired" && (
        <div className="flex flex-col gap-300">
          <h1 className="title">Invite link expired</h1>
          <p className="body text-ink-muted">{EXPIRED_TEXT}</p>
          <Link href="/sign-in" className={linkButtonClass}>
            Sign in
          </Link>
        </div>
      )}
      {state.kind === "valid" && (
        <div className="flex flex-col gap-400">
          <div className="flex flex-col gap-100">
            <p className="body text-ink-muted">{state.link.workspaceName}</p>
            <h1 className="title flex items-center gap-100">
              {state.link.visibility === "private" ? (
                <Lock aria-label="Private channel" size={20} />
              ) : (
                <Hash aria-hidden size={20} />
              )}
              <span className="truncate">{state.link.channelName}</span>
            </h1>
            {!state.link.inWorkspace && (
              <p className="body text-ink-muted">
                {state.link.role === "guest"
                  ? "You'll join as a guest: you'll only see this channel."
                  : "You'll join as a member."}
              </p>
            )}
          </div>
          {user ? (
            <JoinChannelButton
              token={token}
              channelName={state.link.channelName}
              workspaceName={state.link.workspaceName}
              expiredText={EXPIRED_TEXT}
            />
          ) : (
            <div className="flex flex-col gap-400">
              <Link
                href={`/sign-in?next=${encodeURIComponent(`/join/${token}`)}`}
                className="flex h-control items-center justify-center rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
              >
                Sign in to join
              </Link>
              <hr className="border-ink-muted" />
              <RequestInvitationForm
                token={token}
                workspaceName={state.link.workspaceName}
                expiredText={EXPIRED_TEXT}
              />
            </div>
          )}
        </div>
      )}
    </main>
  );
}
