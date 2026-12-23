# ADR 0009 — Usuario de demo temporal y mantenimiento periódico

- **Estado:** aceptada (2026-12-22)
- **Código:** `db/migrations/0007_demo_users.sql`, `src/server/demo/`, `src/server/maintenance/`, `src/server/auth/`,
  `src/app/api/auth/demo/`, `src/app/api/cron/maintenance/`, `scripts/maintenance.ts`, `vercel.json`.
- **Contexto:** `PRODUCT.md` pide que un reclutador pruebe la app en pocos minutos sin registrarse. Además había tres
  limpiezas pendientes que nadie llamaba: ventanas del límite de intentos (ADR 0001), sesiones vencidas y papelera de
  quien no vuelve (ADR 0008). Solo backend: la UI llega en otro ticket.

## API

| Método | Ruta | Qué hace | Respuestas |
|---|---|---|---|
| POST | `/api/auth/demo` | Cuenta de demo nueva con contenido de ejemplo y sesión iniciada. Cuerpo: `{ "locale": "es" \| "en" }` | 201 `{user, stage: "full"}`; 200 si ya tenías una demo vigente; 409 `already_authenticated`; 429 `rate_limited`; 403 `forbidden_origin` |
| GET | `/api/cron/maintenance` | Borra lo vencido. Exige `Authorization: Bearer <CRON_SECRET>` | 200 `{ok, deleted, failed}`; 500 con el mismo cuerpo si algo falló; 401 |

`user.demoExpiresAt` viene en `/api/auth/me`, registro, login y demo: una fecha en las demos y `null` en las demás.

## Decisiones: la demo

- **Una columna**, `users.demo_expires_at`: con fecha es demo, `NULL` es cuenta normal. Dos columnas (`is_demo` y
  `expires_at`) admitirían combinaciones contradictorias, y una tabla aparte obligaría a otro `JOIN` en cada lectura de
  sesión. Sin permisos nuevos; `app_user` sigue sin acceso a `users`.
- **24 horas fijas**, sin extensión: alargarla obligaría a mover juntos el vencimiento de la cuenta, de la sesión y de la
  cookie. La sesión vence exactamente con la cuenta.
- **Email `demo-<uuid>@demo.invalid`** (dominio reservado, RFC 2606), nombre "Demo" y **ninguna contraseña utilizable**:
  se guarda un valor que no tiene forma de hash, y el ingreso gasta el mismo tiempo que con un email inexistente.
- **Contenido:** un libro con 3 capítulos, 6 escenas, 3 personajes y 2 lugares, con menciones, en el idioma pedido. Los
  textos están en un solo archivo (`src/server/demo/sample-content.ts`). Se siembra con los servicios de la app, no con
  SQL suelto, para que se apliquen el orden, las versiones y las menciones.
- **Siembra no atómica:** cada servicio abre su transacción. Si algo falla, se borra la cuenta recién creada y la sesión
  (que se crea al final) no llega a existir. Si el borrado también fallara, la cuenta vence y la borra el mantenimiento.
- **Pedir la demo dos veces:** con una demo vigente se devuelve la misma, sin gastar el límite (un doble clic no crea dos).
  Con una cuenta normal, 409, para no sacar a nadie de su cuenta. Una sesión a medias (`mfa_pending`) no cuenta.
- **5 demos por hora y por IP**, contando todos los intentos de crear. El contador se suma antes de decidir, así que varias
  peticiones a la vez no lo saltan. Fuera de Vercel todas las peticiones cuentan como la misma IP.
- **La demo no tiene 2FA:** `enroll` y `activate` responden `403 demo_restricted`. A la demo no se vuelve a entrar, así que
  nunca se pediría el código, y desactivarlo exige una contraseña que no existe.
- **Sin topes de contenido** (límite conocido): protegen solo el vencimiento y el límite por IP. Quien quisiera abusar
  puede registrarse gratis y sin vencimiento, así que topar solo la demo no cierra el problema.

### `demo_expired`
Al vencer, la API con sesión responde `401 demo_expired` para que la UI pueda explicarlo. Devolverlo sin más no
funcionaría: la cookie vencería con la sesión y, tras la limpieza, la sesión ya no existe y no se distingue de un token
inventado. Por eso:
- el token de demo lleva el prefijo `demo_` (se guarda el hash del token completo);
- su cookie dura **7 días más** que la cuenta;
- un token con ese prefijo y sin sesión vigente responde `demo_expired`, antes y después de la limpieza.

