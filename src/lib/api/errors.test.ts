import { describe, expect, it } from "vitest";
import { z } from "zod";
import { apiError, validationError } from "./errors";

describe("apiError", () => {
  it("returns the §2 envelope with the code's status, message and request id", async () => {
    const response = apiError("not_a_member", { requestId: "req-1" });

    expect(response.status).toBe(403);
    expect(response.headers.get("x-request-id")).toBe("req-1");
    expect(await response.json()).toEqual({
      error: { code: "not_a_member", message: expect.any(String), requestId: "req-1" },
    });
  });

  it("includes fields and retryAfter only when given", async () => {
    const response = apiError("rate_limited", { requestId: "req-2", retryAfter: 7 });
    const { error } = await response.json();
    expect(error.retryAfter).toBe(7);
    expect(error).not.toHaveProperty("fields");
  });

  it("turns a Zod error into validation_failed with one message per field", async () => {
    const result = z.strictObject({ email: z.email() }).safeParse({ email: "x", other: 1 });
    if (result.success) throw new Error("expected a parse failure");

    const response = validationError(result.error, "req-3");

    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error.code).toBe("validation_failed");
    expect(error.fields).toEqual({ email: expect.any(String), other: expect.any(String) });
  });
});
