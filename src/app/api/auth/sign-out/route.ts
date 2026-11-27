import { NextResponse } from "next/server";
import { mutation, requireUser } from "@/lib/api/handler";

// docs/api.md §3.1. ADR-0006: sign-out ends every session of the user.
export const POST = mutation(async (_request, { supabase }) => {
  await requireUser(supabase);
  const { error } = await supabase.auth.signOut({ scope: "global" });
  if (error) throw error;
  return new NextResponse(null, { status: 204 });
});
