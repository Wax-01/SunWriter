# ADR 0007 — Interfaz: idiomas, rutas protegidas, tema y tokens

- **Estado:** aceptada (2026-12-18)
- **Código:** `src/proxy.ts`, `src/i18n/`, `src/lib/auth/` (`client.ts`, `validation.ts`, `session.ts`, `cookie.ts`), `src/lib/theme.ts`,
  `src/components/`, `src/app/[lang]/` y `src/app/globals.css`. Sin migración y sin cambios en `src/server/`.

## Contexto

La API de autenticación (ADR 0001) ya existía sin interfaz. SW-6 es la primera pantalla: registro, ingreso y cierre de sesión. Fija además
las decisiones de la interfaz que heredarán las demás pantallas. El diseño visual definitivo (paleta, letras, composición) **no** entra:
queda como valores provisionales detrás de nombres semánticos, para cambiarlo después sin tocar flujos ni componentes.

## Decisiones

### Idioma en la ruta, con diccionarios propios
- Las rutas llevan el prefijo del idioma: `/es/...` y `/en/...`. Los nombres de las rutas son fijos y en inglés (`login`, `register`, `projects`).
- Todo cuelga de `src/app/[lang]`, que es el layout raíz (`<html lang>` con el idioma activo). `src/i18n/get-dictionary.ts` lee `lang` con `next/root-params`.
- **Diccionarios propios**, sin librería: son dos idiomas y unas 70 cadenas. `es.ts` define el tipo `Dictionary` y `en.ts` debe cumplirlo, así que el compilador
  obliga a que tengan las mismas claves. Ningún texto de la interfaz va dentro de los componentes. Una prueba comprueba que no hay cadenas vacías,
  que los marcadores `{valor}` coinciden y que `en` no repite el español.
- **Elección del idioma:** al entrar sin prefijo, el proxy redirige al idioma de la cookie `sw_lang`; sin cookie, al de `Accept-Language` (función pura `matchLocale`,
  sin `negotiator` ni `@formatjs/intl-localematcher`); sin ninguno, al español. El proxy escribe la cookie cada vez que se visita una ruta con prefijo válido
  (menos en precargas de enlaces), así que el selector de idioma es un enlace normal (`<a hreflang>`) que funciona sin JavaScript.
- **Errores del backend:** `message` viene solo en español. La interfaz traduce por `code` y, en la validación, por `field` (`src/i18n/auth-errors.ts`);
  `message` solo se usa como último respaldo. `rate_limited` dice cuánto esperar a partir de `Retry-After`.
- Un idioma que no existe cae en `notFound()` y en `app/[lang]/not-found.tsx`. No se usa `global-not-found` (experimental).

### Formularios de cliente con `fetch`, sin Server Actions
Los formularios llaman a `/api/auth/*` desde el navegador (`src/lib/auth/client.ts`). La API REST ya está probada y las Server Actions duplicarían la capa HTTP.
La validación del cliente repite las reglas del backend (nombre de 1 a 100, email válido, contraseña de 8 a 256) y la traducción por `field` queda de respaldo.
Con `stage: "mfa_pending"` (cuenta con 2FA, cuya pantalla no existe todavía) el ingreso llama a `POST /api/auth/logout` para cerrar la sesión intermedia y avisa.

### Protección de rutas en dos capas
- **`proxy.ts` (optimista):** si alguien va a `/[lang]/projects` sin cookie de sesión, lo manda a `/[lang]/login`. Solo mira que la cookie exista, porque el token es opaco.
  El nombre de la cookie sale de `src/lib/auth/cookie.ts`, que repite el de `sessionCookieName` (una prueba comprueba que coinciden) para no arrastrar la base de datos al proxy.
- **Servidor (la real):** cada página llama a `getCurrentSession()` (`authService().getSession()`), dentro de `<Suspense>` con un esqueleto, como exige Cache Components
  para leer `cookies()`. `projects` sin sesión completa va a `login`; `login`, `register` y `/[lang]` con sesión completa van a `projects`.
- El proxy **no** manda de `login` o `register` a `projects` solo porque exista la cookie: podría estar vencida o ser `mfa_pending`. Esa redirección es solo del servidor.

### Tema (sistema, claro y oscuro) con atributo en `<html>`
- El modo va en `data-theme="light" | "dark"`; sin atributo manda `prefers-color-scheme` y el claro es el de respaldo. Así, la paleta y el modo podrán venir
  más adelante de las preferencias de la cuenta.
- La elección (tres estados) se guarda en la cookie `sw_theme`. Con Cache Components el layout raíz no puede leer `cookies()` ni envolver `<html>` en `<Suspense>`,
  así que **un script en línea en `<head>` la lee y pone `data-theme` antes del primer pintado** (`preventing-flash-before-hydration.md`), con `suppressHydrationWarning` en `<html>`.
  La lee el navegador, no el servidor; por eso la cookie no es `httpOnly` (no guarda nada sensible).
- Guardar el tema, la paleta y el idioma en la cuenta necesita una migración y una API: queda fuera.

### Tokens y componentes base
- Tokens semánticos en `globals.css`, nombrados por función: superficie, hoja, texto, texto secundario, borde, acento, foco, error y éxito (más sus variantes de estado).
  Los valores son provisionales y neutros. Las letras son tokens (`--font-ui`, `--font-mono`; Geist por ahora) y la escala de tamaños es fija, en `rem`.
- Selección de texto, cursor (`caret-color`) y anillo de foco salen de los tokens. Las duraciones (150–250 ms) también, y `prefers-reduced-motion` las anula.
- Pocos componentes base en `src/components/` (`Button`, `TextField`, `PasswordField`, `FormMessage`, `FormShell`, `Skeleton`, `ThemeSwitcher`, `LanguageSwitcher`),
  cada uno con sus estados. Al cargar se usa un esqueleto quieto, no un spinner.
- Iconos solo de `@phosphor-icons/react` (importados desde `/ssr`, que sirve en componentes de servidor y de cliente), siempre con grosor `regular`.
- Contraste medido con un script sobre los valores provisionales: texto ≥ 4,5:1 y bordes, foco y cursor ≥ 3:1, en claro y oscuro.

## Consecuencias

- Aplicar la dirección visual (paleta otoñal, letras definitivas) es cambiar los valores de los tokens y el estilo de los componentes base, no reescribir flujos.
- Cada pantalla nueva nace dentro de `[lang]`, con su texto en los dos diccionarios y su comprobación de sesión en el servidor dentro de `<Suspense>`.
- Quedan para tickets aparte: el 2FA en la interfaz (segundo paso, página de seguridad), las pruebas de componentes y E2E, y las preferencias en la cuenta.
- Si un recurso nuevo no lleva extensión de archivo ni `/api`, el proxy lo tratará como una ruta de página y le pondrá el prefijo de idioma.
