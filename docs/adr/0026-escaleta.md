# 0026 — Escaleta: datos, API y pantalla base

Estado: aceptada.

## Contexto

Hay quien planea cada capítulo antes de escribirlo: qué pasa, con quién y dónde. La escaleta guarda eso y lo entrega a
varias vistas (tabla, corcho, línea temporal). Quien no la usa solo ve un enlace de entrada.

## Decisiones

### Datos (migración 0015)

- **«Qué pasa» es `chapters.description`**, no una copia.
- **La fecha de la historia es texto libre** (`chapters.story_date`): un calendario no sirve para mundos inventados.
- **La fecha y las columnas propias son del capítulo**, no de la escena.
- **Las columnas son del libro** (`projects.outline_columns`: `{key, label, type}` con `type` `text` o `long_text`).
  Los valores (`chapters.outline_values`) van por `key`, así que renombrar o reordenar no pierde nada. Un libro nace
  sin columnas.
- **Lo planeado va en `chapter_entities`**, aparte de las menciones (`scene_entities`). Admite fichas de cualquier
  grupo del libro o de su saga; un disparador lo comprueba, y la RLS y las FK compuestas aíslan por usuario.
- **Borrar una ficha la quita** de lo planeado (en cascada). **Al sacar un libro de una saga** se quitan las fichas que
  se quedan en ella, también en los capítulos de la papelera.
- **Quitar una columna borra sus valores**, previa confirmación por su `key`.
- **Lo mencionado son las menciones guardadas** en las escenas vivas. Un nombre escrito sin `@` no cuenta.

### Bloqueo optimista

- Tres versiones: `projects.outline_version` (la lista de columnas), `chapters.outline_version` (lo planeado del
  capítulo) y `scenes.synopsis_version` (la sinopsis). La sinopsis lleva la suya para que editar dos escenas de un
  capítulo no dé conflictos falsos; ninguna es la del texto (`scenes.version`), así que el autoguardado no choca.
- **Un disparador sube la versión** cuando cambia la descripción, la fecha, los valores o la sinopsis, venga de donde
  venga. El editor sigue guardando como antes, y la escaleta recibe el conflicto.
- Las fichas planeadas están en otra tabla: la API sube la versión del capítulo al guardar. Que una ficha desaparezca
  (borrada o fuera de la saga) no la sube: mandar su id después responde `invalid_entity`.
- Quitar una columna con valores sube la versión de esos capítulos: hay que releer la escaleta.

### Concurrencia

- Guardar un capítulo y cambiar las columnas toman un **cerrojo consultivo por libro** (`727004` y el hash del id),
  antes que cualquier fila: una espera a la otra, así que no queda ningún valor de una columna quitada.
- **Guardar un capítulo bloquea el capítulo y después las fichas, y no la fila del libro.** Crear y restaurar escenas
  toman el capítulo y después el libro: bloqueando el libro primero se interbloqueaban. Borrar el libro llega a los
  capítulos antes que a las fichas: tomando las fichas primero, Postgres podía cancelar el borrado.
- Además toma el cerrojo compartido de estructura, para no cruzarse con entrar o salir de una saga.
- **Queda un cruce raro:** cambiar las columnas bloquea el libro y, al quitar una con valores, los capítulos que los
  tienen. Si a la vez se crea o restaura una escena en uno de ellos, Postgres cancela una de las dos. La escaleta se
  repite; si la cancelada es la de la escena, quien la pidió recibe un error y puede repetirla. No se pierde nada.
- Vaciar la papelera bloquea capítulos en su propio orden. Ante un interbloqueo (`40P01`) la escaleta se repite; la
  limpieza no, pero es de mejor esfuerzo y vuelve a intentarse en la siguiente ocasión.

### Pantalla

- Ruta `/[lang]/projects/[projectId]/outline`, con la vista en `?view=`. Se entra desde el menú ⋮ del editor y desde
  el libro desplegado en la biblioteca, en la misma pestaña.
- Cada vista es un archivo de `src/components/outline/`, con su id en `view-ids.ts` y su componente en `views.tsx`. El
  selector se muestra aunque solo haya una.
- La vista inicial es una lista de solo lectura. En un libro sin escenas, no las muestra.

## Contrato de la API

Todas exigen sesión completa; las de escritura, además, el mismo origen. Lo ajeno o inexistente es `404 not_found`.
Los errores tienen la forma `{ error: { code, message, details? } }`. Los tipos están en `src/lib/outline/types.ts` y
el cliente en `src/lib/outline/client.ts`. Crear y mover capítulos usa la API del manuscrito.

### `GET /api/projects/[projectId]/outline`

La escaleta entera, vista en un mismo momento y sin el texto de las escenas:

```ts
{
  project: { id, title, seriesId, chapterNumbering, withoutScenes },
  columns: { key, label, type: "text" | "long_text" }[],
  columnsVersion: number,
  groups: { id, name: string | null, builtin: "characters" | "places" | null }[],  // en su orden
  entities: { id, groupId, typeId: string | null, name }[],                        // del libro o su saga, por nombre
  chapters: {                                                                      // en orden de lectura
    id, title, numbered, description, storyDate,
    values: Record<string /* key */, string>,   // solo las columnas con valor
    version: number,
    plannedEntityIds: string[],
    mentionedEntityIds: string[],
    scenes: { id, title, synopsis, synopsisVersion }[]
  }[]
}
```

### `PATCH /api/projects/[projectId]/outline/columns`

```ts
{ baseVersion: number, columns: { key?, label, type }[], confirmRemoval?: string[] }
→ { columns, columnsVersion }
```

Se envía la lista entera, en orden. Sin `key` es una columna nueva (la `key` la pone el servidor); las que faltan se
quitan. Errores: `409 version_conflict` (`details.currentVersion`), `400 unknown_column`, y `409 column_not_empty` si se
quita una con contenido sin su `key` en `confirmRemoval`, con `details: { chapters, columns: [{ key, chapters }] }`
(cuenta también la papelera).

### `PATCH /api/chapters/[chapterId]/outline`

```ts
{ baseVersion: number, description?, storyDate?, values?: Record<string, string | null>, entityIds?: string[] }
→ { id, description, storyDate, values, plannedEntityIds, version }
```

Solo cambia lo que viene. En `values`, `null` o un texto en blanco borran el valor; `entityIds` reemplaza la lista.
Errores: `409 version_conflict`, `400 invalid_entity`, `400 unknown_column`. Con cualquier error no se guarda nada.

### `PATCH /api/scenes/[sceneId]/synopsis`

```ts
{ baseVersion: number, synopsis: string } → { id, synopsis, synopsisVersion }
```

Errores: `409 version_conflict`. La ruta anterior (`PATCH /api/scenes/[sceneId]`) sigue sin versión.

### Límites

20 columnas por libro, 100 caracteres por nombre, 10 000 por valor, 200 en la fecha, 2000 en la descripción, 5000 en la
sinopsis y 100 fichas planeadas por capítulo. Pasarse es `400 invalid_input`.

## Consecuencias

- `live_chapters` y `live_scenes` se recrean en la migración para tener las columnas nuevas.
- `ApiError` gana `usage`, con los datos de `column_not_empty`.
- La escaleta no se exporta ni entra en la búsqueda.
- La descripción y la sinopsis editadas desde el editor o la API del manuscrito siguen sin versión: gana la última.
