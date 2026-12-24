import { describe, expect, it, vi } from "vitest";
import type { ApiError } from "@/i18n/auth-errors";
import type { Entity } from "./client";
import {
  afterSave, buildPatch, differences, fieldValue, keepOrphan, orphanValues, rebase, saveDraft, setField, takeSaved, withRemovals,
  type Edits,
} from "./draft";

const entity: Entity = {
  id: "e1", kind: "character", project_id: "p1", series_id: null, name: "Ana",
  age: "30", appearance: null, personality: "Calmada", origin: null,
  extra: { f_oficio: "Herrera", f_viejo: "Dato antiguo" }, version: 3,
};
const keys = new Set(["f_oficio", "f_mote"]);
const edit = (pairs: [string, string][], from: Edits = {}) => pairs.reduce((e, [id, v]) => setField(entity, e, id, v), from);

describe("buildPatch", () => {
  it("manda solo lo cambiado, con la versión leída", () => {
    expect(buildPatch(entity, edit([["age", "31"]]), keys)).toEqual({ baseVersion: 3, age: "31" });
  });

  it("vaciar un campo lo manda como null, también en extra", () => {
    expect(buildPatch(entity, edit([["personality", "  "], ["f_oficio", ""]]), keys)).toEqual({
      baseVersion: 3, personality: null, extra: { f_oficio: null },
    });
  });

  it("extra lleva solo las keys tocadas", () => {
    expect(buildPatch(entity, edit([["f_mote", "La roja"]]), keys)).toEqual({ baseVersion: 3, extra: { f_mote: "La roja" } });
  });

  it("sin cambios no hay nada que guardar", () => {
    expect(buildPatch(entity, {}, keys)).toBeNull();
    expect(buildPatch(entity, edit([["name", " Ana "], ["appearance", "   "]]), keys)).toBeNull();
    expect(edit([["age", "31"], ["age", "30"]])).toEqual({});
  });

  it("el nombre se recorta", () => {
    expect(buildPatch(entity, edit([["name", " Bea "]]), keys)).toEqual({ baseVersion: 3, name: "Bea" });
  });

  it("un campo quitado de la plantilla solo se puede borrar, no escribir", () => {
    expect(buildPatch(entity, edit([["f_viejo", ""]]), keys)).toEqual({ baseVersion: 3, extra: { f_viejo: null } });
    expect(buildPatch(entity, edit([["f_viejo", "otro"]]), keys)).toBeNull();
  });
});

describe("orphanValues", () => {
  const none = new Set<string>();
  const onlyMote = new Set(["f_mote"]); // «Oficio», que tenía valor, ya no está
  const typed = edit([["f_oficio", "Herrera y espía"]]);

  it("lista lo guardado fuera de la plantilla y marca lo que se borrará", () => {
    const orphan = { key: "f_viejo", value: "Dato antiguo", stored: "Dato antiguo", unsaved: false };
    expect(orphanValues(entity, {}, none, keys)).toEqual([{ ...orphan, removing: false }]);
    expect(orphanValues(entity, {}, new Set(["f_viejo"]), keys)).toEqual([{ ...orphan, removing: true }]);
    expect(buildPatch(entity, withRemovals({}, new Set(["f_viejo"])), keys)).toEqual({ baseVersion: 3, extra: { f_viejo: null } });
  });

  it("marca como sin guardar lo escrito en un campo que ya tenía valor, y conserva el guardado", () => {
    expect(orphanValues(entity, typed, none, onlyMote)).toContainEqual({
      key: "f_oficio", value: "Herrera y espía", stored: "Herrera", unsaved: true, removing: false,
    });
  });

  it("también marca lo escrito en un campo que estaba vacío", () => {
    expect(orphanValues(entity, edit([["f_mote", "La roja"]]), none, new Set(["f_oficio"]))).toContainEqual({
      key: "f_mote", value: "La roja", stored: "", unsaved: true, removing: false,
    });
  });

  it("«Borrar» y «No borrar» no pierden lo escrito, se haya guardado antes o no", () => {
    for (const [key, edits] of [["f_oficio", typed], ["f_mote", edit([["f_mote", "La roja"]])]] as const) {
      const removed = new Set<string>([key]);
      expect(orphanValues(entity, edits, removed, none).find((o) => o.key === key)).toMatchObject({ removing: true, unsaved: true });
      expect(keepOrphan(edits, removed, key)).toEqual({ edits, removed: new Set() });
    }
  });

  it("«No borrar» deshace un vaciado hecho antes de que el campo desapareciera", () => {
    const emptied = edit([["f_oficio", ""]]);
    expect(orphanValues(entity, emptied, none, onlyMote).find((o) => o.key === "f_oficio")?.removing).toBe(true);
    expect(keepOrphan(emptied, none, "f_oficio").edits).toEqual({});
  });

  it("tras guardar, lo que no se pudo enviar sigue pendiente y lo borrado desaparece", () => {
    const edits = { ...typed, age: "31" };
    const saved = { ...entity, age: "31", version: 4 };
    expect(afterSave(saved, edits, none, true).edits).toEqual(typed);
    expect(afterSave(saved, edits, new Set(["f_oficio"]), true)).toEqual({ edits: {}, removed: new Set() });
    // En un conflicto no se ha guardado nada: la marca y lo escrito siguen.
    expect(afterSave(saved, edits, new Set(["f_oficio"]), false)).toEqual({ edits: typed, removed: new Set(["f_oficio"]) });
  });
});

