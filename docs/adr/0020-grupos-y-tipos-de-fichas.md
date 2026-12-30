# ADR 0020 — Grupos propios, tipos y campos editables en las fichas

- **Estado:** aceptada (2026-12-28, SW-27)
- **Código:** `db/migrations/0011_entity_groups.sql`, `src/server/entities/`, `src/server/series/`,
  `src/components/entities/`, `src/lib/entities/`, `src/app/[lang]/(site)/projects/[projectId]/groups/`.
- **Sustituye:** el modelo de `kind` y plantilla por autor (ADR 0004), la pantalla `/templates/[kind]` (ADR 0013) y las
  dos secciones fijas del panel (ADR 0016).

## Contexto

Las fichas solo podían ser personajes o lugares, con campos básicos fijos en columnas y una plantilla por cuenta. No se
podía tener «Naves» o «Facciones», ni distinguir protagonistas, ni quitar un campo básico.

## Decisiones

### Grupos, tipos y plantillas
- Cada **saga o libro suelto** tiene sus grupos (`entity_groups`); un libro de saga usa los de la saga. Siempre queda al
  menos uno. Los libros y sagas nuevos nacen con «Personajes».
- Cada grupo admite **tipos** opcionales (`entity_types`). Una ficha muestra los campos del grupo más los de su tipo.
- Los antiguos campos básicos son campos normales: se renombran, ordenan, cambian de clase y quitan. Solo el nombre de la
  ficha es fijo. Los valores viven en `extra`, por key.
- Los nombres por defecto no se guardan (`builtin`): el cliente los traduce hasta que se renombran.
- Topes: 20 grupos, 20 tipos por grupo y 50 campos por plantilla.

### No se pierde texto
- Borrar un grupo con fichas exige elegir a cuál pasan (`?moveTo=`). Borrar un tipo deja sus fichas sin tipo.
- Antes de quitar un campo, la interfaz dice en cuántas fichas tiene texto.
- Al cambiar de grupo o tipo, un valor pasa al campo de igual nombre si está vacío. Lo que no encaja queda como **dato
  sobrante**, con su nombre (`entity_retired_fields` recuerda el de los campos que ya no están en ninguna plantilla).

### Sagas
- Todas las fichas de un libro de saga son de la saga: desaparece la elección «Este libro / Toda la saga».
- Al entrar un libro, sus fichas pasan a la saga con el mismo id y los grupos y tipos de igual nombre se unen. Al salir,
  se lleva una copia de los grupos y las fichas se quedan en la saga.
- Una saga con fichas no se puede borrar (409 `series_not_empty`).

### API
| Método | Ruta | Qué hace |
|---|---|---|
| GET / POST | `/api/projects/[projectId]/entities`, `/api/series/[seriesId]/entities` | Listar y crear fichas |
| GET / POST | `/api/projects/[projectId]/groups`, `/api/series/[seriesId]/groups` | Listar y crear grupos |
| POST | `/api/projects/[projectId]/groups/copy` | Copiar grupos, tipos y campos de otro libro |
| PATCH / DELETE | `/api/groups/[groupId]`, `/api/types/[typeId]` | Editar `{baseVersion, name?, fields?}` / borrar |
| POST | `/api/groups/[groupId]/move`, `/api/types/[typeId]/move` | Reordenar |
| POST | `/api/groups/[groupId]/types` | Crear un tipo |
| GET | `/api/groups/[groupId]/usage` | Cuántas fichas usa cada tipo y cada campo |

`/api/projects/[projectId]/entities/available` y `/api/templates/[kind]` se retiran.

### Interfaz
- La gestión está dentro de cada libro (`/projects/[projectId]/groups`), con un aviso si el libro es de una saga.
- Panel, buscador `@`, lista y biblioteca muestran los grupos propios. El panel muestra todos, con el primero abierto; la
  biblioteca, solo los que tienen fichas. `@` ofrece crear la ficha en cada grupo.
- El orden se cambia con «Subir» y «Bajar», que funcionan con teclado.
- Las palabras repetidas omiten los nombres de las fichas de todos los grupos salvo «Lugares» por defecto (ADR 0021).

## Migración

Una sola transacción: pasa a la saga las fichas de sus libros, copia la plantilla de la cuenta a cada saga y libro suelto
con keys nuevas, compara los valores de antes y después (si falta uno, no se aplica nada) y elimina `entities.kind`, las
cinco columnas de campos básicos y `entity_templates`.

**Consecuencias:** el código anterior deja de funcionar con la base migrada. Antes de aplicarla en una base con datos,
conviene una copia de seguridad.

## Límites conocidos
- Los campos de una plantilla no se comparten entre libros sueltos: se copian, y cada copia evoluciona aparte.
- No hay subsecciones ni filtro por tipo, y al sacar un libro de una saga no se lleva fichas.
