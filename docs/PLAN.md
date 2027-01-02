# SunWriter — Plan de trabajo (documento vivo)

> Se actualiza con cada decisión nueva y con lo que salga de las entrevistas con escritoras.
> Última actualización: 2026-12-30 (SW-24: cuadro de bienvenida y modo «escribir sin escenas»; SW-27: grupos propios, tipos y campos editables en las fichas; SW-25: información del libro, contador y palabras repetidas; SW-26: pegar varios campos en las plantillas; SW-19: landing y estilos Jardín, Girasol, Faro, Atardecer y Neutra; SW-18: criterios para las pruebas; SW-17: panel de fichas y resaltado por ficha; SW-16: interfaz de la demo y del 2FA; SW-15: interfaz de la búsqueda; SW-13: fichas, plantillas y biblioteca desplegable; SW-14: interfaz de la exportación; SW-9: menciones y panel de la ficha; SW-12: búsqueda por texto; SW-11: exportación a DOCX y
> PDF; SW-8: editor de escenas; SW-10: demo temporal y mantenimiento periódico)

## Estado de las decisiones

| Tema | Decisión | Estado |
|---|---|---|
| App | Next.js (App Router) + TypeScript, desplegada en Vercel Hobby | Propuesta |
| Base de datos | Postgres: Docker en local, Supabase en producción (**solo** como BD) | Decidido |
| Migraciones | SQL plano + ejecutor propio (ADR 0002) | Decidido |
| Consultas | SQL directo con postgres.js, un módulo por entidad, zod en las entradas (ADR 0002) | Decidido |
| Perfil de usuario | id, nombre, email y fecha de creación; **privado** (sin perfiles públicos) | Decidido |
| API de autenticación | Route Handlers REST en `/api/auth/*` (independientes de la UI) | Decidido |
| Autenticación | Propia, portada a TypeScript desde el proyecto MFA, **sin Prefect** | Decidido |
| 2FA (TOTP) | Opcional, cada usuario lo activa en su configuración | Decidido |
| Cola de exportación | Tabla `export_jobs` (`FOR UPDATE SKIP LOCKED`); se procesa al responder (`after()`) y lo pendiente lo rescata Vercel Schedules cada 15 min. Sin QStash (ADR 0011, SW-11) | Decidido |
| Archivos exportados | `bytea` temporal en Postgres con `expires_at` | Decidido |
| Editor | TipTap, solo párrafo, negrita, cursiva, separador y menciones (ADR 0010, SW-8 y SW-9) | Decidido |
| Menciones | Nodo de mención de TipTap, invisible fuera del editor; al guardar se sincroniza `scene_entities` y las inválidas se ignoran e informan en `ignoredMentions` (ADR 0006, SW-5). UI: buscador de `@`, crear ficha, nombre actual y panel de la ficha (ADR 0010, SW-9) | Decidido |
| Fichas | Grupos propios por saga o libro suelto, tipos opcionales y campos editables en `extra jsonb` (ADR 0020, SW-27). UI: lista, alta, ficha, grupos, apariciones y borrado; biblioteca desplegable con capítulos y fichas (ADR 0013, SW-13); pegar varios campos (ADR 0013, SW-26) | Decidido |
| Sagas | Carpetas que agrupan proyectos (libros) en orden y comparten fichas (ADR 0005) | Decidido (detalle abajo) |
| Orden en el manuscrito | Mover capítulos y escenas exige vecinos contiguos, como en sagas; si no, `409 stale_move` (ADR 0003, SW-4) | Decidido |
| Idioma de la interfaz | Español e inglés desde el inicio; prefijo en la ruta (`/es`, `/en`), diccionarios propios y cookie de idioma (ADR 0007, SW-6) | Decidido |
| Interfaz: rutas, tema y tokens | Rutas protegidas en dos capas (proxy optimista + comprobación en el servidor); tema sistema/claro/oscuro con `data-theme` y cookie; tokens semánticos provisionales (ADR 0007, SW-6) | Decidido |
| Búsqueda por texto | En el libro y en la saga, sin tildes ni mayúsculas, "contiene" y sin erratas; columna generada con `unaccent`, sin índice de trigramas (ADR 0012, SW-12). UI en el editor, con total de escenas y salto a la coincidencia (ADR 0014, SW-15) | Decidido |
| Accesibilidad | Objetivo WCAG 2.2 AA (contraste, teclado, lectores de pantalla) | Decidido |
| Editor de escenas (UI) | Escenas seguidas en un solo desplazamiento, con una hoja por capítulo; se edita una a la vez (ADR 0010); estructura del libro y menciones con `@` en la v1. Brief en `.impeccable/surfaces/editor-de-escenas.md` | Decidido |
| Preferencias del usuario | Modo, paleta, letra y tamaño de letra de la hoja, guion a raya, separador de escena o solo un espacio entre escenas, títulos de escenas ocultos, resaltado de menciones, paneles plegados y vista de la biblioteca (filas o recuadros, SW-22) se guardan **en la cuenta**: tabla `user_preferences` (`jsonb` validado con zod), `GET`/`PATCH /api/me/preferences` y `getCurrentPreferences()` para leerlas en el servidor sin parpadeo. Idioma: en una cookie (SW-6). Backend hecho en SW-7 (ADR 0008); UI de la letra de la hoja y del panel de estructura en SW-8; botones de borde de los paneles y botón de volver común en SW-22. El modo sigue en la cookie y no se sincroniza | Decidido |
| Borrar capítulos y escenas | **Papelera de 7 días**: borrado suave (`deleted_at`), restaurar, listar la papelera por libro y limpieza perezosa por usuario. Lo vivo se lee por las vistas `live_chapters` / `live_scenes`. Backend hecho en SW-7 (ADR 0008) y UI en SW-8 (ADR 0010). A quien no vuelve lo limpia el mantenimiento periódico (ADR 0009) | Decidido |
| Landing y estilo | Landing «Un día de escritura» con «Crear cuenta» como acción principal; estilos Neutra (inicial), Jardín, Girasol, Faro y Atardecer, que cambian solo colores, guardados en la cuenta y en una cookie (ADR 0018 y 0019, SW-19 y SW-20) | Decidido |
| Conteos del libro | Contador del libro o del capítulo (preferencia `wordCountScope`), ventana «Información del libro» y 5 palabras más repetidas por capítulo; cuentan lo no guardado. Es palabra lo que tenga alguna letra o cifra (ADR 0021, SW-25) | Decidido |
| Capítulos: numeración y formato | El número sale del orden (arábigos, romanos, solo el número o título propio) y puede saltar capítulos «sin número»; descripción de hasta 2000 caracteres; letra, tamaño y alineación de los títulos para todo el libro, que respetan Word y PDF (ADR 0022, SW-23; título en la ventana y «solo número», SW-24) | Decidido |
| Primeros pasos y escribir sin escenas | Un libro sin escenas muestra un cuadro que explica cómo empezar y lo hace; «Escribir sin escenas» es un ajuste del libro, solo de interfaz: el texto sigue en escenas (ADR 0023, SW-24) | Decidido |
| Demo para reclutadores | Cuenta propia por visitante con contenido de ejemplo, 24 horas, sin 2FA y sin topes de contenido; 5 por hora y por IP (ADR 0009, SW-10). UI: botón en la landing, aviso de cuenta temporal y demo vencida (ADR 0015, SW-16) | Decidido |
| Mantenimiento periódico | `GET /api/cron/maintenance` cada hora con Vercel Schedules y `CRON_SECRET`; en local, `npm run maintenance` (ADR 0009, SW-10) | Decidido |
| Pruebas | Cada caso se prueba en la capa más baja que lo tiene; cada ruta conserva su prueba de aislamiento; lo protegido solo se fusiona o se quita con equivalencia demostrada (ADR 0017, SW-18) | Decidido |
| Escaleta | Por capítulo: qué pasa (la descripción), fecha en texto libre, fichas planeadas y columnas propias del libro; edición con bloqueo optimista; pantalla propia con selector de vistas y, por ahora, una lista de solo lectura (ADR 0026, SW-30). Faltan la tabla, el corcho y la línea temporal | Decidido |

