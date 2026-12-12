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

## Alternativas descartadas

- **Supabase Auth:** contradice "Supabase solo como BD" y obliga a levantar su stack completo en local.
- **Better Auth / Auth.js:** son una opción sólida y menos código propio, pero se pierde la oportunidad
  de llevar el laboratorio MFA a producción, que es el argumento de portafolio.
- **Reutilizar el backend FastAPI de MFA tal cual:** sería un segundo servicio que desplegar y mantener,
  con Prefect, y un stack distinto al de la app.

## Consecuencias

- Más código propio de seguridad, compensado con pruebas: vectores de RFC 4226, 6238 y 4648; replay y
  concurrencia; manipulación del cifrado; rotación de llaves (`*.test.ts`).
- Llaves fuera de la BD, en variables de entorno de Vercel. Perder la llave TOTP obliga a reconfigurar el 2FA.
- **Pendiente:** límite de intentos por sesión `mfa_pending` y por IP o email en el login.
- **Fuera de alcance por ahora** (va en "Limitaciones" del README): recuperar contraseña y verificar el
  email, porque requieren enviar correos.

## Preguntas probables en una entrevista

- *¿Por qué no JWT?* Porque es una app web del mismo origen: un JWT no se puede revocar antes de que
  expire sin agregar una lista negra, que al final es una tabla de sesiones.
- *¿Por qué SHA-256 sin sal para el token de sesión y scrypt para la contraseña?* El token tiene
  256 bits aleatorios, así que no hay diccionario posible. Una contraseña humana sí es adivinable.
- *¿Qué pasa si dos peticiones llegan con el mismo código TOTP a la vez?* Ambas pasan la verificación
  matemática, pero el `UPDATE` condicional es atómico en Postgres: solo una actualiza la fila.
