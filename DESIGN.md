---
name: SunWriter
description: Verde de plantas alrededor de una hoja blanca; de noche, negro con resaltados verdes.
colors:
  surface: "#eff5ee"
  desk: "#d5e6d1"
  sheet: "#ffffff"
  text: "#13231a"
  text-muted: "#34483b"
  border: "#4f6656"
  divider: "#c4d8c0"
  accent: "#187a3c"
  accent-hover: "#126230"
  accent-active: "#0d4b24"
  on-accent: "#ffffff"
  focus: "#13231a"
  selected: "#b9dfa4"
  mention-surface: "#dff0cc"
  error: "#b3261e"
  error-surface: "#fdecea"
  success: "#1a5f58"
  success-surface: "#e0f1ee"
  disabled-surface: "#e1e8df"
  disabled-text: "#4f5a51"
  skeleton: "#c4d8c0"
  selection: "#b4dcbc"
  selection-text: "#13231a"
  caret: "#187a3c"
  dark-surface: "#141414"
  dark-desk: "#0a0a0a"
  dark-sheet: "#1c1e1c"
  dark-text: "#f0f5ef"
  dark-text-muted: "#bcc4bc"
  dark-border: "#838c84"
  dark-divider: "#343834"
  dark-accent: "#7fd46b"
  dark-accent-hover: "#9be08a"
  dark-accent-active: "#b6eaa8"
  dark-on-accent: "#0a1f0c"
  dark-focus: "#f0f5ef"
  dark-selected: "#28482b"
  dark-mention-surface: "#34491f"
  dark-error: "#ffb3ab"
  dark-error-surface: "#40211f"
  dark-success: "#8ad3c6"
  dark-success-surface: "#17332f"
  dark-disabled-surface: "#2a2e2a"
  dark-disabled-text: "#a3ada4"
  dark-skeleton: "#343834"
  dark-selection: "#2f6b3a"
  dark-selection-text: "#ffffff"
  dark-caret: "#7fd46b"
typography:
  display:
    fontFamily: "Sofia Sans Extra Condensed, Arial Narrow, sans-serif"
    fontSize: "3rem"
    fontWeight: 700
    lineHeight: 1
  headline:
    fontFamily: "Sofia Sans Extra Condensed, Arial Narrow, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1
  title:
    fontFamily: "Sofia Sans Extra Condensed, Arial Narrow, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.02em"
  body:
    fontFamily: "Sofia Sans, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Sofia Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.45
  sheet:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.7
rounded:
  control: "0.375rem"
  sheet: "0.5rem"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.control}"
    padding: "0 1rem"
    height: "2.75rem"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-primary-active:
    backgroundColor: "{colors.accent-active}"
  button-secondary:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "0 1rem"
    height: "2.75rem"
  text-field:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "0 0.75rem"
    height: "2.75rem"
  scene-row-current:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
  mention-highlighted:
    backgroundColor: "{colors.mention-surface}"
    textColor: "{colors.text}"
---

<!-- SEED: dirección acordada el 2026-12-24, antes de aplicarla. Los cuatro estilos se aplicaron en SW-19 (docs/adr/0018). Queda volver a ejecutar `/impeccable document` para recoger el resultado real y crear .impeccable/design.json. -->

# Design System: SunWriter

## Overview

**Creative North Star: "La hoja en el jardín"**

Una hoja blanca entre plantas. Un verde muy pálido rodea el texto sin entrar en él, y el verde intenso aparece solo cuando hay algo que hacer. De noche el entorno pasa a negro, la hoja también se oscurece y quedan los resaltados verdes.

El verde de las plantas es la identidad de la app (decidido por el usuario el 2026-12-28). La inspiración de las ilustraciones y del estilo Girasol es la portada de *El idioma de los girasoles*: naranja de atardecer, azul, trazo de tinta y acuarela. De la contraportada vienen el mar pálido y el faro blanco y rojo. Es inspiración: nunca se copian ni se incluyen sus imágenes.

La interfaz es editorial y moderna, con una barra de una línea y títulos altos y condensados. El dibujo de tinta con color plano le da vida en las ilustraciones y los detalles pequeños, no en los controles.

**Key Characteristics:**
- Hoja tranquila, entorno con color.
- El verde intenso actúa, el verde claro marca.
- Dos voces en la interfaz (condensada y sans) y una tercera, la de la hoja, que elige quien escribe.
- Dibujo de línea de tinta con color plano en ilustraciones y detalles.
- Superficies planas, separadas por color y líneas finas.

### Estado y aplicación

