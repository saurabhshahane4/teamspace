"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { inputClass, primaryButtonClass } from "@/components/auth/form-styles";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Spinner } from "@/components/auth/spinner";
import type { ErrorBody } from "@/lib/contracts/errors";
import type { RedeemInviteLinkResult, SignUpWithLinkResult } from "@/lib/contracts/invite-links";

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
 * "New to [workspace]?" for a signed-out person (AC-76, ADR-0031): name, email and password make an
 * account and join the channel at once; no email is sent. An email that already has an account is
 * told to sign in instead.
 */
export function SignUpWithLinkForm({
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
  const id = useId();
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [joining, setJoining] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<Problem | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (joining) return;
    setJoining(true);
    setFields({});
    setProblem(null);
    let response: Response;
    try {
      response = await fetch("/api/invite-links/sign-up", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, displayName, email, password }),
      });
    } catch {
      setProblem("network");
      setJoining(false);
      return;
    }
    if (response.ok) {
      const { redirectTo } = (await response.json()) as SignUpWithLinkResult;
      router.replace(redirectTo);
      router.refresh();
      return;
    }
    const body = (await response.json().catch(() => null)) as ErrorBody | null;
    const code = body?.error.code;
    if (code === "validation_failed") setFields(body?.error.fields ?? {});
    else if (code === "account_exists")
      setFields({ email: "An account with this email already exists. Sign in to join." });
    else setProblem(problemFrom(code));
    setJoining(false);
  }

  const field = (name: "displayName" | "email" | "password", label: string) => {
    const error = fields[name];
    return { inputId: `${id}-${name}`, errorId: `${id}-${name}-error`, error, label };
  };
  const nameField = field("displayName", "Your name");
  const emailField = field("email", "Email");
  const passwordField = field("password", "Password");
  const gone = problem === "expired" || problem === "invalid";

  return (
    <form
      className="flex flex-col gap-300"
      onSubmit={onSubmit}
      noValidate
      aria-busy={joining}
      aria-labelledby={`${id}-heading`}
    >
      <h2 id={`${id}-heading`} className="body-strong">
        New to {workspaceName}?
      </h2>
      {[
        {
          f: nameField,
          type: "text",
          autoComplete: "name",
          value: displayName,
          set: setDisplayName,
        },
        { f: emailField, type: "email", autoComplete: "email", value: email, set: setEmail },
        {
          f: passwordField,
          type: "password",
          autoComplete: "new-password",
          value: password,
          set: setPassword,
        },
      ].map(({ f, type, autoComplete, value, set }) => (
        <div key={f.inputId} className="flex flex-col gap-100">
          <label htmlFor={f.inputId} className="small text-ink-muted">
            {f.label}
          </label>
          <input
            id={f.inputId}
            type={type}
            autoComplete={autoComplete}
            className={inputClass}
            value={value}
            readOnly={joining}
            aria-invalid={f.error ? true : undefined}
            aria-describedby={f.error ? f.errorId : undefined}
            onChange={(e) => set(e.target.value)}
          />
          {f.error && (
            <p id={f.errorId} className="small text-danger">
              {f.error}
            </p>
          )}
        </div>
      ))}
      <p role="alert" className="small min-h-[1lh] text-danger">
        {problem && problemText(problem, workspaceName, expiredText)}
      </p>
      <button
        type="submit"
        disabled={joining || gone}
        aria-busy={joining}
        className={primaryButtonClass}
      >
        {joining && <Spinner />}
        Join #{channelName}
      </button>
    </form>
  );
}
