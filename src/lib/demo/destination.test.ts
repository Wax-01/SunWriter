import { describe, expect, it } from "vitest";
import { demoDestination } from "./destination";

describe("demoDestination", () => {
  it("entra al libro editado más recientemente", () => {
    const projects = [
      { id: "viejo", updated_at: "2026-01-01T00:00:00.000Z" },
      { id: "nuevo", updated_at: "2026-02-01T00:00:00.000Z" },
    ];
    expect(demoDestination("es", projects)).toBe("/es/projects/nuevo");
  });
  it("sin libros, o sin lista, va a la biblioteca", () => {
    expect(demoDestination("en", [])).toBe("/en/projects");
    expect(demoDestination("en", null)).toBe("/en/projects");
  });
});
