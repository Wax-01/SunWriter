---
name: SunWriter
description: Grises alrededor de una hoja blanca, con azul para actuar; de noche, negro con resaltados azules.
colors:
  surface: "#f4f4f2"
  desk: "#e4e4df"
  sheet: "#ffffff"
  text: "#1a1a1a"
  text-muted: "#55554f"
  border: "#6f6f6a"
  divider: "#d8d8d3"
  accent: "#2557c7"
  accent-hover: "#1d479f"
  accent-active: "#163a85"
  on-accent: "#ffffff"
  focus: "#1a1a1a"
  selected: "#ffffff"
  mention-surface: "#e4ecfc"
  error: "#b3261e"
  error-surface: "#fceeed"
  success: "#1b6a38"
  success-surface: "#e8f5ec"
  disabled-surface: "#e6e6e1"
  disabled-text: "#5c5c57"
  skeleton: "#e3e3de"
  selection: "#bcd0f7"
  selection-text: "#101010"
  caret: "#1a56db"
  dark-surface: "#141414"
  dark-desk: "#0b0b0b"
  dark-sheet: "#1e1e1e"
  dark-text: "#ececec"
  dark-text-muted: "#adadaa"
  dark-border: "#8c8c88"
  dark-divider: "#363634"
  dark-accent: "#8fb1ff"
  dark-accent-hover: "#a9c3ff"
  dark-accent-active: "#c2d4ff"
  dark-on-accent: "#0b1a3a"
  dark-focus: "#ececec"
  dark-selected: "#1e1e1e"
  dark-mention-surface: "#26324d"
  dark-error: "#ff9d95"
  dark-error-surface: "#3a1a18"
  dark-success: "#7fd69b"
  dark-success-surface: "#15301d"
  dark-disabled-surface: "#2a2a28"
  dark-disabled-text: "#a0a09c"
  dark-skeleton: "#2e2e2c"
  dark-selection: "#3a548f"
  dark-selection-text: "#ffffff"
  dark-caret: "#9dbaff"
typography:
  display:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.4
  headline:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.5
  title:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.43
  body:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.45
  sheet:
    fontFamily: "Georgia, Times New Roman, serif"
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

<!-- SEED: dirección acordada el 2026-12-24, antes de aplicarla. Los cinco estilos se aplicaron en SW-19 (docs/adr/0018). Queda volver a ejecutar `/impeccable document` para recoger el resultado real y crear .impeccable/design.json. -->

# Design System: SunWriter

## Overview

**Creative North Star: "La hoja sobre la mesa"**

Una hoja blanca sobre una mesa gris. Un gris muy claro rodea el texto sin entrar en él, y el azul aparece sobre todo cuando hay algo que hacer. De noche el entorno pasa a negro, la hoja también se oscurece y quedan los resaltados azules.

El verde de las plantas es la identidad de la landing y del estilo Jardín (decidido por el usuario el 2026-12-28). La inspiración de las ilustraciones y del estilo Girasol es la portada de *El idioma de los girasoles*: naranja de atardecer, azul, trazo de tinta y acuarela. De la contraportada vienen el mar pálido y el faro blanco y rojo. Es inspiración: nunca se copian ni se incluyen sus imágenes.

La interfaz es editorial y moderna, con una barra de una línea. El dibujo de tinta con color plano le da vida en las ilustraciones y los detalles pequeños, no en los controles.

**Key Characteristics:**
- Hoja tranquila, entorno gris.
- El acento actúa, los fondos suaves marcan.
- Una voz en la interfaz (sans) y otra, la de la hoja, que elige quien escribe.
- Dibujo de línea de tinta con color plano en ilustraciones y detalles.
- Superficies planas, separadas por color y líneas finas.

### Estado y aplicación

