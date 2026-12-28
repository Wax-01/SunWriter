import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withUser } from "../db/with-user";
import { DEFAULT_PREFERENCES } from "./schemas";
import { createPreferencesService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
afterAll(() => sql.end());

let seq = 0;
async function createUser(): Promise<string> {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash)
    VALUES (${`preferencias${++seq}-${Date.now()}@example.com`}, 'Autora', 'scrypt$test') RETURNING id`;
  return u.id;
}

const svc = createPreferencesService({ sql });
let alice: string;
let bob: string;
beforeAll(async () => {
  [alice, bob] = await Promise.all([createUser(), createUser()]);
});

const stored = (userId: string) =>
  withUser(sql, userId, (tx) => tx<{ preferences: unknown }[]>`SELECT preferences FROM sunwriter.user_preferences`);

describe("preferencias de la cuenta", () => {
  it("una cuenta nueva lee los valores por defecto, sin crear ninguna fila", async () => {
    const user = await createUser();
    expect(await svc.getPreferences(user)).toEqual(DEFAULT_PREFERENCES);
    expect(await stored(user)).toEqual([]);
  });

  it("el parche parcial cambia solo lo recibido y conserva lo demás", async () => {
    const user = await createUser();
    expect(await svc.updatePreferences(user, { mode: "dark" })).toEqual({ ...DEFAULT_PREFERENCES, mode: "dark" });
    expect(await svc.updatePreferences(user, { palette: "neutral", entityPanelCollapsed: true })).toEqual({
      ...DEFAULT_PREFERENCES, mode: "dark", palette: "neutral", entityPanelCollapsed: true,
    });
    expect(await svc.getPreferences(user)).toEqual({
      ...DEFAULT_PREFERENCES, mode: "dark", palette: "neutral", entityPanelCollapsed: true,
    });
    // Una sola fila por cuenta, solo con lo que se guardó (los defectos no se escriben).
    expect(await stored(user)).toEqual([{ preferences: { mode: "dark", palette: "neutral", entityPanelCollapsed: true } }]);
  });

  it("highlightMentions se guarda y se lee, sin tocar lo demás", async () => {
    const user = await createUser();
    expect((await svc.updatePreferences(user, { highlightMentions: true })).highlightMentions).toBe(true);
    expect(await svc.getPreferences(user)).toEqual({ ...DEFAULT_PREFERENCES, highlightMentions: true });
  });

  it("sheetFontSize y hideSceneTitles se guardan y se leen", async () => {
    const user = await createUser();
    await svc.updatePreferences(user, { sheetFontSize: "large", hideSceneTitles: true });
    expect(await svc.getPreferences(user)).toEqual({ ...DEFAULT_PREFERENCES, sheetFontSize: "large", hideSceneTitles: true });
  });

  it("volver a guardar el mismo campo reemplaza el valor (gana la última escritura)", async () => {
    const user = await createUser();
    await svc.updatePreferences(user, { sheetFont: "sans" });
    await svc.updatePreferences(user, { sheetFont: "serif" });
    expect((await svc.getPreferences(user)).sheetFont).toBe("serif");
  });

  it("dos escrituras simultáneas de campos distintos no se pisan", async () => {
    const user = await createUser();
    await svc.updatePreferences(user, { mode: "light" }); // la fila ya existe
    for (let i = 0; i < 5; i++) {
      await Promise.all([
        svc.updatePreferences(user, { mode: i % 2 ? "light" : "dark" }),
        svc.updatePreferences(user, { structurePanelCollapsed: i % 2 === 0 }),
        svc.updatePreferences(user, { palette: i % 2 ? "sunflower" : "neutral" }),
      ]);
      expect(await svc.getPreferences(user)).toEqual({
        ...DEFAULT_PREFERENCES,
        mode: i % 2 ? "light" : "dark", structurePanelCollapsed: i % 2 === 0, palette: i % 2 ? "sunflower" : "neutral",
      });
    }
  });

  it("la primera escritura de una cuenta, hecha a la vez desde dos pestañas, no falla ni pierde campos", async () => {
    const user = await createUser();
    await Promise.all([svc.updatePreferences(user, { mode: "dark" }), svc.updatePreferences(user, { sheetFont: "sans" })]);
    expect(await svc.getPreferences(user)).toEqual({ ...DEFAULT_PREFERENCES, mode: "dark", sheetFont: "sans" });
  });

  it("un valor obsoleto escrito a mano en el jsonb se lee como el valor por defecto", async () => {
    const user = await createUser();
    await withUser(sql, user, (tx) => tx`
      INSERT INTO sunwriter.user_preferences (preferences) VALUES ('{"palette": "violeta", "mode": "dark", "sheetFont": 7}')`);
    expect(await svc.getPreferences(user)).toEqual({ ...DEFAULT_PREFERENCES, mode: "dark" });
    // Y se puede volver a guardar encima.
    expect(await svc.updatePreferences(user, { palette: "neutral" })).toEqual({
      ...DEFAULT_PREFERENCES, mode: "dark", palette: "neutral",
    });
  });

  it("cada cuenta ve y cambia solo las suyas", async () => {
    await svc.updatePreferences(alice, { mode: "dark", palette: "neutral" });
    expect(await svc.getPreferences(bob)).toEqual(DEFAULT_PREFERENCES);
    await svc.updatePreferences(bob, { mode: "system" });
    expect((await svc.getPreferences(alice)).mode).toBe("dark");
    expect((await svc.getPreferences(bob)).mode).toBe("system");
    expect((await svc.getPreferences(bob)).palette).toBe("garden");
  });
});
