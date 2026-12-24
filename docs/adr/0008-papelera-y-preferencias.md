# ADR 0008 — Papelera (borrado suave de capítulos y escenas) y preferencias de la cuenta

- **Estado:** aceptada (2026-12-18)
- **Código:** `db/migrations/0006_soft_delete_and_preferences.sql`, `src/server/manuscript/` (repositorio, servicio y HTTP),
  `src/server/mentions/repository.ts`, `src/server/preferences/`, rutas en `src/app/api/{chapters,scenes,projects,me}/`.
- **Contexto:** el principio 1 de `PRODUCT.md` ("el texto del autor nunca se pierde") y el brief del editor de escenas.
  Solo backend: la UI llega en otro ticket.

## API

| Método | Ruta | Qué hace | Respuesta |
|---|---|---|---|
| DELETE | `/api/chapters/[chapterId]` | Manda el capítulo y sus escenas vivas a la papelera | 200 `{id, deletedAt, restorableUntil, sceneIds}` |
| DELETE | `/api/scenes/[sceneId]` | Manda la escena a la papelera | 200 `{id, deletedAt, restorableUntil}` |
| POST | `/api/chapters/[chapterId]/restore` | Restaura el capítulo y las escenas que se borraron con él | 200 `{id, position, sceneIds}` |
| POST | `/api/scenes/[sceneId]/restore` | Restaura la escena | 200 `{id, chapterId, position}` |
| GET | `/api/projects/[projectId]/trash` | Lista lo borrado del libro que sigue dentro del plazo | 200 `{chapters, scenes}` (abajo) |
| GET / PATCH | `/api/me/preferences` | Leer / guardar parcialmente las preferencias de la cuenta | 200 con las preferencias completas |

Todo exige sesión completa y corre en `withUser()`. Las rutas que modifican exigen el mismo origen. Un recurso ajeno,
inexistente, ya borrado (al borrar), no borrado o vencido (al restaurar) responde **404**.

```json
{ "chapters": [ { "id", "title", "deletedAt", "restorableUntil", "scenes": [ { "id", "title" } ] } ],
  "scenes":   [ { "id", "title", "deletedAt", "restorableUntil", "chapter": { "id", "title", "deleted": false } } ] }
```

- `chapters[].scenes`: las escenas que se borraron **con** el capítulo y vuelven con él.
- `scenes`: las borradas una a una. Si su capítulo se borró después, `chapter.deleted` es `true` y restaurarlas da
  `409 chapter_deleted` hasta restaurar el capítulo.
- Lo más reciente primero (`deletedAt` descendente).

## Decisiones: papelera

### Plazo
- **7 días**, en la constante `TRASH_RETENTION_DAYS` (`src/server/manuscript/service.ts`). `restorableUntil` es
  `deleted_at` + 7 días. Las escenas borradas con su capítulo comparten su `deleted_at` y, por tanto, su plazo.
- El plazo se compara con el reloj de la BD (`make_interval(secs => …)`, no `interval '7 days'`, para que un cambio de
  horario del servidor no mueva el límite).

### Dónde se excluye lo borrado: vistas, no RLS
- `chapters.deleted_at` y `scenes.deleted_at` (más `scenes.deleted_with_chapter`, ver abajo). Las vistas
  `sunwriter.live_chapters` y `sunwriter.live_scenes` (`WHERE deleted_at IS NULL`, `security_invoker = true`) son el único
  punto por donde pasan las lecturas y escrituras normales: estructura, manuscrito, escena, versiones, autoguardado,
  renombrar, mover, vecinos, bloqueos y "¿en qué escenas aparece?". Restaurar, la papelera y la limpieza usan las tablas.
- **Por qué no en la política de RLS:** si la política ocultara lo borrado, restaurar y limpiar necesitarían otra vía
  (otra política o funciones `SECURITY DEFINER`), y marcar con un `UPDATE` chocaría con la propia política (la fila nueva
  ya no "se vería"). Con las vistas, la RLS sigue siendo solo de aislamiento por usuario y nadie escribe una excepción.
  Esto se aparta de la letra del brief ("la RLS debe excluir los borrados"); la persona lo aprobó.