| Parte | Estado al 2026-12-28 |
|---|---|
| Jardín como tema inicial, hoja oscura en modo oscuro y títulos en Sofia Sans Extra Condensed | Decidido por el autor; aplicado |
| Girasol, Faro, Atardecer y Neutra como temas para elegir | Decidido por el autor; aplicados los cuatro |
| Dibujo en ilustraciones y detalles | Decidido por el autor; sin ilustraciones ni herramienta elegida |
| Literata y Sofia Sans | Confirmadas y aplicadas |
| «La hoja en el jardín» y los motivos de los dibujos | Propuesto; falta confirmarlo |
| Medidas, radios, foco, movimiento y estados de los controles | Ya en el código; se conservan |

Al aplicarlo en el código:
- `src/app/globals.css`: cambiar los valores de los tokens en claro y en los dos bloques oscuros, y añadir `selected`.
- `src/app/[lang]/layout.tsx`: cambiar Geist por las letras nuevas y añadir un token para la condensada. La clave de verificación en dos pasos y los códigos de respaldo siguen en monoespaciada.
- `src/components/editor/Structure.tsx`: marcar la escena abierta con `selected` en lugar de `sheet`.
- `src/components/editor/MentionPicker.tsx`: quitar la sombra.
- `src/server/preferences/schemas.ts`: la paleta guardada admite `garden` (Jardín, por defecto), `sunflower` (Girasol), `lighthouse` (Faro), `sunset` (Atardecer) y `neutral`, y se elige en la cuenta y en el menú del editor.
- Comprobar el resultado en claro, oscuro y móvil: las muestras solo se revisaron en escritorio.

### Landing

Comparte marca con la app, pero es una superficie de otro tipo: puede ser muy expresiva, mientras que el editor sirve al texto. Su brief está en `.impeccable/surfaces/landing.md`: la página recorre «Un día de escritura», de la mañana de girasoles a la noche con el faro.
- **Colores (2026-12-28):** la landing tiene los suyos, en verde planta con blanco y negro (`src/components/landing/landing.css`). Es el mismo verde del estilo Jardín, el inicial de la app, y no cambia con el estilo elegido.
- **Decidido:** misma inspiración (girasoles, atardecer, mar y faro) y acuarela con tinta. Todas las imágenes son originales.
- **Madera (roble y espresso):** el brief propone no usarla como paleta.
- **Contenido:** solo lo que `PRODUCT.md` da por hecho. No hay usuarios, testimonios ni métricas que mostrar.

## Colors

Verdes muy pálidos alrededor del texto, con un verde intenso en pocas dosis; en oscuro, negros neutros con el verde como único color. Estos son los valores de Jardín, el tema inicial. Los nombres coinciden con los tokens de `src/app/globals.css`; el prefijo `dark-` indica el valor del mismo token en modo oscuro. `selected` marca la escena actual (en Neutra vale lo mismo que `sheet`).

