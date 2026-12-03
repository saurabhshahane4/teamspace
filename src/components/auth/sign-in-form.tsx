"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { SignInResult } from "@/lib/contracts/auth";
import type { ErrorBody } from "@/lib/contracts/errors";
import { authInputClass, authLinkClass, authPrimaryClass } from "./form-styles";
import { Spinner } from "./spinner";

type Status = "idle" | "submitting" | "credentials" | "network" | "error";

const MESSAGES: Partial<Record<Status, string>> = {
  credentials: "Email or password is incorrect",
  network: "Couldn't sign in. Check your connection and try again.",
  error: "Something went wrong. Try again.",
};

// SCR-01 states: default (button disabled until both fields are filled), submitting (spinner,
// fields read-only), credentials error (never says which field, AC-02), network error.
// "Forgot password?" switches SCR-01 to its Reset password state (AC-40). Slice 22 (AC-116): the
// heading, a show-password button and the invite-only note, in the sign-in frame (AuthFrame). With `next` (already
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
  // AC-116: show or hide the password as typed (TL-13).
  const [shown, setShown] = useState(false);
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
    <form
      className="flex flex-col gap-500"
      onSubmit={onSubmit}
      noValidate
      aria-busy={submitting}
      aria-labelledby="sign-in-title"
    >
      <div className="flex flex-col gap-100">
        <h1 id="sign-in-title" className="display">
          Sign in
        </h1>
        <p className="body text-ink-muted">Use the email your invitation was sent to.</p>
      </div>
      <div className="flex flex-col gap-150">
        <label htmlFor="email" className="small font-semibold">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          className={authInputClass}
          value={email}
          readOnly={submitting}
          aria-invalid={status === "credentials" || undefined}
          aria-describedby={message ? "sign-in-error" : undefined}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-150">
        <label htmlFor="password" className="small font-semibold">
          Password
        </label>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={shown ? "text" : "password"}
            autoComplete="current-password"
            className={`${authInputClass} pr-1200`}
            value={password}
            readOnly={submitting}
            aria-invalid={status === "credentials" || undefined}
            aria-describedby={message ? "sign-in-error" : undefined}
            onChange={(e) => setPassword(e.target.value)}
          />
          {/* AC-116 (TL-13): its name is text, not aria-label, so the field's label stays unique. */}
          <button
            type="button"
            aria-pressed={shown}
            aria-controls="password"
            data-show-password
            onClick={() => setShown((value) => !value)}
            className="absolute top-1/2 right-050 flex size-touch -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            {shown ? <EyeOff aria-hidden size={20} /> : <Eye aria-hidden size={20} />}
            <span className="sr-only">Show password</span>
          </button>
        </div>
      </div>
      <p id="sign-in-error" role="alert" className="-my-200 small min-h-[1lh] text-danger">
        {message}
      </p>
      <button type="submit" disabled={!email || !password} className={authPrimaryClass}>
        {submitting && <Spinner />}
        {submitting ? "Signing in…" : "Sign in"}
      </button>
      <button type="button" onClick={onForgotPassword} className={authLinkClass}>
        Forgot password?
      </button>
      <p className="border-t border-ink-muted/30 pt-500 small text-ink-muted">
        New to teamspace? Workspaces are invite-only. Ask an admin to send you an invitation.
      </p>
    </form>
  );
}
