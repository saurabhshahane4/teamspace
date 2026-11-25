import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { ERRORS, type ErrorBody, type ErrorCode } from "@/lib/contracts/errors";

interface ErrorOptions {
  requestId: string;
  fields?: Record<string, string>;
  retryAfter?: number;
}

/** An error response in the docs/api.md §2 envelope, with the code's HTTP status. */
export function apiError(code: ErrorCode, { requestId, fields, retryAfter }: ErrorOptions) {
  const { status, message } = ERRORS[code];
  const body: ErrorBody = { error: { code, message, requestId } };
  if (fields) body.error.fields = fields;
  if (retryAfter !== undefined) body.error.retryAfter = retryAfter;
  return NextResponse.json(body, { status, headers: { "x-request-id": requestId } });
}

/** 400 validation_failed, with one message per field path (`""` for the body itself). */
export function validationError(error: ZodError, requestId: string) {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) fields[[...issue.path, key].join(".")] ??= "Unknown field.";
      continue;
    }
    fields[issue.path.join(".")] ??= issue.message;
  }
  return apiError("validation_failed", { requestId, fields });
}

/** Thrown inside a handler to answer with an error code (see `mutation`). */
export class ApiFailure extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly options: Omit<ErrorOptions, "requestId"> = {},
  ) {
    super(code);
  }
}
