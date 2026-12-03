"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { ErrorBody } from "@/lib/contracts/errors";
import { authInputClass, authPrimaryClass } from "./form-styles";
import { Spinner } from "./spinner";

type Status = "idle" | "submitting" | "invalid" | "expired" | "network" | "error";

const MESSAGES: Partial<Record<Status, string>> = {
  expired: "This reset link has expired. Request a new one from the sign-in page.",
  network: "Couldn't save the password. Check your connection and try again.",
  error: "Something went wrong. Try again.",
};

/**
 * AC-40 · New password form in the SCR-01 layout and states (default: "Save password" disabled
 * until filled; submitting: spinner, field read-only; error inline). On success, the sign-in
 * landing (`/` sends the user to their last workspace).
 */
export function SetPasswordForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const submitting = status === "submitting";
  const message = status === "invalid" ? fieldError : MESSAGES[status];

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || submitting) return;
    setStatus("submitting");
    let response: Response;
    try {
      response = await fetch("/api/auth/update-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
    } catch {
      setStatus("network");
      return;
    }
    if (response.ok) {
      router.replace("/");
      router.refresh();
      return;
    }
    const body = (await response.json().catch(() => null)) as ErrorBody | null;
    const code = body?.error.code;
    if (code === "validation_failed") {
      setFieldError(body?.error.fields?.password ?? "This password can't be used.");
      setStatus("invalid");
    } else {
      setStatus(code === "unauthenticated" ? "expired" : "error");
    }
  }

  return (
    <form className="flex flex-col gap-500" onSubmit={onSubmit} noValidate aria-busy={submitting}>
      <h1 className="display">Set a new password</h1>
      <div className="flex flex-col gap-100">
        <label htmlFor="new-password" className="body-strong">
          New password
        </label>
        <input
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          className={authInputClass}
          value={password}
          readOnly={submitting}
          aria-invalid={status === "invalid" || undefined}
          aria-describedby={message ? "set-password-error" : undefined}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <p id="set-password-error" role="alert" className="small min-h-[1lh] text-danger">
        {message}
      </p>
      <button type="submit" disabled={!password} className={authPrimaryClass}>
        {submitting && <Spinner />}
        {submitting ? "Saving…" : "Save password"}
      </button>
    </form>
  );
}
