# ADR 0001 — Autenticación propia con 2FA opcional, portada del proyecto MFA

- **Estado:** aceptada (2026-12-12)
- **Código:** `src/server/auth/`

## Contexto

SunWriter guarda manuscritos inéditos: la autenticación es la base del modelo de seguridad, junto con RLS.
Restricciones: despliegue en Vercel (funciones serverless, sin procesos persistentes) y Supabase usado
**solo como base de datos**. Ya existía un laboratorio propio, [MFA](https://github.com/Wax-01/MFA)
(FastAPI + Prefect), con TOTP desde cero, step-up auth y códigos de respaldo.

## Decisión

Autenticación propia en TypeScript, reutilizando los **patrones** de MFA, pero no su infraestructura.
El 2FA (TOTP) es **opcional**: cada usuario decide activarlo.

| Pieza | MFA (laboratorio) | SunWriter | Por qué cambió |
|---|---|---|---|
| Orquestación | Prefect (flows/tasks) | Funciones simples | El login no debe depender de un orquestador externo; Prefect server no corre en Vercel. |
| Sesión | JWT `pre_auth` / `access` | Token opaco en cookie `httpOnly`; en BD solo su SHA-256; etapa `mfa_pending` → `full` | Revocación real (logout, "cerrar otras sesiones"); el step-up se conserva como etapa. |
| Anti-replay | Caché en memoria, 90 s | `UPDATE … WHERE last_used_step < $step` atómico | En serverless hay varias instancias sin memoria compartida. También impide reutilizar un código de una ventana anterior. |
| Contraseñas | PBKDF2-SHA256, 200 000 iteraciones | scrypt N=2^17, r=8, p=1 (mínimo de OWASP) + NFKC | Memory-hard; formato autodescriptivo con `needsRehash`. ~530 ms por hash medido en el equipo de desarrollo. |
| Secreto TOTP | Fernet | AES-256-GCM, `kid` de llave + AAD = id de usuario | Rotación de llaves sin migración masiva; un secreto copiado a otra fila no descifra. |
| Códigos de respaldo | HMAC(pepper, SHA-256(código)) | HMAC(pepper, código normalizado) | Sin hashes heredados que migrar, el paso intermedio sobra. |
| Strategy y máquina de estados | Sí | Sí, más la transición `ACTIVE → NOT_ENROLLED` | El 2FA pasa a ser opcional. |

## API (Route Handlers)

| Método | Ruta | Requiere | Resultado |
|---|---|---|---|
| POST | `/api/auth/register` | — | Cuenta + sesión completa |
| POST | `/api/auth/login` | — | Sesión `full` o `mfa_pending` (si el 2FA está activo) |
| POST | `/api/auth/2fa/verify` `{method: totp\|backup, code}` | sesión `mfa_pending` | Sesión `full` con **token nuevo** |
| GET | `/api/auth/me` | sesión | Perfil y estado del 2FA |
| POST | `/api/auth/2fa/enroll` | sesión `full` | Secreto + URI `otpauth://` (estado `PENDING_VERIFICATION`) |
| POST | `/api/auth/2fa/activate` `{code}` | sesión `full` | 2FA `ACTIVE` + 8 códigos de respaldo (se muestran una vez) |
| POST | `/api/auth/2fa/disable` `{password}` | sesión `full` + contraseña | 2FA desactivado |
| POST | `/api/auth/logout` | — | Sesión borrada |

- Capas: `repository.ts` (SQL) → `service.ts` (casos de uso, sin HTTP) → `http.ts` (zod, cookies, CSRF).
- **CSRF:** `SameSite=Lax` y además se exige que el `Origin` sea el propio en toda petición que cambia estado.
- **Cookie:** `HttpOnly`; en producción, prefijo `__Host-` + `Secure`. Respuestas con `Cache-Control: no-store`.
- **Fijación de sesión:** al pasar de `mfa_pending` a `full` se borra la sesión y se emite un token nuevo.
- **Hallazgo del build:** con Cache Components, Next ejecuta los `GET` durante el build para
  pre-renderizarlos. `/api/auth/me` llama a `connection()` para no quedar nunca como respuesta estática.
- Sesión completa de 14 días, sesión intermedia de 5 minutos (como en MFA) y 5 intentos de segundo factor.
  Son valores iniciales, configurables en `createAuthService`.

## Alternativas descartadas

- **Supabase Auth:** contradice "Supabase solo como BD" y obliga a levantar su stack completo en local.
- **Better Auth / Auth.js:** son una opción sólida y menos código propio, pero se pierde la oportunidad
  de llevar el laboratorio MFA a producción, que es el argumento de portafolio.
- **Reutilizar el backend FastAPI de MFA tal cual:** sería un segundo servicio que desplegar y mantener,
  con Prefect, y un stack distinto al de la app.

## Consecuencias

- Más código propio de seguridad, compensado con pruebas: vectores de RFC 4226, 6238 y 4648; replay y
  concurrencia; manipulación del cifrado; rotación de llaves (`*.test.ts`). Además, 27 pruebas de
  integración del servicio y de HTTP contra Postgres real (`*.integration.test.ts`). Prueba de mutación:
  sin la condición `last_used_step < $step`, fallan 2 pruebas de replay.
- Llaves fuera de la BD, en variables de entorno de Vercel. Perder la llave TOTP obliga a reconfigurar el 2FA.
- Límite de intentos por sesión `mfa_pending`: **hecho** (5 intentos y la sesión se invalida).
- **Límite de intentos** (`rate-limit.ts`, tabla `rate_limits`, ventana fija de 15 min; valores iniciales):
  fallos de login por IP+email (5), por IP (50) y por email (100, alto a propósito para que nadie pueda
  bloquear la cuenta de otra persona); fallos de 2FA **por usuario** (10), que cierra el hueco de
  "volver a iniciar sesión para tener 5 intentos más"; registros por IP (10/hora). Un intento bloqueado
  se rechaza antes de ejecutar scrypt (429 + `Retry-After`). Las claves se guardan como SHA-256.
  *A verificar en el despliegue:* que Vercel fije `x-real-ip` (solo se confía en ella con `VERCEL=1`).
  *Pendiente:* borrar ventanas viejas desde la tarea de mantenimiento periódica.
- **Limitación aceptada:** el registro revela si un email ya existe (409). Sin verificación por email no
  hay forma de evitarlo sin empeorar la experiencia; va en "Limitaciones" del README.
- **Fuera de alcance por ahora** (va en "Limitaciones" del README): recuperar contraseña y verificar el
  email, porque requieren enviar correos.

## Preguntas probables en una entrevista

- *¿Por qué no JWT?* Porque es una app web del mismo origen: un JWT no se puede revocar antes de que
  expire sin agregar una lista negra, que al final es una tabla de sesiones.
- *¿Por qué SHA-256 sin sal para el token de sesión y scrypt para la contraseña?* El token tiene
  256 bits aleatorios, así que no hay diccionario posible. Una contraseña humana sí es adivinable.
- *¿Qué pasa si dos peticiones llegan con el mismo código TOTP a la vez?* Ambas pasan la verificación
  matemática, pero el `UPDATE` condicional es atómico en Postgres: solo una actualiza la fila.
