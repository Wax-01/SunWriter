import { describe, expect, it } from "vitest";
import { createEntitySchema } from "../entities/schemas";
import { DEMO_CONTENT, DEMO_LOCALES, splitMentions, type DemoContent } from "./sample-content";

const names = (c: DemoContent) => new Map([...c.characters, ...c.places, ...c.group.cards].map((e) => [e.key, e.name]));
const mentionsOf = (paragraphs: string[]) =>
  paragraphs.flatMap((p) => splitMentions(p).flatMap((part) => (typeof part === "string" ? [] : [part.key])));
/** Forma del contenido sin los textos: claves de las fichas y, por escena, párrafos y menciones. */
const shape = (c: DemoContent) => ({
  characters: c.characters.map((x) => x.key),
  places: c.places.map((x) => x.key),
  group: c.group.cards.map((x) => x.key),
  types: c.types.map((t) => ({ fields: t.fields.length, members: Object.keys(t.members) })),
  chapters: c.chapters.map((ch) => ch.scenes.map((s) => ({
    paragraphs: s.paragraphs.length, mentions: mentionsOf(s.paragraphs).sort(),
  }))),
});

describe("contenido de la demo", () => {
  it("parte un párrafo en texto y menciones", () => {
    expect(splitMentions("{a} y {b}.")).toEqual([{ key: "a" }, " y ", { key: "b" }, "."]);
  });

  it("los dos idiomas tienen la misma estructura", () => {
    expect(shape(DEMO_CONTENT.en)).toEqual(shape(DEMO_CONTENT.es));
  });

  for (const locale of DEMO_LOCALES) {
    const content = DEMO_CONTENT[locale];
    const known = names(content);
    const scenes = content.chapters.flatMap((c) => c.scenes);

    it(`${locale}: las claves de ficha no se repiten y toda escena menciona fichas que existen`, () => {
      expect(known.size).toBe(content.characters.length + content.places.length + content.group.cards.length);
      for (const scene of scenes) {
        const mentioned = mentionsOf(scene.paragraphs);
        expect(mentioned.length, scene.title).toBeGreaterThan(0);
        for (const key of mentioned) expect(known.has(key), `${scene.title}: ${key}`).toBe(true);
        const text = scene.paragraphs.join(" ").replace(/\{([a-z]+)\}/g, (_, key: string) => known.get(key)!);
        expect(text, scene.title).not.toMatch(/[{}]/);
      }
    });

    it(`${locale}: las fichas tienen un nombre válido y los tipos, personajes que existen con todos sus valores`, () => {
      const groupId = "00000000-0000-4000-8000-000000000000";
      for (const { key, name } of [...content.characters, ...content.places, ...content.group.cards]) {
        expect(createEntitySchema.safeParse({ name, groupId }).success, key).toBe(true);
      }
      const characters = new Set(content.characters.map((c) => c.key));
      for (const type of content.types) {
        for (const [key, values] of Object.entries(type.members)) {
          expect(characters.has(key), `${type.name}: ${key}`).toBe(true);
          expect(values, `${type.name}: ${key}`).toHaveLength(type.fields.length);
        }
      }
    });
  }
});
