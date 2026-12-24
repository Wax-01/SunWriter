---
name: SunWriter
description: Luz de girasol alrededor de una hoja blanca, con azul de mar para actuar.
colors:
  surface: "#fff3dc"
  desk: "#fbdda8"
  sheet: "#ffffff"
  text: "#26221f"
  text-muted: "#5d5046"
  border: "#806a55"
  divider: "#eed5a8"
  accent: "#1f5e8c"
  accent-hover: "#194d73"
  accent-active: "#133d5c"
  on-accent: "#ffffff"
  focus: "#26221f"
  selected: "#fbcf6b"
  mention-surface: "#fde6b0"
  error: "#b3261e"
  error-surface: "#fdecea"
  success: "#2f6240"
  success-surface: "#e8f3ea"
  disabled-surface: "#ece6dc"
  disabled-text: "#625a50"
  skeleton: "#eed5a8"
  selection: "#bcdaf0"
  selection-text: "#26221f"
  caret: "#1f5e8c"
  dark-surface: "#17242f"
  dark-desk: "#0f1922"
  dark-sheet: "#1d2d3a"
  dark-text: "#eeebe4"
  dark-text-muted: "#b4c0c9"
  dark-border: "#7f93a2"
  dark-divider: "#2e4252"
  dark-accent: "#93c5e8"
  dark-accent-hover: "#aed4ef"
  dark-accent-active: "#c8e2f5"
  dark-on-accent: "#10222f"
  dark-focus: "#eeebe4"
  dark-selected: "#31506a"
  dark-mention-surface: "#544a2c"
  dark-error: "#ffa299"
  dark-error-surface: "#40211f"
  dark-success: "#8ed0a3"
  dark-success-surface: "#1a3828"
  dark-disabled-surface: "#273744"
  dark-disabled-text: "#a3afb8"
  dark-skeleton: "#2e4252"
  dark-selection: "#3d6788"
  dark-selection-text: "#ffffff"
  dark-caret: "#93c5e8"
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