describe("tras un 409", () => {
  const edits = edit([["age", "31"], ["origin", "Norte"]]);

  it("sin choque en el mismo campo, lo del otro se respeta y solo difiere lo propio", () => {
    const saved = { ...entity, personality: "Nerviosa", version: 4 };
    expect(differences(saved, edits, keys)).toEqual([
      { id: "age", mine: "31", saved: "30" },
      { id: "origin", mine: "Norte", saved: "" },
    ]);
    expect(fieldValue(saved, rebase(saved, edits), "personality")).toBe("Nerviosa");
    expect(buildPatch(saved, edits, keys)).toEqual({ baseVersion: 4, age: "31", origin: "Norte" });
  });

  it("con choque en el mismo campo se ve lo guardado, y lo que coincide deja de ser un cambio", () => {
    const saved = { ...entity, age: "40", origin: "Norte", version: 4 };
    expect(differences(saved, edits, keys)).toEqual([{ id: "age", mine: "31", saved: "40" }]);
    expect(rebase(saved, edits)).toEqual({ age: "31" });
  });
});

describe("conflicto con un campo quitado de la plantilla", () => {
  const onlyMote = new Set(["f_mote"]); // «Oficio» ya no está
  const orphanText = edit([["f_oficio", "Herrera y espía"]]);
  const saved = { ...entity, age: "40", version: 4 };

  it("sin nada más que enviar no hay nada que elegir, y el texto sigue sin guardar", () => {
    expect(differences(saved, orphanText, onlyMote)).toEqual([]);
    expect(orphanValues(saved, orphanText, new Set(), onlyMote)).toContainEqual(
      expect.objectContaining({ key: "f_oficio", value: "Herrera y espía", stored: "Herrera", unsaved: true }),
    );
  });

  it("con campos que sí se pueden enviar, se compara solo por esos", () => {
    const edits = { ...orphanText, age: "31" };
    expect(differences(saved, edits, onlyMote)).toEqual([{ id: "age", mine: "31", saved: "40" }]);
  });

  it("un valor marcado para borrar sí se envía y se compara", () => {
    const edits = withRemovals(orphanText, new Set(["f_oficio"]));
    expect(differences(saved, edits, onlyMote)).toEqual([{ id: "f_oficio", mine: "", saved: "Herrera" }]);
  });

  it("«Usar lo guardado» descarta lo comparado y conserva lo escrito en el campo quitado", () => {
    expect(takeSaved(saved, { ...orphanText, age: "31" }, onlyMote)).toEqual({ edits: orphanText, removed: new Set() });
    expect(takeSaved(saved, edit([["f_oficio", ""], ["age", "31"]]), onlyMote).edits).toEqual({});
  });
});

describe("saveDraft", () => {
  const conflict: ApiError = { status: 409, code: "version_conflict" };
  const network: ApiError = { status: 0, code: "network" };
  const api = (update: unknown, get: unknown) => ({ update: vi.fn().mockResolvedValue(update), get: vi.fn().mockResolvedValue(get) });
  const edits = edit([["age", "31"]]);

  it("guarda", async () => {
    const saved = { ...entity, age: "31", version: 4 };
    expect(await saveDraft(api({ ok: true, data: saved }, null), entity, edits, keys)).toEqual({ kind: "saved", entity: saved });
  });

  it("no llama a la API si no hay cambios", async () => {
    const fake = api(null, null);
    expect(await saveDraft(fake, entity, {}, keys)).toEqual({ kind: "nothing" });
    expect(fake.update).not.toHaveBeenCalled();
  });

  it("ante un 409 devuelve lo guardado", async () => {
    const saved = { ...entity, age: "50", version: 4 };
    const fake = api({ ok: false, error: conflict }, { ok: true, data: saved });
    expect(await saveDraft(fake, entity, edits, keys)).toEqual({ kind: "conflict", entity: saved, unsure: false });
  });

  it("sin respuesta, la da por guardada si lo guardado ya tiene lo escrito", async () => {
    const saved = { ...entity, age: "31", version: 4 };
    const fake = api({ ok: false, error: network }, { ok: true, data: saved });
    expect(await saveDraft(fake, entity, edits, keys)).toEqual({ kind: "saved", entity: saved });
  });

  it("sin respuesta y sin lo escrito, lo trata como conflicto", async () => {
    const fake = api({ ok: false, error: network }, { ok: true, data: entity });
    expect(await saveDraft(fake, entity, edits, keys)).toEqual({ kind: "conflict", entity, unsure: true });
  });

  it("sin respuesta y sin poder releer, es un error", async () => {
    const fake = api({ ok: false, error: network }, { ok: false, error: network });
    expect(await saveDraft(fake, entity, edits, keys)).toEqual({ kind: "error", error: network });
  });

  it("distingue la ficha borrada y los errores de validación", async () => {
    const gone = api({ ok: false, error: { status: 404, code: "not_found" } }, null);
    expect(await saveDraft(gone, entity, edits, keys)).toEqual({ kind: "gone" });
    const invalid: ApiError = { status: 400, code: "invalid_input" };
    expect(await saveDraft(api({ ok: false, error: invalid }, null), entity, edits, keys)).toEqual({ kind: "error", error: invalid });
  });
});
