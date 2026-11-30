/**
 * NFR-Search (docs/prd.md §6, docs/plans/slice-10.md §3.5, ADR-0018): seed a workspace at the
 * PRD §7 limits (500 people, 200 channels) with 1 million messages in the LOCAL database, then
 * time the search as signed-in users, over HTTP through PostgREST, so row-level security, the
 * function and the network hop are all in the number. Never run it against staging.
 *
 *   set -a; eval "$(bash scripts/local-supabase-env.sh)"; set +a
 *   pnpm search:load seed        # ~5 to 15 minutes: bulk load, then the GIN index build
 *   pnpm search:load measure     # 40 timed calls of each query, per person: p50 / p95 / max
 *   pnpm search:load clean       # removes only what `seed` made (ids start c1…)
 *   pnpm search:load all         # seed, measure, clean
 *
 * `seed` needs `psql` on the PATH (as the e2e tests do) and the local stack running.
 * Afterwards run `supabase db reset`: the pgTAP, integration and e2e suites expect the seed's data.
 * Options (environment): LOAD_MESSAGES (default 1000000), LOAD_USERS (500), LOAD_CHANNELS (200),
 * LOAD_RUNS (40).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const root = path.resolve(import.meta.dirname, "..");
const databaseUrl =
  process.env.E2E_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const USERS = Number(process.env.LOAD_USERS ?? 500);
const CHANNELS = Number(process.env.LOAD_CHANNELS ?? 200);
const MESSAGES = Number(process.env.LOAD_MESSAGES ?? 1_000_000);
const RUNS = Number(process.env.LOAD_RUNS ?? 40);
const WORKSPACE = "c1b00000-0000-4000-8000-000000000001";
const PASSWORD = "load-test-only";

/** The syllables the SQL builds words from; `word(i)` here must equal `pg_temp.word` there. */
const SYL = [
  ...(
    "ba be bi bo bu ca ce ci co cu da de di do du fa fe fi fo fu ga ge gi go gu " +
    "ka ke ki ko ku la le li lo lu ma me mi mo mu na ne ni no nu"
  ).split(" "),
];
function word(i: number): string {
  const n = SYL.length;
  return SYL[i % n] + SYL[Math.floor(i / n) % n] + SYL[Math.floor(i / (n * n)) % n];
}

function psql(args: string[], input?: string) {
  return execFileSync("psql", [databaseUrl, "-v", "ON_ERROR_STOP=1", ...args], {
    encoding: "utf8",
    input,
    stdio: ["pipe", "inherit", "inherit"],
    maxBuffer: 1 << 28,
  });
}

function psqlValue(statement: string): string {
  return execFileSync("psql", [databaseUrl, "-v", "ON_ERROR_STOP=1", "-tA", "-c", statement], {
    encoding: "utf8",
  }).trim();
}

function seed() {
  const hash = psqlValue(`select extensions.crypt('${PASSWORD}', extensions.gen_salt('bf', 4))`);
  const started = Date.now();
  psql(
    [
      "-v",
      `users=${USERS}`,
      "-v",
      `channels=${CHANNELS}`,
      "-v",
      `messages=${MESSAGES}`,
      "-v",
      `syl={${SYL.join(",")}}`,
      "-v",
      `password_hash=${hash}`,
      "-f",
      "-",
    ],
    readFileSync(path.join(root, "scripts/search-load.sql"), "utf8"),
  );
  console.log(`seed: done in ${Math.round((Date.now() - started) / 1000)} s`);
  console.log(
    psqlValue(
      "select count(*) || ' messages, ' || pg_size_pretty(pg_total_relation_size('public.message')) || ' with indexes, GIN index ' || pg_size_pretty(pg_relation_size('public.message_search_idx')) from public.message",
    ),
  );
}

function clean() {
  psql(
    [],
    `set session_replication_role = replica;
     delete from public.message where channel_id in (select id from public.channel where workspace_id = '${WORKSPACE}');
     delete from public.channel_member where workspace_id = '${WORKSPACE}';
     delete from public.channel where workspace_id = '${WORKSPACE}';
     delete from public.workspace_member where workspace_id = '${WORKSPACE}';
     delete from public.workspace where id = '${WORKSPACE}';
     delete from public.profile where id::text like 'c1000000-%';
     delete from auth.identities where user_id::text like 'c1000000-%';
     delete from auth.users where id::text like 'c1000000-%';
     vacuum analyze public.message;`,
  );
  console.log("clean: removed the load workspace");
}

interface Query {
  name: string;
  args: Record<string, unknown>;
}

const q = (name: string, args: Record<string, unknown>): Query => ({ name, args });
const w = (i: number) => word(i);