<!-- SEED: dirección acordada el 2026-12-24, antes de aplicarla. El código todavía usa los valores provisionales de src/app/globals.css (grises, azul #2557c7 y Geist). Al aplicarla, volver a ejecutar `/impeccable document` para recoger el resultado real y crear .impeccable/design.json. -->

# Design System: SunWriter

## Overview

**Creative North Star: "La hoja al sol"**

Una hoja blanca sobre una mesa donde da el sol de la tarde. La luz de girasol rodea el texto sin entrar en él, y el azul del mar aparece solo cuando hay algo que hacer. De noche el sol se va y queda el mar: el entorno pasa a azul marino y la hoja también se oscurece.

La inspiración principal es la portada de *El idioma de los girasoles*: naranja de atardecer, azul, trazo de tinta y acuarela. De la contraportada vienen el mar pálido y el faro blanco y rojo. Es inspiración: nunca se copian ni se incluyen sus imágenes.

La interfaz es editorial y moderna, con una barra de una línea y títulos altos y condensados. El dibujo de tinta con color plano le da vida en las ilustraciones y los detalles pequeños, no en los controles.

**Key Characteristics:**
- Hoja tranquila, entorno con color.
- El azul actúa, el amarillo marca.
- Dos voces en la interfaz (condensada y sans) y una tercera, la de la hoja, que elige quien escribe.
- Dibujo de línea de tinta con color plano en ilustraciones y detalles.
- Superficies planas, separadas por color y líneas finas.

### Estado y aplicación

| Parte | Estado al 2026-12-24 |
|---|---|
| Girasol como tema inicial, hoja oscura en modo oscuro y títulos en Sofia Sans Extra Condensed | Decidido por el autor; sin aplicar |
| Faro, Atardecer y Neutra como temas para elegir | Decidido por el autor; sin aplicar |
| Dibujo en ilustraciones y detalles | Decidido por el autor; sin ilustraciones ni herramienta elegida |
| «La hoja al sol», Literata, Sofia Sans y los motivos de los dibujos | Propuesto; falta confirmarlo |
| Medidas, radios, foco, movimiento y estados de los controles | Ya en el código; se conservan |

Al aplicarlo en el código:
- `src/app/globals.css`: cambiar los valores de los tokens en claro y en los dos bloques oscuros, y añadir `selected`.
- `src/app/[lang]/layout.tsx`: cambiar Geist por las letras nuevas y añadir un token para la condensada. La clave de verificación en dos pasos y los códigos de respaldo siguen en monoespaciada.
- `src/components/editor/Structure.tsx`: marcar la escena abierta con `selected` en lugar de `sheet`.
- `src/components/editor/MentionPicker.tsx`: quitar la sombra.
- `src/server/preferences/schemas.ts`: la paleta guardada solo admite `autumn` (por defecto) y `neutral`. Hay que decidir si `autumn` pasa a ser Girasol o se renombra, y añadir Faro y Atardecer. Hoy ese valor se guarda, pero la interfaz no lo aplica ni tiene un selector.
- Comprobar el resultado en claro, oscuro y móvil: las muestras solo se revisaron en escritorio.

### Landing

Comparte marca con la app, pero es una superficie de otro tipo: puede ser muy expresiva, mientras que el editor sirve al texto. Su brief está en `.impeccable/surfaces/landing.md`: la página recorre «Un día de escritura», de la mañana de girasoles a la noche con el faro.
- **Decidido:** misma inspiración (girasoles, atardecer, mar y faro) y acuarela con tinta. Todas las imágenes son originales.
- **Madera (roble y espresso):** el brief propone no usarla como paleta.
- **Contenido:** solo lo que `PRODUCT.md` da por hecho. No hay usuarios, testimonios ni métricas que mostrar.

## Colors

Amarillos y albaricoques pálidos alrededor del texto, con un azul profundo en pocas dosis. Los nombres coinciden con los tokens de `src/app/globals.css`; el prefijo `dark-` indica el valor del mismo token en modo oscuro. `selected` es **nuevo**: hoy la escena actual usa `sheet`.

### Primary
- **Azul de mar** (`accent`, #1f5e8c): botones principales, enlaces y cursor de texto. Es el azul de la portada, más profundo para que se lea sobre blanco y no choque con el naranja. De noche pasa a azul pálido (#93c5e8).

### Secondary
- **Girasol** (`selected`, #fbcf6b): la escena abierta en la estructura. De noche es azul (#31506a).
- **Girasol tenue** (`mention-surface`, #fde6b0): menciones resaltadas en la hoja. De noche, #544a2c.

### Neutral
- **Luz de tarde** (`surface`, #fff3dc): barra, paneles y fondo de las páginas.
- **Mesa al sol** (`desk`, #fbdda8): solo el fondo que rodea la hoja.
- **Hoja** (`sheet`, #ffffff): el texto, los formularios y los campos.
- **Carbón** (`text`, #26221f) y **Carbón suave** (`text-muted`, #5d5046): texto principal y secundario.
- **Borde** (`border`, #806a55) y **Línea** (`divider`, #eed5a8): borde de los controles y separación decorativa.

### Named Rules
**The Blue Acts, Yellow Marks Rule.** El azul significa «puedes pulsar aquí» y el amarillo significa «estás aquí» o «esto está marcado». En oscuro, la escena abierta se marca con un azul apagado y las menciones siguen en amarillo. El amarillo y el ámbar nunca son color de acento.

**The Quiet Sheet Rule.** Dentro de la hoja solo hay texto, menciones y selección. Ni fondos, ni texturas, ni dibujos detrás de lo que se escribe.

**The Measured Contrast Rule.** Texto ≥ 4,5:1; bordes de controles, foco y cursor ≥ 3:1, en claro y en oscuro. Todos los pares de uso de Girasol están medidos y cumplen. Un tema nuevo se mide antes de publicarse.

### Temas para personalizar

**Girasol** es el tema inicial. Estos son los demás que se ofrecerán; están decididos, pero sin implementar. Los colores que no aparecen (hover, fondos de error y éxito, deshabilitados, selección) se calculan al implementar cada tema.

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
| `on-accent` | #ffffff | #2b0f0c | #ffffff | #2e1505 |
| `selected` | #fbd98a | #304d63 | #cfe3f1 | #4a4164 |
| `mention-surface` | #fbe6b4 | #52492f | #d9e9f4 | #36475c |
| `success` | #2a6144 | #8ed0a3 | #2f6240 | #93d1a6 |
| `error` | #8f1d4a | #ffa0c4 | #a3123c | #ff9db4 |

- **Faro:** el mar pálido de la contraportada, con el rojo del faro como acento.
- **Atardecer:** paneles casi blancos, luz de melocotón y naranja quemado; de noche, violeta.
- **Neutra:** los grises y el azul que tiene hoy `globals.css`, para quien no quiera color.

En Faro y Atardecer el acento es cercano al color de error: los errores llevan siempre icono y texto, y no se distinguen solo por el color. La paleta de madera (roble y espresso) **no** es un tema del editor; queda como posibilidad para la landing.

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

**The Flat Desk Rule.** Un borde o una sombra, nunca los dos. Hoy la lista de menciones (`MentionPicker`) lleva ambos: al aplicar este sistema se queda solo con el borde.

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
- **Primary:** fondo azul de mar y texto blanco, 2.75rem de alto. Oscurece al pasar el ratón y al pulsar.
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
- **Don't** usar naranja y azul con la misma intensidad y el mismo tamaño: uno rodea en pálido y el otro actúa en pequeño.
- **Don't** acercarse al aspecto retro de Scrivener ni mostrar muchas funciones igual de planas, sin jerarquía.
- **Don't** caer en la versión genérica del estilo editorial: fondo crema, serifa grande y acento terracota.
- **Don't** incluir en el producto imágenes de `Referencia/`.
