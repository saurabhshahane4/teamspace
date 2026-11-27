import { describe, expect, it } from "vitest";
import { CreateWorkspaceBody, Workspace } from "./workspaces";

describe("CreateWorkspaceBody", () => {
  it("AC-04 · takes a name of 1–80 characters after trimming", () => {
    expect(CreateWorkspaceBody.parse({ name: "  Northwind " })).toEqual({ name: "Northwind" });
    expect(CreateWorkspaceBody.safeParse({ name: "n".repeat(80) }).success).toBe(true);
    expect(CreateWorkspaceBody.safeParse({ name: "n".repeat(81) }).success).toBe(false);
    expect(CreateWorkspaceBody.safeParse({ name: "   " }).success).toBe(false);
    expect(CreateWorkspaceBody.safeParse({}).success).toBe(false);
  });

  it("rejects unknown fields", () => {
    expect(CreateWorkspaceBody.safeParse({ name: "x", plan: "pro" }).success).toBe(false);
  });
});

describe("Workspace", () => {
  it("AC-39 · is the id, name and the caller's role", () => {
    const value = { id: "b0000000-0000-4000-8000-000000000009", name: "Northwind", role: "admin" };
    expect(Workspace.parse(value)).toEqual(value);
    expect(Workspace.safeParse({ ...value, role: "owner" }).success).toBe(false);
  });
});
