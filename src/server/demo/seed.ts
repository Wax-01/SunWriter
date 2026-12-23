// Siembra el contenido de ejemplo de una demo con los mismos servicios que usa la API, para que se
// apliquen las reglas de orden, versiones y menciones. Cada servicio abre su transacción: si algo
// falla a mitad, quien llama borra la cuenta.
import { createEntitySchema } from "../entities/schemas";
import type { EntityService } from "../entities/service";
import type { DocNode } from "../manuscript/content";
import type { ManuscriptService } from "../manuscript/service";
import { DEMO_CONTENT, splitMentions, type DemoLocale } from "./sample-content";

export type SeedServices = {
  manuscript: Pick<ManuscriptService, "createProject" | "createChapter" | "createScene" | "updateSceneMeta" | "saveContent">;
  entities: Pick<EntityService, "createProjectEntity">;
};

export async function seedDemo(
  { manuscript, entities }: SeedServices, userId: string, locale: DemoLocale,
): Promise<void> {
  const content = DEMO_CONTENT[locale];
  const project = await manuscript.createProject(userId, content.projectTitle);

  const mentionable = new Map<string, { id: string; name: string }>();
  const cards = [
    ...content.characters.map((c) => ({ ...c, kind: "character" })),
    ...content.places.map((p) => ({ ...p, kind: "place" })),
  ];
  for (const { key, ...card } of cards) {
    const entity = await entities.createProjectEntity(userId, project.id, createEntitySchema.parse(card));
    mentionable.set(key, { id: entity.id, name: entity.name });
  }

  const paragraph = (text: string): DocNode => ({
    type: "paragraph",
    content: splitMentions(text).map((part): DocNode => {
      if (typeof part === "string") return { type: "text", text: part };
      const entity = mentionable.get(part.key);
      if (!entity) throw new Error(`El contenido de demo menciona una ficha que no existe: ${part.key}`);
      return { type: "mention", attrs: { id: entity.id, label: entity.name } };
    }),
  });

  for (const chapter of content.chapters) {
    const { id: chapterId } = await manuscript.createChapter(userId, project.id, chapter.title);
    for (const scene of chapter.scenes) {
      const { id } = await manuscript.createScene(userId, chapterId, scene.title);
      const { version } = await manuscript.updateSceneMeta(userId, id, { synopsis: scene.synopsis });
      await manuscript.saveContent(userId, id, {
        content: { type: "doc", content: scene.paragraphs.map(paragraph) }, baseVersion: version,
      });
    }
  }
}