La respuesta **no borra la cookie** (la petición siguiente ya diría `unauthenticated`). Se va al cerrar sesión, al entrar con
otra cuenta, al crear otra demo o a los 7 días. No causa bucles: el proxy solo mira si hay cookie y la página valida la
sesión. Falsificar el prefijo solo cambia el mensaje de un 401.

## Decisiones: mantenimiento

- **Una función**, `runMaintenance`, con cuatro tareas independientes: demos vencidas (con todo lo suyo, por
  `ON DELETE CASCADE`), sesiones vencidas, ventanas del límite de intentos de más de 24 h y papelera de más de 7 días. Si
  una falla, las demás siguen; el informe la nombra y el detalle va solo al registro del servidor. Repetirla no hace daño.
- **Corre como `sunwriter_app`**, sin permisos nuevos y sin el rol dueño.
- **Papelera de todas las cuentas:** se recorren y se llama a `purge_expired_trash` dentro de `withUser()`, así que la RLS
  sigue valiendo y el fallo de una cuenta no detiene a las demás. El coste es una transacción por cuenta.
  Alternativas: una función `SECURITY DEFINER` (una sola llamada, pero abre una excepción a la RLS y depende de que el
  dueño en Supabase la salte, sin verificar) o un rol de mantenimiento con una política que solo vea lo vencido (una sola
  sentencia y permiso mínimo, pero otro rol que mantener). Esta última es el **siguiente paso si crecen las cuentas**.
- **Disparador: Vercel Schedules cada hora** (`vercel.json`, `requestMethod: "GET"`, que por defecto es `POST`). Según la
  documentación oficial consultada el 2026-12-22, está en beta, el plan Hobby admite hasta cada 15 minutos (con un margen
  de 15 minutos en el disparo) y 5000 ejecuciones por periodo, y manda `Authorization: Bearer <CRON_SECRET>` igual que los
  Cron Jobs. Los Cron Jobs (una vez al día en Hobby, ADR 0008) y QStash (otra cuenta y otras llaves) quedaron descartados;
  volver a los Cron Jobs sería cambiar solo `vercel.json`. La demo deja de funcionar a su hora con cualquier disparador:
  este solo decide cuánto tarda en borrarse.
- **Secreto:** `CRON_SECRET` (el nombre lo impone Vercel), de 32 caracteres o más, comparado en tiempo constante. Se exige
  **solo en esta ruta**: en la validación general, toda la app dejaría de arrancar donde faltara. Sin configurar, la ruta
  responde el mismo 401 que con un secreto malo, y lo registra. La ruta no comprueba el origen: no la llama un navegador.
- En local: `npm run maintenance`, contra la base de `.env.local`.

## Límites conocidos

- Con muchas cuentas, el recorrido de la papelera puede agotar el tiempo de la función. Va el último y repetirlo no daña.
- El límite por IP se elude con varias IP, y no hay topes de contenido.
- Sin verificar hasta el despliegue: el disparo real de Vercel Schedules y el borrado en cascada en Supabase (tablas con
  `FORCE ROW LEVEL SECURITY` y un dueño que no es superusuario). En local, la prueba borra con `sunwriter_app`.
- Los textos de los códigos nuevos (`demo_expired`, `demo_restricted`, `already_authenticated`) en la UI quedan pendientes.

## Preguntas probables en una entrevista
- *¿Por qué una cuenta por visitante y no una compartida?* Una compartida dejaría ver lo que escribió el anterior y un
  visitante podría romperla para todos. Con una por visitante, la aislación ya la da la RLS.
- *¿Cómo distingues una demo vencida de un token inventado, si la sesión ya se borró?* Por el prefijo del token. No da
  permisos: solo elige el mensaje del 401.
- *¿Por qué comparar el secreto en tiempo constante?* Una comparación normal termina en el primer carácter distinto, y esa
  diferencia de tiempo permite adivinarlo poco a poco.
- *¿Por qué una sola columna para marcar la demo?* Porque no admite estados imposibles.
