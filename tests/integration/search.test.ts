import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { parseQuery } from "@/lib/search/query";
import { SEARCH_PAGE, searchMessages, type SearchResult } from "@/lib/search/read";
import type { Database } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { SEED_PASSWORD } from "./support/http";
import { createTestUser } from "./support/users";

// Slice 10 (docs/plans/slice-10.md §3.4; docs/api.md §4; ADR-0018) · search and the switcher's
// people lookup as real signed-in people, over PostgREST: what `searchMessages` returns is what the
// page shows. AC-48, AC-07, AC-09, AC-45, AC-50. Everything is made for this file in a workspace of
// its own, so no seed user, channel or posting limit is touched.

const db = createServiceClient(); // test-only: building the workspace and posting as people
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const word = `needle${randomUUID().slice(0, 8)}`; // every message carries it, so one search finds all

interface Person {
  id: string;
  name: string;
  client: SupabaseClient<Database>;
}

const ids = { ws: randomUUID(), allHands: "", secret: "", inner: "", dm: "" };
let ada: Person; // admin, in #all-hands only
let mo: Person; // member: #all-hands, #inner, a DM with Bo
let bo: Person; // member: #all-hands, #secret, the DM with Mo
let gus: Person; // guest: #inner only
let zed: Person; // member who wrote in #inner, then left it
const posted: Record<string, string> = {};

async function person(label: string, role: "member" | "admin" | "guest"): Promise<Person> {
  const user = await createTestUser(label);
  const name = `${label}${user.id.slice(0, 4)}`;
  await db.from("profile").update({ display_name: name }).eq("id", user.id);
  const { error } = await db
    .from("workspace_member")
    .insert({ workspace_id: ids.ws, user_id: user.id, role });
  if (error) throw error;
  const client = createClient<Database>(url, anonKey, { auth: { persistSession: false } });
  const signedIn = await client.auth.signInWithPassword({
    email: user.email,
    password: SEED_PASSWORD,
  });
  if (signedIn.error) throw signedIn.error;
  return { id: user.id, name, client };
}

