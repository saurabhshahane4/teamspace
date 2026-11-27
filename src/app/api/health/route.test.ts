import { describe, expect, it, vi } from "vitest";

// The database is unreachable: any query fails.
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: () => ({
      select: () => ({
        limit: async () => ({ data: null, error: { message: "connection refused" } }),
      }),
    }),
  }),
}));

describe("GET /api/health (ADR-0013)", () => {
  it("returns 503 { ok: false, db: 'down' } when the database doesn't answer", async () => {
    const { GET } = await import("./route");

    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, db: "down" });
  });
});
