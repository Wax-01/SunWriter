# ADR 0016 — Panel de fichas y resaltado de menciones

- **Estado:** aceptada (2026-12-24)
- **Código:** `src/components/editor/EntityPanel.tsx` y `EntityCard.tsx`, `src/lib/editor/entity-sections.ts` y
  `mention-highlight.ts`, `src/lib/entities/appearances.ts`.
- **Contexto:** el panel solo enseñaba la ficha de la mención pulsada y el resaltado era un interruptor en la cabecera
  (ADR 0010). Sustituye esas dos partes de aquel ADR. Sin cambios en el backend, migraciones ni dependencias.
- **Cambios (SW-27, ADR 0020):** hay una sección por grupo (la primera abierta), cada ficha muestra su tipo en vez de
  «De la saga» y el alta se preselecciona con `?group=`. El resto sigue igual.

## Panel

- Dos secciones plegables, «Personajes» y «Lugares», con todas las fichas del libro y de su saga, mezcladas y ordenadas
  por nombre según el idioma, sin distinguir tildes ni mayúsculas. Las de la saga llevan «De la saga».
- Personajes empieza abierta y Lugares cerrada. No se recuerda entre visitas.
- Una sola ficha desplegada a la vez: el panel se mantiene corto y al volver a la pestaña solo se pide una. Sus datos se
  piden al abrirla; si ya se veían y el nuevo intento falla, se quedan como estaban.
- Pulsar una mención abre el panel, su sección y su ficha, y la lleva a la vista. El foco sigue como antes: en el texto
  donde el panel es fijo y en el panel donde se superpone.
- Una ficha borrada o de otro libro no tiene fila: el aviso va arriba del panel y se puede cerrar. Al cerrarlo no queda
  ficha desplegada y el foco pasa al panel.
- Una sección vacía enlaza al alta con el tipo ya elegido (`?kind=`), en otra pestaña.
- El foco no cae en la página: si «Reintentar», «Editar» o «Crear…» desaparecen (al pulsarlos o con las recargas al
  volver a la pestaña), pasa al botón de su ficha o sección y, si no lo hay, al panel.

## Resaltado

- Un botón por ficha y «Resaltar todas», en el panel. Desaparece el de la cabecera.
- «Todas» funciona como «seleccionar todo»: con él activo cada ficha aparece activada; apagar una lo apaga y deja las
  demás; apagarlo las apaga todas. Activarlas una por una no lo enciende. Con él activo también se resaltan las menciones
  sin ficha disponible.
- «Todas» es la preferencia `highlightMentions`, guardada en la cuenta. La selección por ficha dura mientras el editor
  está abierto. **Consecuencia:** apagar una ficha con «todas» activo guarda `highlightMentions: false`, así que al volver
  a entrar no hay nada resaltado.
- El estado vive en el almacén de menciones, que ya avisaba a todas, dentro y fuera del editor; cada mención resaltada
  lleva su propio atributo `data-highlighted`.

**Descartado:** guardar la selección por ficha en la cuenta (necesita backend y dos pestañas se pisarían la lista) o en
el navegador (no pasa a otros equipos).

## Apariciones

El mismo botón las abre y las cierra. Se piden la primera vez que se abren (gastan del límite de la búsqueda) y se
conservan, también si fallaron, mientras la ficha siga desplegada.

## Lista y biblioteca

La lista de fichas y la biblioteca vuelven a pedirlas al volver a la pestaña; si falla, se conserva lo que se veía.

## Pendiente de diseño

- Un solo color de resaltado (`--mention-surface`): con varias fichas activadas todas se ven igual.
- Jerarquía visual del panel, iconos de las secciones y del botón de resaltar, y la transición al plegar.
