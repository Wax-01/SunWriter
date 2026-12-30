# 0023 — Primeros pasos y escribir sin escenas

Estado: aceptada.

## Contexto

Un libro recién creado mostraba una hoja sin explicar cómo empezar. Además, hay quien escribe por capítulos y las
escenas le sobran: veía títulos, listas y avisos sobre algo que no usa.

## Decisiones

- **El cuadro de bienvenida ocupa la hoja** mientras el libro no tiene ninguna escena. No se cierra: su botón crea lo
  que falte (capítulo y escena) y deja el cursor en la hoja.
- **«Escribir sin escenas» es del libro** (`projects.without_scenes`), se cambia en el menú ⋮ y es solo de interfaz. El
  texto sigue viviendo en escenas, así que autoguardado, historial, búsqueda, menciones y exportación no cambian.
- **Un capítulo con varias escenas se lee seguido**, con el separador elegido en la cuenta, y cada parte se guarda por
  separado. Donde hay que distinguirlas se nombran «Capítulo 3, parte 2». En este modo no se borran ni se reordenan.
- **Los capítulos vacíos reciben su escena** al crearlos en este modo o, si ya existían, al entrar a escribir en ellos.
- **Al volver a «con escenas»**, una escena sin título toma el de su capítulo solo si el capítulo tiene título propio y
  esa es su única escena viva. Lo hace el servidor en la misma transacción que el cambio de modo, sin tocar contenido,
  versión ni fecha de la escena.
- **La búsqueda cuenta capítulos** si el libro va sin escenas, o si en la saga hay alguno así, y junta las partes de un
  mismo capítulo. La paginación sigue siendo por escenas.
- **Donde no se sabe el modo, o se mezclan**, los textos son neutros («¿Dónde aparece?»).
- **Los textos del modo son variantes** sobre los diccionarios (`withoutScenes` y `src/i18n/without-scenes.ts`). Una
  prueba falla si algún texto del editor sigue nombrando escenas en este modo.

## Consecuencias

- La migración 0013 recrea el disparador `scenes_touch` para que poner títulos no mueva las fechas de las escenas.
- Las escenas borradas antes de cambiar de modo siguen en la papelera y se ven como «Texto de «capítulo»».
- Cambiar de modo con la búsqueda abierta vuelve a pedir los resultados.
