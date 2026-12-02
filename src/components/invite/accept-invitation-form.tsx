"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { inputClass, linkButtonClass, primaryButtonClass } from "@/components/auth/form-styles";
import { Spinner } from "@/components/auth/spinner";
import type { AcceptInvitationResult } from "@/lib/contracts/invitations";
import type { ErrorBody } from "@/lib/contracts/errors";

type Status =
  | "idle"
  | "submitting"
  | "fields"
  | "expired"
  | "invalid"
  | "signIn"
  | "wrongAccount"
  | "network"
  | "error";

interface AcceptInvitationFormProps {
  token: string;
  /** A new person sets a name and password; an existing account (signed in as it) only joins. */
  newAccount: boolean;
  expiredText: string;
}

/**
 * SCR-14's form (AC-28, AC-38): "Join workspace" with a spinner while submitting, field errors
 * inline, and the expired, invalid and network states if the invitation changed since the page
 * loaded. On success, the workspace the invitation was for.
 */
export function AcceptInvitationForm({
  token,
  newAccount,
  expiredText,
}: AcceptInvitationFormProps) {
  const router = useRouter();
  const id = useId();
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [fields, setFields] = useState<Record<string, string>>({});
  const submitting = status === "submitting";
  const ready = !newAccount || (displayName.trim() !== "" && password !== "");

  const messages: Partial<Record<Status, string>> = {
    expired: expiredText,
    invalid: "This invitation link isn't valid any more. It may have been used or resent.",
    signIn: "This email already has an account. Sign in with it to accept.",
    wrongAccount: "You're signed in with a different email from the one invited.",
    network: "Couldn't join. Check your connection and try again.",
    error: "Something went wrong. Try again.",
  };
  const message = messages[status];

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || submitting) return;
    setStatus("submitting");
    setFields({});
    let response: Response;
    try {
      response = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(newAccount ? { token, displayName, password } : { token }),
      });
    } catch {
      setStatus("network");
      return;
    }
    if (response.ok) {
      const { redirectTo } = (await response.json()) as AcceptInvitationResult;
      router.replace(redirectTo);
      router.refresh();
      return;
    }
    const body = (await response.json().catch(() => null)) as ErrorBody | null;
    switch (body?.error.code) {
      case "validation_failed":
        setFields(body.error.fields ?? {});
        setStatus("fields");
        break;
      case "invitation_expired":
      case "invite_link_expired": // Slice 15: the link it came through was used up (AC-77)
        setStatus("expired");
        break;
      case "invitation_not_found":
        setStatus("invalid");
        break;
      case "unauthenticated":
        setStatus("signIn");
        break;
      case "forbidden_role":
        setStatus("wrongAccount");
        break;
      default:
        setStatus("error");
    }
  }

  return (
    <form className="flex flex-col gap-300" onSubmit={onSubmit} noValidate aria-busy={submitting}>
      {newAccount && (
        <>
          <div className="flex flex-col gap-100">
            <label htmlFor={`${id}-name`} className="body-strong">
              Your name
            </label>
            <input
              id={`${id}-name`}
              autoComplete="name"
              maxLength={80}
              className={inputClass}
              value={displayName}
              readOnly={submitting}
              aria-invalid={fields.displayName ? true : undefined}
              aria-describedby={fields.displayName ? `${id}-name-error` : undefined}
              onChange={(e) => setDisplayName(e.target.value)}
            />
            {fields.displayName && (
              <p id={`${id}-name-error`} className="small text-danger">
                {fields.displayName}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-100">
            <label htmlFor={`${id}-password`} className="body-strong">
              Password
            </label>
            <input
              id={`${id}-password`}
              type="password"
              autoComplete="new-password"
              className={inputClass}
              value={password}
              readOnly={submitting}
              aria-invalid={fields.password ? true : undefined}
              aria-describedby={fields.password ? `${id}-password-error` : undefined}
              onChange={(e) => setPassword(e.target.value)}
            />
            {fields.password && (
              <p id={`${id}-password-error`} className="small text-danger">
                {fields.password}
              </p>
            )}
          </div>
        </>
      )}
      <p role="alert" className="small min-h-[1lh] text-danger">
        {message}
      </p>
      {status === "signIn" && (
        <Link
          href={`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`}
          className={linkButtonClass}
        >
          Sign in to accept
        </Link>
      )}
      <button type="submit" disabled={!ready} className={primaryButtonClass}>
        {submitting && <Spinner />}
        Join workspace
      </button>
    </form>
  );
}
