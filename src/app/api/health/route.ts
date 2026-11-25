import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.7, ADR-0013: uptime check. A trivial query proves the database answers.
export const dynamic = "force-dynamic";

export async function GET() {
  let up = false;
  try {
    const { error } = await createServiceClient().from("workspace").select("id").limit(1);
    up = !error;
  } catch {
    up = false;
  }
  return NextResponse.json(
    { ok: up, db: up ? "up" : "down" },
    { status: up ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
