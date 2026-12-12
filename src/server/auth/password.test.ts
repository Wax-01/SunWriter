import { describe, expect, it } from "vitest";
import { hashPassword, needsRehash, verifyAgainstDummy, verifyPassword } from "./password";

describe("password (scrypt)", () => {
  it("verifica la contraseña correcta y rechaza una incorrecta", async () => {
    const stored = await hashPassword("caballo correcto batería grapa");
    expect(stored).toMatch(/^scrypt\$131072\$8\$1\$[\w-]+\$[\w-]+$/);
    expect(await verifyPassword("caballo correcto batería grapa", stored)).toBe(true);
    expect(await verifyPassword("caballo correcto bateria grapa", stored)).toBe(false);
  });

  it("usa una sal distinta en cada hash", async () => {
    expect(await hashPassword("misma")).not.toBe(await hashPassword("misma"));
  });

  it("normaliza Unicode (NFKC): «é» compuesta y «e + tilde combinante» son la misma contraseña", async () => {
    const stored = await hashPassword("café-secreto");
    expect(await verifyPassword("café-secreto", stored)).toBe(true);
  });

  it("rechaza hashes malformados sin lanzar", async () => {
    for (const bad of ["", "pbkdf2_sha256$200000$aa$bb", "scrypt$x$8$1$aa$bb"]) {
      expect(await verifyPassword("lo-que-sea", bad)).toBe(false);
    }
  });

  it("detecta hashes con parámetros antiguos para re-hashearlos", async () => {
    expect(needsRehash(await hashPassword("x"))).toBe(false);
    expect(needsRehash("scrypt$16384$8$1$c2FsdA$aGFzaA")).toBe(true);
  });

  it("el señuelo siempre devuelve false", async () => {
    expect(await verifyAgainstDummy("cualquiera")).toBe(false);
  });
});