async function post(who: Person, channel: string, body: string, parent: string | null = null) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const { data, error } = await db.rpc("post_message", {
      p_actor: who.id,
      p_channel: channel,
      p_parent: parent as string,
      p_body: body,
      p_client_msg_id: randomUUID(),
    });
    if (error) throw error;
    const result = data as { ok: boolean; code?: string; message?: { id: string } };
    if (result.ok) return result.message!.id;
    // 10 messages per person per 10 s (api.md §5): wait out the window
    if (result.code !== "rate_limited") throw new Error(`post_message: ${result.code}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("post_message: still rate limited");
}

async function channel(owner: Person, name: string, visibility: "public" | "private") {
  const { data, error } = await db.rpc("create_channel", {
    p_actor: owner.id,
    p_workspace: ids.ws,
    p_name: `${name}-${randomUUID().slice(0, 6)}`,
    p_visibility: visibility,
  });
  if (error) throw error;
  return (data as { channel: { id: string } }).channel.id;
}

const search = (who: Person, text: string, cursor: Parameters<typeof searchMessages>[4] = null) =>
  searchMessages(who.client, ids.ws, parseQuery(text), who.id, cursor);
const bodies = (results: SearchResult[]) => results.map((result) => result.body);
const w = (text: string) => `${word} ${text}`;

beforeAll(async () => {
  const owner = await createTestUser("owner");
  const { error } = await db
    .from("workspace")
    .insert({ id: ids.ws, name: "Search tests", created_by: owner.id });
  if (error) throw error;
  ada = await person("Ada", "admin");
  mo = await person("Mo", "member");
  bo = await person("Bo", "member");
  gus = await person("Gus", "guest");
  zed = await person("Zed", "member");
  ids.allHands = await channel(ada, "all-hands", "public");
  ids.secret = await channel(bo, "secret", "private");
  ids.inner = await channel(mo, "inner", "private");
  const add = async (actor: Person, ch: string, user: Person) => {
    const { data } = await db.rpc("add_channel_member", {
      p_actor: actor.id,
      p_channel: ch,
      p_user: user.id,
    });
    if ((data as { ok: boolean }).ok !== true)
      throw new Error(`add ${user.name}: ${JSON.stringify(data)}`);
  };
  for (const user of [mo, bo, zed]) await add(ada, ids.allHands, user);
  await add(mo, ids.inner, zed);
  // A guest is added to a channel they were invited to; the tests skip the invitation.
  const guest = await db
    .from("channel_member")
    .insert({ channel_id: ids.inner, user_id: gus.id, workspace_id: ids.ws });
  if (guest.error) throw guest.error;
  const dm = await db.rpc("start_dm", { p_actor: mo.id, p_workspace: ids.ws, p_users: [bo.id] });
  ids.dm = (dm.data as { channel: { id: string } }).channel.id;

  posted.hello = await post(mo, ids.allHands, w("hello all hands"));
  posted.reply = await post(bo, ids.allHands, w("a reply in the thread"), posted.hello);
  posted.secret = await post(bo, ids.secret, w("secret plans"));
  posted.inner = await post(mo, ids.inner, w("inner circle"));
  posted.zed = await post(zed, ids.inner, w("written by someone who left"));
  posted.dm = await post(bo, ids.dm, w("dm between mo and bo"));
  posted.gone = await post(mo, ids.allHands, w("deleted words gone"));
  posted.edited = await post(mo, ids.allHands, w("before zebra"));
  await db.rpc("delete_message", { p_actor: mo.id, p_message: posted.gone });
  await db.rpc("edit_message", {
    p_actor: mo.id,
    p_message: posted.edited,
    p_body: w("after edit"),
  });
  await db.rpc("leave_channel", { p_actor: zed.id, p_channel: ids.inner });
  // distinct times, so "newest first" has an order
  const order = ["hello", "reply", "secret", "inner", "zed", "dm", "edited"];
  for (const [i, key] of order.entries())
    await db
      .from("message")
      .update({ created_at: new Date(Date.now() - (order.length - i) * 60_000).toISOString() })
      .eq("id", posted[key]);
}, 90_000);

describe("search as a signed-in person", () => {
  it("AC-48 c1 · a member finds channels, a thread reply and a conversation, newest first, with names", async () => {
    const { results, next } = await search(mo, word);
    expect(next).toBeNull();
    expect(bodies(results)).toEqual([
      w("after edit"),
      w("dm between mo and bo"),
      w("written by someone who left"),
      w("inner circle"),
      w("a reply in the thread"),
      w("hello all hands"),
    ]);
    const [edited, dm, , , reply] = results;
    expect(edited.channel).toMatchObject({ kind: "channel", visibility: "public", joined: true });
    expect(edited.author?.displayName).toBe(mo.name);
    // A conversation is named by the other person, never by its stored name.
    expect(dm.channel).toMatchObject({ kind: "dm", label: bo.name });
    expect(dm.channel.label).not.toMatch(/^dm-/);
    expect(reply.parentId).toBe(posted.hello);
  });

  it("AC-48 c2 · a deleted message and the old text of an edited one never match", async () => {
    expect(bodies((await search(mo, `${word} deleted`)).results)).toEqual([]);
    expect(bodies((await search(mo, `${word} zebra`)).results)).toEqual([]);
    expect(bodies((await search(mo, `${word} after edit`)).results)).toEqual([w("after edit")]);
  });

  it("AC-07 c1 · a private channel they aren't in never matches, and in:# its name finds nothing", async () => {
    const { results } = await search(mo, `${word} secret`);
    expect(results).toEqual([]);
    const name = (await db.from("channel").select("name").eq("id", ids.secret).single()).data!.name;
    expect((await search(mo, `${word} in:#${name}`)).results).toEqual([]);
  });

  it("AC-07 c2 · an admin who isn't a member finds only #all-hands: no override", async () => {
    const { results } = await search(ada, word);
    expect(bodies(results)).toEqual([
      w("after edit"),
      w("a reply in the thread"),
      w("hello all hands"),
    ]);
  });

  it("AC-45 c1 · only the participants find a conversation's messages", async () => {
    expect(bodies((await search(bo, `${word} dm`)).results)).toEqual([w("dm between mo and bo")]);
    expect((await search(ada, `${word} dm`)).results).toEqual([]);
    expect((await search(gus, `${word} dm`)).results).toEqual([]);
  });

  it("AC-09 c1 · a guest finds only the channel they're in; an author they can't see has no name", async () => {
    const { results } = await search(gus, word);
    expect(bodies(results)).toEqual([w("written by someone who left"), w("inner circle")]);
    // Zed left #inner and shares no channel with the guest, so the guest can't read his profile.
    expect(results[0].author).toBeNull();
    expect(results[1].author?.displayName).toBe(mo.name);
    expect(results.every((result) => result.channel.kind === "channel")).toBe(true);
  });

  it("AC-15 c1 · someone who left a channel finds nothing in it any more", async () => {
    const { results } = await search(zed, `${word} inner`);
    expect(results).toEqual([]);
  });

  it("AC-48 c3 · in:#channel narrows to one channel", async () => {
    const name = (await db.from("channel").select("name").eq("id", ids.allHands).single()).data!
      .name;
    const { results } = await search(mo, `${word} in:#${name}`);
    expect(bodies(results)).toEqual([
      w("after edit"),
      w("a reply in the thread"),
      w("hello all hands"),
    ]);
  });

  it("AC-48 c4 · from:@person narrows to that person, resolved only among people the searcher can see", async () => {
    expect(bodies((await search(mo, `${word} from:@${bo.name}`)).results)).toEqual([
      w("dm between mo and bo"),
      w("a reply in the thread"),
    ]);
    // Gus can't see Bo (they share no channel): the name matches no one, so there are no results.
    expect((await search(gus, `${word} from:@${bo.name}`)).results).toEqual([]);
    expect((await search(mo, `${word} from:@nobodyofthatname`)).results).toEqual([]);
  });

  it("AC-48 c5 · filters alone and empty text search for nothing", async () => {
    expect((await search(mo, "in:#general")).results).toEqual([]);
    expect((await search(mo, "")).results).toEqual([]);
  });

  it("AC-48 c6 · hostile text is only text: no error, no extra results", async () => {
    for (const text of [`${word}'; drop table message; --`, `${word} & | ! :* ( ) <->`, "\\ % _"]) {
      const { results } = await search(mo, text);
      expect(Array.isArray(results)).toBe(true);
    }
    expect(bodies((await search(mo, `${word} & hello`)).results)).toEqual([w("hello all hands")]);
  });

  it("AC-48 c7 · the word being typed matches by prefix", async () => {
    expect(bodies((await search(mo, `${word} hel`)).results)).toEqual([w("hello all hands")]);
  });
});