| Parte | Estado al 2026-12-28 |
|---|---|
| Neutra como tema inicial y hoja oscura en modo oscuro | Decidido por el autor; aplicado |
| Jardín, Girasol, Faro y Atardecer como temas para elegir | Decidido por el autor; aplicados los cuatro |
| Dibujo en ilustraciones y detalles | Decidido por el autor; sin ilustraciones ni herramienta elegida |
| Geist en la interfaz; Georgia, Literata, Geist o la del sistema en la hoja; Sofia Sans en la landing | Decidido por el autor; aplicado |
| «La hoja sobre la mesa» | Confirmado por el autor el 2026-12-28 |
| Los motivos de los dibujos | Propuesto; falta confirmarlo |
| Medidas, radios, foco, movimiento y estados de los controles | Ya en el código; se conservan |

Al aplicarlo en el código:
- `src/app/globals.css`: cambiar los valores de los tokens en claro y en los dos bloques oscuros, y añadir `selected`.
- `src/app/[lang]/layout.tsx`: Geist es la letra de la app; las de la landing se cargan en su layout. La clave de verificación en dos pasos y los códigos de respaldo siguen en monoespaciada.
- `src/components/editor/Structure.tsx`: marcar la escena abierta con `selected` en lugar de `sheet`.
- `src/components/editor/MentionPicker.tsx`: quitar la sombra.
- `src/server/preferences/schemas.ts`: la paleta guardada admite `neutral` (Neutra, por defecto), `garden` (Jardín), `sunflower` (Girasol), `lighthouse` (Faro) y `sunset` (Atardecer), y se elige en la cuenta y en el menú del editor.
- Comprobar el resultado en claro, oscuro y móvil: las muestras solo se revisaron en escritorio.

### Landing

Comparte marca con la app, pero es una superficie de otro tipo: puede ser muy expresiva, mientras que el editor sirve al texto. Su brief está en `.impeccable/surfaces/landing.md`: la página recorre «Un día de escritura», de la mañana de girasoles a la noche con el faro.
- **Colores (2026-12-28):** la landing tiene los suyos, en verde planta con blanco y negro (`src/components/landing/landing.css`). Es el mismo verde del estilo Jardín y no cambia con el estilo elegido.
- **Decidido:** misma inspiración (girasoles, atardecer, mar y faro) y acuarela con tinta. Todas las imágenes son originales.
- **Madera (roble y espresso):** el brief propone no usarla como paleta.
- **Contenido:** solo lo que `PRODUCT.md` da por hecho. No hay usuarios, testimonios ni métricas que mostrar.

## Colors

Grises muy claros alrededor del texto, con un azul en pocas dosis; en oscuro, negros neutros con el azul como acento. Estos son los valores de Neutra. Los nombres coinciden con los tokens de `src/app/globals.css`; el prefijo `dark-` indica el valor del mismo token en modo oscuro. `selected` marca la escena actual (en Neutra vale lo mismo que `sheet`).

