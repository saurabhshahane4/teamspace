import { describe, expect, it } from "vitest";
import { formatReport, prdAcIds, testNames, trace } from "./lib/trace";

const prd = [
  "| ID | Acceptance criterion | Story |",
  "|---|---|---|",
  "| AC-01 | A user can sign in with email and password. | US-01 |",
  "| **AC-14** | **A non-member cannot post to a private channel.** | US-07 |",
  "| AC-16 | A posted message appears for every channel member. | US-08 |",
  "",
  "Prose that mentions AC-99 is not a definition.",
].join("\n");

const unitTest = {
  path: "src/lib/authz/authorize.test.ts",
  source: [
    "// AC-16 in a comment is not a test name",
    'describe("authorize", () => {',
    '  it("AC-14 c2 · returns 403 not_a_member for a direct API call", () => {});',
    "  it('AC-01 · signs in a seed user', () => {});",
    '  it.skip("AC-16 · skipped tests do not count", () => {});',
    '  test.fixme("AC-16 · nor do fixme tests", () => {});',
    '  it.todo("AC-16 · nor todo tests");',
    "});",
  ].join("\n"),
};

const pgtap = {
  path: "supabase/tests/rls_messages.test.sql",
  source: [
    "-- AC-16 in a comment is not a test name",
    "select is_empty($$ select * from message $$, 'AC-14 c2 · Priya can''t read #finance');",
  ].join("\n"),
};

describe("trace", () => {
  it("reads AC ids from the PRD's criteria tables, bold or not", () => {
    expect(prdAcIds(prd)).toEqual(["AC-01", "AC-14", "AC-16"]);
  });

  it("finds AC ids in the names of tests that run", () => {
    expect(testNames(unitTest)).toEqual([
      "AC-14 c2 · returns 403 not_a_member for a direct API call",
      "AC-01 · signs in a seed user",
    ]);
  });

  it("finds AC ids in pgTAP assertion descriptions", () => {
    expect(testNames(pgtap)).toEqual(["AC-14 c2 · Priya can't read #finance"]);
  });

  it("passes when every AC in a finished slice has a test", () => {
    const result = trace(prd, ["AC-01", "AC-14"], [unitTest, pgtap]);
    expect(result.errors).toEqual([]);
    expect(result.tests.get("AC-14")).toHaveLength(2);
    expect(formatReport(result)).toContain("AC-14  done  2 test(s)");
  });

  it("passes with no finished slices", () => {
    expect(trace(prd, [], []).errors).toEqual([]);
  });

  it("fails for an AC in a finished slice with no test", () => {
    expect(trace(prd, ["AC-01", "AC-16"], [unitTest]).errors).toEqual([
      "AC-16 is in a finished slice (docs/plans/done-acs.json) but no test name mentions it.",
    ]);
  });

  it("fails for an AC id that isn't in the PRD", () => {
    const typo = { path: "e2e/x.spec.ts", source: 'test("AC-99 · typo", async () => {});' };
    expect(trace(prd, ["AC-77"], [typo]).errors).toEqual([
      'e2e/x.spec.ts: test "AC-99 · typo" names AC-99, which is not in docs/prd.md.',
      "docs/plans/done-acs.json lists AC-77, which is not in docs/prd.md.",
    ]);
  });

  it("fails when done-acs.json is not a list of ids", () => {
    expect(trace(prd, { done: ["AC-01"] }, []).errors).toEqual([
      'docs/plans/done-acs.json must be a JSON list of AC ids, e.g. ["AC-01", "AC-13"].',
    ]);
  });
});
