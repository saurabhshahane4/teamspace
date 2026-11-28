import { describe, expect, it } from "vitest";
import {
  highlightTerms,
  isEmptyQuery,
  MAX_PHRASES,
  MAX_QUERY_LENGTH,
  MAX_WORDS,
  parseQuery,
} from "./query";

const none = { words: [], phrases: [], prefix: null, inChannel: null, from: null };

describe("parseQuery · words and the word being typed", () => {
  it("AC-48 c1 · the last word is a prefix while the text doesn't end in a space", () => {
    expect(parseQuery("deploy plan")).toEqual({ ...none, words: ["deploy"], prefix: "plan" });
  });

  it("AC-48 c1 · a trailing space finishes the last word", () => {
    expect(parseQuery("deploy plan ")).toEqual({ ...none, words: ["deploy", "plan"] });
  });

  it("AC-48 c1 · a single word being typed is a prefix", () => {
    expect(parseQuery("depl")).toEqual({ ...none, prefix: "depl" });
  });

  it("AC-48 c1 · words are lower case and lose punctuation", () => {
    expect(parseQuery("Hello, WORLD!")).toEqual({ ...none, words: ["hello"], prefix: "world" });
  });

  it("AC-48 c1 · a hyphenated or dotted word is its pieces, as the index sees it", () => {
    expect(parseQuery("foo-bar v1.2 ")).toEqual({ ...none, words: ["foo", "bar", "v1", "2"] });
  });

  it("AC-48 c1 · letters of any script and digits are kept", () => {
    expect(parseQuery("café 東京 42 ")).toEqual({ ...none, words: ["café", "東京", "42"] });
  });

  it("AC-48 c2 · empty and blank input is empty", () => {
    for (const text of ["", "   ", "\n\t"]) {
      expect(parseQuery(text)).toEqual(none);
      expect(isEmptyQuery(parseQuery(text))).toBe(true);
    }
  });
});

describe("parseQuery · phrases", () => {
  it('AC-48 c3 · "quoted words" are a phrase, and the word after it is being typed', () => {
    expect(parseQuery('"launch plan" budget')).toEqual({
      ...none,
      phrases: ["launch plan"],
      prefix: "budget",
    });
  });

  it("AC-48 c3 · a phrase at the end finishes the text: no prefix", () => {
    expect(parseQuery('budget "launch plan"')).toEqual({
      ...none,
      words: ["budget"],
      phrases: ["launch plan"],
    });
  });

  it("AC-48 c3 · an unclosed quote runs to the end", () => {
    expect(parseQuery('"launch plan')).toEqual({ ...none, phrases: ["launch plan"] });
  });

  it("AC-48 c3 · a quoted single word is a whole word, not a prefix", () => {
    expect(parseQuery('"launch"')).toEqual({ ...none, words: ["launch"] });
  });

  it("AC-48 c3 · punctuation inside a phrase is dropped", () => {
    expect(parseQuery('"it\'s a (test)!"')).toEqual({ ...none, phrases: ["it s a test"] });
  });
});

describe("parseQuery · in: and from:", () => {
  it("AC-48 c4 · in:#channel and from:@person, with the word being typed", () => {
    expect(parseQuery("in:#general from:@priya budget")).toEqual({
      ...none,
      inChannel: "general",
      from: "priya",
      prefix: "budget",
    });
  });

  it("AC-48 c4 · the keys are case-insensitive and may come after the words", () => {
    expect(parseQuery("budget IN:#Ops From:@Meera ")).toEqual({
      ...none,
      words: ["budget"],
      inChannel: "ops",
      from: "Meera",
    });
  });

  it('AC-48 c4 · from:@"first last" keeps the name together', () => {
    expect(parseQuery('from:@"Priya Sharma" plan ')).toEqual({
      ...none,
      words: ["plan"],
      from: "Priya Sharma",
    });
  });

  it("AC-48 c4 · the # and @ are optional", () => {
    expect(parseQuery("in:general from:priya x ")).toEqual({
      ...none,
      words: ["x"],
      inChannel: "general",
      from: "priya",
    });
  });

  it("AC-48 c4 · a filter with no value is ignored, and is not a word", () => {
    expect(parseQuery("in: from:@ x ")).toEqual({ ...none, words: ["x"] });
  });

  it("AC-48 c4 · a repeated filter: the last one wins", () => {
    expect(parseQuery("in:#a in:#b x ")).toEqual({ ...none, words: ["x"], inChannel: "b" });
  });

  it("AC-48 c4 · filters alone don't search", () => {
    const parsed = parseQuery("in:#general from:@priya");
    expect(parsed.inChannel).toBe("general");
    expect(isEmptyQuery(parsed)).toBe(true);
  });

  it("AC-48 c4 · a filter value is never split into words", () => {
    expect(parseQuery("in:#my-channel ")).toEqual({ ...none, inChannel: "my-channel" });
  });
});

describe("parseQuery · input that looks like an attack", () => {
  it("AC-48 c5 · tsquery operators and quotes are only text", () => {
    const parsed = parseQuery("a & b | !c :* (d) <-> e'f ");
    expect(parsed).toEqual({ ...none, words: ["a", "b", "c", "d", "e", "f"] });
  });

  it("AC-48 c5 · SQL fragments become harmless words", () => {
    expect(parseQuery("'; drop table message; -- ")).toEqual({
      ...none,
      words: ["drop", "table", "message"],
    });
  });

  it("AC-48 c5 · backslashes, percent signs and underscores don't act as wildcards", () => {
    const parsed = parseQuery("100% a_b \\ ");
    expect(parsed.words).toEqual(["100", "a_b"]);
  });

  it("AC-48 c5 · only punctuation is empty", () => {
    expect(isEmptyQuery(parseQuery("&|!:*()<->'\\%"))).toBe(true);
  });

  it("AC-48 c5 · a filter value keeps its characters for the database to treat as data", () => {
    expect(parseQuery("from:@o'brien x ").from).toBe("o'brien");
    expect(parseQuery("in:#a&b x ").inChannel).toBe("a&b");
  });

  it("AC-48 c5 · markup in the text is only text", () => {
    expect(parseQuery("<script>alert(1)</script> ")).toEqual({
      ...none,
      words: ["script", "alert", "1", "script"],
    });
  });
});

describe("parseQuery · limits", () => {
  it(`AC-48 c6 · at most ${MAX_WORDS} words and ${MAX_PHRASES} phrases`, () => {
    const words = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ");
    expect(parseQuery(`${words} `).words).toHaveLength(MAX_WORDS);
    const phrases = Array.from({ length: 12 }, (_, i) => `"a${i} b${i}"`).join(" ");
    expect(parseQuery(phrases).phrases).toHaveLength(MAX_PHRASES);
  });

  it(`AC-48 c6 · only the first ${MAX_QUERY_LENGTH} characters are read`, () => {
    const parsed = parseQuery(`${"a".repeat(MAX_QUERY_LENGTH + 500)} tail `);
    // The one long word is the word being typed; "tail" was cut off.
    expect(parsed.prefix?.length).toBe(MAX_QUERY_LENGTH);
    expect(parsed.words).toEqual([]);
  });
});

describe("highlightTerms", () => {
  it("AC-48 c7 · words, every word of a phrase and the prefix", () => {
    const terms = highlightTerms(parseQuery('budget "launch plan" dep'));
    expect([...terms.exact].sort()).toEqual(["budget", "launch", "plan"]);
    expect(terms.prefix).toBe("dep");
  });
});