### Primary
- **Azul** (`accent`, #2557c7): botones principales y enlaces. De noche pasa a azul claro (#8fb1ff). El cursor de texto (`caret`) es #1a56db, y de noche #9dbaff.

### Secondary
- **Blanco de hoja** (`selected`, #ffffff): la escena abierta en la estructura. De noche, #1e1e1e.
- **Azul pálido** (`mention-surface`, #e4ecfc): menciones resaltadas en la hoja. De noche, #26324d.
- **Verde** (`success`, #1b6a38): confirmaciones, distinto del acento y siempre con icono y texto. De noche, #7fd69b.

### Neutral
- **Gris claro** (`surface`, #f4f4f2): barra, paneles y fondo de las páginas.
- **Gris de mesa** (`desk`, #e4e4df): solo el fondo que rodea la hoja.
- **Hoja** (`sheet`, #ffffff): el texto, los formularios y los campos.
- **Tinta** (`text`, #1a1a1a) y **Tinta suave** (`text-muted`, #55554f): texto principal y secundario.
- **Borde** (`border`, #6f6f6a) y **Línea** (`divider`, #d8d8d3): borde de los controles y separación decorativa.

### Named Rules
**The Accent Acts, Soft Backgrounds Mark Rule.** El acento significa «puedes pulsar aquí» y un fondo suave significa «estás aquí» o «esto está marcado». La escena abierta va además subrayada: en Neutra su fondo es el de la hoja y en Jardín es un verde, como el acento. En Girasol actúa el azul y marca el amarillo; el ámbar nunca es color de acento.

**The Quiet Sheet Rule.** Dentro de la hoja solo hay texto, menciones y selección. Ni fondos, ni texturas, ni dibujos detrás de lo que se escribe.

**The Measured Contrast Rule.** Texto ≥ 4,5:1; bordes de controles, foco y cursor ≥ 3:1, en claro y en oscuro. `src/app/globals.test.ts` mide los pares de uso de los cinco temas; uno nuevo se añade ahí.

### Temas para personalizar

**Neutra** es el tema inicial. Los demás se eligen en la cuenta y en el menú del editor. Los cinco usan las mismas letras y medidas: cambian solo los colores. Los valores de Jardín (verdes) y de Girasol (amarillos y albaricoques con azul de mar) están en `globals.css`.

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
- **Neutra:** los grises y el azul que tiene hoy `globals.css`, el tema inicial.

En Faro y Atardecer el acento es cercano al color de error: los errores llevan siempre icono y texto, y no se distinguen solo por el color. Los iconos informativos y el de «Guardado» no usan `accent`: en Faro parecerían un error. La paleta de madera (roble y espresso) **no** es un tema del editor; queda como posibilidad para la landing.

## Typography

**Display y Body Font:** Geist (con system-ui)
**Sheet Font:** Georgia; alternativas: Literata, Geist y la del sistema

Geist lleva los títulos, los controles y los datos. La condensada y Sofia Sans quedan solo en la landing.

### Hierarchy
- **Display** (600, 1.5rem): títulos de página. El título del capítulo en la hoja va a 1.25rem.
- **Headline** (600, 1rem): título del libro en la barra.
- **Title** (600, 0.875rem): capítulos en la estructura y encabezado del panel de fichas.
- **Body** (400, 1rem, 1.5): formularios, avisos y botones (peso 500).
- **Label** (400, 0.875rem, 1.45): menús, escenas, conteos y ubicación («Capítulo 3 / Escena 2»). Los números van con cifras tabulares.
- **Sheet** (400, 1.125rem, 1.7, máximo 65ch): el texto del manuscrito. Quien escribe elige entre 1, 1.125, 1.3125 y 1.5rem.

### Named Rules
**The Author's Voice Rule.** La letra del texto del manuscrito la elige quien escribe. La condensada es solo de la landing.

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
- **Primary:** fondo `accent` y texto `on-accent` (en Neutra, azul y blanco), 2.75rem de alto. Oscurece al pasar el ratón y al pulsar.
- **Secondary:** fondo de hoja con borde; pasa a `surface` con el ratón y a `divider` al pulsar.
- **Disabled / loading:** `disabled-surface` y `disabled-text`, sin borde. Al enviar, el texto dice qué está pasando.

### Inputs / Fields
- Etiqueta visible encima, ayuda debajo de la etiqueta y error debajo del campo, con icono.
- El borde pasa a `text` con el ratón y a 2px en `error` si hay un error.

### Navigation
- **Barra del editor:** título del libro y secciones sin cajas, con una sola línea debajo. Solo el estado de guardado puede destacar.
- **Estructura:** filas de 2.25rem como mínimo. La escena abierta va en `selected` y con peso 600, no solo con color.

### Messages
- Borde y fondo del color de su tipo, icono y texto que dice qué pasó y cómo seguir. Radio de 0,375rem.

### Sheet (componente propio)
- Una hoja blanca por capítulo sobre la mesa. El separador de escena es el que elija quien escribe (`* * *` si no elige) centrado en `text-muted`. Entre escenas, con los títulos ocultos, se ve el mismo separador, o solo un espacio si así se elige.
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
