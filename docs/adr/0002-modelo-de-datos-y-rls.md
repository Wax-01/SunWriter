# ADR 0002 — Modelo de datos, roles y RLS

- **Estado:** aceptada (2026-12-12)
- **Código:** `db/migrations/0001_init.sql`, `src/server/db/`, pruebas en `src/server/db/rls.integration.test.ts`

## Contexto

Cada escritor solo puede ver sus propios manuscritos. Se usa RLS (Row Level Security) de Postgres sin
Supabase Auth: la identidad la pone la app (ADR 0001). En producción la conexión pasa por el pooler de
Supabase en modo transacción, que reutiliza conexiones entre peticiones de distintos usuarios.

## Decisiones

### 1. Dos roles: `sunwriter_app` (conexión) y `app_user` (dominio)

- La app se conecta como `sunwriter_app`, que **no es dueño** de las tablas ni tiene `BYPASSRLS`, y solo
  tiene permisos sobre las tablas de autenticación.
- Para tocar manuscritos, `withUser()` abre una transacción con `SET LOCAL ROLE app_user` y
  `set_config('app.user_id', …, true)`. `app_user` solo tiene permisos sobre el dominio, con RLS.
- `NOINHERIT`: `sunwriter_app` no obtiene los permisos de `app_user` por herencia, sino que tiene que pedirlos.
- **Falla cerrado:** si el código olvida `withUser`, la consulta da *permission denied*; no devuelve datos.
- Por qué importa: el dueño de una tabla **ignora RLS**. Conectarse con el rol `postgres` de Supabase
  haría que las políticas no sirvieran de nada.

### 2. Identidad por transacción (`SET LOCAL` / `set_config(…, true)`)

Con el pooler en modo transacción, la siguiente transacción de esa conexión puede ser de otro usuario.
Un `SET` de sesión filtraría la identidad entre peticiones; el `LOCAL` se borra al hacer `COMMIT` o
`ROLLBACK`. Hay una prueba que lo verifica con una conexión única.

### 3. Esquema propio `sunwriter`

En Supabase, el esquema `public` se expone por defecto a través de su API REST con la clave pública.
Las tablas viven en un esquema sin `USAGE` para `PUBLIC`. Además, las tablas de autenticación tienen RLS
activado con una política solo para `sunwriter_app` (defensa en profundidad).

### 4. `owner_id` en todas las tablas + claves foráneas compuestas `(id, owner_id)`

- Las políticas quedan triviales y rápidas: `owner_id = request_user_id()`, sin `JOIN` ni `EXISTS`.
- **Las comprobaciones de FK ignoran RLS.** Con una FK simple, Bob podría crear un capítulo con el
  `project_id` de Alice (y de paso confirmar que ese id existe). La FK compuesta exige que el padre tenga
  **el mismo dueño**; hay una prueba que lo demuestra.
- La coherencia de `owner_id` la garantizan las FK, de forma declarativa y sin triggers.
- Costo: una columna `uuid` extra por fila y algunos índices `UNIQUE` adicionales.

### 5. Reglas del dominio en la base de datos

- Una ficha pertenece a un libro **o** a una saga: `CHECK (num_nonnulls(project_id, series_id) = 1)`.
- Una escena solo enlaza fichas de su libro o de la saga de su libro: trigger `BEFORE`. Como corre bajo
  RLS, tampoco ve fichas ajenas.
- Borrar una saga saca sus libros (`ON DELETE SET NULL (series_id)`, Postgres ≥ 15) y borra sus fichas de saga.
- Orden con claves fraccionarias (`text COLLATE "C"`): mover una tarjeta actualiza una sola fila.

### 6. Migraciones en SQL plano con un ejecutor propio (~70 líneas)

Roles, políticas, triggers y FK compuestas son SQL; un ORM los expresaría peor o no los soportaría.
El ejecutor aplica cada archivo en una transacción, guarda un checksum (editar una migración ya aplicada
es un error) y usa un *advisory lock*. La contraseña de `sunwriter_app` no está en las migraciones:
la asigna `npm run db:migrate` desde `APP_ROLE_PASSWORD`.
### 7. Consultas con SQL directo (postgres.js), sin ORM

Se evaluó Drizzle (0.45.4) con una prueba sobre el esquema real. Las consultas funcionan con postgres 4
y RLS, pero `drizzle-kit pull` genera mal lo delicado: cruza las columnas de la FK compuesta, pierde
`ON DELETE SET NULL (series_id)` y `COLLATE "C"`, y produce TS inválido con `DEFAULT ''`.
Usarlo solo para consultas obligaría a mantener a mano un esquema TS duplicado.
Decisión: SQL parametrizado con postgres.js (las plantillas etiquetadas evitan la inyección SQL), un módulo
por entidad con tipos de fila explícitos, zod en las entradas y pruebas de integración por módulo.
Costo aceptado: un error en el nombre de una columna aparece en las pruebas, no al compilar.

## Cómo se verifica

- 15 pruebas de integración contra Postgres real (local y en CI): aislamiento de lectura, escritura,
  borrado, inserción a nombre de otro, traspaso de dueño, FK entre usuarios, alcance de fichas,
  filtración de la identidad entre transacciones y borrado en cascada de una cuenta.
- **Prueba de mutación** (manual, 2026-12-12): con la política cambiada a `USING (true)` fallan 4 pruebas.

## Pendiente para producción (Supabase)

- Ejecutar `npm run db:migrate` con la URL del rol `postgres` (conexión directa o *session pooler*) y
  `APP_ROLE_PASSWORD`. Nunca configurar esa URL en Vercel.
- En Vercel, `DATABASE_URL` usa el pooler en modo transacción con el usuario `sunwriter_app`.
  *A verificar* el formato del usuario del pooler para roles propios (`sunwriter_app.<ref>`).
- Desactivar la Data API de Supabase si no se usa.

## Preguntas probables en una entrevista

- *¿Por qué no basta con filtrar por `owner_id` en cada consulta?* Porque un solo `WHERE` olvidado
  expone manuscritos. Con RLS, el olvido devuelve cero filas.
- *¿Qué pasa si alguien olvida `withUser`?* La conexión sigue como `sunwriter_app`, que no tiene
  permisos sobre el dominio: error, no fuga.
- *¿Por qué `owner_id` desnormalizado?* Para tener políticas simples e indexables. La desnormalización
  es segura porque las FK compuestas impiden que se desincronice.
