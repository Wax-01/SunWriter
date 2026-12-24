# ADR 0006 — Menciones: `scene_entities` y "¿en qué escenas aparece esta ficha?"

- **Estado:** aceptada (2026-12-15)
- **Código:** `src/server/mentions/`, `extractMentionIds` en `src/server/manuscript/content.ts`, ruta en
  `src/app/api/entities/[entityId]/scenes/`. Sin migración: `scene_entities` y su índice vienen de la 0001.

## API

| Método | Ruta | Qué hace | Respuesta |
|---|---|---|---|
| PUT | `/api/scenes/[sceneId]/content` | Autoguardado (ya existía) | 200 `{version, updatedAt, wordCount, autoVersionCreated, ignoredMentions}` |
| POST | `/api/scenes/[sceneId]/versions/[versionId]/restore` | Restaurar (ya existía) | 200 `{version, content, wordCount, ignoredMentions}` |
| GET | `/api/entities/[entityId]/scenes` | ¿En qué escenas aparece la ficha? | 200 `{entity, books}` (abajo) |

```json
{ "entity": { "id", "kind", "name", "project_id", "series_id" },
  "books": [ { "id", "title", "scenes": [ { "id", "title", "synopsis", "chapter": { "id", "title" } } ] } ] }
```

- Escenas en orden de lectura (`chapters.position`, luego `scenes.position`).
- Ficha de libro: como mucho un grupo (el de su libro). Ficha de saga: un grupo por libro, en el orden de la saga
  (`series_position`). Los libros sin apariciones se omiten; sin apariciones, `books: []`.
- Ficha inexistente, de otro usuario o con un id que no es UUID: 404 (el id no UUID, sin consultar la BD). Exige sesión
  completa. Nunca devuelve escenas de otro usuario (RLS).

## Decisiones

### Sincronización al guardar y restaurar
- En la misma transacción que el guardado, `scene_entities` de la escena queda con **exactamente** las fichas válidas
  mencionadas: se agregan las nuevas, se quitan las que ya no están y las repetidas cuentan una vez.
- Si el guardado falla (409, 404 o 400) la transacción se revierte: `scene_entities` no cambia.
- Restaurar sigue la misma regla, con el contenido de la versión restaurada.

### Menciones inválidas (Q1, Q2)
Una mención es **inválida** si su `attrs.id` no es un UUID, la ficha no existe, es de otro usuario o no es del libro de
la escena ni de la saga *actual* de ese libro (la misma regla que el trigger `scene_entities_scope`).
- El guardado **no falla** (nunca 500): el nodo queda en el documento y no entra en `scene_entities`.
- `ignoredMentions` lista los `attrs.id` de tipo string ignorados (un UUID escrito en mayúsculas se devuelve en minúsculas, P5), sin repetir y en orden de aparición. Una mención sin
  `id`, o con un `id` que no es string, se ignora sin listarla.
- Para no depender de capturar errores de la BD (dentro de una transacción haría falta un `SAVEPOINT`), las fichas válidas
  se filtran con una consulta antes de insertar. El trigger queda como red de seguridad.
- `ignoredMentions` es un campo nuevo en las respuestas de guardar y restaurar; no hay UI todavía.

### Extracción en TypeScript (P3, P5)
`extractMentionIds(doc)` es la única fuente de verdad: recorrido iterativo (pila propia, como `validateDoc` y
`docToText`) de los nodos `type === "mention"`. Los UUID se normalizan a minúsculas (Postgres los devuelve así); sin eso un
id en mayúsculas válido se compararía mal y aparecería por error en `ignoredMentions`. No hay un segundo extractor en SQL.

### Meter y sacar un libro de una saga (Q3, P1)
Meter (solo cuando de verdad entra; el caso idempotente no cambia nada) y sacar un libro ejecutan la misma operación:
**re-sincronizar todas las escenas del libro desde su contenido**, en la misma transacción.
- Al sacarlo desaparecen las filas hacia fichas de la saga; el texto no se toca.
- Al meterlo (también al volver) las menciones a fichas de esa saga vuelven a `scene_entities`; al meterlo en *otra* saga
  no vuelven las de la anterior.

### Consulta de apariciones (P2)
Por defensa filtra también por pertenencia actual: para una ficha de saga, solo libros cuyo `series_id` sigue siendo el de
la ficha. Con la re-sincronización no debería quedar ninguna fila vieja; es solo una red de seguridad.

## Concurrencia
- Las fichas válidas se leen con `FOR KEY SHARE`: una ficha no se puede borrar entre el filtro y el `INSERT` (si no, la FK
  daría un 500).
- Guardar y restaurar bloquean primero la fila del libro (`touchProject`, antes de sincronizar). Meter y sacar de una saga
  actualizan esa misma fila, así que se serializan: el que corre después ve los datos confirmados del otro (READ COMMITTED).
  Orden de bloqueos: escena → libro (guardado) y saga → libro → escenas (sagas).
- La re-sincronización de un libro lee sus escenas con `FOR KEY SHARE`, **después** de bloquear el libro. Así, borrar una
  escena o un capítulo (que no bloquean el libro) **espera** a que termine; si el borrado llegó antes, la lectura omite la
  fila ya borrada. Sin ese bloqueo, el `INSERT` en `scene_entities` fallaba (23514 o 23503) y se respondía 500.
- No hay interbloqueo con el autoguardado: este toma la escena con `FOR NO KEY UPDATE`, que es compatible con
  `FOR KEY SHARE`, y los dos solo coinciden en el libro, donde se serializan en el mismo orden (libro antes de sincronizar).
  Mover o borrar escenas no bloquean el libro, así que tampoco cierran un ciclo con él.

## Límites y hallazgos
- **`label` desactualizado (Q4):** `content_text` usa el `label` del momento de escribir. Si la ficha se renombra, queda con
  el nombre viejo hasta reescribir la escena. Se resolverá en el ticket de búsqueda por texto.
  **Resuelto en el [ADR 0012](0012-busqueda-por-texto.md):** se reescribe al renombrar.
- **Fichas borradas (Q3, fuera de alcance):** borrar una ficha quita sus filas de `scene_entities` (cascada), pero el nodo
  sigue en el texto; el siguiente guardado lo informa en `ignoredMentions`. Convertir las menciones en texto plano (al
  borrar una ficha o al sacar un libro de su saga) queda para otro ticket.
- **Sin relleno de datos (Q7):** las escenas guardadas antes de este ticket no tienen filas hasta su siguiente guardado.
  No hay despliegue ni datos reales (ADR 0005).
- **Re-sincronizar un libro grande** lee el contenido de todas sus escenas. Pasa solo al meter o sacar un libro de una saga
  (poco frecuente).
