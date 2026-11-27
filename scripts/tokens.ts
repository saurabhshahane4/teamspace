/**
 * pnpm tokens        regenerate src/styles/tokens.css and theme.css from design/tokens.json
 * pnpm tokens:check  regenerate in memory and fail if the committed files differ (CI)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TOKENS_JSON, TokenError, generate } from "./lib/tokens";

const root = path.resolve(import.meta.dirname, "..");
const check = process.argv.includes("--check");

function main(): number {
  let files: Record<string, string>;
  try {
    files = generate(JSON.parse(readFileSync(path.join(root, TOKENS_JSON), "utf8")));
  } catch (error) {
    if (error instanceof TokenError || error instanceof SyntaxError) {
      console.error(`tokens: ${error.message}`);
      return 1;
    }
    throw error;
  }

  if (check) {
    const stale = Object.entries(files).filter(([file, content]) => {
      const target = path.join(root, file);
      return !existsSync(target) || readFileSync(target, "utf8") !== content;
    });
    for (const [file] of stale)
      console.error(`tokens:check: ${file} does not match ${TOKENS_JSON}.`);
    if (stale.length > 0) {
      console.error(
        "Run `pnpm tokens` and commit the result. Never edit the generated files by hand.",
      );
      return 1;
    }
    console.log(`tokens:check: ${Object.keys(files).join(" and ")} match ${TOKENS_JSON}.`);
    return 0;
  }

  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
    console.log(`tokens: wrote ${file}`);
  }
  return 0;
}

process.exitCode = main();
