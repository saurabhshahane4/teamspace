import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as content } from "@/app/api/attachments/[id]/content/route";
import { POST as complete } from "@/app/api/attachments/[id]/complete/route";
import { DELETE as discard } from "@/app/api/attachments/[id]/route";
import { POST as createUpload } from "@/app/api/channels/[id]/attachments/route";
import { POST as postMessage } from "@/app/api/channels/[id]/messages/route";
import { DELETE as deleteMessage } from "@/app/api/messages/[id]/route";
import { POST as createChannel } from "@/app/api/workspaces/[wsId]/channels/route";
import { LINK_TTL_SECONDS, MAX_FILE_BYTES } from "@/lib/files/limits";
import { signedDownloadUrl, sweepAbandoned } from "@/lib/files/server";
import { createServiceClient } from "@/lib/supabase/service";
import { ACME, PRIYA, params, send, sessionFor } from "./support/http";
import { createTestUser } from "./support/users";

// Slice 12 (docs/plans/slice-12.md §3.2) · the file routes (docs/api.md §3.5b). AC-55, AC-56, AC-57.
// The author is a member made for the test and the channel is the test's own, so the posting rate
// limit of the seed users isn't touched. Objects are real: Storage runs in the local stack.

const db = createServiceClient(); // test-only: members, audit rows and objects the API doesn't expose
const channels: string[] = [];
let author: { id: string; cookies: string[] };
let priya: string[];
let meera: string[];
let channelId: string;
let otherChannelId: string;

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3,
]);
const SVG = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
);
const HTML = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");

async function makeChannel(cookies: string[]) {
  const created = await createChannel(
    send(
      "POST",
      `/api/workspaces/${ACME}/channels`,
      { name: `files-${randomUUID().slice(0, 8)}`, visibility: "private" },
      { cookies },
    ),
    params({ wsId: ACME }),
  );
  expect(created.status).toBe(201);
  const id = (await created.json()).id as string;
  channels.push(id);
  return id;
}

beforeAll(async () => {
  const user = await createTestUser("filer");
  const { error } = await db
    .from("workspace_member")
    .insert({ workspace_id: ACME, user_id: user.id, role: "member" });
  if (error) throw error;
  author = { id: user.id, cookies: await sessionFor(user.email) };
  [priya, meera] = await Promise.all([
    sessionFor("priya@acme.test"),
    sessionFor("meera@acme.test"),
  ]);
  channelId = await makeChannel(author.cookies);
  otherChannelId = await makeChannel(author.cookies);
  // Priya is in the first channel; Meera (a guest) in neither.
  const member = await db
    .from("channel_member")
    .insert({ channel_id: channelId, user_id: PRIYA, workspace_id: ACME });
  if (member.error) throw member.error;
});

afterAll(async () => {
  if (channels.length)
    await db.from("channel").update({ deleted_at: new Date().toISOString() }).in("id", channels);
});

type Created = {
  attachment: { id: string; name: string; size: number; status: string };
  upload: { url: string; method: string };
};

const create = (channel: string, cookies: string[], body: unknown) =>
  createUpload(
    send("POST", `/api/channels/${channel}/attachments`, body, { cookies }),
    params({ id: channel }),
  );
const finish = (id: string, cookies: string[]) =>
  complete(send("POST", `/api/attachments/${id}/complete`, undefined, { cookies }), params({ id }));
const open = (id: string, cookies: string[]) =>
  content(send("GET", `/api/attachments/${id}/content`, undefined, { cookies }), params({ id }));
const post = (channel: string, cookies: string[], body: Record<string, unknown>) =>
  postMessage(
    send(
      "POST",
      `/api/channels/${channel}/messages`,
      { clientMsgId: randomUUID(), ...body },
      { cookies },
    ),
    params({ id: channel }),
  );

