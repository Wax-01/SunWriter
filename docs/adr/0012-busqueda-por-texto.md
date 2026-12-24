# ADR 0012 — Búsqueda por texto en el manuscrito

- **Estado:** aceptada (2026-12-23)
- **Código:** `db/migrations/0009_text_search.sql`, `src/server/search/`, `src/app/api/projects/[projectId]/search/`,
  `src/app/api/series/[seriesId]/search/`, y la parte de nombres de `src/server/mentions/repository.ts`.
- **Contexto:** una escritora quiere saber en qué escenas aparece un texto, sin distinguir tildes ni mayúsculas, y que
  "¿en qué escenas aparece?" encuentre también los nombres escritos a mano. Solo backend: la UI llega en otro ticket.

## API

| Método | Ruta | Qué hace | Respuestas |
|---|---|---|---|
| GET | `/api/projects/[projectId]/search?q=` | Busca en el libro | 200; 400; 401; 404; 429 `rate_limited`; 503 `search_timeout` |
| GET | `/api/series/[seriesId]/search?q=` | Busca en todos los libros de la saga | Las mismas |
| GET | `/api/entities/[entityId]/scenes` | Apariciones de una ficha (ADR 0006) | Ahora también 429 y 503 |

- Parámetros: `q` (2 a 100 caracteres), `limit` (1 a 50, por defecto 20) y `cursor`. Códigos de error:
  `search_query_too_short`, `search_query_too_long` e `invalid_input` (limit, cursor o carácter nulo).
- Respuesta, igual en libro y saga (en un libro hay un solo grupo, o ninguno):

```json
{ "books": [ { "id", "title", "chapters": [ { "id", "title", "scenes": [
    { "id", "title", "matchCount", "fragments": [ { "text", "matches": [ { "start", "end" } ] } ] } ] } ] } ],
  "nextCursor": "… o null", "totalScenes": "número, o null con cursor" }
```

- `totalScenes`: escenas encontradas en todas las páginas, solo en la primera (ADR 0014).
- Escenas vivas en orden de lectura. Un capítulo puede repartirse entre dos páginas.
- Cada escena trae el total de coincidencias y hasta 3 fragmentos de unos 160 caracteres, sin salir del párrafo.
  `start` y `end` son índices de `String.slice` dentro de `text`, no posiciones del documento de TipTap.
- En las apariciones, cada escena gana `foundBy`: `["mention"]`, `["text"]` o las dos. No se quitó ningún campo.

## Decisiones

### Qué cuenta como coincidencia
- "Contiene" el texto, sin tildes ni mayúsculas. `angel` encuentra «Ángeles» y `ano` encuentra «año», porque
  `unaccent` convierte la `ñ` en `n`, como en la mayoría de buscadores.
- Sin erratas. En una prueba con trigramas, `ana` frente a «la anaconda mañana» daba 0,75 y la errata `dragn` frente a
  `dragon` daba 0,57: ningún umbral acepta la segunda y rechaza la primera.
