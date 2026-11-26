import type { Metadata } from "next";
import Link from "next/link";
import { AcceptInvitationForm } from "@/components/invite/accept-invitation-form";
import { linkButtonClass } from "@/components/auth/form-styles";
import { ApiFailure } from "@/lib/api/errors";
import type { InvitationLookup } from "@/lib/contracts/invitations";
import { lookupInvitation } from "@/lib/invitations/server";
import { isTokenShape, tokenHashParam } from "@/lib/invitations/token";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

// The link carries the token: never send it on as a referrer (ADR-0009).
export const metadata: Metadata = {
  title: "Accept invitation · teamspace",
  referrer: "no-referrer",
};

const EXPIRED_TEXT = "This invitation has expired. Ask an admin to resend it.";

type State =
  { kind: "valid"; invitation: InvitationLookup } | { kind: "expired" } | { kind: "invalid" };

/** lookup_invitation, as GET /api/invitations/lookup reads it (service client, signed out). */
async function readInvitation(token: string): Promise<State> {
  if (!isTokenShape(token)) return { kind: "invalid" };
  try {
    const invitation = await lookupInvitation(createServiceClient(), tokenHashParam(token));
    return { kind: "valid", invitation };
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "invitation_expired")
      return { kind: "expired" };
    if (error instanceof ApiFailure && error.code === "invitation_not_found")
      return { kind: "invalid" };
    throw error;
  }
}

// SCR-14 · Accept invitation (AC-28, AC-30, AC-38; J-15). Signed out is fine (the proxy lets
// /invite/ through). States: default (name, password, "Join workspace"); existing account ("Sign
// in to accept" → SCR-01, which comes back here; signed in as that email, "Join workspace" only,
// so no second account is made); expired (J-15 X1); invalid or used (J-15 X3). Single column.
export default async function AcceptInvitationPage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const state = await readInvitation(token);

  let signedInEmail: string | null = null;
  if (state.kind === "valid" && state.invitation.accountExists) {
    const { data } = await (await createClient()).auth.getUser();
    signedInEmail = data.user?.email?.toLowerCase() ?? null;
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[400px] flex-col justify-center gap-600 p-400">
      <p className="display" aria-hidden>
        teamspace
      </p>
      {state.kind === "invalid" && (
        <div className="flex flex-col gap-300">
          <h1 className="title">This invitation link isn&apos;t valid</h1>
          <p className="body text-ink-muted">
            It may be incomplete or already used. If you&apos;ve already joined, sign in.
          </p>
          <Link href="/sign-in" className={linkButtonClass}>
            Sign in
          </Link>
        </div>
      )}
      {state.kind === "expired" && (
        <div className="flex flex-col gap-300">
          <h1 className="title">Invitation expired</h1>
          <p className="body text-ink-muted">{EXPIRED_TEXT}</p>
        </div>
      )}
      {state.kind === "valid" && (
        <div className="flex flex-col gap-400">
          <div className="flex flex-col gap-100">
            <h1 className="title">Join {state.invitation.workspaceName}</h1>
            <p className="body text-ink-muted">
              You&apos;ve been invited as a {state.invitation.role} ({state.invitation.email}).
            </p>
          </div>
          {state.invitation.accountExists && signedInEmail !== state.invitation.email ? (
            <div className="flex flex-col gap-300">
              <p className="body">
                {state.invitation.email} already has an account. Sign in with it to accept.
              </p>
              <Link
                href={`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`}
                className={linkButtonClass}
              >
                Sign in to accept
              </Link>
            </div>
          ) : (
            <AcceptInvitationForm
              token={token}
              newAccount={!state.invitation.accountExists}
              expiredText={EXPIRED_TEXT}
            />
          )}
        </div>
      )}
    </main>
  );
}
