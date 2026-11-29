"use client";

import { useCallback, useEffect, useId, useReducer, useRef, useState } from "react";
import { inputClass } from "@/components/auth/form-styles";
import { reduceSave, saveMessage, type SaveState } from "@/lib/settings/autosave";

// AC-72 · every settings change saves on its own, shows "Saving…" and "Saved", and on a failure
// shows an inline error while the control goes back to the last saved value (docs/screens.md
// SCR-15 "Saving"). These are the building blocks the sections use; each control has its own state.

export interface ApiResult<T = unknown> {
  ok: boolean;
  /** The error code of docs/api.md §2; never shown as text. */
  code?: string;
  /** Per-field messages of a validation_failed. */
  fields?: Record<string, string>;
  retryAfter?: number;
  data?: T;
}

/** What a text control's `save` answers: the request's result and, on success, the value as stored. */
export type SettingResult = ApiResult<unknown> & { stored?: string };

/** One request to /api; the body is JSON when given. Network errors are `{ ok: false }`. */
export async function sendJson<T = unknown>(
  method: string,
  url: string,
  body?: unknown,
): Promise<ApiResult<T>> {
  try {
    const response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 204) return { ok: true };
    const json: unknown = await response.json().catch(() => null);
    if (response.ok) return { ok: true, data: json as T };
    const error = (
      json as { error?: { code?: string; fields?: Record<string, string>; retryAfter?: number } }
    )?.error;
    return { ok: false, code: error?.code, fields: error?.fields, retryAfter: error?.retryAfter };
  } catch {
    return { ok: false };
  }
}

/** The save state of one control, and `run` to save through it. */
export function useAutosave() {
  const [state, dispatch] = useReducer(reduceSave, { status: "idle" } as SaveState);
  const pending = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const run = useCallback(
    async <R extends ApiResult<unknown>>(save: () => Promise<R>): Promise<R> => {
      pending.current += 1;
      if (timer.current) clearTimeout(timer.current);
      dispatch({ type: "start" });
      const result = await save();
      pending.current -= 1;
      const stillPending = pending.current > 0;
      if (result.ok) {
        dispatch({ type: "saved", stillPending });
        if (!stillPending) timer.current = setTimeout(() => dispatch({ type: "reset" }), 2_000);
      } else {
        dispatch({ type: "failed", message: saveMessage(result.code), stillPending });
      }
      return result;
    },
    [],
  );

  return { state, run };
}

/** "Saving…" and "Saved" as a polite status, and an error as an alert (AC-72). */
export function SaveStatus({ state, id }: { state: SaveState; id?: string }) {
  return (
    <>
      <span id={id} role="status" aria-live="polite" className="small min-h-[1lh] text-ink-muted">
        {state.status === "saving" ? "Saving…" : state.status === "saved" ? "Saved" : ""}
      </span>
      {state.status === "error" && (
        <p role="alert" className="small text-danger">
          {state.message}
        </p>
      )}
    </>
  );
}

/**
 * A text control that saves on blur or Enter when the value changed, and goes back to the last
 * saved value when the save fails (AC-72). `save` returns the stored value so a trimmed or
 * normalised one replaces what was typed.
 */
export function TextSetting({
  label,
  initial,
  maxLength,
  save,
  hint,
  list,
  placeholder,
  name,
  allowEmpty = false,
}: {
  label: string;
  initial: string;
  maxLength: number;
  /** Returns the result and, on success, the value as stored. */
  save: (value: string) => Promise<SettingResult>;
  hint?: string;
  /** The id of a `<datalist>` of suggestions. */
  list?: string;
  placeholder?: string;
  name: string;
  allowEmpty?: boolean;
}) {
  const id = useId();
  const [value, setValue] = useState(initial);
  const saved = useRef(initial);
  const { state, run } = useAutosave();

  async function commit() {
    const next = value.trim();
    if (next === saved.current) {
      if (value !== next) setValue(next);
      return;
    }
    if (next === "" && !allowEmpty) {
      setValue(saved.current);
      return;
    }
    const result = await run(() => save(next));
    if (result.ok) {
      saved.current = result.stored ?? next;
      setValue(saved.current);
    } else {
      setValue(saved.current); // the previous value comes back
    }
  }

  return (
    <div className="flex max-w-md flex-col gap-100">
      <label htmlFor={id} className="body-strong">
        {label}
      </label>
      <input
        id={id}
        name={name}
        type="text"
        value={value}
        maxLength={maxLength}
        list={list}
        placeholder={placeholder}
        aria-describedby={`${id}-status`}
        onChange={(event) => setValue(event.target.value.slice(0, maxLength))}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void commit();
          }
        }}
        className={inputClass}
      />
      {hint && <p className="small text-ink-muted">{hint}</p>}
      <SaveStatus state={state} id={`${id}-status`} />
    </div>
  );
}

/** A switch that saves on change and flips back when the save fails (AC-72). */
export function SwitchSetting({
  label,
  hint,
  initial,
  save,
  name,
}: {
  label: string;
  hint?: string;
  initial: boolean;
  save: (value: boolean) => Promise<ApiResult>;
  name: string;
}) {
  const id = useId();
  const [checked, setChecked] = useState(initial);
  const { state, run } = useAutosave();

  async function toggle(next: boolean) {
    const previous = checked;
    setChecked(next);
    const result = await run(() => save(next));
    if (!result.ok) setChecked(previous);
  }

  return (
    <div className="flex flex-col gap-100">
      <label className="flex items-start gap-200 body" htmlFor={id}>
        <input
          id={id}
          name={name}
          type="checkbox"
          role="switch"
          checked={checked}
          aria-describedby={`${id}-status`}
          onChange={(event) => void toggle(event.target.checked)}
          className="mt-050 size-400 shrink-0 accent-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        />
        <span>{label}</span>
      </label>
      {hint && <p className="small ml-600 text-ink-muted">{hint}</p>}
      <div className="ml-600 flex flex-col gap-100">
        <SaveStatus state={state} id={`${id}-status`} />
      </div>
    </div>
  );
}
