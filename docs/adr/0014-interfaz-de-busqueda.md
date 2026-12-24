# ADR 0014 — Interfaz de la búsqueda por texto

- **Estado:** aceptada (2026-12-24)
- **Código:** `src/components/search/`, `src/components/editor/search-highlight.ts`, `src/lib/search/`,
  y el total de escenas en `src/server/search/`.
- **Contexto:** el backend ya existía (ADR 0012). Se busca desde el editor y se salta a la coincidencia sin perder lo que
  se estaba escribiendo. Sin migraciones.

## Decisiones

### Dónde vive
Botón «Buscar» en la cabecera y atajo Ctrl/Cmd+Shift+F. Los resultados ocupan el panel izquierdo, como la papelera, así
el texto sigue a la vista. En pantallas estrechas «Papelera» pasa al menú «⋮», como «Exportar». No se busca desde la
biblioteca: la API busca en un libro o en una saga, no en todos.

El estado vive en el editor y no en el panel: al cerrarlo se conservan el texto y los resultados mientras no se salga del
libro.

### Cuándo se busca
400 ms después de dejar de escribir y al instante con Enter. Una búsqueda nueva cancela la anterior y una respuesta
cancelada no se aplica. No se repite sola la misma consulta ni se busca sola mientras dura un `rate_limited`, porque el
límite (60 por minuto) es compartido con las apariciones.

Antes de buscar se guarda la escena abierta si tiene cambios, porque la búsqueda lee lo guardado. Se espera como máximo
1 segundo; si falla o tarda, se busca igual. «Cargar más» no vuelve a guardar.

### Total exacto de escenas
La API gana `totalScenes`. La consulta ya recorría todas las escenas encontradas para ordenarlas, así que el total sale
de `count(*) OVER ()` en esa misma consulta. Solo se calcula sin cursor; en las páginas siguientes es `null` y el cliente
conserva el primero.

Cuenta escenas, no coincidencias: sumarlas obligaría a leer el texto de todas las escenas encontradas y no solo las de la
página.

Medición con 6 libros de 150 escenas y 2000 palabras por escena (todas coinciden), Postgres 17 local, mediana de 11:

| Qué | Sin total | Con total |
|---|---|---|
| Consulta, un libro | 3,7 ms | 4,2 ms |
| Consulta, saga | 19 ms | 21 ms |
| Servicio completo, un libro | 47 ms | 44 ms |
| Servicio completo, saga | 64 ms | 62 ms |

La diferencia del servicio completo está dentro del ruido.

### Encontrar la coincidencia en la escena
`start` y `end` de la API son posiciones dentro del fragmento, no del documento. El fragmento es un trozo literal de un
párrafo: se busca ese mismo texto en el documento, con el nombre actual de cada mención, y se traduce a posiciones de
ProseMirror (una mención ocupa una sola). Así no se repite en el navegador la regla de tildes de Postgres.

Los fragmentos de la escena se buscan en orden, cada uno después de la última coincidencia del anterior. Así un texto
repetido, o contenido en un párrafo anterior más largo, no lleva a otro sitio. No se avanza hasta el final del
fragmento porque dos de un mismo párrafo pueden solaparse.

El cursor queda delante de la coincidencia y esta se resalta con una decoración: no cambia el documento, no guarda nada
ni entra en deshacer. Se quita al escribir, al elegir otro resultado o al cerrar la búsqueda. No se selecciona el texto,
porque la siguiente tecla lo reemplazaría.

### Saltar a otro libro
En la misma pestaña. Antes se escribe la copia local y se pide el guardado, que sigue en marcha fuera de la pantalla. El
destino del salto se guarda en memoria y lo recoge la hoja de su escena una sola vez.

### Apariciones de una ficha
La pantalla de la ficha y el panel del editor distinguen «Mención», «Escrito a mano» o ambas (`foundBy`). En el panel se
piden con un botón, porque gastan del mismo límite.

## Alternativas descartadas
- Un diálogo (tapa el texto y se cierra al saltar) o una página propia (saca de la escena).
- Buscar solo con Enter: gasta menos límite, pero es más lento de usar.
- Una segunda consulta para el total: recorrería las escenas dos veces.
- Buscar en el navegador con otra regla de normalización: podría no coincidir con la del servidor.

## Límites conocidos
- Cancelar una petición no detiene la consulta en el servidor y gasta límite igual.
- Si el texto cambió y el fragmento ya no está, la escena se abre sin resaltar. Si sigue en otro sitio, puede resaltarse
  esa otra aparición.
- Una escena que se muestra en solo lectura por contenido no admitido se lleva a la vista sin resaltar.
- Los resultados no se actualizan solos al seguir escribiendo: Enter repite la búsqueda.
- Al saltar a otro libro la búsqueda queda cerrada: el resaltado se quita al escribir.
- Sin pruebas de componentes ni de extremo a extremo.
