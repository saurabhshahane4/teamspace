import { describe, expect, it } from "vitest";
import { CreateChannelBody, UpdateChannelBody } from "./channels";

// docs/api.md §3.3; AC-35 name rule, AC-11 topic length.
describe("CreateChannelBody", () => {
  it("AC-35 · trims and lowercases the name", () => {
    expect(CreateChannelBody.parse({ name: "  Design ", visibility: "public" })).toEqual({
      name: "design",
      visibility: "public",
    });
  });

  it("AC-35 · accepts lowercase letters, numbers, hyphens and underscores up to 80", () => {
    expect(
      CreateChannelBody.safeParse({ name: "a".repeat(80), visibility: "private" }).success,
    ).toBe(true);
    expect(CreateChannelBody.safeParse({ name: "team_2-ops", visibility: "public" }).success).toBe(
      true,
    );
  });

  it("AC-35 · rejects spaces, punctuation, an empty name and 81 characters", () => {
    for (const name of ["my channel", "My Channel!", "", "a".repeat(81), "café"])
      expect(CreateChannelBody.safeParse({ name, visibility: "public" }).success).toBe(false);
  });

  it("AC-05 · needs public or private", () => {
    expect(CreateChannelBody.safeParse({ name: "x", visibility: "secret" }).success).toBe(false);
  });

  it("AC-11 · takes an optional topic up to 250 characters", () => {
    expect(
      CreateChannelBody.safeParse({ name: "x", visibility: "public", topic: "t".repeat(250) })
        .success,
    ).toBe(true);
    expect(
      CreateChannelBody.safeParse({ name: "x", visibility: "public", topic: "t".repeat(251) })
        .success,
    ).toBe(false);
  });

  it("rejects unknown fields", () => {
    expect(
      CreateChannelBody.safeParse({ name: "x", visibility: "public", owner: "me" }).success,
    ).toBe(false);
  });
});

describe("UpdateChannelBody", () => {
  it("AC-11 · takes a topic up to 250 characters, empty clears it", () => {
    expect(UpdateChannelBody.safeParse({ topic: "" }).success).toBe(true);
    expect(UpdateChannelBody.safeParse({ topic: "t".repeat(250) }).success).toBe(true);
    expect(UpdateChannelBody.safeParse({ topic: "t".repeat(251) }).success).toBe(false);
    expect(UpdateChannelBody.safeParse({}).success).toBe(false);
  });
});
