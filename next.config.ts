import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
