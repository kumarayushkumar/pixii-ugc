import type { NextConfig } from "next";

// Keep in sync with UPLOAD_BODY_LIMIT in lib/constants.ts.
// Next re-transpiles this file at runtime, so it can't import from src.
const config: NextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: "20mb" },
  },
};

export default config;
