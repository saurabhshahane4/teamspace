"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { inputClass, primaryButtonClass } from "@/components/auth/form-styles";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Spinner } from "@/components/auth/spinner";
import type { ErrorBody } from "@/lib/contracts/errors";
import type { RedeemInviteLinkResult } from "@/lib/contracts/invite-links";

// SCR-18's client parts (Slice 15; AC-75 to AC-77; docs/screens.md). Both send the token to the
// API, which checks it again; the page itself never trusts the lookup it rendered from.

type Problem = "expired" | "invalid" | "deactivated" | "full" | "rateLimited" | "network" | "error";

function problemFrom(code: string | undefined): Problem {
  switch (code) {
    case "invite_link_expired":
      return "expired";
    case "invite_link_not_found":
      return "invalid";
    case "member_deactivated":
      return "deactivated";
    case "limit_reached":
      return "full";
    case "rate_limited":
      return "rateLimited";
    default:
      return "error";
  }
}

function problemText(problem: Problem, workspaceName: string, expiredText: string) {
  return {
    expired: expiredText,
    invalid: "This invite link isn't valid.",
    deactivated: `Your access to ${workspaceName} was turned off.`,
    full: `${workspaceName} has reached its member limit. Ask an admin.`,
    rateLimited: "Too many requests. Try again in a few minutes.",
    network: "Couldn't reach teamspace. Check your connection and try again.",
    error: "Something went wrong. Try again.",
  }[problem];
}

/** "Join #channel" for a signed-in person (AC-75, AC-76); opens the channel when it works. */
export function JoinChannelButton({
  token,
  channelName,
  workspaceName,
  expiredText,
}: {
  token: string;
  channelName: string;
  workspaceName: string;
  expiredText: string;
}) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function join() {
    setJoining(true);
    setProblem(null);
    let response: Response;
    try {
      response = await fetch("/api/invite-links/redeem", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
    } catch {
      setProblem("network");
      setJoining(false);
      return;
    }
    if (response.ok) {
      const { redirectTo } = (await response.json()) as RedeemInviteLinkResult;
      router.replace(redirectTo);
      router.refresh();
      return;
    }
    const body = (await response.json().catch(() => null)) as ErrorBody | null;
    setProblem(problemFrom(body?.error.code));
    setJoining(false);
  }

  const gone = problem === "expired" || problem === "invalid" || problem === "deactivated";
  return (
    <div className="flex flex-col gap-300">
      <p role="alert" className="small min-h-[1lh] text-danger">
        {problem && problemText(problem, workspaceName, expiredText)}
      </p>
      {problem === "deactivated" ? (
        <SignOutButton />
      ) : (
        <button
          type="button"
          onClick={() => void join()}
          disabled={joining || gone}
          aria-busy={joining}
          className={primaryButtonClass}
        >
          {joining && <Spinner />}
          Join #{channelName}
        </button>
      )}
    </div>
  );
}

/**
 * "New to [workspace]?" for a signed-out person (AC-76): asks for an invitation email. The answer
 * is the same for every address, so the page always says "Check your email".
 */
export function RequestInvitationForm({
  token,
  workspaceName,
  expiredText,
}: {
  token: string;
  workspaceName: string;
  expiredText: string;
}) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || email.trim() === "") return;
    setSending(true);
    setFieldError(null);
    setProblem(null);
    let response: Response;
    try {
      response = await fetch("/api/invite-links/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, email }),
      });
    } catch {
      setProblem("network");
      setSending(false);
      return;
    }
    if (response.status === 202) {
      setSentTo(email.trim());
      setSending(false);
      return;
    }
    const body = (await response.json().catch(() => null)) as ErrorBody | null;
    if (body?.error.code === "validation_failed")
      setFieldError(body.error.fields?.email ?? "Enter a valid email.");
    else setProblem(problemFrom(body?.error.code));
    setSending(false);
  }

  if (sentTo)
    return (
      <div role="status" className="flex flex-col gap-100">
        <h2 className="body-strong">Check your email</h2>
        <p className="body text-ink-muted">
          If {sentTo} can join, an invitation is on its way. It expires in 7 days.
        </p>
      </div>
    );

  return (
    <form className="flex flex-col gap-300" onSubmit={onSubmit} noValidate aria-busy={sending}>
      <div className="flex flex-col gap-100">
        <label htmlFor={`${id}-email`} className="body-strong">
          New to {workspaceName}?
        </label>
        <p id={`${id}-hint`} className="small text-ink-muted">
          Enter your email and we&apos;ll send you an invitation.
        </p>
        <input
          id={`${id}-email`}
          type="email"
          autoComplete="email"
          className={inputClass}
          value={email}
          readOnly={sending}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? `${id}-hint ${id}-error` : `${id}-hint`}
          onChange={(e) => setEmail(e.target.value)}
        />
        {fieldError && (
          <p id={`${id}-error`} className="small text-danger">
            {fieldError}
          </p>
        )}
      </div>
      <p role="alert" className="small min-h-[1lh] text-danger">
        {problem && problemText(problem, workspaceName, expiredText)}
      </p>
      <button
        type="submit"
        disabled={sending || email.trim() === ""}
        className="flex h-control items-center justify-center gap-100 rounded-md border border-ink-muted bg-surface px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        {sending && <Spinner />}
        Email me an invitation
      </button>
    </form>
  );
}
