import { afterEach, describe, expect, it, vi } from "vitest";
import { getCronSecret } from "./env";

vi.mock("server-only", () => ({}));
afterEach(() => vi.unstubAllEnvs());

describe("CRON_SECRET", () => {
  it("ausente, vacío o corto: no hay secreto", () => {
    for (const value of [undefined, "", "   ", "a".repeat(31)]) {
      vi.stubEnv("CRON_SECRET", value);
      expect(getCronSecret()).toBeNull();
    }
  });

  it("con 32 caracteres o más, se usa", () => {
    vi.stubEnv("CRON_SECRET", "a".repeat(32));
    expect(getCronSecret()).toBe("a".repeat(32));
  });
});
