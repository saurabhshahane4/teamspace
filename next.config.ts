import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Don't let `next dev` write AGENTS.md when it detects a coding agent: CLAUDE.md is this repo's
  // one set of agent instructions.
  agentRules: false,
  // Tailwind v4 through Turbopack (ADR-0011): globals.css imports the generated tokens.css and theme.css.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
