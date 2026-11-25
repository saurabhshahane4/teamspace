import { describe, expect, it } from "vitest";
import { GET as health } from "@/app/api/health/route";

// docs/api.md §3.7, ADR-0013: the uptime check for staging and production.
describe("GET /api/health", () => {
  it("returns 200 { ok: true, db: 'up' } when the database answers", async () => {
    const response = await health();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, db: "up" });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
});
