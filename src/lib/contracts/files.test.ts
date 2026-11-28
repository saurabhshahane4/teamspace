import { describe, expect, it } from "vitest";
import { CreateAttachmentBody } from "./files";
import { EditMessageBody, PostMessageBody } from "./messages";

const id = "0b1d9f0e-2b6a-4a41-8d7c-0b8f6c4d9a11";

describe("attachment contracts (docs/api.md §3.5, §3.5b)", () => {
  it("AC-55 c1 · create takes a name, a positive size and a declared type", () => {
    expect(
      CreateAttachmentBody.parse({ name: "a.png", size: 10, contentType: "image/png" }),
    ).toEqual({ name: "a.png", size: 10, contentType: "image/png" });
    expect(CreateAttachmentBody.safeParse({ name: "", size: 10, contentType: "" }).success).toBe(
      false,
    );
    expect(CreateAttachmentBody.safeParse({ name: "a", size: 0, contentType: "" }).success).toBe(
      false,
    );
    expect(CreateAttachmentBody.safeParse({ name: "a", size: 1.5, contentType: "" }).success).toBe(
      false,
    );
  });

  it("AC-55 c1 · a post may be files only, but never empty", () => {
    const base = { clientMsgId: id };
    expect(PostMessageBody.parse({ ...base, body: "  ", attachmentIds: [id] }).body).toBe("");
    expect(PostMessageBody.safeParse({ ...base, body: "  " }).success).toBe(false);
    expect(PostMessageBody.safeParse({ ...base, body: "", attachmentIds: [] }).success).toBe(false);
    expect(PostMessageBody.parse({ ...base, body: "hi" }).attachmentIds).toEqual([]);
  });

  it("AC-55 c2 · attachment ids are uuids", () => {
    expect(
      PostMessageBody.safeParse({ clientMsgId: id, body: "x", attachmentIds: ["nope"] }).success,
    ).toBe(false);
  });

  it("AC-55 c1 · an edit may clear the text (the database decides if files remain)", () => {
    expect(EditMessageBody.parse({ body: "   " }).body).toBe("");
  });
});