/** Requests an upload and sends the bytes to its signed URL, as the browser does. */
async function upload(
  channel: string,
  cookies: string[],
  name: string,
  bytes: Uint8Array,
  contentType = "",
) {
  const response = await create(channel, cookies, { name, size: bytes.length, contentType });
  expect(response.status).toBe(201);
  const body = (await response.json()) as Created;
  const form = new FormData();
  form.append("cacheControl", "3600");
  form.append(
    "",
    new Blob([bytes as BlobPart], { type: contentType || "application/octet-stream" }),
  );
  const put = await fetch(body.upload.url, { method: "PUT", body: form });
  expect(put.ok).toBe(true);
  return body.attachment.id;
}
const ready = async (
  channel: string,
  cookies: string[],
  name: string,
  bytes: Uint8Array,
  contentType = "",
) => {
  const id = await upload(channel, cookies, name, bytes, contentType);
  const done = await finish(id, cookies);
  expect(done.status).toBe(200);
  return id;
};
const auditRows = async (action: string, targetId: string) =>
  (
    await db
      .from("audit_event")
      .select("reason, actor_id")
      .eq("action", action)
      .eq("target_id", targetId)
  ).data ?? [];

describe("POST /api/channels/:id/attachments", () => {
  it("AC-55 c1 · creates a pending upload and returns a signed upload URL", async () => {
    const response = await create(channelId, author.cookies, {
      name: "a.txt",
      size: 12,
      contentType: "text/plain",
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as Created;
    expect(body.attachment).toMatchObject({ name: "a.txt", size: 12, status: "pending" });
    expect(body.upload.method).toBe("PUT");
    expect(body.upload.url).toContain("/storage/v1/object/upload/sign/attachments/");
  });

  it("AC-55 c2 · a file over 25 MB is 413 file_too_large and makes no row", async () => {
    const before = (
      await db
        .from("attachment")
        .select("id", { count: "exact", head: true })
        .eq("uploader_id", author.id)
    ).count;
    const response = await create(channelId, author.cookies, {
      name: "huge.zip",
      size: MAX_FILE_BYTES + 1,
      contentType: "",
    });
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe("file_too_large");
    const after = (
      await db
        .from("attachment")
        .select("id", { count: "exact", head: true })
        .eq("uploader_id", author.id)
    ).count;
    expect(after).toBe(before);
  });

  it("AC-55 c2 · a bad body is 400 validation_failed", async () => {
    expect(
      (await create(channelId, author.cookies, { name: "", size: 5, contentType: "" })).status,
    ).toBe(400);
    expect(
      (await create(channelId, author.cookies, { name: "a", size: 0, contentType: "" })).status,
    ).toBe(400);
  });

  it("AC-55 c3 · a signed-out caller is 401", async () => {
    expect((await create(channelId, [], { name: "a", size: 1, contentType: "" })).status).toBe(401);
  });

  it("AC-55 c4 · a member outside the private channel gets 403 not_a_member and an audit row", async () => {
    const vikram = await sessionFor("vikram@acme.test");
    const response = await create(channelId, vikram, {
      name: "a.txt",
      size: 1,
      contentType: "text/plain",
    });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("not_a_member");
    const { data } = await db
      .from("audit_event")
      .select("reason")
      .eq("action", "attachment.denied")
      .eq("channel_id", channelId);
    expect(data?.some((row) => row.reason === "not_a_member")).toBe(true);
  });

  it("AC-55 c4 · a guest who isn't in the channel gets 404 channel_not_found", async () => {
    const response = await create(channelId, meera, {
      name: "a.txt",
      size: 1,
      contentType: "text/plain",
    });
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("channel_not_found");
  });
});

describe("POST /api/attachments/:id/complete", () => {
  it("AC-56 c1 · a real PNG becomes an image", async () => {
    const id = await upload(channelId, author.cookies, "pic.png", PNG, "image/png");
    const response = await finish(id, author.cookies);
    expect(response.status).toBe(200);
    expect((await response.json()).attachment).toMatchObject({
      id,
      kind: "image",
      contentType: "image/png",
      name: "pic.png",
    });
  });

  it("AC-56 c2 · an SVG renamed .png is 422 file_type_mismatch and is removed", async () => {
    const id = await upload(channelId, author.cookies, "evil.png", SVG, "image/png");
    const path = (await db.from("attachment").select("storage_path").eq("id", id).single()).data!
      .storage_path;
    const response = await finish(id, author.cookies);
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("file_type_mismatch");
    expect((await db.from("attachment").select("id").eq("id", id)).data).toEqual([]);
    expect((await db.storage.from("attachments").download(path)).error).not.toBeNull();
  });

  it("AC-56 c2 · HTML renamed .png is refused the same way", async () => {
    const id = await upload(channelId, author.cookies, "page.png", HTML, "");
    expect((await finish(id, author.cookies)).status).toBe(422);
  });

  it("AC-56 c3 · an HTML page named .html is an ordinary file, never an image", async () => {
    const id = await upload(channelId, author.cookies, "page.html", HTML, "text/html");
    const response = await finish(id, author.cookies);
    expect(response.status).toBe(200);
    expect((await response.json()).attachment).toMatchObject({
      kind: "file",
      contentType: "application/octet-stream",
    });
  });

  it("AC-55 c5 · completing before the bytes arrive is 409 attachment_not_ready", async () => {
    const response = await create(channelId, author.cookies, {
      name: "slow.bin",
      size: 100,
      contentType: "",
    });
    const { attachment } = (await response.json()) as Created;
    const done = await finish(attachment.id, author.cookies);
    expect(done.status).toBe(409);
    expect((await done.json()).error.code).toBe("attachment_not_ready");
  });

  it("AC-57 c1 · someone else's upload is 404 attachment_not_found", async () => {
    const id = await upload(channelId, author.cookies, "mine.txt", HTML);
    const response = await finish(id, priya);
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("attachment_not_found");
  });
});

describe("POST /api/channels/:id/messages with attachmentIds", () => {
  it("AC-55 c1 · attaches files in order and returns them on the message", async () => {
    const a = await ready(channelId, author.cookies, "first.png", PNG, "image/png");
    const b = await ready(channelId, author.cookies, "second.txt", HTML, "text/plain");
    const response = await post(channelId, author.cookies, {
      body: "see these",
      attachmentIds: [a, b],
    });
    expect(response.status).toBe(201);
    const message = await response.json();
    expect(message.attachments).toEqual([
      { id: a, name: "first.png", size: PNG.length, kind: "image", contentType: "image/png" },
      {
        id: b,
        name: "second.txt",
        size: HTML.length,
        kind: "file",
        contentType: "application/octet-stream",
      },
    ]);
  });

  it("AC-55 c1 · a message may be files only", async () => {
    const id = await ready(channelId, author.cookies, "only.png", PNG, "image/png");
    const response = await post(channelId, author.cookies, { body: "", attachmentIds: [id] });
    expect(response.status).toBe(201);
    const message = await response.json();
    expect(message.body).toBe("");
    expect(message.attachments).toHaveLength(1);
  });

  it("AC-55 c1 · but not empty: no text and no files is 400", async () => {
    expect((await post(channelId, author.cookies, { body: "" })).status).toBe(400);
  });

  it("AC-55 c2 · more than 10 files is 422 too_many_files", async () => {
    const ids = Array.from({ length: 11 }, () => randomUUID());
    const response = await post(channelId, author.cookies, { body: "x", attachmentIds: ids });
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("too_many_files");
  });

  it("AC-55 c3 · ten files are fine", async () => {
    const ids = await Promise.all(
      Array.from({ length: 10 }, (_, i) => ready(channelId, author.cookies, `ten-${i}.txt`, HTML)),
    );
    const response = await post(channelId, author.cookies, { body: "ten", attachmentIds: ids });
    expect(response.status).toBe(201);
    expect((await response.json()).attachments).toHaveLength(10);
  });

  it("AC-57 c2 · someone else's pending upload can't be attached (404 attachment_not_found)", async () => {
    const id = await ready(channelId, author.cookies, "theirs.txt", HTML);
    const response = await post(channelId, priya, { body: "stealing", attachmentIds: [id] });
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("attachment_not_found");
  });

  it("AC-57 c3 · an attachment of another channel can't be attached here, even by its uploader", async () => {
    const id = await ready(otherChannelId, author.cookies, "elsewhere.txt", HTML);
    const response = await post(channelId, author.cookies, { body: "cross", attachmentIds: [id] });
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("attachment_not_found");
  });

  it("AC-55 c5 · an upload that wasn't completed is 409 attachment_not_ready", async () => {
    const id = await upload(channelId, author.cookies, "raw.txt", HTML);
    const response = await post(channelId, author.cookies, { body: "early", attachmentIds: [id] });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("attachment_not_ready");
  });

  it("AC-31 c1 · a retry with the same clientMsgId returns the same message and attaches nothing twice", async () => {
    const id = await ready(channelId, author.cookies, "retry.txt", HTML);
    const clientMsgId = randomUUID();
    const first = await post(channelId, author.cookies, {
      body: "once",
      clientMsgId,
      attachmentIds: [id],
    });
    expect(first.status).toBe(201);
    const again = await post(channelId, author.cookies, {
      body: "once",
      clientMsgId,
      attachmentIds: [id],
    });
    expect(again.status).toBe(200);
    expect((await again.json()).attachments).toHaveLength(1);
    const rows = await db.from("attachment").select("id").eq("id", id);
    expect(rows.data).toHaveLength(1);
  });
});

describe("GET /api/attachments/:id/content", () => {
  let messageId: string;
  let fileId: string;
  let path: string;

  beforeAll(async () => {
    fileId = await ready(channelId, author.cookies, "report.pdf", HTML, "application/pdf");
    const response = await post(channelId, author.cookies, {
      body: "for download",
      attachmentIds: [fileId],
    });
    messageId = (await response.json()).id;
    path = (await db.from("attachment").select("storage_path").eq("id", fileId).single()).data!
      .storage_path;
  });

  it("AC-57 c4 · a reader gets a 302 to a signed link that expires within five minutes and downloads", async () => {
    const response = await open(fileId, priya);
    expect(response.status).toBe(302);
    const location = response.headers.get("location")!;
    expect(location).toContain("/storage/v1/object/sign/attachments/");
    const token = new URL(location).searchParams.get("token")!;
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    const expiresIn = claims.exp - Math.floor(Date.now() / 1000);
    expect(expiresIn).toBeGreaterThan(0);
    expect(expiresIn).toBeLessThanOrEqual(LINK_TTL_SECONDS);
    expect(response.headers.get("cache-control")).toContain("private");

    const file = await fetch(location);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-disposition")).toMatch(/^attachment/i);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(HTML);
  });

  it("AC-57 c5 · following the route again renews an expired link", async () => {
    const short = await signedDownloadUrl(db, path, "report.pdf", 1);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect((await fetch(short!)).ok).toBe(false);
    const renewed = await open(fileId, priya);
    expect((await fetch(renewed.headers.get("location")!)).status).toBe(200);
  });

  it("AC-57 c6 · a non-member gets 404 attachment_not_found and an audit row; a guest the same", async () => {
    for (const cookies of [await sessionFor("vikram@acme.test"), meera]) {
      const response = await open(fileId, cookies);
      expect(response.status).toBe(404);
      expect((await response.json()).error.code).toBe("attachment_not_found");
    }
    expect((await auditRows("attachment.denied", fileId)).length).toBeGreaterThanOrEqual(2);
  });

  it("AC-57 c6 · a signed-out caller is 401 and an unknown id is 404", async () => {
    expect((await open(fileId, [])).status).toBe(401);
    expect((await open(randomUUID(), priya)).status).toBe(404);
  });

  it("AC-57 c7 · a pending upload can't be opened, not even by its uploader", async () => {
    const id = await upload(channelId, author.cookies, "pending.txt", HTML);
    expect((await open(id, author.cookies)).status).toBe(404);
  });

  it("AC-57 c8 · deleting the message deletes its files, rows and objects", async () => {
    const response = await deleteMessage(
      send("DELETE", `/api/messages/${messageId}`, undefined, { cookies: author.cookies }),
      params({ id: messageId }),
    );
    expect(response.status).toBe(204);
    expect((await db.from("attachment").select("id").eq("id", fileId)).data).toEqual([]);
    expect((await db.storage.from("attachments").download(path)).error).not.toBeNull();
    expect(
      (await db.from("attachment_cleanup").select("storage_path").eq("storage_path", path)).data,
    ).toEqual([]);
    expect((await open(fileId, priya)).status).toBe(404);
  });
});

describe("DELETE /api/attachments/:id and the sweep", () => {
  it("AC-55 c6 · the uploader can remove an unattached file; the object goes too", async () => {
    const id = await ready(channelId, author.cookies, "oops.txt", HTML);
    const path = (await db.from("attachment").select("storage_path").eq("id", id).single()).data!
      .storage_path;
    const response = await discard(
      send("DELETE", `/api/attachments/${id}`, undefined, { cookies: author.cookies }),
      params({ id }),
    );
    expect(response.status).toBe(204);
    expect((await db.from("attachment").select("id").eq("id", id)).data).toEqual([]);
    expect((await db.storage.from("attachments").download(path)).error).not.toBeNull();
  });

  it("AC-55 c6 · someone else can't remove it, and a file on a message can't be removed", async () => {
    const id = await ready(channelId, author.cookies, "keep.txt", HTML);
    expect(
      (
        await discard(
          send("DELETE", `/api/attachments/${id}`, undefined, { cookies: priya }),
          params({ id }),
        )
      ).status,
    ).toBe(404);
    await post(channelId, author.cookies, { body: "keep", attachmentIds: [id] });
    const response = await discard(
      send("DELETE", `/api/attachments/${id}`, undefined, { cookies: author.cookies }),
      params({ id }),
    );
    expect(response.status).toBe(403);
  });

  it("AC-57 c9 · an abandoned upload older than a day is swept with its object, an attached one never is", async () => {
    const abandoned = await ready(channelId, author.cookies, "abandoned.txt", HTML);
    const attachedId = await ready(channelId, author.cookies, "attached.txt", HTML);
    await post(channelId, author.cookies, { body: "stays", attachmentIds: [attachedId] });
    const paths = (
      await db.from("attachment").select("id, storage_path").in("id", [abandoned, attachedId])
    ).data!;
    const old = new Date(Date.now() - 25 * 3600_000).toISOString();
    await db.from("attachment").update({ created_at: old }).in("id", [abandoned, attachedId]);

    const removed = await sweepAbandoned(db);
    expect(removed).toBeGreaterThanOrEqual(1);
    expect((await db.from("attachment").select("id").eq("id", abandoned)).data).toEqual([]);
    expect((await db.from("attachment").select("id").eq("id", attachedId)).data).toHaveLength(1);
    const objectOf = (id: string) => paths.find((p) => p.id === id)!.storage_path;
    expect(
      (await db.storage.from("attachments").download(objectOf(abandoned))).error,
    ).not.toBeNull();
    expect((await db.storage.from("attachments").download(objectOf(attachedId))).error).toBeNull();
  });
});

describe("files in a direct message", () => {
  it("AC-55 c7 · a participant attaches and reads; an admin outside the conversation gets 404 everywhere", async () => {
    const started = await db.rpc("start_dm", {
      p_actor: author.id,
      p_workspace: ACME,
      p_users: [PRIYA],
    });
    const dmId = (started.data as { channel: { id: string } }).channel.id;
    const id = await ready(dmId, author.cookies, "dm.txt", HTML, "text/plain");
    const sent = await post(dmId, author.cookies, { body: "", attachmentIds: [id] });
    expect(sent.status).toBe(201);

    expect((await open(id, priya)).status).toBe(302);
    const arjun = await sessionFor("arjun@acme.test");
    expect((await open(id, arjun)).status).toBe(404);
    const refused = await create(dmId, arjun, { name: "a.txt", size: 1, contentType: "" });
    expect(refused.status).toBe(404);
  });
});