## Autenticación (portada desde MFA)

Se reutilizan los **patrones y la lógica** del proyecto MFA, pero no su infraestructura.

| En MFA | En SunWriter | Motivo |
|---|---|---|
| Prefect orquesta los flows de login | Funciones normales y logs estructurados | El login no debe depender de un orquestador externo: si este falla, nadie entra. Además, el servidor de Prefect no corre en Vercel. |
| JWT `pre_auth` / `access` | Sesión opaca en BD (cookie `httpOnly`, `SameSite=Lax`, se guarda solo el hash del token) con etapa `mfa_pending` → `full` | Es una app web del mismo origen: así se puede revocar la sesión (un logout real) y no hay tokens en el navegador. El *step-up* se mantiene como etapa de la sesión. |
| Caché anti-replay en memoria | `mfa_configs.last_used_step` con un `UPDATE … WHERE last_used_step < $step` atómico | En serverless hay varias instancias sin memoria compartida. Esto además cierra una limitación documentada en MFA. |
| Sin límite de intentos | Contador de intentos en la sesión `mfa_pending` | Cierra otra limitación documentada en MFA. |
| PBKDF2-SHA256 (200 000 iteraciones) | `scrypt` de `node:crypto` (memory-hard, sin dependencias) | Hoy se recomienda un algoritmo memory-hard o muchas más iteraciones. |
| Fernet para el secreto TOTP | AES-256-GCM (`node:crypto`) con prefijo de versión de llave | Mismo concepto (cifrado autenticado, llave fuera de la BD), preparado para rotar llaves. |
| TOTP con `hmac`/`hashlib` | TOTP con `node:crypto` y pruebas con los vectores de RFC 6238 | Se mantienen los vectores del RFC como pruebas. |
| Strategy (TOTP / respaldo), máquina de estados | Igual | Son el núcleo que vale la pena conservar. |

