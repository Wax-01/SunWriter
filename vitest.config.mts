import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "src/**/*.integration.test.ts"],
        },
      },
      {
        // Requieren Postgres (docker compose up -d db). Usan una BD propia: TEST_DB_NAME (por defecto sunwriter_test).
        test: {
          name: "integration",
          include: ["src/**/*.integration.test.ts"],
          globalSetup: ["test/integration-setup.ts"],
          fileParallelism: false,
        },
      },
    ],
  },
});
