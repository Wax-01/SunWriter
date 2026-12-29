import { describe, expect, it, vi } from "vitest";
import { saveTemplateSchema } from "../../server/entities/schemas";
import type { Template } from "./client";
import {
  addField, addFields, changeField, isDirty, MAX_FIELDS, MAX_LABEL, moveField, rebaseTemplate, removeField, saveTemplateDraft, toDraft, toPayload,
  validate, type DraftField,
} from "./template-draft";

const template = (version: number, ...labels: [string, string][]): Template => ({
  kind: "character", version, fields: labels.map(([key, label]) => ({ key, label, type: "text" })),
});
const base = template(1, ["a", "Oficio"], ["b", "Mote"], ["c", "Miedo"]);
const labels = (fields: readonly DraftField[]) => fields.map((f) => f.label);
const withNew = (fields: DraftField[], label: string) => changeField(addField(fields, "new"), "new", { label });

describe("borrador de plantilla", () => {
  it("agrega, quita y mueve", () => {
    let fields = withNew(toDraft(base), "Edad real");
    fields = removeField(fields, "b");
    fields = moveField(fields, "c", -1);
    expect(labels(fields)).toEqual(["Miedo", "Oficio", "Edad real"]);
    expect(moveField(fields, "c", -1)).toEqual(fields);
    expect(toPayload(fields).at(-1)).toEqual({ label: "Edad real", type: "text" });
  });

  it("sabe si hay cambios", () => {
    expect(isDirty(base, toDraft(base))).toBe(false);
    expect(isDirty(base, changeField(toDraft(base), "a", { type: "long_text" }))).toBe(true);
    expect(isDirty(base, moveField(toDraft(base), "a", 1))).toBe(true);
  });

  it("marca los nombres vacíos, largos y repetidos sin distinguir mayúsculas", () => {
    expect(validate(withNew(toDraft(base), " oficio "))).toEqual({ new: "duplicate" });
    expect(validate(withNew(toDraft(base), "  "))).toEqual({ new: "required" });
    expect(validate(withNew(toDraft(base), "x".repeat(101)))).toEqual({ new: "tooLong" });
    expect(validate(withNew(toDraft(base), "x".repeat(100)))).toEqual({});
  });

  it("no pasa de 50 campos", () => {
    let fields: DraftField[] = [];
    for (let i = 0; i <= MAX_FIELDS; i++) fields = addField(fields, String(i));
    expect(fields).toHaveLength(50);
  });

  it("agrega varios en orden, como texto largo y sin pasar de 50", () => {
    const added = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `new-${i}`, label: `Nuevo ${i}` }));
    const fields = addFields(toDraft(base), added(2));
    expect(labels(fields)).toEqual(["Oficio", "Mote", "Miedo", "Nuevo 0", "Nuevo 1"]);
    expect(fields.slice(3).map((f) => [f.id, f.type, f.key])).toEqual([["new-0", "long_text", undefined], ["new-1", "long_text", undefined]]);
    expect(addFields(toDraft(base), added(60))).toHaveLength(MAX_FIELDS);
  });

  it("el servidor admite exactamente los topes del cliente", () => {
    const accepts = (labels: string[]) =>
      saveTemplateSchema.safeParse({ baseVersion: 0, fields: labels.map((label) => ({ label, type: "text" })) }).success;
    const names = (count: number) => Array.from({ length: count }, (_, i) => `Campo ${i}`);
    expect(accepts(names(MAX_FIELDS))).toBe(true);
    expect(accepts(names(MAX_FIELDS + 1))).toBe(false);
    expect(accepts(["x".repeat(MAX_LABEL)])).toBe(true);
    expect(accepts(["x".repeat(MAX_LABEL + 1)])).toBe(false);
  });
});

describe("rebaseTemplate", () => {
  it("vuelve a aplicar lo propio y respeta lo del otro", () => {
    let mine = changeField(toDraft(base), "a", { label: "Trabajo" });
    mine = withNew(removeField(mine, "c"), "Deseo");
    const saved = template(2, ["a", "Oficio"], ["b", "Apodo"], ["c", "Miedo"], ["d", "Voz"]);
    const { fields, lost } = rebaseTemplate(base, mine, saved);
    expect(labels(fields)).toEqual(["Trabajo", "Apodo", "Deseo", "Voz"]);
    expect(lost).toEqual([]);
  });

  it("aplica el orden propio solo si se movió algo", () => {
    const saved = template(2, ["c", "Miedo"], ["a", "Oficio"], ["b", "Mote"]);
    expect(labels(rebaseTemplate(base, toDraft(base), saved).fields)).toEqual(["Miedo", "Oficio", "Mote"]);
    const moved = moveField(toDraft(base), "b", -1);
    expect(labels(rebaseTemplate(base, moved, template(2, ...[["a", "Oficio"], ["b", "Mote"], ["c", "Miedo"]] as [string, string][])).fields))
      .toEqual(["Mote", "Oficio", "Miedo"]);
  });

  it("avisa de lo cambiado en un campo que el otro quitó", () => {
    const mine = changeField(toDraft(base), "b", { label: "Alias" });
    const { fields, lost } = rebaseTemplate(base, mine, template(2, ["a", "Oficio"], ["c", "Miedo"]));
    expect(labels(fields)).toEqual(["Oficio", "Miedo"]);
    expect(lost).toEqual(["Alias"]);
  });

  it("no repite un campo nuevo que ya está guardado", () => {
    const saved = template(2, ["a", "Oficio"], ["b", "Mote"], ["c", "Miedo"], ["d", "Deseo"]);
    expect(labels(rebaseTemplate(base, withNew(toDraft(base), "deseo"), saved).fields)).toEqual(["Oficio", "Mote", "Miedo", "Deseo"]);
  });
});

describe("saveTemplateDraft", () => {
  const mine = withNew(toDraft(base), "Deseo");
  const api = (save: unknown, get: unknown) => ({
    saveTemplate: vi.fn().mockResolvedValue(save), getTemplate: vi.fn().mockResolvedValue(get),
  });

  it("guarda con la versión base", async () => {
    const saved = template(2, ["a", "Oficio"]);
    const fake = api({ ok: true, data: saved }, null);
    expect(await saveTemplateDraft(fake, "character", 1, mine)).toEqual({ kind: "saved", template: saved });
    expect(fake.saveTemplate).toHaveBeenCalledWith("character", 1, toPayload(mine));
  });

  it("ante un 409 devuelve lo guardado", async () => {
    const saved = template(2, ["a", "Oficio"]);
    const fake = api({ ok: false, error: { status: 409, code: "version_conflict" } }, { ok: true, data: saved });
    expect(await saveTemplateDraft(fake, "character", 1, mine)).toEqual({ kind: "conflict", template: saved });
  });

  it("sin respuesta, comprueba si llegó", async () => {
    const error = { status: 0, code: "network" };
    const arrived = template(2, ["a", "Oficio"], ["b", "Mote"], ["c", "Miedo"], ["d", "Deseo"]);
    expect(await saveTemplateDraft(api({ ok: false, error }, { ok: true, data: arrived }), "character", 1, mine))
      .toEqual({ kind: "saved", template: arrived });
    expect(await saveTemplateDraft(api({ ok: false, error }, { ok: true, data: base }), "character", 1, mine))
      .toEqual({ kind: "error", error });
  });
});