- Las tablas de autenticación no son accesibles para el rol `app_user`, que es el que usa el dominio con RLS.
- El QR es `otpauth://` estándar, así que funciona con Google/Microsoft Authenticator y con el Kawase Authenticator propio.
- Fuera de alcance por ahora: recuperar la contraseña y verificar el correo (requieren enviar emails). Van en "Limitaciones".

## Menciones (personajes y lugares en el texto)

- Al escribir `@` se abre un buscador de fichas y se inserta un **nodo de mención** `{id, label}`. El `@` es solo el atajo: en el editor la mención se ve como texto normal.
- **Resaltado opcional:** desde el panel de fichas, por ficha o con "Resaltar todas". "Todas" está apagado por defecto y se guarda en la cuenta (`highlightMentions`); la selección por ficha dura mientras el editor está abierto (ADR 0016, SW-17). *Pendiente:* resaltarlas también al buscar una ficha.
- **Panel de fichas:** una sección plegable por grupo con todas las fichas del libro o su saga; se despliega una a la vez (ADR 0016 y 0020).
- **Exportación:** la mención se convierte en el nombre como texto plano, sin `@`, sin estilo y sin marcas.
- **Renombrar una ficha:** el nombre se resuelve por `id`, así que el cambio se refleja en todas las escenas.
- **"¿En qué escenas aparece?"** *(backend hecho en SW-5, ADR 0006; falta la UI)*:
  1. Al guardar o restaurar una escena se extraen los `id` mencionados y se sincroniza `scene_entities` en la misma transacción. Una mención a una ficha que no existe, es ajena o está fuera del libro y su saga **no rompe el guardado**: se ignora y se informa en `ignoredMentions`.
  2. `GET /api/entities/[entityId]/scenes` devuelve las escenas en orden de lectura, agrupadas por libro (una ficha de saga, un grupo por libro en el orden de la saga; se omiten los libros sin apariciones).
  3. Al meter o sacar un libro de una saga se re-sincronizan todas sus escenas desde su contenido.
  4. La misma ruta incluye las apariciones del nombre completo **escrito a mano**, como palabra entera, y cada escena indica cómo se encontró (`foundBy`) (ADR 0012, SW-12).
