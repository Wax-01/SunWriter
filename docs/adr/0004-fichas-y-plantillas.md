# ADR 0004 — Fichas de personaje y lugar, y plantillas por autor

- **Estado:** aceptada (2026-12-13)
- **Código:** `src/server/entities/`, rutas en `src/app/api/{entities,templates}/`,
  `src/app/api/projects/[projectId]/entities/` y `src/app/api/series/[seriesId]/entities/`
- **Migración:** `db/migrations/0005_entity_versions.sql`
- **Cambios (SW-27, ADR 0020):** `kind`, los campos básicos en columnas, la plantilla por autor, `/api/templates/[kind]` y
  `/entities/available` ya no existen. Las reglas de keys estables, fusión de `extra` y bloqueo optimista siguen.

## API

| Método | Ruta | Qué hace |
|---|---|---|
| GET / POST | `/api/projects/[projectId]/entities` | Fichas del libro / crear ficha en el libro |
| GET | `/api/projects/[projectId]/entities/available` | Las del libro más las de su saga, con `source` |
| GET / POST | `/api/series/[seriesId]/entities` | Fichas de la saga / crear ficha en la saga |
| GET / PATCH / DELETE | `/api/entities/[entityId]` | Ver / editar `{baseVersion, …}` / borrar |
| GET / PUT | `/api/templates/[kind]` | Ver / reemplazar `{baseVersion, fields}` la plantilla |

- `kind` es `character` o `place`: obligatorio al crear e inmutable. Los listados aceptan `?kind=`.
- Personaje: `name`, `age`, `appearance`, `personality`, `origin`, `extra`. Lugar: `name`, `description`,
  `extra`. Un campo del otro tipo es un 400, no se ignora.
- Plantilla: hasta 50 campos `{key, label, type}` con `type` `text` o `long_text`. Sin guardar: `fields: []`, `version: 0`.
- Orden por nombre sin distinguir mayúsculas; en "disponibles", primero las del libro.
- Errores: `not_found` 404, `version_conflict` 409, `invalid_input`, `invalid_extra` e `invalid_template` 400.

## Decisiones

### API genérica por `kind`
Personajes y lugares comparten tabla, rutas y reglas; solo cambian los campos básicos. La asociación
lugar ↔ personajes sigue abierta y no está implementada.

### Keys estables generadas por el servidor
Los campos nuevos llegan sin `key` y reciben una aleatoria (`f_` + 10 caracteres), no derivada de la etiqueta:
renombrar "Miedos" a "Temores" no pierde los valores. El cliente no puede inventar keys ni recuperar una borrada.

### `extra` se fusiona, y lo borrado de la plantilla no se pierde
- El PATCH fusiona por key: lo que no viene no se toca. `null` (o vacío) elimina la key.
- Al crear o editar solo se puede dar valor a keys de la plantilla actual, validada en la misma transacción
  con `FOR SHARE` para que no cambie a mitad de camino.
- Quitar un campo de la plantilla deja **huérfanos** sus valores: se siguen devolviendo y se pueden borrar,
  pero no editar.

### Bloqueo optimista en fichas y plantillas
Columna `version` en ambas tablas. El cliente envía `baseVersion`; si otra pestaña guardó antes, recibe
`409 version_conflict` con `currentVersion`. `baseVersion: 0` crea la plantilla. Borrar una ficha no exige
versión: es una acción explícita.

Un PATCH sin ningún campo aparte de `baseVersion` (o solo con `extra: {}`) es un 400: subiría la versión sin
cambiar nada y provocaría un conflicto a quien esté editando. Las keys de `extra` deben tener el formato
`f_` + 10 caracteres; cualquier otra (`__proto__` incluida) es un 400 `invalid_input`.

### Aislamiento
Todo corre en `withUser()` (RLS) y las FK compuestas impiden colgar una ficha de un libro o saga ajenos.
El servicio comprueba antes el libro o la saga para responder 404 (y no un 500 por la FK). La plantilla no
tiene id en la ruta, así que cada autor solo puede pedir la suya.

### Otros
- Editar fichas no cambia `updated_at` del libro: el orden de "recientes" refleja el manuscrito.
- El carácter nulo y las medias parejas UTF-16 se rechazan con 400, porque Postgres no los admite.

## Preguntas probables en una entrevista
- *¿Por qué `jsonb` para los campos extra y no una tabla por campo?* Cada autor define los suyos y siempre
  se leen junto con la ficha; una tabla clave-valor añadiría uniones sin dar nada a cambio hoy.
- *¿Qué pasa si borro un campo por error?* Los valores siguen en `extra`, pero un campo nuevo recibe otra key:
  no se vuelven a enlazar solos.
- *¿Por qué fusionar en vez de reemplazar `extra`?* Un cliente que solo conoce la plantilla actual borraría
  sin querer los valores huérfanos.
