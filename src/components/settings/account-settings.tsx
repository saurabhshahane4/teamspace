"use client";

import { useId, useState, type FormEvent } from "react";
import { inputClass, primaryButtonClass } from "@/components/auth/form-styles";
import { SaveStatus, sendJson, useAutosave } from "@/components/settings/autosave";
import { MIN_PASSWORD } from "@/lib/contracts/settings";

const SECONDARY =
  "flex h-control w-fit items-center justify-center rounded-md border border-ink-muted px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/** "Try again in 12 minutes", from the seconds the API gives. */
function retryText(seconds: number | undefined): string {
  const minutes = Math.max(1, Math.ceil((seconds ?? 60) / 60));
  return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}

/**
 * SCR-15 · Account (AC-69): the sign-in email (read-only), "Change password" (the current one is
 * verified on the server), and "Sign out of all other sessions". A rejected field keeps what was
 * typed, apart from the passwords, which are cleared on success only.
 */
export function AccountSettings({ email }: { email: string }) {
  const id = useId();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const sessions = useAutosave();
  const [sessionsDone, setSessionsDone] = useState(false);

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setDone(false);
    const found: Record<string, string> = {};
    if (!current) found.currentPassword = "Enter your current password.";
    if (next.length < MIN_PASSWORD) found.newPassword = `Use at least ${MIN_PASSWORD} characters.`;
    else if (next === current) found.newPassword = "Choose a password you haven't used here.";
    if (confirm !== next) found.confirm = "The two passwords don't match.";
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setBusy(true);
    const result = await sendJson("POST", "/api/me/password", {
      currentPassword: current,
      newPassword: next,
    });
    setBusy(false);
    if (result.ok) {
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
      return;
    }
    if (result.code === "invalid_credentials")
      setErrors({ currentPassword: "Current password is incorrect." });
    else if (result.code === "rate_limited") setErrors({ form: retryText(result.retryAfter) });
    else if (result.code === "validation_failed")
      setErrors({
        newPassword:
          result.fields?.newPassword ??
          "This password can't be used. Choose a longer, different one.",
      });
    else setErrors({ form: "Couldn't change the password. Try again." });
  }

  async function signOutOthers() {
    setSessionsDone(false);
    const result = await sessions.run(() => sendJson("POST", "/api/me/sessions/revoke-others"));
    setSessionsDone(result.ok);
  }

  return (
    <div className="flex max-w-md flex-col gap-600">
      <section aria-labelledby={`${id}-email`} className="flex flex-col gap-100">
        <h2 id={`${id}-email`} className="body-strong">
          Email
        </h2>
        <p className="body" data-account-email>
          {email}
        </p>
        <p className="small text-ink-muted">You sign in with this address.</p>
      </section>

      <form
        aria-labelledby={`${id}-password`}
        onSubmit={changePassword}
        noValidate
        className="flex flex-col gap-300"
      >
        <h2 id={`${id}-password`} className="body-strong">
          Change password
        </h2>
        <Field
          id={`${id}-current`}
          label="Current password"
          value={current}
          onChange={setCurrent}
          error={errors.currentPassword}
          autoComplete="current-password"
        />
        <Field
          id={`${id}-new`}
          label="New password"
          value={next}
          onChange={setNext}
          error={errors.newPassword}
          autoComplete="new-password"
        />
        <Field
          id={`${id}-confirm`}
          label="Confirm new password"
          value={confirm}
          onChange={setConfirm}
          error={errors.confirm}
          autoComplete="new-password"
        />
        {errors.form && (
          <p role="alert" className="small text-danger">
            {errors.form}
          </p>
        )}
        {done && (
          <p role="status" className="small text-ink">
            Password changed. Your other sessions were signed out.
          </p>
        )}
        <button type="submit" className={`${primaryButtonClass} w-fit`} disabled={busy}>
          {busy ? "Changing…" : "Change password"}
        </button>
      </form>

      <section aria-labelledby={`${id}-sessions`} className="flex flex-col gap-200">
        <h2 id={`${id}-sessions`} className="body-strong">
          Sessions
        </h2>
        <p className="small text-ink-muted">
          Signs you out everywhere except this browser. Use it if you lost a device.
        </p>
        <button
          type="button"
          className={SECONDARY}
          disabled={sessions.state.status === "saving"}
          onClick={() => void signOutOthers()}
        >
          Sign out of all other sessions
        </button>
        <SaveStatus state={sessions.state} />
        {sessionsDone && sessions.state.status !== "error" && (
          <p role="status" className="small text-ink">
            Other sessions were signed out.
          </p>
        )}
      </section>
    </div>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  error,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  autoComplete: string;
}) {
  return (
    <div className="flex flex-col gap-100">
      <label htmlFor={id} className="body">
        {label}
      </label>
      <input
        id={id}
        type="password"
        value={value}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