- **Renombrar y `content_text`:** al renombrar una ficha se reescribe el texto plano de sus escenas sin cambiar `version`, `updated_at` ni el documento; al guardar se usa siempre el nombre actual (ADR 0012, SW-12).
- **Búsqueda por texto** *(backend hecho en SW-12, ADR 0012; UI en SW-15, ADR 0014)*: `GET /api/projects/[projectId]/search` y `GET /api/series/[seriesId]/search`, solo en el texto de las escenas vivas. Buscar en títulos, sinopsis y fichas queda fuera.
- Pendientes: alias o apodos para la búsqueda, convertir las menciones en texto plano (al borrar una ficha o sacar un libro de su saga) y rellenar `scene_entities` de escenas anteriores a SW-5 (no hay datos reales todavía).

## Fichas, grupos y tipos

*Backend hecho en SW-3 (ADR 0004). UI hecha en SW-13 (ADR 0013). SW-26: pegar varios campos a la vez. SW-27: grupos, tipos y campos editables (ADR 0020).*

- **Grupos** por saga o libro suelto («Personajes» al crear; máximo 20), con **tipos** opcionales (máximo 20 por grupo). Una ficha muestra los campos del grupo más los de su tipo. Solo el nombre de la ficha es fijo.
  - Sigue abierta la asociación entre fichas (por ejemplo, un lugar con sus personajes). No hay tabla para eso todavía.
- **Plantillas** de grupo y de tipo: lista de campos `{key, label, type}` validada con zod.
  - Clases: `text` y `long_text`. Máximo 50 campos; `label` de 1 a 100 caracteres.
  - El servidor genera la `key` (`f_` + 10 caracteres) y es **estable**: renombrar la etiqueta no pierde valores.
- **`extra`:** valores por `key`. En una edición se fusiona por `key`, y `null` borra la `key`. Una `key` que no está en la plantilla se rechaza (400).
- **Campos borrados de la plantilla:** los valores se conservan en `extra` (no se pierde texto del autor) y se devuelven al leer la ficha.
- **Bloqueo optimista** en fichas y plantillas (columna `version`): editar exige `baseVersion` (409 si es vieja); borrar no.
- Las fichas se listan por nombre y no cambian el `updated_at` del libro.

## Sagas (carpetas de proyectos)

*Backend hecho en SW-2 (ADR 0005). Falta la UI.*

- Una **saga** es una carpeta del autor que contiene proyectos (libros), con un orden entre ellos.
  - Un libro está como mucho en una saga. Meter un libro que ya está en otra responde 409: hay que sacarlo primero.
  - Reordenar exige que los vecinos sigan siendo contiguos (si no, `409 stale_move`).
  - Meter, sacar u ordenar libros no cambia su `updated_at` (no suben en "recientes").
  - Borrar una saga **no borra sus libros**: quedan sin saga y sin posición. Una saga con fichas no se puede borrar (409, ADR 0020).
- Una ficha pertenece **a un proyecto o a una saga** (exactamente uno de los dos, garantizado con `CHECK`).
- En una escena se puede mencionar cualquier ficha de su proyecto o de la saga a la que pertenece ese proyecto.
- "¿En qué escenas aparece?", para una ficha de saga, muestra resultados de todos los libros de la saga, agrupados por libro.
- Si un proyecto entra en una saga, sus fichas pasan a la saga y los grupos de igual nombre se unen; al salir, se lleva copia de los grupos (ADR 0020). Al sacar un proyecto de la saga, se quitan sus filas de `scene_entities` hacia fichas de la saga y el texto no se toca (SW-5, ADR 0006); convertir esas menciones en texto plano sigue pendiente.
- Pendiente: ¿un solo nivel (saga → libros) o carpetas anidadas?

