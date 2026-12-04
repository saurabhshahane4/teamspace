import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";
import jsxA11y from "eslint-plugin-jsx-a11y";

const noRawHtml =
  "Security rule 7 (SEC-06): never render HTML from strings. Render message bodies as React text nodes.";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // ADR-0012: the full jsx-a11y recommended set, as errors. eslint-config-next registers
    // the plugin but turns on only a handful of its rules, as warnings.
    name: "teamspace/jsx-a11y",
    files: ["**/*.{jsx,tsx}"],
    rules: jsxA11y.flatConfigs.recommended.rules,
  },
  {
    // Ban dangerouslySetInnerHTML as a JSX prop on any element or component, and as an
    // object key (createElement props, spread objects).
    name: "teamspace/no-raw-html",
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: noRawHtml },
        { selector: "Property[key.name='dangerouslySetInnerHTML']", message: noRawHtml },
        { selector: "Property[key.value='dangerouslySetInnerHTML']", message: noRawHtml },
      ],
    },
  },
  // Formatting belongs to Prettier; turn off any stylistic rules that would fight it.
  prettier,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
    "src/lib/supabase/database.types.ts",
    // Agent worktrees (.claude/worktrees/*) are full checkouts with their own .next and
    // node_modules; Prettier already skips .claude/ (.prettierignore).
    ".claude/**",
  ]),
]);

export default eslintConfig;
