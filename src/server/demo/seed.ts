// Siembra el contenido de ejemplo de una demo con los mismos servicios que usa la API, para que se
// apliquen las reglas de orden, versiones y menciones. Cada servicio abre su transacción: si algo
// falla a mitad, quien llama borra la cuenta.
import { createEntitySchema, type FieldBuiltin, type TemplateField } from "../entities/schemas";
import type { EntityService } from "../entities/service";
import type { DocNode } from "../manuscript/content";
import type { ManuscriptService } from "../manuscript/service";
import { DEMO_CONTENT, splitMentions, type DemoLocale } from "./sample-content";

export type SeedServices = {
  manuscript: Pick<ManuscriptService, "createProject" | "updateProject" | "createChapter" | "createScene" | "updateSceneMeta" | "saveContent">;
  entities: Pick<
    EntityService,
    "createProjectEntity" | "listProjectGroups" | "createProjectPlacesGroup" | "createProjectGroup" | "updateGroup" |
    "createType" | "updateType"
  >;
};

export async function seedDemo(
  { manuscript, entities }: SeedServices, userId: string, locale: DemoLocale,
): Promise<void> {
  const content = DEMO_CONTENT[locale];
  const project = await manuscript.createProject(userId, content.projectTitle);
  // Los capítulos de ejemplo tienen título propio: no se numeran ni se pregunta cómo nombrarlos.
  await manuscript.updateProject(userId, project.id, { chapter_numbering: "none" });

  const mentionable = new Map<string, { id: string; name: string }>();
  async function card(key: string, name: string, groupId: string, extra: Record<string, string>, typeId?: string) {
    const entity = await entities.createProjectEntity(
      userId, project.id, createEntitySchema.parse({ name, groupId, typeId, extra }));
    mentionable.set(key, { id: entity.id, name: entity.name });
  }
  /** Los valores de los campos por defecto, por la key que tienen en este libro. */
  const basics = (group: { fields: TemplateField[] }, values: Partial<Record<FieldBuiltin, string>>) =>
    Object.fromEntries(group.fields.flatMap((f) => (f.builtin && values[f.builtin] ? [[f.key, values[f.builtin]!]] : [])));
  const newFields = (labels: string[]) => labels.map((label) => ({ label, type: "long_text" as const }));

  const [characters] = await entities.listProjectGroups(userId, project.id);
  const places = await entities.createProjectPlacesGroup(userId, project.id);

  const types = new Map<string, { typeId: string; extra: Record<string, string> }>();
  for (const { name, fields, members } of content.types) {
    let type = await entities.createType(userId, characters.id, name);
    if (fields.length > 0) {
      type = await entities.updateType(userId, type.id, { baseVersion: type.version, fields: newFields(fields) });
    }
    for (const [key, values] of Object.entries(members)) {
      const extra = Object.fromEntries(values.map((value, i) => [type.fields[i].key, value]));
      types.set(key, { typeId: type.id, extra });
    }
  }

  for (const { key, name, ...values } of content.characters) {
    const type = types.get(key);
    await card(key, name, characters.id, { ...basics(characters, values), ...type?.extra }, type?.typeId);
  }
  for (const { key, name, ...values } of content.places) {
    await card(key, name, places.id, basics(places, values));
  }

  const created = await entities.createProjectGroup(userId, project.id, content.group.name);
  const own = await entities.updateGroup(userId, created.id, {
    baseVersion: created.version, fields: newFields([content.group.field]),
  });
  for (const { key, name, value } of content.group.cards) {
    await card(key, name, own.id, { [own.fields[0].key]: value });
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
