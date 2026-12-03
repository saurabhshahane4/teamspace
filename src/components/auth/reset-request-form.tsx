"use client";

import { useState, type FormEvent } from "react";
import { authInputClass, authLinkClass, authPrimaryClass } from "./form-styles";
import { Spinner } from "./spinner";

export const RESET_SENT = "If that email has an account, we've sent a reset link.";

interface ResetRequestFormProps {
  onBack: () => void;
}

/**
 * SCR-01 "Reset password" state (AC-40). Whatever the response, including a network error, the
 * same message follows: the page never tells whether the email has an account.
 */
export function ResetRequestForm({ onBack }: ResetRequestFormProps) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "submitting" | "sent">("idle");
  const submitting = status === "submitting";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim() || submitting) return;
    setStatus("submitting");
    try {
      await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
    } catch {
      // Same message as success (AC-40).
    }
    setStatus("sent");
  }

  return (
    <form
      className="flex flex-col gap-500"
      onSubmit={onSubmit}
      noValidate
      aria-busy={submitting}
      aria-labelledby="reset-title"
    >
      {/* AC-116: the Reset password state is the page's main heading in the sign-in frame. */}
      <div className="flex flex-col gap-100">
        <h1 id="reset-title" className="display">
          Reset password
        </h1>
        <p className="body text-ink-muted">We&apos;ll email you a link to set a new one.</p>
      </div>
      <div className="flex flex-col gap-150">
        <label htmlFor="reset-email" className="small font-semibold">
          Email
        </label>
        <input
          id="reset-email"
          name="email"
          type="email"
          autoComplete="email"
          className={authInputClass}
          value={email}
          readOnly={submitting}
          aria-describedby="reset-status"
          onChange={(e) => {
            setEmail(e.target.value);
            if (status === "sent") setStatus("idle");
          }}
        />
      </div>
      <p id="reset-status" role="status" className="-my-200 small min-h-[1lh] text-ink">
        {status === "sent" ? RESET_SENT : ""}
      </p>
      <button type="submit" disabled={!email.trim()} className={authPrimaryClass}>
        {submitting && <Spinner />}
        {submitting ? "Sending…" : "Send reset link"}
      </button>
      <button type="button" onClick={onBack} className={authLinkClass}>
        Back to sign in
      </button>
    </form>
  );
}
