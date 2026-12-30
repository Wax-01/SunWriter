# ADR 0021 — Conteos del libro y palabras repetidas

- **Estado:** aceptada (2026-12-28)
- **Código:** `countWords` (`src/server/manuscript/content.ts`), `WORD_COUNT` (`repository.ts`),
  `src/lib/editor/book-stats.ts`, `repeated-words.ts`, `stop-words.ts`.
- **Contexto:** el editor enseña las palabras del libro o del capítulo, una ventana con las cifras del libro y las
  palabras más repetidas de un capítulo. Las cifras tienen que coincidir entre sí.

## Qué es una palabra

Lo separado por espacios que tenga alguna letra o cifra (`[\p{L}\p{Nd}\p{Nl}]`): «— Hola» es una. No se usa `\p{N}`
porque Postgres no toma «½» ni «²» por cifras, y el navegador y el servidor tienen que dar lo mismo. En SQL es
`regexp_count(content_text, '\S*[[:alnum:]]\S*')`: necesita Postgres 15, y `[[:alnum:]]` depende de la configuración
regional de la base. Antes de contar, el SQL cambia por un espacio U+00A0, U+1680, U+2007, U+202F y U+FEFF, que en
JavaScript separan palabras y en Postgres no.

## Cifras

- Contador y ventana usan las mismas funciones. La escena abierta y las que tienen texto sin guardar en la pestaña
  cuentan con ese texto.
- Cambios hechos en otra pestaña o equipo: las palabras, las páginas, los capítulos y las escenas salen de la
  estructura ya cargada y se actualizan al recargar; los caracteres y las palabras repetidas salen de los textos que se
  piden al abrir la ventana, así que ya traen lo guardado allí. Hasta recargar, unas y otras pueden no corresponder.
- Promedio: palabras entre todos los capítulos, también los vacíos, redondeado.
- Capítulo más largo: en un empate, el primero; sin palabras, no se muestra.
- Caracteres: con y sin espacios; los saltos de línea no cuentan en ninguna.
- Páginas: el estimado de siempre, rotulado como aproximado.

## Palabras más repetidas

- Top 5 de un capítulo. No distingue mayúsculas ni puntuación; sí tildes. Formas verbales y plurales van aparte.
- Un guion o un apóstrofo unen («franco-alemán», «don't»); una raya separa. «Ana's» es «Ana». Las cifras solas no
  entran. En un empate va primero la que aparece antes.
- Se excluyen los nombres de las fichas del libro y de su saga, completos y por partes, con o sin tilde (la ñ no es
  una n con tilde), de todos los grupos salvo «Lugares» por defecto (SW-27, ADR 0020). Los grupos propios también se
  excluyen. Si «Lugares» se renombra deja de ser el de por defecto y sus nombres se excluyen: se acepta. Un apodo que no
  forme parte del nombre sí sale: las fichas no tienen ese campo.
- Se excluyen las palabras vacías de español e inglés, unidas, sea cual sea el idioma de la interfaz: artículos,
  preposiciones, conjunciones, pronombres, las formas de ser, estar, haber, *be*, *have* y *do*, y los adverbios comunes
  de negación, afirmación, cantidad, lugar, tiempo y modo. También los modales del inglés (*would*, *could*, *can*,
  *will*, *should*, *must*, *may*, *might*, *shall*, *cannot*), sus contracciones y *let's*; el verbo *let* sí cuenta, y a
  cambio *will*, *can*, *may* o *might* usados como sustantivo no salen. Los terminados en «-mente» o *-ly* con significado propio
  («lentamente», *slowly*) sí salen. A cambio, puede desaparecer alguna palabra con significado: «son» o «sea» en un
  texto en inglés, o «bien» y «mal» usadas como sustantivo.
- Qué nombres se excluyen se decide en una sola función (`characterNames`).

Todo se calcula en el navegador, con la ruta del manuscrito que ya existía: sin migraciones ni rutas nuevas.
