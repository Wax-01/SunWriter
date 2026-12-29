---
version: 1
slug: "editor-de-escenas"
primary_target: "src/components/editor/EditorApp.tsx"
related_targets: ["src/app/[lang]/(editor)/projects/[projectId]/page.tsx"]
---

# Editor de escenas

Brief confirmado con el usuario el 2026-12-18 (`/impeccable shape`). El contexto de producto está en `PRODUCT.md`; aquí va solo lo de esta pantalla.

## Modo y audiencia

- **Modo: Operate.** Pantalla de trabajo: concentración en el texto y confianza en que nada se pierde.
- Novelistas en el ordenador, en sesiones largas, trabajando **una escena a la vez**. Un reclutador con el usuario de demo debe entenderla en segundos.

## Resultado

Escribir sin pensar en guardar, saber en todo momento si el texto está a salvo, y mencionar personajes o lugares con `@` consultando su ficha al lado, sin salir de la escena.

## Dirección visual (fijada por el usuario; sin sorteo de direcciones)

Editorial moderno, con la escritura entendida como arte. Referencias locales en `Referencia/` (ignorada por git; solo inspiración, nunca se incluyen en el producto).

- **Barra superior, de NOISEFRACTURE:** una sola línea. A la izquierda el título del libro; las secciones en texto, sin cajas; una única línea fina debajo de toda la barra. Como mucho un elemento destacado, que aquí es el estado de guardado.
- **Tipografía (cambiada el 2026-12-28):** una sola sans, Geist, para la barra, los capítulos, los títulos y los metadatos, con etiquetas como "Capítulo 03 / Escena 2". La letra del texto de la hoja es aparte y la elige quien escribe: Georgia por defecto, con Literata, Geist y la del sistema como alternativas (decidido el 2026-12-28).
- **Color (cambiado por el usuario el 2026-12-28):** tema inicial Neutra. Jardín tiene verdes pálidos alrededor de una hoja blanca y verde planta como acento; en oscuro, negro con resaltados verdes. Ni madera ni ámbar como acento. Los valores y los demás temas (Girasol, Faro y Atardecer) están en `DESIGN.md`.
- **Hoja tranquila, entorno vivo:** la hoja es blanca. Lo que la rodea (fondo, paneles laterales, barra) lleva el color del tema.
- **Claro por defecto, con versión oscura:** en el modo oscuro, el entorno pasa a negro y la hoja también se oscurece.
- **Ilustración:** dibujo de línea de tinta con color plano (Referencia Dibujo) para iconos, notas y estados vacíos. La pintura de acuarela con tinta queda para la landing y la marca, fuera de esta pantalla.
- **Lo que hay que evitar:** el aspecto retro de Scrivener y las funciones planas sin jerarquía; la versión genérica de este estilo (fondo crema, serifa grande y acento terracota).

## Alcance de la v1

- **Entra:**
  - escribir una escena (TipTap);
  - la estructura del libro: navegar, crear, renombrar, reordenar y borrar capítulos y escenas;
  - las menciones con `@`: buscar, insertar y **crear una ficha nueva** desde el buscador;
  - consultar la ficha en un panel lateral.
- **No entra:** la interfaz del historial (las versiones automáticas se siguen guardando), la sinopsis, la escaleta, la exportación, editar fichas desde el editor y mover escenas entre capítulos (la API responde `invalid_move`).

## Estados y casos extremos

- **Contenido:**
  - libro sin capítulos (primer uso);
  - escena vacía;
  - escena muy larga (hasta 200 000 nodos o 2 MB);
  - títulos vacíos, que se muestran como "Escena sin título" y "Capítulo sin título".
- **Guardado:** guardando, guardado, error o sin conexión, y conflicto `409 version_conflict`. En un conflicto se **conserva una copia local** del texto y nunca se sobrescribe ni se descarta.
- **Reordenar:** con `409 stale_move` se recarga la estructura y se avisa.
- **Borrar** un capítulo o una escena: pide confirmación y **se puede deshacer durante un tiempo**. Borrar un capítulo también borra sus escenas, y la confirmación lo dice.
- **Menciones:** sin resultados (con la opción de crear la ficha) y con las fichas de la saga incluidas.
- **Conteo de palabras:** junto al estado de guardado va el del libro o el del capítulo actual, a elegir; el de cada escena, en la estructura.

## Interacción y distribución

- El texto va al centro, con un ancho de línea cómodo.
- La estructura del libro va a la izquierda y la ficha a la derecha. Los paneles se pliegan, y su estado **se guarda en la cuenta**.
- Formato del texto: párrafo, cursiva, negrita y separador de escena (`* * *`, o el que elija quien escribe). Entre escenas puede quedar solo un espacio.
- Se reordena arrastrando o con el teclado.
- Está pensado para escritorio; en pantallas estrechas, los paneles se superponen al texto y todo sigue siendo usable.

## Restricciones

- Interfaz en español e inglés; WCAG 2.2 AA. Cada tema tiene que pasar el contraste en claro y en oscuro.
- APIs existentes:
  - `GET /api/projects/[id]` para la estructura, con `word_count`;
  - `PUT /api/scenes/[id]/content` para el autoguardado, que devuelve `wordCount`;
  - `GET /api/projects/[id]/entities/available` para el buscador de `@`;
  - `POST /api/projects/[id]/entities` para crear fichas.
- **Requiere backend nuevo:**
  - **Preferencias en la cuenta:** paneles, letra de la hoja, paleta y modo claro u oscuro. Necesita una migración y una API.
  - **Borrado suave** de capítulos y escenas (`deleted_at` más una tarea de limpieza) para poder deshacer. Las consultas y la RLS deben excluir los borrados.
  - **Menciones:** la sincronización de `scene_entities` sigue pendiente; "¿en qué escenas aparece?" no entra en la v1.

## Decisiones abiertas

- Cuánto dura el plazo para deshacer un borrado.
- Qué herramienta crea las ilustraciones (está decidido usar una herramienta, falta elegirla).
- Qué secciones aparecen en la barra superior en la v1. Solo puede haber secciones de funciones que ya existan.
