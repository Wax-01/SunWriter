# ADR 0003 — Manuscrito: orden, autoguardado e historial

- **Estado:** aceptada (2026-12-12)
- **Código:** `src/server/manuscript/`, rutas en `src/app/api/{projects,chapters,scenes}/`

## API

| Método | Ruta | Qué hace |
|---|---|---|
| GET / POST | `/api/projects` | Listar libros (recientes primero) / crear |
| GET / PATCH / DELETE | `/api/projects/[projectId]` | Estructura (capítulos + escenas, sin texto) / renombrar / borrar |
| GET | `/api/projects/[projectId]/manuscript` | Manuscrito completo en orden de lectura |
| POST | `/api/projects/[projectId]/chapters` | Agregar capítulo al final |
| PATCH / DELETE | `/api/chapters/[chapterId]` | Renombrar / borrar (a la papelera, con sus escenas; 200 con `restorableUntil`) |
| POST | `/api/chapters/[chapterId]/restore` | Restaurar un capítulo de la papelera |
| POST | `/api/chapters/[chapterId]/move` `{afterId, beforeId}` | Reordenar capítulo |
| POST | `/api/chapters/[chapterId]/scenes` | Agregar escena al final del capítulo |
| GET / PATCH / DELETE | `/api/scenes/[sceneId]` | Escena con texto / título y sinopsis / borrar (a la papelera; 200 con `restorableUntil`) |
| POST | `/api/scenes/[sceneId]/restore` | Restaurar una escena de la papelera |
| GET | `/api/projects/[projectId]/trash` | Papelera del libro |
| PUT | `/api/scenes/[sceneId]/content` `{content, baseVersion}` | **Autoguardado** |
| POST | `/api/scenes/[sceneId]/move` `{afterId, beforeId}` | Reordenar dentro del capítulo |
| GET / POST | `/api/scenes/[sceneId]/versions` | Historial / guardar versión manual |
| GET | `/api/scenes/[sceneId]/versions/[versionId]` | Una versión con su contenido |
| POST | `/api/scenes/[sceneId]/versions/[versionId]/restore` `{baseVersion}` | Restaurar |

> **Borrado suave (SW-7, ADR 0008):** `DELETE` de capítulos y escenas ya no borra de verdad: los manda a una papelera de
> 7 días y responde `200` (antes `204`). Lo borrado conserva su `position` pero no cuenta para la unicidad ni para los
> vecinos contiguos de abajo (los `UNIQUE` pasaron a índices parciales `WHERE deleted_at IS NULL`); un vecino borrado da
> `409 stale_move`. Todas las lecturas y escrituras normales pasan por las vistas `live_chapters` / `live_scenes`.

Todo exige sesión completa y corre en `withUser()` (RLS). Un recurso de otro usuario responde **404**,
nunca 403 ni "conflicto": no se revela que existe. Un id que no es UUID responde 404 sin consultar la BD.

## Decisiones

### Orden con claves fraccionarias
- `position text COLLATE "C"` con [fractional-indexing](https://github.com/rocicorp/fractional-indexing):
  mover un elemento entre dos vecinos genera una clave intermedia y **actualiza una sola fila**.
  Con enteros (1, 2, 3…) habría que renumerar a todos los que están detrás.
- `COLLATE "C"`: las claves se comparan byte a byte, igual que en JavaScript. Con la collation por
  defecto (dependiente del idioma), `"a0" < "Zz"` podría ordenarse distinto en la BD y en el cliente.
- El cliente envía los **vecinos** (`afterId`, `beforeId`), no un índice. Tienen que seguir siendo
  contiguos, sin contar el elemento que se mueve: `beforeId` es el primero después de `afterId`; con
  `afterId` null, `beforeId` es el primero de todos; con `beforeId` null, `afterId` es el último. Si no,
  la vista del cliente está desactualizada: se responde `409 stale_move` y no cambia nada. Vale para
  capítulos y escenas.
- **Concurrencia:** las altas y los movimientos bloquean la fila del padre (`SELECT … FOR NO KEY UPDATE`)
  mientras calculan la clave, así que se serializan por capítulo o libro. `FOR NO KEY UPDATE` no bloquea
  las comprobaciones de FK de otras transacciones. Además, el índice único de la posición (hoy parcial, solo lo vivo) y un
  reintento quedan como red de seguridad. Hay una prueba con 6 altas simultáneas.
- Mover escenas **entre capítulos** queda pendiente de la entrevista (hoy responde `invalid_move`).

### Autoguardado con bloqueo optimista
- `UPDATE … SET version = version + 1 WHERE id = $1 AND version = $baseVersion`. Si no actualiza
  ninguna fila: o la escena no existe (404) o alguien guardó antes (`409 version_conflict` con
  `currentVersion`). Nunca se sobrescribe en silencio lo escrito desde otra pestaña o dispositivo.
- Título y sinopsis no cambian `version`: editarlos no debe chocar con el autoguardado del texto.
- El servidor valida el documento de TipTap (forma, ≤ 64 niveles, ≤ 200 000 nodos; recorrido iterativo,
  sin recursión) y **deriva** el texto plano (`content_text`) para búsqueda y conteo de palabras.
  No confía en un texto enviado por el cliente. Cuerpo máximo: 2 MB.

### Historial de versiones
- **Automática:** como máximo una por escena cada 10 minutos (configurable). Se decide en una sola
  sentencia SQL con el reloj de la BD, sin mezclar relojes de Node y Postgres.
- **Manual:** "guardar versión" en cualquier momento.
- **Restaurar no destruye:** antes se guarda una copia del estado actual, así que también se puede deshacer.
- *Pendiente:* política de retención (hoy las versiones no se borran) y comparar versiones.

## Hallazgos durante el desarrollo
- **Vecinos no contiguos (corregido en SW-4):** antes solo se rechazaban los vecinos en orden invertido. Con
  una vista desactualizada, la clave calculada podía coincidir con la de otro elemento (500 por el `UNIQUE`)
  o dejar el elemento donde el usuario no eligió.
- **JSONB en postgres.js v4:** `${JSON.stringify(doc)}::jsonb` guardaba un *string* JSON y no un objeto.
  Lo detectaron las pruebas; ahora se usa `tx.json(doc)`, verificado con `jsonb_typeof`.
- **Rutas GET y Cache Components:** todas llaman a `connection()` para que el build no las pre-renderice
  (ver ADR 0001). El build confirma que todas las rutas `/api` son dinámicas.
- **UTF-8:** una prueba confirma que tildes, eñes y emojis se conservan. Al probar con `curl` desde Git Bash
  en Windows, las tildes llegaban dañadas por la codificación de los argumentos del propio curl, no del servidor.

## Preguntas probables en una entrevista
- *¿Por qué no un índice entero para el orden?* Mover un elemento obligaría a actualizar todos los
  posteriores, y dos movimientos simultáneos chocarían más.
- *¿Qué pasa si escribo en dos pestañas a la vez?* La segunda en guardar recibe 409 con la versión actual.
  La UI decide qué mostrar; el servidor nunca pierde texto en silencio.
- *¿Por qué 404 y no 403 para recursos ajenos?* Un 403 confirmaría que el id existe.
