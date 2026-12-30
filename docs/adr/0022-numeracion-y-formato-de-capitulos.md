# 0022 — Numeración, descripción y formato de los capítulos

Estado: aceptada.

## Contexto

Los capítulos tenían título y posición. Hacía falta numerarlos, poder dejar algunos sin número (prólogo,
agradecimientos, extras), anotar de qué trata cada uno y dar formato a su título, también en lo exportado.

## Decisiones

- **El número no se guarda.** Sale del orden de los capítulos vivos y salta los marcados «sin número», así que mover o
  borrar lo actualiza sin tocar ningún título. Una sola función (`src/lib/editor/chapter-label.ts`) escribe el nombre
  en el navegador y en la exportación; la búsqueda y las apariciones reciben del servidor el número y el estilo.
- **La numeración es del libro** (`arabic`, `roman` o `none`, «título propio»). `NULL` es «sin elegir» y se enseña como
  arábigos. Los libros que ya tenían capítulos quedan en `none` para que no cambien.
- **El formato de los títulos es del libro** (letra, tamaño y alineación, en `projects`). `NULL` es «como hasta
  ahora». Así vale igual para los capítulos nuevos y restaurados, sin copiar nada de uno a otro.
- **Cómo se ve el panel es de cada navegador**, no de la cuenta: qué capítulos están contraídos y si las
  descripciones están a la vista se guardan en `localStorage`, por libro. Abrir una escena expande su capítulo.
- **La descripción es una nota para quien escribe** (hasta 2000 caracteres): no sale en la búsqueda ni al exportar.
- **La ventana de capítulo nuevo solo se cierra con sus botones.** Cerrar crea igualmente el capítulo; si era el
  primero, el libro queda en arábigos.
- **Letras al exportar.** Word pide Georgia y Arial por su nombre (no se pueden copiar) e incrusta Literata y Geist.
  El PDF usa Gelasio (mide como Georgia), Liberation Sans, Literata y Geist, y vuelve a Liberation Serif si la letra
  elegida no tiene algún símbolo del título. Todas con licencia SIL OFL, en `assets/fonts/`.

## Consecuencias

- La migración 0012 recrea la vista `live_chapters`: las vistas no toman columnas nuevas solas.
- Los `PATCH` de libro y de capítulo cambian solo los campos que reciben.
- Tamaños exportados del título: 14, 16, 20 y 24 pt; sin elegir, 12 pt como antes.
- Que Word abra bien las letras incrustadas no lo cubren las pruebas: se comprueba a mano.

## Ampliación (SW-24)

- **Solo el número.** Dos numeraciones más, `arabic_plain` («1») y `roman_plain` («I»), sin la palabra «Capítulo». Con
  título se lee «1. La llegada», como en las otras. La 0013 amplía el `CHECK`; ningún libro cambia.
- **Donde un «1» suelto no se entiende** (nombres accesibles y frases como «¿Borrar «Capítulo 1»?») se sigue diciendo
  «Capítulo 1». A la vista y en lo exportado va solo el número.
- **El título se puede escribir en la ventana de capítulo nuevo**, con «Título propio» y siempre que se pide la
  descripción. Se crea con el capítulo; si la ventana lo ofreció, no se vuelve a pedir en la estructura.