- `security_invoker` hace que la vista se evalúe con los permisos y la RLS de quien consulta (sin él, la vista correría con
  el dueño y mostraría las filas de todos). Una prueba de RLS lo comprueba. **Requiere Postgres 15 o superior**: en local y
  en el CI es 17; la versión de Supabase se confirma al desplegar (fase 6).
- Una escena de un capítulo borrado también está borrada (se marca con él), y crear una escena en un capítulo borrado da
  404, así que una escena viva siempre tiene capítulo vivo.
- Escribir en lo borrado (autoguardado, título, sinopsis, renombrar, mover, crear escena en un capítulo borrado, versión
  manual, restaurar una versión) responde 404 como un recurso ajeno, y no lo hace reaparecer.
- Borrar un **libro** sigue siendo un borrado real, con todo lo que tenga en la papelera.

### Orden
- Lo borrado **conserva su `position`** (para volver a su sitio), pero no cuenta para la unicidad: los
  `UNIQUE (project_id, position)` y `UNIQUE (chapter_id, position)` pasaron a índices únicos parciales
  `WHERE deleted_at IS NULL` (`chapters_project_position_live_key`, `scenes_chapter_position_live_key`). Sin esto, mover
  entre dos vecinos vivos con un borrado en medio generaba justo la clave del borrado (es habitual, se calcula igual) y
  fallaba con 500. La red de reintento del servicio usa los nombres nuevos.
- La regla de vecinos contiguos (ADR 0003) ignora lo borrado. Si el cliente manda como `afterId`/`beforeId` un elemento
  borrado, su vista está desactualizada: `409 stale_move`.
- **Restaurar con la posición ocupada** por un elemento vivo: queda justo después del elemento vivo que ahora está antes de su
  posición original (y antes del que ocupó el sitio); si no hay ninguno antes, queda el primero. Si nadie la ocupa, vuelve
  con la suya.

### Capítulo borrado y escenas
- `scenes.deleted_with_chapter boolean` (con un `CHECK` que exige `deleted_at` cuando vale `true`) dice qué escenas se
  borraron junto con el capítulo. Comparar fechas sería frágil. Al restaurar el capítulo vuelven solo esas; las que ya
  estaban borradas antes siguen en la papelera con su propio plazo.
- Restaurar una escena cuyo capítulo sigue borrado: `409 chapter_deleted` (la UI puede ofrecer restaurar el capítulo).

### Menciones
- Las filas de `scene_entities` se **conservan** al borrar, no se muestran (las lecturas pasan por las vistas) y, al
  restaurar, se **re-sincronizan desde el contenido** (como al guardar), porque la ficha o la saga pudieron cambiar mientras
  la escena estaba en la papelera. La re-sincronización de un libro al meter o sacarlo de una saga (ADR 0006) sigue
  recorriendo todas sus escenas, también las borradas, para no dejar nunca una mención desactualizada.

### Limpieza definitiva
- `sunwriter.purge_expired_trash(retention interval)` borra de verdad lo vencido (más de 7 días), con sus versiones y
  menciones por `ON DELETE CASCADE`, y devuelve cuántos capítulos y escenas borró directamente. **No** es `SECURITY DEFINER`:
  corre con los permisos de quien la llama, así que dentro de `withUser()` solo alcanza al usuario de la petición.
- **Perezosa:** el servicio la llama, para el usuario de la petición, al borrar, al restaurar y al listar la papelera, en su
  propia transacción (un 404 de la operación no la deshace) y de mejor esfuerzo (si falla, se registra y la operación sigue).
  Funciona igual en Vercel Hobby y en local, sin infraestructura ni secretos nuevos.
- **Límite aceptado:** si un usuario no vuelve, lo vencido se queda en la base (sin poder verse ni restaurarse: toda lectura
  y restauración exige estar dentro del plazo).
- Los cron de Vercel Hobby se ejecutan como mucho una vez al día, y Vercel solo garantiza que se disparan dentro de la hora
  UTC programada (documentación oficial, consultada el 2026-12-18). Un cron futuro puede llamar a la misma función para todos
  los usuarios; como no es `SECURITY DEFINER`, necesitaría un rol que no esté sujeto a RLS (o llamarla por usuario). Queda
  anotado en `docs/PLAN.md`. `pg_cron` de Supabase no se usó: la imagen local `postgres:17-alpine` no lo trae.
