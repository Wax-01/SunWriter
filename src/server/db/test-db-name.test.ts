import { describe, expect, it } from "vitest";
import { DEFAULT_TEST_DB_NAME, resolveTestDbName } from "./test-db-name";

const prefix = "sunwriter_test";
const ofLength = (n: number) => prefix + "a".repeat(n - prefix.length);

describe("resolveTestDbName", () => {
  it("usa el nombre por defecto si no está definida o está vacía", () => {
    expect(DEFAULT_TEST_DB_NAME).toBe("sunwriter_test");
    expect(resolveTestDbName(undefined)).toBe("sunwriter_test");
    expect(resolveTestDbName("")).toBe("sunwriter_test");
  });

  it("el mensaje de error incluye el valor recibido", () => {
    expect(() => resolveTestDbName("sunwriter")).toThrow(/TEST_DB_NAME inválido: "sunwriter"/);
  });

  it.each(["sunwriter_test", "sunwriter_test_sw1", "sunwriter_test2", ofLength(63)])("acepta %s", (name) => {
    expect(resolveTestDbName(name)).toBe(name);
  });

  it.each([
    "sunwriter",
    "postgres",
    "Sunwriter_test",
    "SUNWRITER_TEST",
    "sunwriter_test-x",
    "sunwriter_test; DROP DATABASE sunwriter",
    " sunwriter_test",
    "sunwriter_test ",
    "sunwriter_testé",
    ofLength(64),
    "xsunwriter_test",
    "sunwriter_tes",
  ])("rechaza %j", (name) => {
    expect(() => resolveTestDbName(name)).toThrow(
      /sunwriter_test, solo minúsculas, números y _, máximo 63 caracteres/,
    );
  });
});
