import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Imagen Docker mínima (docker compose --profile full). Vercel ignora esta opción.
  output: "standalone",
  // La fuente del PDF se lee del disco al convertir: sin esto no viajaría con las rutas que procesan la cola.
  outputFileTracingIncludes: {
    "/api/projects/\\[projectId\\]/exports": ["./assets/fonts/**/*"],
    "/api/jobs/process": ["./assets/fonts/**/*"],
  },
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
