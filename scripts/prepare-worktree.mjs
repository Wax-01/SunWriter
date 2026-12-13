// Prepara un worktree de git para trabajar en un ticket:
//   1. copia .env.local del repositorio principal (git lo ignora, así que el worktree no lo trae);
//   2. le asigna una base de pruebas propia (TEST_DB_NAME), distinta de la de los demás worktrees;
//   3. instala dependencias con `npm ci` si faltan.
//
// Uso (desde el worktree, o desde cualquier lugar indicando la carpeta):
//   node scripts/prepare-worktree.mjs [carpeta] [--db sufijo] [--reinstall]
//   npm run worktree:prepare -- [carpeta] [--db sufijo] [--reinstall]
//
// Sin --db, el sufijo sale del nombre de la carpeta: .../SW2 → TEST_DB_NAME=sunwriter_test_sw2.
// JavaScript sin dependencias a propósito: tiene que funcionar antes de `npm ci`.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const PREFIX = "sunwriter_test";
// Misma regla que src/server/db/test-db-name.ts (que es la que de verdad protege el DROP DATABASE).
const VALID_NAME = /^sunwriter_test[a-z0-9_]*$/;
const MAX_LENGTH = 63;

function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { dir: process.cwd(), db: undefined, reinstall: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--db") opts.db = argv[++i];
    else if (a === "--reinstall") opts.reinstall = true;
    else if (a === "-h" || a === "--help") {
      console.log("Uso: node scripts/prepare-worktree.mjs [carpeta] [--db sufijo] [--reinstall]");
      process.exit(0);
    } else if (a.startsWith("-")) fail(`Opción desconocida: ${a}`);
    else rest.push(a);
  }
  if (rest.length > 1) fail("Indica como mucho una carpeta.");
  if (rest[0]) opts.dir = path.resolve(rest[0]);
  if (opts.db === undefined && argv.includes("--db")) fail("Falta el sufijo después de --db.");
  return opts;
}

const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
// En Windows las rutas no distinguen mayúsculas (SunWriter = sunWriter).
const samePath = (a, b) => {
  const norm = (p) => path.resolve(p).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
};

/** Lee el TEST_DB_NAME activo (no comentado) de un .env.local; null si no hay. */
function readTestDb(envFile) {
  if (!existsSync(envFile)) return null;
  const m = readFileSync(envFile, "utf8").match(/^TEST_DB_NAME=(.*)$/m);
  return m ? m[1].trim().replace(/^["']|["']$/g, "") : null;
}

function setTestDb(content, name) {
  const line = `TEST_DB_NAME=${name}`;
  if (/^TEST_DB_NAME=.*$/m.test(content)) return content.replace(/^TEST_DB_NAME=.*$/m, line);
  const sep = content === "" || content.endsWith("\n") ? "" : "\n";
  return `${content}${sep}\n# Base de pruebas propia de este worktree (scripts/prepare-worktree.mjs)\n${line}\n`;
}

const opts = parseArgs(process.argv.slice(2));
if (!existsSync(opts.dir)) fail(`No existe la carpeta ${opts.dir}`);

let target;
let worktrees;
try {
  target = git(opts.dir, "rev-parse", "--show-toplevel");
  worktrees = git(opts.dir, "worktree", "list", "--porcelain")
    .split(/\r?\n/)
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice("worktree ".length));
} catch {
  fail(`${opts.dir} no es un repositorio de git.`);
}
const main = worktrees[0]; // git siempre lista primero el repositorio principal
if (samePath(target, main)) {
  fail("Esta carpeta es el repositorio principal, no un worktree. Indica la carpeta del worktree.");
}

const suffix = (opts.db ?? path.basename(target)).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
if (!suffix) fail("No se pudo sacar un sufijo de la carpeta: indícalo con --db.");
const testDb = `${PREFIX}_${suffix}`;
if (!VALID_NAME.test(testDb) || testDb.length > MAX_LENGTH) {
  fail(`TEST_DB_NAME inválido: ${testDb} (solo minúsculas, números y _, máximo ${MAX_LENGTH} caracteres).`);
}

// Ningún otro worktree puede usar la misma base: sus pruebas se borrarían entre sí.
for (const wt of worktrees) {
  if (samePath(wt, target)) continue;
  const used = readTestDb(path.join(wt, ".env.local")) ?? (samePath(wt, main) ? PREFIX : null);
  if (used === testDb) fail(`${testDb} ya la usa ${wt}. Elige otro sufijo con --db.`);
}

const mainEnv = path.join(main, ".env.local");
const targetEnv = path.join(target, ".env.local");
let action;
if (existsSync(targetEnv)) {
  action = "ya existía: solo se actualizó TEST_DB_NAME";
} else {
  if (!existsSync(mainEnv)) {
    fail(`No hay .env.local en el repositorio principal (${main}). Créalo allí con \`npm run setup:env\`.`);
  }
  writeFileSync(targetEnv, readFileSync(mainEnv, "utf8"));
  action = `copiado de ${mainEnv}`;
}
writeFileSync(targetEnv, setTestDb(readFileSync(targetEnv, "utf8"), testDb));
console.log(`✓ .env.local ${action}`);
console.log(`✓ TEST_DB_NAME=${testDb}`);

const hasModules = existsSync(path.join(target, "node_modules"));
if (hasModules && !opts.reinstall) {
  console.log("✓ node_modules ya existe (usa --reinstall para ejecutar npm ci de nuevo)");
} else {
  console.log("… npm ci");
  const r = spawnSync("npm ci", { cwd: target, stdio: "inherit", shell: true });
  if (r.status !== 0) fail(`npm ci falló (código ${r.status}).`);
  console.log("✓ dependencias instaladas");
}

console.log(`
Listo: ${target}
Siguientes pasos:
  docker compose up -d db        (si no está arriba; es el mismo Postgres para todos)
  npm run test:integration       (usa ${testDb})
  npm run dev -- -p <puerto>     (un puerto distinto en cada worktree)
`);
