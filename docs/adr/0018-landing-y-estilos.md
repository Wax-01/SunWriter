# ADR 0018 — Landing «Un día de escritura» y estilos Jardín, Girasol, Faro, Atardecer y Neutra

- **Estado:** aceptada (2026-12-24; estilo inicial cambiado el 2026-12-28)
- **Nota (ADR 0019):** quedan sustituidos el estilo inicial (ahora Neutra), las letras y títulos propios de cada estilo
  (un estilo cambia solo colores) y el selector. La landing no cambia: conserva sus verdes y sus letras.
- **Código:** `src/app/[lang]/(landing)/`, `src/components/landing/`, `src/app/[lang]/opengraph-image.tsx`,
  `src/lib/palette.ts`, `src/lib/site-url.ts`, `src/components/PaletteSwitcher.tsx` y `PaletteSync.tsx`,
  `src/app/globals.css`.
- **Contexto:** la portada era el nombre y tres botones, y la app usaba colores y letras provisionales. La dirección
  está en `DESIGN.md` y el brief en `.impeccable/surfaces/landing.md`. Sin cambios en el backend, migraciones ni
  dependencias nuevas (`@dnd-kit` y `@phosphor-icons` ya estaban). El número 0017 queda para el ADR de criterios de pruebas.

## Landing

- Cuatro momentos (mañana, tarde, atardecer y noche), cada uno con su color a todo el ancho. Todavía no hay
  ilustraciones: cada momento admite la suya sin rehacer la página, y no se sustituyen con dibujos hechos en código.
- «Crear cuenta» es la acción principal y «Probar la demo» la secundaria, al principio y al final.
- **Barra y pie propios:** la barra lleva el nombre, un botón de tema e «Ingresar»; el idioma va en el pie, con «Acerca
  de» y los nombres de las páginas legales como texto (todavía no existen). El resto de la app no cambia.
- **Tema:** un botón que alterna claro y oscuro con la misma cookie `sw_theme`. Qué icono y qué nombre muestra lo
  decide CSS, así que es correcto desde el primer pintado y sigue al sistema mientras no haya elección.
- El contenido es estático. Solo la comprobación de sesión es dinámica, dentro de `<Suspense>`, y redirige a los
  proyectos con sesión completa.
- **Colores propios, verdes** (2026-12-28): del blanco al negro, con el verde de las plantas en títulos, botones y
  enlaces. Están en `landing.css`, con el contraste comprobado en `landing.test.ts`, y no dependen del estilo elegido.
  Las letras son las de la app. **Con el tema oscuro** es un recorrido nocturno, del anochecer a las 3, cada fondo más oscuro que el anterior.
- **Separadores:** cada momento empieza con una línea, un icono de su hora y otra línea, ocultos a los lectores de
  pantalla. Solo en claro, entre el atardecer y la noche hay además una franja de verdes sin texto encima.
- **Lista reordenable** (segundo momento): las funciones se arrastran por un asa o con el teclado, con avisos en los dos
  idiomas, y al pulsarlas se abre su ficha con «Probar la demo». El orden no se guarda. El servidor envía la lista con
  sus explicaciones; con JavaScript las filas ya miden lo definitivo y `FeatureSorter` (con `@dnd-kit`) se descarga al
  acercarse o al usar el tabulador. Cada ficha admitirá un vídeo.
- **Funciones** (tercer momento): índice de libro, una fila por función con icono, nombre y frase, sin tarjetas.
- **Títulos que se escriben:** los cuatro aparecen letra a letra con un cursor, el `h1` al cargar y los `h2` una vez,
  al llegar a ellos; cada uno en menos de 2,5 s. El texto entero va en el HTML (una copia para lectores de pantalla y
  otra, por letras, a la vista) y las letras reservan su sitio desde el principio. La escritura es CSS, activada con
  `@media (scripting: enabled)`; `TypedHeading` solo decide cuándo empiezan los `h2`. Si el script no llegara, se
  muestran a los 8 s.
- El resto del movimiento es CSS (la captura de fichas sube con el desplazamiento, donde el
  navegador lo admite), salvo la luz de la noche, que un script enciende una vez. Con movimiento reducido o sin
  JavaScript todo se ve en su estado final.
- **Nombre:** «SunWriter», como texto con la letra de los títulos, grande sobre el `h1` y junto a «SW» en la noche.
- **Capturas:** de la app con el libro de la demo, por idioma, en `public/landing/`, importadas en
  `src/components/landing/images.ts`. Para cambiar una se reemplaza su archivo: su URL cambia con el contenido, así
  que no se sirve la anterior desde la caché. Se hicieron a 1280×800 con escala 1,5,
  con el estilo Jardín, en claro y en oscuro (`-dark`), y sin el aviso de cuenta temporal. Las dos van diferidas
  (`loading="lazy"`), así que solo se descarga la del tema que se ve; por eso `next dev` avisa de que la primera
  debería ser `eager`, lo que descargaría las dos.
- «SW» es provisional hasta que haya logo.
- **No se afirma:** usuarios, testimonios, cifras ni precios; sagas o historial como disponibles; cifrado, trabajo sin
  conexión, colaboración ni app móvil. La escaleta se anuncia como «Próximamente», sin fecha ni detalles.

## Metadatos

- Título y descripción por idioma; imagen Open Graph generada al construir (Sofia Sans, licencia OFL en
  `assets/fonts/sofia-sans/`).
- `SITE_URL` es opcional y se lee al construir. Sin ella, la dirección de la imagen no es la pública: hay que ponerla
  al desplegar.

## Estilos

- Cinco estilos: **Jardín** (`garden`; inicial, sin atributo), **Girasol** (`data-palette="sunflower"`), **Faro**
  (`"lighthouse"`), **Atardecer** (`"sunset"`) y **Neutra** (el aspecto anterior, `"neutral"`). `globals.test.ts` mide el contraste de todos. La
  preferencia `palette` pasa de `autumn` a `garden`; un `autumn` guardado se lee como el valor inicial, sin
  migración (ADR 0008).
- **Jardín es el inicial desde el 2026-12-28**, con los verdes de la landing: el verde de las plantas es la identidad
  de la app. Girasol, el inicial anterior, queda como opción, y las elecciones guardadas se respetan.
- La elección va en la cookie `sw_palette`, que un script aplica antes de pintar, y en la cuenta. La biblioteca, la
  cuenta y el editor igualan el navegador con la cuenta.
- Token nuevo `selected` (la escena abierta); en Neutra vale lo mismo que `sheet`.
- La condensada en mayúsculas de los títulos es solo CSS (`heading-*`) y en todos menos Neutra.

## Límites conocidos

- En un dispositivo nuevo, quien eligió otro estilo ve Jardín hasta que se abre una página que lee la cuenta.
- El ingreso y el registro usan la última elección de ese navegador.
- En Faro y Atardecer el acento se parece al color de error: los errores llevan siempre icono y texto.
