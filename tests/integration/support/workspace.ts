import { createServiceClient } from "@/lib/supabase/service";
import { sessionFor } from "./http";
import { createTestUser } from "./users";

// A workspace made for one test file, with people in the roles it needs, so tests that change
// roles or deactivate people never touch the seed (docs/plans/slice-14.md §3.4). Test-only: uses
// the service client.
const db = createServiceClient();

export interface Person {
  id: string;
  email: string;
  cookies: string[];
}

/** A workspace with one admin, who is signed in. */
export async function makeWorkspace(label = "settings") {
  const admin = await createTestUser(`${label}-admin`);
  const created = await db
    .from("workspace")
    .insert({ name: `${label} workspace`, created_by: admin.id })
    .select("id")
    .single();
  if (created.error) throw created.error;
  const ws = created.data.id;
  const member = await db
    .from("workspace_member")
    .insert({ workspace_id: ws, user_id: admin.id, role: "admin" });
  if (member.error) throw member.error;
  const person: Person = {
    id: admin.id,
    email: admin.email,
    cookies: await sessionFor(admin.email),
  };
  return { ws, admin: person };
}

/** Adds a person in a role; `signIn: false` skips the session (the sign-in rate limit is shared). */
export async function addPerson(
  ws: string,
  label: string,
  role: "member" | "admin" | "guest",
  signIn = true,
): Promise<Person> {
  const user = await createTestUser(label);
  const { error } = await db
    .from("workspace_member")
    .insert({ workspace_id: ws, user_id: user.id, role });
  if (error) throw error;
  return { id: user.id, email: user.email, cookies: signIn ? await sessionFor(user.email) : [] };
}

/** A public channel in the workspace with the people in it. */
export async function addChannel(ws: string, creator: string, name: string, members: string[]) {
  const { data, error } = await db.rpc("create_channel", {
    p_actor: creator,
    p_workspace: ws,
    p_name: name,
    p_visibility: "public",
    p_topic: null as unknown as string,
    p_request_id: "test",
  });
  if (error) throw error;
  const channelId = (data as { channel: { id: string } }).channel.id;
  for (const user of members) {
    if (user === creator) continue;
    const joined = await db.rpc("add_channel_member", {
      p_actor: creator,
      p_channel: channelId,
      p_user: user,
      p_request_id: "test",
    });
    if (joined.error) throw joined.error;
  }
  return channelId;
}