- **Desde el ADR 0009** ese cron existe: recorre los usuarios dentro de `withUser()`.

### Bloqueos
- Restaurar un capítulo toma el libro (`FOR NO KEY UPDATE`, para serializar con altas y movimientos), luego el capítulo y sus
  escenas. Restaurar una escena toma el capítulo, luego la escena y el libro, como el autoguardado (escena → libro). No hay
  ciclo con el autoguardado porque restaurar solo toca filas borradas, que el autoguardado no puede tener tomadas (sus
  `UPDATE` pasan por la vista y no las ven). Borrar no toma el libro.
- **Con mover capítulos sí puede haber un interbloqueo** (restaurar una escena toma el capítulo y luego el libro;
  mover un capítulo toma el libro y luego actualiza el capítulo), el mismo que ya existía con crear escenas. Postgres lo
  detecta y aborta una de las dos peticiones (40P01). Unificar el orden de bloqueos de todo el manuscrito queda fuera de
  este ticket.

## Decisiones: preferencias

- **Tabla propia** `sunwriter.user_preferences` (una fila por cuenta, `owner_id` como clave), con la misma política de RLS
  que el resto del dominio y acceso por `withUser()`. Una columna en `users` no serviría: el rol del dominio (`app_user`)
  no tiene acceso a esa tabla, así que no habría aislamiento por RLS.
- Un `jsonb` validado con zod en el código, para que agregar una paleta o una letra **no necesite migración**.
- **API plana:** `{ mode, palette, sheetFont, structurePanelCollapsed, entityPanelCollapsed, highlightMentions, sheetFontSize, hideSceneTitles }`. Plana para que el `PATCH`
  sea una sola sentencia atómica (`INSERT … ON CONFLICT DO UPDATE SET preferences = preferences || EXCLUDED.preferences`):
  dos pestañas que cambian campos distintos no se pisan; con el mismo campo gana la última escritura (sin `baseVersion`).
- Valores y defectos viven en **un solo archivo** (`src/server/preferences/schemas.ts`): `mode` `light` | `dark` | `system`
  (defecto `light`), `palette` `autumn` (defecto) | `neutral`, `sheetFont` `serif` (defecto) | `sans`, y los dos paneles
  abiertos. `highlightMentions` (SW-9) resalta las menciones en el editor y está apagado por defecto. `sheetFontSize`
  `small` | `normal` (defecto) | `large` | `xlarge` y `hideSceneTitles` (apagado) son de la misma ampliación. Las letras son
  identificadores provisionales: la UI los asocia a letras concretas.
- Validación estricta: un valor o un campo desconocido, un tipo incorrecto o un cuerpo vacío dan `400 invalid_input` con un
  error por campo. Un valor **guardado** que ya no está en la lista (se quitó una paleta) se lee como el valor por defecto.
- **Leer sin HTTP, sin parpadeo del tema:** `getCurrentPreferences()` (`src/server/preferences/current.ts`) lee la cookie de
  sesión con `cookies()` de `next/headers` y devuelve las preferencias, o los valores por defecto si no hay sesión
  completa. La lógica está en `preferencesForToken` (sin contexto de Next, probada aparte). Este ticket no toca
  `src/app/layout.tsx`; la usa la UI.
- **El idioma de la interfaz no es una preferencia de la cuenta:** va en una cookie (SW-6).

## Preguntas probables en una entrevista
- *¿Por qué vistas y no RLS para ocultar lo borrado?* La RLS aísla a los usuarios; mezclarla con el estado de borrado
  obligaba a saltársela para restaurar. Las vistas son un solo punto y la RLS sigue intacta.
- *¿Por qué `preferences || EXCLUDED.preferences`?* Es atómico: no hay lectura-modificación-escritura en la aplicación, así
  que dos pestañas no se pisan.
- *¿Qué pasa si nadie vuelve a la app?* Lo vencido sigue en la base, pero invisible hasta que el mantenimiento periódico
  (ADR 0009) llama a la misma función.