/** Representative searches: how common the word is, a phrase, a prefix, filters, a later page. */
function queries(someone: string): Query[] {
  return [
    q("rare word", { p_words: [w(5000)] }),
    q("medium word", { p_words: [w(500)] }),
    q("common word", { p_words: [w(5)] }),
    q("two words (common + medium)", { p_words: [w(5), w(500)] }),
    q("phrase of two words", { p_phrases: [`${w(7)} ${w(40)}`] }),
    q("prefix of a medium word (3 letters)", { p_prefix: w(500).slice(0, 3) }),
    q("prefix of a common word (2 letters)", { p_prefix: w(5).slice(0, 2) }),
    q("common word, in:#load-1", { p_words: [w(5)], p_in: "load-1" }),
    q("common word, from:@person", { p_words: [w(5)], fromName: someone }),
    q("medium word, page 2 (cursor)", { p_words: [w(500)], cursor: true }),
    q("word that matches nothing", { p_words: ["zzzzzz"] }),
  ];
}

const percentile = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

async function measure() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key)
    throw new Error(
      'Load the local env first: set -a; eval "$(bash scripts/local-supabase-env.sh)"; set +a',
    );
  const people = [
    { label: "member (20 channels)", email: "load-0002@load.test", from: "Bram" },
    { label: "admin (no override)", email: "load-0001@load.test", from: "Chen" },
    {
      label: "guest (3 channels)",
      email: `load-${String(USERS - 10).padStart(4, "0")}@load.test`,
      from: "Dara",
    },
  ];
  let worst = 0;
  for (const person of people) {
    const client = createClient(url, key, { auth: { persistSession: false } });
    const signedIn = await client.auth.signInWithPassword({
      email: person.email,
      password: PASSWORD,
    });
    if (signedIn.error) throw new Error(`sign-in ${person.email}: ${signedIn.error.message}`);
    console.log(`\n${person.label} (${person.email})`);
    console.log("query".padEnd(40) + "rows   p50 ms   p95 ms   max ms");
    for (const query of queries(person.from)) {
      const { fromName, ...rest } = query.args as { fromName?: string } & Record<string, unknown>;
      const base: Record<string, unknown> = { ws: WORKSPACE, ...rest };
      // One search as the page does it: resolve `from:` under RLS, call the function, then read
      // the authors' names under RLS (two or three round trips, all as the signed-in person).
      const run = async (args: Record<string, unknown>) => {
        const call = { ...args };
        if (fromName !== undefined) {
          const people = await client
            .from("profile")
            .select("id")
            .ilike("display_name", `${fromName}%`)
            .limit(50);
          call.p_authors = (people.data ?? []).map((row) => row.id);
        }
        const found = await client.rpc("search_messages", call as never);
        if (found.error) throw new Error(`${query.name}: ${found.error.message}`);
        const rows = found.data as { author_id: string; created_at: string; message_id: string }[];
        if (rows.length > 0)
          await client
            .from("profile")
            .select("id, display_name, avatar_color")
            .in("id", [...new Set(rows.map((row) => row.author_id))]);
        return rows;
      };
      if (base.cursor) {
        delete base.cursor;
        const last = (await run(base)).at(-1);
        if (last)
          Object.assign(base, { p_before_at: last.created_at, p_before_id: last.message_id });
      }
      const times: number[] = [];
      let rows = 0;
      for (let i = 0; i < RUNS + 3; i++) {
        const t0 = performance.now();
        rows = (await run(base)).length;
        const ms = performance.now() - t0;
        if (i >= 3) times.push(ms); // the first three calls warm caches and plans
      }
      times.sort((a, b) => a - b);
      const p95 = percentile(times, 95);
      worst = Math.max(worst, p95);
      console.log(
        query.name.padEnd(40) +
          String(rows).padStart(4) +
          [percentile(times, 50), p95, times.at(-1)!]
            .map((n) => n.toFixed(0).padStart(9))
            .join(" "),
      );
    }
  }
  console.log(
    `\nworst p95: ${worst.toFixed(0)} ms (NFR-Search: < 1000 ms) ${worst < 1000 ? "PASS" : "FAIL"}`,
  );
  process.exitCode = worst < 1000 ? 0 : 1;
}

async function main() {
  const command = process.argv[2];
  if (command === "seed") seed();
  else if (command === "measure") await measure();
  else if (command === "clean") clean();
  else if (command === "all") {
    seed();
    await measure();
    clean();
  } else {
    console.error("usage: pnpm search:load seed | measure | clean | all");
    process.exitCode = 2;
  }
}

void main();