## Ideas futuras (fuera del alcance mínimo)

- Estadísticas de escritura (rachas, palabras escritas…): módulo aparte, se diseñará cuando se aborde.

## Pendientes técnicos conocidos

- Rutas de sagas y fichas: no se probaron con `next dev` levantado (las pruebas llaman a los handlers directamente).
- Fichas: falta una prueba automática de dos ediciones simultáneas (el revisor la comprobó a mano: una pasa, la otra recibe 409).
- Índice `projects_series_idx` (0001) redundante desde el `UNIQUE (series_id, series_position)` de la 0004.
- Supabase: la limpieza de datos de la 0004 no vería filas con `FORCE ROW LEVEL SECURITY` y un dueño sin `BYPASSRLS`
  (hoy no hay datos que limpiar; revisarlo en futuras migraciones con limpieza).
- Mantenimiento (ADR 0009): al desplegar, poner `CRON_SECRET` en Vercel y comprobar que el schedule dispara (está en
  beta) y que el borrado en cascada funciona en Supabase. Si crecen las cuentas, limpiar la papelera con un rol de
  mantenimiento en vez de recorrerlas una a una.
- Demo (ADR 0009 y 0015): no tiene 2FA ni topes de contenido. El botón "Probar la demo" está en la landing (SW-19).
- Cuenta (ADR 0015): las estadísticas de hábitos de escritura; regenerar los códigos de respaldo (no hay ruta); y
  limitar los intentos de contraseña en `POST /api/auth/2fa/disable`, que hoy no tiene límite (requiere backend).
- Exportación (ADR 0011, SW-14): la interfaz no tiene todavía dirección visual, y no ve el texto sin guardar de otras
  pestañas. Al desplegar, comprobar en Vercel que la fuente viaja con las funciones, que `after()` termina los
  trabajos y que el schedule de la cola dispara. El PDF no muestra caracteres que Liberation Serif no tenga (emojis,
  chino).
- Papelera: falta probar las rutas nuevas con `next dev` levantado (las pruebas llaman a los handlers directamente), y
  confirmar que Supabase usa Postgres 15 o superior (las vistas usan `security_invoker`).

- Búsqueda (ADR 0012 y 0014): al desplegar, comprobar en Supabase la migración 0009 y sus permisos. Falta la dirección
  visual y las pruebas de componentes y de extremo a extremo.
- Editor (SW-8): faltan pruebas de componentes y de extremo a extremo (Playwright, ticket aparte) y sincronizar el tema
  con la cuenta.
- Landing (SW-19, ADR 0018): faltan las ilustraciones y el logo. Al desplegar, poner `SITE_URL` y comprobar la vista
  previa al compartir el enlace (LinkedIn u otra).
  Quedan además: los vídeos de las funciones; la mini escaleta interactiva, cuyo diseño depende de la entrevista; y las
  páginas «Acerca de» y legales con su contenido (otro ticket).
- Panel de fichas (SW-17): pendiente de diseño un color de resaltado por personaje, la jerarquía del panel y sus iconos (ADR 0016).
- Menciones (SW-9): sin probar en Android, con Pinyin en Mac ni en Firefox (ADR 0010, límites conocidos).
- Fichas (SW-13): faltan la UI de sagas y la dirección visual. El botón «atrás» no avisa de los cambios
  sin guardar (ADR 0013, límites conocidos).

## Notas del entorno de desarrollo

