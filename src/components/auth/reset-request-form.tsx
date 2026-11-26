"use client";

import { useState, type FormEvent } from "react";
import { inputClass, linkButtonClass, primaryButtonClass } from "./form-styles";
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
    <form className="flex flex-col gap-300" onSubmit={onSubmit} noValidate aria-busy={submitting}>
      <h2 className="title">Reset password</h2>
      <div className="flex flex-col gap-100">
        <label htmlFor="reset-email" className="body-strong">
          Email
        </label>
        <input
          id="reset-email"
          name="email"
          type="email"
          autoComplete="email"
          className={inputClass}
          value={email}
          readOnly={submitting}
          aria-describedby="reset-status"
          onChange={(e) => {
            setEmail(e.target.value);
            if (status === "sent") setStatus("idle");
          }}
        />
      </div>
      <p id="reset-status" role="status" className="small min-h-[1lh] text-ink">
        {status === "sent" ? RESET_SENT : ""}
      </p>
      <button type="submit" disabled={!email.trim()} className={primaryButtonClass}>
        {submitting && <Spinner />}
        {submitting ? "Sending…" : "Send reset link"}
      </button>
      <button type="button" onClick={onBack} className={linkButtonClass}>
        Back to sign in
      </button>
    </form>
  );
}
