"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { ErrorBody } from "@/lib/contracts/errors";
import type { Workspace } from "@/lib/contracts/workspaces";
import { inputClass, primaryButtonClass } from "./form-styles";
import { Spinner } from "./spinner";

type Status = "idle" | "submitting" | "invalid" | "failed";

/**
 * SCR-03 states: default ("Create" disabled until a name is entered), submitting (spinner, field
 * read-only), error (inline, with "Try again"; the name is kept). On success the new workspace
 * opens, its creator its admin (AC-39), in the SCR-02 empty state.
 */
export function CreateWorkspaceForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const submitting = status === "submitting";
  const named = name.trim().length > 0;

  async function create() {
    if (!named || submitting) return;
    setStatus("submitting");
    let response: Response;
    try {
      response = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });
    } catch {
      setStatus("failed");
      return;
    }
    if (response.ok) {
      const workspace = (await response.json()) as Workspace;
      router.replace(`/w/${workspace.id}`);
      router.refresh();
      return;
    }
    const body = (await response.json().catch(() => null)) as ErrorBody | null;
    if (body?.error.code === "validation_failed") {
      setFieldError(body.error.fields?.name ?? "Use 1–80 characters.");
      setStatus("invalid");
    } else {
      setStatus("failed");
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void create();
  }

  return (
    <form className="flex flex-col gap-300" onSubmit={onSubmit} noValidate aria-busy={submitting}>
      <div className="flex flex-col gap-100">
        <label htmlFor="workspace-name" className="body-strong">
          Workspace name
        </label>
        <input
          id="workspace-name"
          name="name"
          autoComplete="organization"
          maxLength={80}
          className={inputClass}
          value={name}
          readOnly={submitting}
          aria-invalid={status === "invalid" || undefined}
          aria-describedby={status === "invalid" ? "workspace-name-error" : undefined}
          onChange={(e) => setName(e.target.value)}
        />
        {status === "invalid" && (
          <p id="workspace-name-error" className="small text-danger">
            {fieldError}
          </p>
        )}
      </div>
      <div role="alert" className="flex min-h-[1lh] flex-wrap items-center gap-200">
        {status === "failed" && (
          <>
            <p className="small text-danger">
              Couldn&apos;t create the workspace. Check your connection and try again.
            </p>
            <button
              type="button"
              onClick={() => void create()}
              className="h-control rounded-md border border-ink-muted px-300 body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              Try again
            </button>
          </>
        )}
      </div>
      <button type="submit" disabled={!named} className={primaryButtonClass}>
        {submitting && <Spinner />}
        {submitting ? "Creating…" : "Create"}
      </button>
    </form>
  );
}
