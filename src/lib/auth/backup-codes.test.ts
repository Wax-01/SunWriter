import { describe, expect, it } from "vitest";
import { generateBackupCodes } from "../../server/auth/backup-codes";
import { backupCodesText, parseBackupCode, parseTotpCode } from "./backup-codes";

describe("parseTotpCode", () => {
  it("admite 6 dígitos, con o sin espacios", () => {
    expect(parseTotpCode("123456")).toBe("123456");
    expect(parseTotpCode(" 123 456 ")).toBe("123456");
  });
  it("rechaza lo demás", () => {
    for (const bad of ["", "12345", "1234567", "12345a"]) expect(parseTotpCode(bad), bad).toBeNull();
  });
});

describe("parseBackupCode", () => {
  it("normaliza mayúsculas, espacios y guion", () => {
    for (const input of ["abcd-2345", "ABCD2345", " abcd 2345 "]) expect(parseBackupCode(input)).toBe("ABCD-2345");
  });
  it("acepta los que genera el servidor", () => {
    for (const code of generateBackupCodes()) expect(parseBackupCode(code.toLowerCase())).toBe(code);
  });
  it("rechaza lo demás", () => {
    for (const bad of ["", "ABCD-234", "ABCD-23456", "ABCD-23!5"]) expect(parseBackupCode(bad), bad).toBeNull();
  });
});

describe("backupCodesText", () => {
  it("pone el título, la cuenta y un código por línea", () => {
    expect(backupCodesText(["AAAA-BBBB", "CCCC-DDDD"], "Códigos", "ana@x.com")).toBe(
      "Códigos\r\nana@x.com\r\n\r\nAAAA-BBBB\r\nCCCC-DDDD\r\n",
    );
  });
});