- **Bug de npm con dependencias opcionales** ([npm/cli#4828](https://github.com/npm/cli/issues/4828)):
  al hacer `npm install <paquete>`, npm puede borrar del lockfile los binarios de plataforma de rolldown
  (lo usa Vitest). Síntoma: `Cannot find native binding`. Solución: borrar `node_modules` y
  `package-lock.json` y ejecutar `npm install`. Pasó 4 veces el 2026-12-12; el CI también fallaría.
- Primer arranque local: `docker compose up -d db` → `npm run setup:env` → `npm run db:migrate` → `npm run dev`.
- Worktree nuevo: `npm run worktree:prepare` dentro del worktree (o `node scripts/prepare-worktree.mjs <carpeta>` desde el repo principal).
  Copia `.env.local` (git lo ignora, el worktree no lo trae), le pone un `TEST_DB_NAME` propio sacado del nombre de la carpeta
  (`SW2` → `sunwriter_test_sw2`; se cambia con `--db`), rechaza nombres que ya use otro worktree y ejecuta `npm ci`.
  Después: otro puerto para `next dev` (`npm run dev -- -p 3001`).
- **Tickets en paralelo** (SW-2 y SW-3 se hicieron a la vez con agentes): cada ticket reserva su número de migración,
  y los números de ADR y de migración son series distintas (confundirlas hizo que las dos ramas usaran la 0005; se
  renumeró al unir). Antes de unir la segunda rama: rebase sobre `main` y correr todo con las dos juntas.
- Al cerrar un ticket ya unido: `git worktree remove <carpeta>`, `git branch -d <rama>` y borrar su base de pruebas
  (`docker compose exec db psql -U sunwriter -d postgres -c "DROP DATABASE <nombre> WITH (FORCE)"`).

## Prueba rápida de Drizzle (2026-12-12)

drizzle-orm 0.45.4, drizzle-kit 0.31.11 y postgres 4.3.0, contra el esquema real:
- **Consultas:** funcionan con postgres 4, dentro de una transacción con `SET LOCAL ROLE` y RLS (JOIN, orden, UPDATE optimista).
- **`drizzle-kit pull` (generar el esquema TS desde la BD)** se equivoca en lo delicado:
  FK compuesta con las columnas cruzadas, pierde la lista de columnas de `ON DELETE SET NULL (series_id)`,
  pierde `COLLATE "C"` y genera TS inválido para `DEFAULT ''`.
- Conclusión: Drizzle **no** debe generar las migraciones. La duda es solo si se usa para escribir consultas.

## Modelo de datos (borrador)

```
-- autenticación (fuera del alcance de app_user)
users          (id uuid, email citext unique, name, password_hash, created_at, demo_expires_at null)
sessions       (id, user_id, token_hash, stage 'mfa_pending'|'full', mfa_attempts, expires_at)
mfa_configs    (user_id, totp_secret_enc, status, last_used_step, activated_at)
backup_codes   (id, user_id, code_hash, used_at)

-- dominio (RLS: owner_id = current_setting('app.user_id'))
series           (id, owner_id, name, …)                -- sagas
projects         (id, owner_id, series_id null, series_position, title, …)
                 -- posición si y solo si hay saga; UNIQUE (series_id, series_position)
                 -- without_scenes: la interfaz no muestra escenas (ADR 0023)
                 -- outline_columns jsonb, outline_version: columnas de la escaleta (ADR 0026)
chapters         (id, project_id, owner_id, title, position)
                 -- story_date, outline_values jsonb, outline_version: escaleta (ADR 0026)
scenes           (id, chapter_id, project_id, owner_id, title, synopsis,
                  content jsonb, content_text, search_text (generada), position, version, updated_at)
                 -- synopsis_version: bloqueo optimista de la sinopsis (ADR 0026)
scene_versions   (id, scene_id, owner_id, content jsonb, created_at)
entities         (id, owner_id, project_id null, series_id null,   -- uno de los dos
                  group_id, type_id null, name, extra jsonb, version)
entity_groups    (id, owner_id, project_id null, series_id null, name null, builtin null, fields jsonb, position, version)
entity_types     (id, owner_id, group_id, name, fields jsonb, position, version)
entity_retired_fields (owner_id, key, label null, builtin null, type)
entity_links     (from_entity_id, to_entity_id, owner_id)  -- lugar ↔ personaje(s); provisional, NO creada
scene_entities   (scene_id, entity_id, owner_id)         -- derivada de las menciones
chapter_entities (chapter_id, entity_id, owner_id)       -- fichas planeadas en la escaleta
export_jobs      (id, project_id, owner_id, format, locale, include_author, status, attempts, error_code,
                  file bytea, created_at, started_at, finished_at, expires_at)
```

## Exportación

*Hecho: backend en SW-11 e interfaz en SW-14 (ADR 0011).*

- **Interfaz:** «Exportar» en el editor; guarda lo pendiente antes de pedirla, sigue el estado sin bloquear la escritura
  y descarga desde la página. La última de cada formato se recupera al recargar.

- **Libro entero** en DOCX o PDF, sin sinopsis ni títulos de escena. Portada con el título; el autor solo si se pide.
- **API:** `POST` y `GET /api/projects/[projectId]/exports`, `GET /api/exports/[exportId]` y `…/file`. El `POST`
  recibe `{ format, locale, includeAuthor? }` y responde `202`; pedir lo mismo mientras está en curso devuelve el mismo
  trabajo.
- **Cola:** se procesa después de responder y, si el proceso muere, `GET /api/jobs/process` (con `CRON_SECRET`) lo
  rescata. En local, además, `npm run exports:process`. Tres intentos.
- La conversión parte del JSON de TipTap: con `docx` para Word y con pdfmake para PDF (JS puro, sin Chromium). El PDF
  incrusta Liberation Serif.
- **Formato:** A4, márgenes de 2,54 cm, Times 12, interlineado doble, sangría de 1,27 cm y cada capítulo en página
  nueva. Está en `src/server/exports/format.ts`, para cambiarlo tras la entrevista.
- **Topes:** el archivo vive 24 horas en `bytea`, hasta 4 MB; 20 exportaciones por usuario y día; en PDF, párrafos de
  hasta 250 000 caracteres; en los dos formatos, hasta 100 000 elementos por libro (títulos de capítulo, párrafos,
  separadores, tramos de más y saltos). Con cientos de miles el DOCX agota 2 GB; en el límite se midieron 769 MB y
  82 s, y un libro sintético de 300 000 palabras tiene 18 300. No cubre dos conversiones a la vez en la misma
  instancia (ADR 0011). Lo vencido lo borra el mantenimiento. La descarga pasa por RLS: solo el dueño puede bajarlo.

## Fases

0. **Bases** *(hecho; falta probar Compose con Docker encendido)*: `git init`, `.gitignore`/`.env.example`, gitleaks en CI sobre todo el historial (decisión: sin hook local), Docker Compose (Postgres + app), CI mínimo.
1. **Datos y seguridad** *(hecho, incluido el límite de intentos: ADR 0001 y 0002)*: esquema, rol `app_user`, RLS con pruebas de aislamiento, portar la autenticación de MFA con sus pruebas (vectores RFC, anti-replay, intentos).
   - *Interfaz de cuenta (SW-6, ADR 0007): registro, ingreso y cierre de sesión hechos. Página de cuenta e ingreso en dos pasos hechos en SW-16 (ADR 0015).*
2. **Manuscrito** *(backend: ADR 0003 y 0008; biblioteca mínima, estructura, editor TipTap, autoguardado y papelera: ADR 0010, SW-8. Falta la interfaz del historial)*: proyectos, capítulos y escenas; TipTap; autoguardado con bloqueo optimista; historial; papelera de 7 días; preferencias de la cuenta.
3. **Sagas, fichas y menciones** *(backend hecho, incluida la búsqueda por texto: ADR 0004, 0005, 0006 y 0012; UI de las menciones hecha: ADR 0010, SW-9; UI de fichas y plantillas: ADR 0013, SW-13; UI de la búsqueda: ADR 0014, SW-15; faltan las pantallas de sagas)*: sagas, CRUD de fichas, plantillas por autor, menciones, sincronización de `scene_entities`, búsqueda por texto.
4. **Escaleta:** *datos, API y pantalla base hechos (SW-30, ADR 0026). Faltan las vistas: tabla (SW-35), corcho (SW-31) y línea temporal (SW-32).*
5. **Exportación** *(hecho: ADR 0011, SW-11 y SW-14)*: cola, conversores DOCX/PDF, estado y descarga.
6. **Despliegue:** Vercel + Supabase (pooler en modo transacción, `prepare: false`), demo con usuario temporal.
   - *Backend de la demo y del mantenimiento periódico hecho (SW-10, ADR 0009). UI de la demo hecha (SW-16, ADR 0015). Falta configurar el despliegue.*
   - *Landing y estilos hechos (SW-19, ADR 0018); la URL pública está por decidir.*
   - *Estilo inicial y ayudas al escribir (SW-20, ADR 0019). Pendiente: rehacer, si se quiere, las capturas de la landing, hechas con Jardín.*
7. **Portafolio:** README (+ resumen en inglés), `docs/enunciado.md`, ADRs en `docs/adr/`, guion del video.

## Guía para la entrevista con la escritora

**Escaleta**
1. ¿Cómo planificas hoy una novela? (papel, tarjetas, Scrivener, Excel…). ¿Me lo muestras?
2. ¿Qué información pones en una tarjeta de escena? (resumen, punto de vista, momento en la historia, estado, color…)
3. ¿Mueves escenas entre capítulos? ¿Los capítulos existen desde el principio o aparecen después?
4. ¿Escribes en orden o saltando de escena en escena?
5. ¿Qué vistas te servirían: por capítulo, por línea temporal, por personaje?

**Fichas**
6. ¿Qué anotas de un personaje? ¿Y de un lugar? ¿Usas alguna plantilla?
7. ¿Compartes personajes entre libros (sagas)? ¿O cada ficha es de un solo proyecto?
8. ¿Los personajes tienen apodos o nombres alternativos que uses en el texto?

**Historial y exportación**
9. ¿Cada cuánto quisieras poder volver atrás? ¿Te sirve comparar versiones?
10. ¿En qué formato te piden el manuscrito (editoriales, concursos)?

## Preguntas abiertas

- [x] Autenticación propia (portada desde MFA); 2FA opcional.
- [x] Campos de las fichas: los define cada quien por grupo y tipo (ADR 0020, SW-27). Sigue sin definir la relación entre fichas.
- [ ] Alias o apodos en las fichas (para la búsqueda).
- [x] Menciones inválidas al guardar: se ignoran e informan en `ignoredMentions` (SW-5).
- [ ] Convertir las menciones en texto plano al borrar una ficha o sacar un libro de su saga.
- [x] `label` desactualizado en `content_text` al renombrar una ficha: se reescribe al renombrar (ADR 0012, SW-12).
- [x] Tipos de campo en las plantillas: `text` y `long_text` (SW-3).
- [x] Fichas compartibles en sagas (carpetas de proyectos).
- [ ] Sagas: ¿un nivel o carpetas anidadas? ¿Qué pasa con las fichas al mover proyectos entre sagas?
- [x] Borrar una saga con fichas: se impide (SW-27, ADR 0020).
- [ ] Historial: ¿cuántas versiones conservar y por cuánto tiempo? ¿Hace falta comparar versiones?
- [ ] Escaleta: faltan las vistas (ADR 0026). Sigue abierto: ¿puede existir una escena sin capítulo? (hoy `chapter_id` es obligatorio).
- [ ] ¿Hay más texto del enunciado del curso para `docs/enunciado.md`?
