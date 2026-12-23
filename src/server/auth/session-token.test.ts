import { describe, expect, it } from "vitest";
import { hashSessionToken, isDemoToken, newSessionToken } from "./session-token";

describe("tokens de sesión", () => {
  it("reconoce el token de demo y guarda el hash del token completo", () => {
    const { token, tokenHash } = newSessionToken({ demo: true });
    expect(token).toMatch(/^demo_[\w-]{43}$/);
    expect(isDemoToken(token)).toBe(true);
    expect(tokenHash).toBe(hashSessionToken(token));
  });

  it("rechaza tokens normales, vacíos o mal formados", () => {
    const normal = newSessionToken().token;
    expect(normal).toMatch(/^[\w-]{43}$/);
    const bad = [
      undefined, "", "demo_", normal, `demo_${normal}x`, `demo_${normal.slice(1)}`, `DEMO_${normal}`,
      `demo_${normal.slice(1)}!`,
      "demo_" + "a".repeat(38), // un token normal que empezara por "demo_" mide 43, no 48
    ];
    for (const token of bad) expect(isDemoToken(token), String(token)).toBe(false);
  });
});
