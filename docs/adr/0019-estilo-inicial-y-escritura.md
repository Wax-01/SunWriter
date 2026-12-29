# ADR 0019 — Neutra como estilo inicial y ayudas al escribir

- **Estado:** aceptada (2026-12-28). Sustituye del ADR 0018 el estilo inicial y las letras y títulos por estilo.
- **Código:** `src/app/globals.css`, `src/lib/palette.ts`, `src/components/PaletteSwitcher.tsx`,
  `src/components/editor/EditorApp.tsx` y `Sheet.tsx`, `src/lib/editor/dash.ts` y `separator.ts`,
  `src/lib/exports/pdf-glyphs.ts`, `src/server/preferences/schemas.ts`, `src/server/exports/`, `src/lib/demo/pending.ts`.
- **Contexto:** al cambiar entre Neutra y los demás estilos cambiaban la letra, los títulos y el ancho de la hoja (su
  medida es en `ch`, que depende de la letra de la interfaz), y la hoja encogía. Escribir diálogos con raya o elegir
  el separador no era posible. Sin migraciones ni dependencias nuevas.

## Estilos

- **Neutra es el inicial:** sin atributo ni cookie. Los demás, incluido Jardín, llevan `data-palette`. Una elección
  guardada se respeta.
- **Un estilo cambia solo colores.** La interfaz usa Geist y los títulos se ven igual en los cinco. La condensada y
  Sofia Sans quedan en la landing, que sigue con sus verdes y carga sus letras en su layout.
- El selector muestra Neutra arriba y los otros cuatro en dos columnas, cada uno con una muestra de sus colores
  (`data-swatch`, que reutiliza los bloques de color) y su nombre; el elegido lleva marca, borde y negrita.

## Letra de la hoja

- Tipografía y tamaño se eligen en la barra de formato, con `<select>`, y están también sin escena abierta y en solo
  lectura.
- `sheetFont` admite `serif` (Georgia, la inicial), `literata`, `geist` y `sans` (la del sistema). Se conservan los
  valores anteriores para no convertir lo guardado.

## Guion a raya

- Preferencia `autoDash`, apagada al inicio. Convierte `-` al empezar un párrafo o tras un espacio, y `--` en
  cualquier sitio; un guion tras una raya no agrega otro. No toca palabras compuestas ni rangos.
- Es una regla de entrada de TipTap: solo actúa al teclear, y Ctrl+Z o Retroceso justo después devuelven lo escrito.
- Límite: un número negativo tras un espacio («a -5 grados») también se convierte.

## Separador de escena

- Preferencia `sceneSeparator`, por cuenta: de 1 a 10 caracteres en una línea; vacío o invisible (solo espacios o
  caracteres que no se dibujan) vuelve a `* * *`. Cambiarlo cambia todos los separadores de todos los libros: lo
  guardado en el manuscrito no lo incluye.
- En pantalla es la variable CSS `--scene-separator`, así que vale para la hoja, la vista previa y las escenas no
  abiertas. La hoja cambia mientras se escribe; en la cuenta se guarda al salir del campo, con Intro o al cerrar el
  menú.
- **Exportación:** el elegido, en los puestos a mano y en los de entre escenas. Se lee de las preferencias del dueño en
  la misma transacción que el libro. Si la letra del PDF (Liberation Serif) no tiene algún símbolo, el PDF usa
  `* * *` y «Escritura» lo avisa.
- **Demo vencida:** la cuenta ya no existe, así que el separador se recuerda en `localStorage` junto al id de la demo y
  se borra con él.

## Entre escenas

- Con los títulos ocultos, entre escenas se ve el separador elegido (antes, una raya corta), con el aspecto del de la
  hoja y oculto al lector de pantalla. Con los títulos a la vista no cambia nada.
- Preferencia `spaceBetweenScenes`, apagada al inicio: deja solo un espacio, también en DOCX y PDF (una línea en
  blanco). Los separadores escritos a mano se mantienen siempre.
- No se duplica con uno escrito a mano al final de una escena o al principio de la siguiente. La exportación ya lo
  hacía; en la hoja lo resuelve CSS con `:has`, sin leer el texto al teclear. El hueco oculto ocupa lo mismo, así que
  el texto no salta.
- El texto de la demo vencida no cambia: cada copia local es una sola escena y ya van separadas solo por líneas en
  blanco. Por eso la demo no recuerda esta opción.

## Límites conocidos

- Quien veía Jardín sin haberlo elegido pasa a ver Neutra. En el navegador, quien lo eligió no tiene cookie (antes no
  se guardaba): ve Neutra hasta que abre una página que lee la cuenta.
- Georgia no está en todos los equipos: se usa otra con serifa.
- En la hoja, con varios párrafos vacíos, o uno que solo tiene espacios, entre el separador a mano y el borde de la
  escena, se ven los dos. La exportación sí los descarta.
- Las capturas de la landing se hicieron con Jardín y no se rehicieron.