### Primary
- **Verde planta** (`accent`, #187a3c): botones principales, enlaces y cursor de texto. De noche pasa a verde brote (#7fd46b).

### Secondary
- **Hoja nueva** (`selected`, #b9dfa4): la escena abierta en la estructura. De noche, #28482b.
- **Lima tenue** (`mention-surface`, #dff0cc): menciones resaltadas en la hoja. De noche, #34491f.
- **Verde azulado** (`success`, #1a5f58): confirmaciones, distinto del acento y siempre con icono y texto. De noche, #8ad3c6.

### Neutral
- **Verde niebla** (`surface`, #eff5ee): barra, paneles y fondo de las páginas.
- **Césped pálido** (`desk`, #d5e6d1): solo el fondo que rodea la hoja.
- **Hoja** (`sheet`, #ffffff): el texto, los formularios y los campos.
- **Verde tinta** (`text`, #13231a) y **Verde tinta suave** (`text-muted`, #34483b): texto principal y secundario.
- **Borde** (`border`, #4f6656) y **Línea** (`divider`, #c4d8c0): borde de los controles y separación decorativa.

### Named Rules
**The Deep Green Acts, Pale Green Marks Rule.** El verde intenso significa «puedes pulsar aquí» y el verde claro, como fondo, significa «estás aquí» o «esto está marcado». Como los dos son verdes, la escena abierta va además subrayada. En oscuro se invierte: el verde vivo actúa y el apagado marca. En Girasol actúa el azul y marca el amarillo; el ámbar nunca es color de acento.

**The Quiet Sheet Rule.** Dentro de la hoja solo hay texto, menciones y selección. Ni fondos, ni texturas, ni dibujos detrás de lo que se escribe.

**The Measured Contrast Rule.** Texto ≥ 4,5:1; bordes de controles, foco y cursor ≥ 3:1, en claro y en oscuro. `src/app/globals.test.ts` mide los pares de uso de los cinco temas; uno nuevo se añade ahí.

### Temas para personalizar

**Jardín** es el tema inicial. Los demás se eligen en la cuenta y en el menú del editor. Girasol, Faro y Atardecer usan las mismas letras que Jardín. Los valores de Girasol (amarillos y albaricoques con azul de mar) y de Neutra están en `globals.css`.

| Token | Faro claro | Faro oscuro | Atardecer claro | Atardecer oscuro |
|---|---|---|---|---|
| `surface` | #e9f2f7 | #182631 | #f5f4f2 | #292331 |
| `desk` | #c6dce9 | #101a22 | #fbdcc2 | #1b1722 |
| `sheet` | #ffffff | #1f303d | #ffffff | #332c3d |
| `text` | #1d2830 | #e9eff2 | #2b2523 | #f1ebe8 |
| `text-muted` | #4a5c68 | #b1c3ce | #5e5450 | #c4b8c4 |
| `border` | #5f7685 | #7d95a4 | #7d706a | #9486a0 |
| `divider` | #c3d6e1 | #30475a | #e2dcd6 | #463c52 |
| `accent` | #b5302a | #ff9d90 | #b3460f | #ffaa72 |
| `accent-hover` | #942521 | #ffb5ab | #933a0c | #ffc09a |
| `accent-active` | #751b18 | #ffcdc6 | #752d08 | #ffd5ba |
| `on-accent` | #ffffff | #2b0f0c | #ffffff | #2e1505 |
| `focus` | #1d2830 | #e9eff2 | #2b2523 | #f1ebe8 |
| `selected` | #fbd98a | #304d63 | #cfe3f1 | #4a4164 |
| `mention-surface` | #fbe6b4 | #52492f | #d9e9f4 | #36475c |
| `error` | #8f1d4a | #ffa0c4 | #a3123c | #ff9db4 |
| `error-surface` | #fbeaf1 | #42202f | #fdeaef | #45202e |
| `success` | #2a6144 | #8ed0a3 | #2f6240 | #93d1a6 |
| `success-surface` | #e6f3eb | #1a3a2b | #e8f3ea | #1f3a2a |
| `disabled-surface` | #dfe6ea | #283944 | #e9e6e2 | #383142 |
| `disabled-text` | #56626a | #a1b1bb | #5f5954 | #b3a7b5 |
| `skeleton` | #c3d6e1 | #30475a | #e2dcd6 | #463c52 |
| `selection` | #b5d5e8 | #3f6a86 | #fbd0ae | #7a4a35 |
| `selection-text` | #1d2830 | #ffffff | #2b2523 | #ffffff |
| `caret` | #b5302a | #ff9d90 | #b3460f | #ffaa72 |

- **Faro:** el mar pálido de la contraportada, con el rojo del faro como acento.
- **Atardecer:** paneles casi blancos, luz de melocotón y naranja quemado; de noche, violeta.
- **Neutra:** los grises y el azul que tiene hoy `globals.css`, para quien no quiera color.

En Faro y Atardecer el acento es cercano al color de error: los errores llevan siempre icono y texto, y no se distinguen solo por el color. Los iconos informativos y el de «Guardado» no usan `accent`: en Faro parecerían un error. La paleta de madera (roble y espresso) **no** es un tema del editor; queda como posibilidad para la landing.

## Typography

**Display Font:** Sofia Sans Extra Condensed (con Arial Narrow)
**Body Font:** Sofia Sans (con system-ui)
**Sheet Font:** Literata (con Georgia); alternativa sin remates: Sofia Sans

La condensada alta en mayúsculas da la voz editorial; la sans de la misma familia lleva los controles y los datos. Literata está hecha para leer textos largos.

### Hierarchy
- **Display** (700, 3rem, 1, mayúsculas): título del capítulo en la hoja y títulos de página.
- **Headline** (700, 1.5rem, 1, mayúsculas): título del libro en la barra.
- **Title** (700, 1.125rem, 1.1, 0.02em, mayúsculas): capítulos en la estructura y encabezados de panel.
- **Body** (400, 1rem, 1.5): formularios, avisos y botones (peso 500).
- **Label** (400, 0.875rem, 1.45): menús, escenas, conteos y ubicación («Capítulo 3 / Escena 2»). Los números van con cifras tabulares.
- **Sheet** (400, 1.125rem, 1.7, máximo 65ch): el texto del manuscrito. Quien escribe elige entre 1, 1.125, 1.3125 y 1.5rem.

### Named Rules
**The Author's Voice Rule.** La condensada nunca se usa para el texto del manuscrito, y las mayúsculas son solo de presentación (CSS): el título guardado conserva lo que escribió el autor.

## Layout

El editor ocupa toda la ventana: barra de una línea arriba, estructura a la izquierda (18rem), hoja al centro y fichas a la derecha (18rem). La hoja mide como mucho 1,25 veces la medida de lectura (65ch).

- **Desde 1280px** se fijan los dos paneles; **desde 768px**, solo la estructura; por debajo, ambos se superponen al texto. Desde 640px los botones de la barra muestran su texto.
- Las páginas generales van centradas, con un ancho máximo de 64rem en la barra y de 28rem en los formularios de cuenta.
- El espaciado usa la escala de 0,25rem de Tailwind: 0,375rem entre etiqueta y campo, 1,25rem entre campos.

## Elevation & Depth

Sistema plano. La profundidad sale del color (mesa, panel, hoja) y de líneas finas de 1px. Los menús, avisos y diálogos se separan con un borde (`border`), y los diálogos además oscurecen el fondo.

**The Flat Desk Rule.** Un borde o una sombra, nunca los dos. La lista de menciones (`MentionPicker`) lleva solo el borde.

## Shapes

Esquinas suaves y discretas: 0,375rem en botones, campos y filas; 0,5rem en la hoja, los menús y los diálogos. Los bordes son rectos y de 1px, sin trazo irregular.

**Dibujo.** Línea de tinta de grosor algo irregular, rellena con color plano de la paleta, sin sombreado ni degradados.
- **Dónde:** pantallas vacías, bienvenida, biblioteca y avisos, más algún detalle pequeño en los paneles.
- **Dónde no:** la hoja, los botones, los campos y los iconos de acción, que siguen siendo de Phosphor con grosor `regular`.
- **Posible excepción:** negrita, cursiva y separador de escena podrían llevar las letras B, I y * dibujadas a tinta. Hay pruebas de concepto; falta verlas a tamaño real, en claro y oscuro, antes de decidir.
- **Motivos:** girasoles, mar, faro, libros.
- **Origen:** ilustraciones originales hechas con una herramienta de dibujo o de imagen, no trazos simulados con código. La herramienta está por elegir.
- La acuarela con tinta queda para la landing y la marca.

## Components

Claros y directos: cada control se reconoce sin explicación. El anillo de foco es siempre de 2px, separado 2px, en `focus`. Los cambios de estado duran 180ms (`ease-out`) y se anulan con `prefers-reduced-motion`.

### Buttons
- **Primary:** fondo `accent` y texto `on-accent` (en Jardín, verde planta y blanco), 2.75rem de alto. Oscurece al pasar el ratón y al pulsar.
- **Secondary:** fondo de hoja con borde; pasa a `surface` con el ratón y a `divider` al pulsar.
- **Disabled / loading:** `disabled-surface` y `disabled-text`, sin borde. Al enviar, el texto dice qué está pasando.

### Inputs / Fields
- Etiqueta visible encima, ayuda debajo de la etiqueta y error debajo del campo, con icono.
- El borde pasa a `text` con el ratón y a 2px en `error` si hay un error.

### Navigation
- **Barra del editor:** título del libro y secciones en condensada, sin cajas, con una sola línea debajo. Solo el estado de guardado puede destacar.
- **Estructura:** filas de 2.25rem como mínimo. La escena abierta va en `selected` y con peso 600, no solo con color.

### Messages
- Borde y fondo del color de su tipo, icono y texto que dice qué pasó y cómo seguir. Radio de 0,375rem.

### Sheet (componente propio)
- Una hoja blanca por capítulo sobre la mesa. El separador de escena es `* * *` centrado en `text-muted`.
- **Menciones:** se leen como texto normal. Resaltadas, llevan fondo `mention-surface`; si falta la ficha, subrayado punteado.

## Do's and Don'ts

### Do:
- **Do** usar los tokens por su función; un tema cambia valores, nunca nombres ni componentes.
- **Do** cambiar el modo oscuro en los dos bloques de `globals.css` (`data-theme` y `prefers-color-scheme`), que deben ser iguales.
- **Do** acompañar cada estado con texto, icono o peso, además del color.
- **Do** reservar `desk` para el fondo de la hoja, sin texto pequeño encima.

### Don't:
- **Don't** usar ámbar o amarillo como acento en botones o enlaces.
- **Don't** poner marrón o madera en el entorno del editor: resulta demasiado fuerte al escribir.
- **Don't** usar el color del entorno y el del acento con la misma intensidad y el mismo tamaño: uno rodea en pálido y el otro actúa en pequeño.
- **Don't** acercarse al aspecto retro de Scrivener ni mostrar muchas funciones igual de planas, sin jerarquía.
- **Don't** caer en la versión genérica del estilo editorial: fondo crema, serifa grande y acento terracota.
- **Don't** incluir en el producto imágenes de `Referencia/`.
