import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Imagen Docker mínima (docker compose --profile full). Vercel ignora esta opción.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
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
