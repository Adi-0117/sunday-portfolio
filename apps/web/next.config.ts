import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The portfolio is home, unless the hotel shell (src/hotel/flag.ts) is on: it has its own.
  redirects() {
    return [{ source: "/", destination: process.env.NEXT_PUBLIC_SUNDAY_SHELL === "hotel" ? "/home" : "/portfolio", permanent: false }];
  },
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
