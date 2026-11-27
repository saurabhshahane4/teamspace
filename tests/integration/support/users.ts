import { randomUUID } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { SEED_PASSWORD } from "./http";

/**
 * A fresh confirmed user with a profile and no workspace, under a random email so tests never
 * touch the seed (docs/plans/slice-4.md §2 notes). Test-only: uses the service client.
 */
export async function createTestUser(label: string, password = SEED_PASSWORD) {
  const db = createServiceClient();
  const email = `${label}-${randomUUID().slice(0, 8)}@acme.test`;
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  const id = data.user.id;
  const profile = await db.from("profile").insert({ id, display_name: label, avatar_color: 1 });
  if (profile.error) throw profile.error;
  return { id, email, password };
}

/** An email that has no account. */
export const unknownEmail = (label: string) => `${label}-${randomUUID().slice(0, 8)}@acme.test`;
