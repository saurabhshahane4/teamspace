import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Don't let `next dev` write AGENTS.md when it detects a coding agent: CLAUDE.md is this repo's
  // one set of agent instructions.
  agentRules: false,
  // ADR-0016: `next build` also writes a self-contained server to .next/standalone, which
  // infra/Dockerfile copies into the image that runs on AWS Lightsail.
  output: "standalone",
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
