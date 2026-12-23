import { describe, expect, it } from "vitest";
import { createEntitySchema } from "../entities/schemas";
import { DEMO_CONTENT, DEMO_LOCALES, splitMentions, type DemoContent } from "./sample-content";

const names = (c: DemoContent) => new Map([...c.characters, ...c.places].map((e) => [e.key, e.name]));
const mentionsOf = (paragraphs: string[]) =>
  paragraphs.flatMap((p) => splitMentions(p).flatMap((part) => (typeof part === "string" ? [] : [part.key])));
/** Forma del contenido sin los textos: claves de las fichas y, por escena, párrafos y menciones. */
const shape = (c: DemoContent) => ({
  characters: c.characters.map((x) => x.key),
  places: c.places.map((x) => x.key),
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

    it(`${locale}: 3 capítulos, 6 escenas, 3 personajes y 2 lugares`, () => {
      expect([content.chapters.length, scenes.length, content.characters.length, content.places.length])
        .toEqual([3, 6, 3, 2]);
      expect(known.size).toBe(5);
    });

    it(`${locale}: toda escena menciona fichas que existen y tiene entre 80 y 150 palabras`, () => {
      for (const scene of scenes) {
        const mentioned = mentionsOf(scene.paragraphs);
        expect(mentioned.length, scene.title).toBeGreaterThan(0);
        for (const key of mentioned) expect(known.has(key), `${scene.title}: ${key}`).toBe(true);
        const text = scene.paragraphs.join(" ").replace(/\{([a-z]+)\}/g, (_, key: string) => known.get(key)!);
        expect(text, scene.title).not.toMatch(/[{}]/);
        const words = text.trim().split(/\s+/u).length;
        expect(words, `${scene.title}: ${words}`).toBeGreaterThanOrEqual(80);
        expect(words, `${scene.title}: ${words}`).toBeLessThanOrEqual(150);
      }
    });

    it(`${locale}: las fichas pasan la validación de la API`, () => {
      for (const { key, ...card } of content.characters) {
        expect(createEntitySchema.safeParse({ ...card, kind: "character" }).success, key).toBe(true);
      }
      for (const { key, ...card } of content.places) {
        expect(createEntitySchema.safeParse({ ...card, kind: "place" }).success, key).toBe(true);
      }
    });
  }
});
