# ADR 0005 — Sagas: libros agrupados y ordenados

- **Estado:** aceptada (2026-12-13)
- **Código:** `src/server/series/`, rutas en `src/app/api/series/`, migración `db/migrations/0004_series_order.sql`

## API

| Método | Ruta | Qué hace | Respuesta |
|---|---|---|---|
| GET | `/api/series` | Mis sagas por fecha de creación | `{ series: [{id, name, created_at, updated_at, project_count}] }` |
| POST | `/api/series` `{name}` | Crear | 201 saga |
| GET | `/api/series/[seriesId]` | Saga con sus libros en orden | `{ series, projects: [{id, title, series_position, created_at, updated_at}] }` |
| PATCH | `/api/series/[seriesId]` `{name}` | Renombrar | 200 saga |
| DELETE | `/api/series/[seriesId]` | Borrar (los libros quedan sueltos) | 204 |
| POST | `/api/series/[seriesId]/projects` `{projectId}` | Agregar al final | 201 (200 si ya estaba) `{id, title, series_id, series_position}` |
| DELETE | `/api/series/[seriesId]/projects/[projectId]` | Sacar | 204 |
| POST | `/api/series/[seriesId]/projects/[projectId]/move` `{afterId, beforeId}` | Reordenar | 200 `{id, seriesId, position}` |

Errores: `not_found` 404 · `invalid_move` 400 · `stale_move` 409 · `already_in_series` 409 · `invalid_input` 400.
El nombre es obligatorio, se guarda recortado, admite 200 caracteres y puede repetirse.

Todo exige sesión completa y corre en `withUser()` (RLS). Lo ajeno responde 404; un id de ruta que no es
UUID responde 404 sin consultar la BD.

## Decisiones

### Entrar y salir de una saga
- Un libro está en una saga como máximo. Agregar uno que ya está en **otra** responde 409: se saca primero.
- Agregar uno que ya está en **esa** saga no cambia nada (200).
- Sacar o mover un libro que no está en la saga indicada responde 404.

### Orden
Como en el manuscrito (ADR 0003): claves fraccionarias y movimientos con `{afterId, beforeId}`.

**Las sagas son más estrictas que las escenas:** sin contar el libro que se mueve, `beforeId` tiene que ser el
primer libro después de `afterId` (con `afterId` null, el primero de todos; con `beforeId` null, `afterId` tiene
que ser el último). Si no, `409 stale_move` y no cambia nada: el cliente tiene una vista desactualizada y
debe recargar. Sin esta comprobación, la clave calculada podía coincidir con la de otro libro.

### La BD garantiza la coherencia (migración 0004)
- **Trigger `projects_series_clear_position`:** sin saga no hay posición. Necesario porque la FK
  (`ON DELETE SET NULL (series_id)`) no toca `series_position` al borrar la saga.
- **CHECK `projects_series_position_check`:** posición si y solo si hay saga.
- **UNIQUE `projects_series_id_position_key`:** no hay posiciones repetidas en una saga.
- **Trigger `projects_untouch_series_only`:** agregar, sacar, mover o borrar la saga no cambia
  `projects.updated_at` (no se ha escrito nada, el libro no debe subir en "recientes"). La saga sí se
  marca como modificada al agregar, sacar o mover.

**Cuidado:** Postgres ejecuta los triggers del mismo evento en orden alfabético de nombre.
`projects_untouch_series_only` tiene que ir después de `projects_touch`; renombrar cualquiera lo rompe.

### Concurrencia
- Agregar, sacar y mover bloquean la fila de la saga (`FOR NO KEY UPDATE`).
- Ante un choque de posiciones se reintenta (hasta 3 veces).
- El mismo libro agregado a dos sagas a la vez: el `UPDATE` exige `series_id IS NULL`, así que la segunda
  transacción no actualiza nada y recibe 409.

## Límites y hallazgos
- **Fallo previo en el manuscrito (pendiente de otro ticket):** escenas y capítulos solo detectan vecinos al
  revés. Con `{afterId: X, beforeId: null}` y X que ya no es el último, o vecinos no contiguos, pueden
  responder 500 (choque con el `UNIQUE`; comprobado en escenas, en capítulos es la misma lógica) o dejar el
  elemento entre los dos vecinos.
- La limpieza de la migración corre como dueño de las tablas con `FORCE ROW LEVEL SECURITY`: si el dueño no
  es superusuario (Supabase) no ve filas, y el CHECK fallaría si existieran filas incoherentes. Hoy no hay
  despliegue ni API anterior que pudiera crearlas.
- Borrar una saga borra en cascada sus fichas de saga (ya definido en la 0001).
