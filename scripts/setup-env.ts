// npm run setup:env — crea .env.local desde .env.example y genera las llaves que falten.
// Nunca sobrescribe un valor que ya exista. Las llaves se generan aquí para que ninguna,
// ni siquiera de desarrollo, quede versionada en el repositorio.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const TARGET = ".env.local";
const generated: Record<string, () => string> = {
  TOTP_KEYS: () => `v1:${randomBytes(32).toString("base64")}`,
  TOTP_KEY_CURRENT: () => "v1",
  BACKUP_CODE_PEPPER: () => randomBytes(32).toString("base64"),
  CRON_SECRET: () => randomBytes(32).toString("base64url"),
};

let text = existsSync(TARGET) ? readFileSync(TARGET, "utf8") : readFileSync(".env.example", "utf8");
const filled: string[] = [];
for (const [key, make] of Object.entries(generated)) {
  const line = new RegExp(`^${key}=(.*)$`, "m");
  const match = text.match(line);
  if (match && match[1].trim() !== "") continue; // ya tiene valor: no se toca
  text = match ? text.replace(line, `${key}=${make()}`) : `${text.trimEnd()}\n${key}=${make()}\n`;
  filled.push(key);
}
writeFileSync(TARGET, text);
console.log(filled.length ? `${TARGET}: generadas ${filled.join(", ")}` : `${TARGET}: nada que generar`);