- Los espacios seguidos de la consulta se reducen a uno y una frase no cruza párrafos. `%`, `_` y `\` son texto normal.
- Si la consulta queda vacía al normalizar (solo tildes sueltas), no devuelve nada.

### Columna generada, sin índice de texto
La migración agrega `scenes.search_text`, generada a partir de `content_text` con `sunwriter.normalize_text`. No hay
`pg_trgm` ni índice de trigramas, porque **con RLS no se usa**: `LIKE` no está marcado como `LEAKPROOF`, así que
Postgres no lo evalúa antes que la política de la tabla. Se filtra por libro (índice `scenes_project_idx`) y se recorre
el texto ya normalizado.

`EXPLAIN ANALYZE` con 6 libros de 150 escenas y 2000 palabras por escena (1,8 millones de palabras), Postgres 17 local,
una medición por caso:

| Consulta | Plan | Ejecución |
|---|---|---|
| Un libro, como `app_user` | `Bitmap Index Scan` en `scenes_project_idx` y filtro | 5 ms |
| Saga, como `app_user` | `Seq Scan` en `scenes` | 13 ms |
| Ensayo con índice de trigramas, como superusuario | usa el índice | 1 ms |
| El mismo ensayo, como `app_user` con `enable_seqscan = off` | **ignora el índice** | 13 ms |

La búsqueda completa (servicio, con fragmentos) tardó entre 46 y 61 ms. El ensayo se hizo en una transacción deshecha.

Alternativas descartadas: normalizar al buscar (unas 18 veces más lento) y una función `SECURITY DEFINER` para usar el
índice (rompe la garantía de aislamiento).

### `unaccent` e `IMMUTABLE`
`unaccent()` es `STABLE` porque su diccionario depende del `search_path`, y una columna generada exige `IMMUTABLE`.
`sunwriter.normalize_text` la envuelve escribiendo el esquema y el diccionario, así que no depende de la sesión. Si
algún día cambian las reglas de `unaccent`, habría que recalcular la columna.

La extensión se instala en el esquema `extensions`, como documenta Supabase. `app_user` necesita `USAGE` sobre él: sin
ese permiso, cada autoguardado falla con `permission denied for schema extensions`.

### Posiciones en el texto original
`unaccent` puede cambiar el largo (`œ` pasa a `oe`; una tilde suelta desaparece), así que la posición en el texto
normalizado no vale para el original. La BD devuelve cómo queda cada carácter no ASCII de las escenas de la página y el
servidor arma el mapa de posiciones: SQL y TypeScript usan la misma regla, y una prueba lo comprueba.

### `content_text` con el nombre actual
- Al renombrar una ficha se reescribe `content_text` de las escenas que la mencionan, también las de la papelera, en la
  misma transacción y por lotes de 100. Solo se escriben las que cambian.
- No cambia `version` (no provoca conflictos en el editor) ni el JSON del documento. Para que tampoco cambie
  `updated_at`, el trigger de `scenes` ignora los `UPDATE` que cambian `content_text` sin cambiar `version`.
- Al guardar o restaurar, las menciones se resuelven con el nombre actual, aunque el editor mande uno viejo.
- El conteo de palabras sigue al nombre nuevo (de «Ana» a «Ana María» sube una por mención).
- El historial de versiones no se toca.

### Sin perder guardados simultáneos
Orden de bloqueo único, **ficha y luego escena**:
- Guardar lee los nombres con `FOR SHARE` y después actualiza la escena.
- Renombrar actualiza la ficha y después bloquea sus escenas, por `id`.

Así el segundo siempre ve lo que dejó el primero. Los demás nombres de cada escena se leen después de bloquearla, para
el caso de dos renombrados a la vez.

Entre escenas, el orden es **por `id`**. Borrar y restaurar un capítulo actualizan varias a la vez, así que primero las
bloquean por `id`: con el orden en que Postgres las recorre, coincidir con un renombrado las interbloqueaba.

### Apariciones escritas a mano
- Nombre completo como palabra entera: «Ana» no sale en «Anabel». Sin alias: la ficha «Aureliano Buendía» no encuentra
  un «Aureliano» suelto.
- El texto de las menciones no cuenta como escrito a mano. Dos fichas con el mismo nombre comparten las apariciones a
  mano, porque no hay forma de distinguirlas.
- Ficha de libro, en su libro; ficha de saga, en todos los de la saga.

### Freno de abuso
60 peticiones por usuario y minuto, compartidas entre las tres rutas, y 3 s por consulta SQL (`statement_timeout`, no
por petición completa). Una petición inválida (400) no gasta; un 404 o un 503, sí. Las cifras son una decisión del
proyecto: no hay datos de uso que las respalden.

## Medición

Mismos datos que arriba, una ficha mencionada en las 900 escenas, una medición por caso:

| Operación | Tiempo |
|---|---|
| Apariciones de la ficha (900 escenas candidatas, hay que leer sus documentos) | 0,9 a 1,2 s |
| Renombrar la ficha (reescribe 900 escenas) | 1,1 s |
| Guardar una escena de 20 000 palabras | 85 ms (unos 7 ms son normalizar el texto) |

La columna generada además duplica el texto plano en disco.

## Límites conocidos
- **Sin probar en Supabase:** permisos sobre `extensions` con un dueño que no es superusuario. Si `unaccent` ya
  estuviera instalada en otro esquema, la migración fallaría. Comprobarlo antes de desplegar.
- Un libro que sale de una saga, se renombra una ficha de la saga y vuelve a entrar conserva el nombre viejo en la
  búsqueda hasta guardar la escena o volver a renombrar. Arreglarlo al entrar invertiría el orden de bloqueo.
- Los nombres que ya estaban viejos antes de la migración se corrigen al guardar o renombrar (no hay datos reales).
- Si se borra una ficha renombrada, el siguiente guardado usa el `label` que traiga el documento.
- Las apariciones de una ficha no se paginan, y su trabajo en JavaScript (palabra entera sobre cada documento) no tiene
  tope de tiempo: los 3 s cubren solo cada consulta SQL.
- Una mención a una ficha fuera del alcance del libro (por ejemplo, tras salir de la saga) toma el nombre actual al
  guardar, pero no se actualiza al renombrar.

## Preguntas probables en una entrevista
- **¿Por qué no usaste un índice de trigramas?** Lo medí: con RLS Postgres no lo usa, porque `LIKE` no es
  `LEAKPROOF`. El índice solo encarecería cada autoguardado.
- **¿Qué significa `LEAKPROOF`?** Que la función no puede revelar nada de sus argumentos (por ejemplo, con un error).
  Solo esas pueden ejecutarse sobre filas que la política todavía no ha filtrado.
- **¿Por qué una columna generada?** Postgres la mantiene al día sola: ningún camino de escritura puede olvidarla.
- **¿Cómo evitas perder un guardado al renombrar?** Los dos bloquean en el mismo orden, ficha y luego escena, así que
  se esperan en vez de pisarse. Las pruebas fuerzan los dos órdenes reteniendo la fila de la escena.
- **¿Por qué no subes `version` al renombrar?** La autora no editó la escena; el editor abierto vería un conflicto
  falso.
