"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { SignInResult } from "@/lib/contracts/auth";
import type { ErrorBody } from "@/lib/contracts/errors";
import { inputClass, linkButtonClass, primaryButtonClass } from "./form-styles";
import { Spinner } from "./spinner";

type Status = "idle" | "submitting" | "credentials" | "network" | "error";

const MESSAGES: Partial<Record<Status, string>> = {
  credentials: "Email or password is incorrect",
  network: "Couldn't sign in. Check your connection and try again.",
  error: "Something went wrong. Try again.",
};

// SCR-01 states: default (button disabled until both fields are filled), submitting (spinner,
// fields read-only), credentials error (never says which field, AC-02), network error.
// "Forgot password?" switches SCR-01 to its Reset password state (AC-40). With `next` (already
// checked by safeNextPath), a successful sign-in goes there instead of the landing (AC-38).
export function SignInForm({
  next = null,
  onForgotPassword,
}: {
  next?: string | null;
  onForgotPassword: () => void;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const submitting = status === "submitting";
  const message = MESSAGES[status];

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email || !password || submitting) return;
    setStatus("submitting");
    let response: Response;
    try {
      response = await fetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
    } catch {
      setStatus("network");
      return;
    }
    if (response.ok) {
      const { redirectTo } = (await response.json()) as SignInResult;
      router.replace(next ?? redirectTo);
      router.refresh();
      return;
    }
    const body = (await response.json().catch(() => null)) as ErrorBody | null;
    const code = body?.error.code;
    setStatus(
      code === "invalid_credentials" || code === "validation_failed" ? "credentials" : "error",
    );
  }

  return (
    <form className="flex flex-col gap-300" onSubmit={onSubmit} noValidate aria-busy={submitting}>
      <div className="flex flex-col gap-100">
        <label htmlFor="email" className="body-strong">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          className={inputClass}
          value={email}
          readOnly={submitting}
          aria-invalid={status === "credentials" || undefined}
          aria-describedby={message ? "sign-in-error" : undefined}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-100">
        <label htmlFor="password" className="body-strong">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          className={inputClass}
          value={password}
          readOnly={submitting}
          aria-invalid={status === "credentials" || undefined}
          aria-describedby={message ? "sign-in-error" : undefined}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <p id="sign-in-error" role="alert" className="small min-h-[1lh] text-danger">
        {message}
      </p>
      <button type="submit" disabled={!email || !password} className={primaryButtonClass}>
        {submitting && <Spinner />}
        {submitting ? "Signing in…" : "Sign in"}
      </button>
      <button type="button" onClick={onForgotPassword} className={linkButtonClass}>
        Forgot password?
      </button>
    </form>
  );
}