describe("search paging", () => {
  it("AC-48 c8 · pages of 20 follow one another newest first without repeats", async () => {
    const paging = `paging${randomUUID().slice(0, 8)}`;
    // 25 messages, written straight to the table (the posting limit is 10 per 10 s, api.md §5)
    const { data: channel } = await db
      .from("channel")
      .select("last_seq")
      .eq("id", ids.allHands)
      .single();
    const first_seq = channel!.last_seq;
    const rows = Array.from({ length: 25 }, (_, n) => ({
      channel_id: ids.allHands,
      author_id: bo.id,
      seq: first_seq + n + 1,
      change_seq: first_seq + n + 1,
      body: `${paging} ${n + 1}`,
      client_msg_id: randomUUID(),
      created_at: new Date(Date.now() - (30 - n) * 1000).toISOString(),
    }));
    const inserted = await db.from("message").insert(rows);
    expect(inserted.error).toBeNull();
    await db
      .from("channel")
      .update({ last_seq: first_seq + 25 })
      .eq("id", ids.allHands);
    const first = await search(mo, paging);
    expect(first.results).toHaveLength(SEARCH_PAGE);
    expect(first.next).not.toBeNull();
    const second = await search(mo, paging, first.next);
    expect(second.results).toHaveLength(5);
    expect(second.next).toBeNull();
    const all = [...first.results, ...second.results];
    expect(new Set(all.map((result) => result.id)).size).toBe(25);
    const times = all.map((result) => result.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
  }, 60_000);
});

describe("search permissions", () => {
  it("AC-48 c9 · signed out, the function can't be called", async () => {
    const anon = createClient<Database>(url, anonKey, { auth: { persistSession: false } });
    const { error } = await anon.rpc("search_messages", { ws: ids.ws, p_words: [word] });
    expect(error).not.toBeNull();
  });

  it("AC-48 c10 · a person outside the workspace finds nothing", async () => {
    const outsider = await createTestUser("outsider");
    const client = createClient<Database>(url, anonKey, { auth: { persistSession: false } });
    await client.auth.signInWithPassword({ email: outsider.email, password: SEED_PASSWORD });
    const { results } = await searchMessages(client, ids.ws, parseQuery(word), outsider.id, null);
    expect(results).toEqual([]);
  });
});

describe("people for the switcher", () => {
  it("AC-50 c1 · a member finds people by any word of the name; never themselves", async () => {
    const prefix = bo.name.slice(0, 3);
    const { data } = await mo.client.rpc("find_people", { ws: ids.ws, q: prefix });
    expect((data ?? []).map((row) => row.id)).toContain(bo.id);
    const self = await mo.client.rpc("find_people", { ws: ids.ws, q: mo.name });
    expect((self.data ?? []).map((row) => row.id)).not.toContain(mo.id);
  });

  it("AC-44 c1 · a guest finds only people they share a channel with", async () => {
    const { data } = await gus.client.rpc("find_people", { ws: ids.ws, q: "" });
    expect((data ?? []).map((row) => row.id).sort()).toEqual([mo.id].sort());
  });
});
