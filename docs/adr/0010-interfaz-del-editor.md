# ADR 0010 — Interfaz del editor de escenas: biblioteca, escritura con autoguardado y papelera

- **Estado:** aceptada (2026-12-22)
- **Código:** `src/app/[lang]/(site)/` y `(editor)/`, `src/components/editor/`, `src/components/library/`,
  `src/lib/editor/`, `src/lib/manuscript/`.
- **Contexto:** el backend ya existía (ADR 0003 y 0008). El principio 1 de `PRODUCT.md` ("el texto del autor nunca se
  pierde") manda sobre el resto. Sin cambios en el backend ni migraciones.
- **Ampliada** con las menciones y el panel de la ficha (SW-9), y con las hojas por capítulo, el estimado de páginas, el
  tamaño de letra y los títulos ocultos. Los únicos cambios de backend son las preferencias `highlightMentions`,
  `sheetFontSize` y `hideSceneTitles`, sin migración.

## Rutas

- `[lang]/layout.tsx` ya no pone barra ni `<main>`: las páginas generales van en el grupo `(site)` (barra general) y el
  editor en `(editor)`, con su propia barra de una línea.
- El editor es `/[lang]/projects/[projectId]?scene=<id>`. La escena se cambia con `history.pushState`, así el panel y el
  editor siguen montados, y recargar, atrás y adelante funcionan. Sin `scene` se abre la editada más recientemente.
- La sesión y la pertenencia del libro se comprueban en el servidor dentro de `<Suspense>`. "No encontrado" puede
  responder 200 porque la página ya empezó a enviarse; no revela nada.

## Editor

- TipTap con solo los paquetes necesarios: párrafo, negrita, cursiva, separador (`***`), menciones, deshacer e indicio de
  escena vacía. Lo que no está instalado no puede colarse en el texto. Sin salto de línea dentro del párrafo: al pegar, los
  `<br>` pasan a párrafos.
- TipTap descarta los nodos que no conoce. Una escena con alguno, o con una mención mal formada (sin `id` o sin nombre,
  o con atributos que se perderían), se muestra en solo lectura y no se guarda.
- Arrastrar usa `@dnd-kit`, con una lista (y un contexto) por capítulo: no se puede mover entre capítulos. "Subir" y
  "Bajar" son la alternativa sin arrastrar y no dependen de la librería.

## Escenas seguidas

- El libro se lee de corrido: capítulos y escenas en orden, en un solo desplazamiento, con **una hoja por capítulo** y el
  fondo visible entre ellas. Las páginas de tamaño fijo y su numeración quedan fuera. **Solo la escena abierta tiene editor**; las
  demás son texto y pasan a ser la abierta al pulsar en ellas (el cursor queda donde se pulsó), con su título, que es un
  botón, o con las flechas desde el borde de la escena vecina. Así un libro largo no monta decenas de editores, y
  autoguardado, conflicto y copia local siguen siendo de una escena a la vez.
- El texto de las demás se pide al acercarse a la vista. Si esta pestaña tiene algo más nuevo que el servidor, se muestra
  lo suyo. Una copia local de una pestaña cerrada se recupera al abrir la escena, no antes.
- Entrar en una escena desde el texto cambia `?scene=` sin añadir un paso al historial; desde la estructura, sí lo añade.
- La barra de formato y los avisos van fuera del texto, siempre a la vista. La hoja va sobre un fondo propio (`--desk`)
  para distinguirse del resto. El anillo de foco es negro (casi blanco en modo oscuro).

## Páginas, letra y títulos

- **Estimado de páginas:** 250 palabras por página (una sola constante), hacia arriba y sumando palabras, no páginas. El
  total del libro va en la estructura y el de cada capítulo bajo su título, contando lo que se escribe en la escena
  abierta. Se dice que es aproximado y no se anuncia al escribir.
- **Tamaño de letra** (`sheetFontSize`): `small`, `normal`, `large`, `xlarge`, en `rem`, solo para el texto de la hoja.
- **Títulos de escenas ocultos** (`hideSceneTitles`): solo en la hoja, con el separador elegido (o solo un espacio, ADR 0019) entre escenas del mismo
  capítulo, decorativo. El título sigue para el lector de pantalla, y el botón para entrar en la escena aparece al
  recibir el foco. Los de capítulo y el aviso de guardado con problemas se ven siempre.

## Autoguardado

- 1,5 s tras una pausa y como mucho cada 10 s; además al cambiar de escena, ocultar la pestaña y volver la conexión. Un
  guardado a la vez por escena. Reintentos a los 2, 4, 8, 16 y 30 s. El texto se serializa al copiar o guardar, no en
  cada tecla.
- Toda petición tiene un límite de 30 s. Sin respuesta, con un `5xx` o con una respuesta ilegible no se sabe si el cambio
  ocurrió: el texto enviado se recuerda para no tomarlo por un conflicto, y crear un capítulo o una escena no se repite
  sin recargar antes la estructura.
- Lo que llega con una respuesta solo toma el foco si la persona no está ya en otro sitio; si escribió en la hoja
  mientras tanto, crear o restaurar no cambia de escena.
- La escena creada se muestra con lo que devuelve la creación, sin esperar a recargar la estructura, que se pide
  después.
- Al abrir una escena, si el autoguardado ya confirmó una versión posterior a la que trae la lectura, gana el suyo.
- Desde que se confirma un borrado hasta que responde el servidor, sus escenas quedan en solo lectura: lo escrito en ese
  rato no llegaría a la papelera. Si el borrado falla, se vuelve a poder escribir.
- Cada título que no se pudo guardar tiene su propio aviso, con lo escrito y «Reintentar».
- Los autoguardados viven fuera de los componentes: un guardado pendiente sigue al cambiar de escena o de página.
- `401`: no se reintenta hasta que se vuelva a escribir; se ofrece ingresar. `404`: se ofrece restaurar. `413` o
  `invalid_document`: no se reintenta hasta que cambie el texto.

## Copia local

- IndexedDB (sin librería), unos 300 ms después de cada cambio, con clave cuenta + escena + pestaña. Cada pestaña retiene
  un Web Lock: al abrir una escena solo se recuperan copias de pestañas cerradas. Sin Web Locks se toman todas.
- Se borra solo cuando el servidor confirma ese mismo texto. Guarda también lo que iba en camino: si la respuesta se
  perdió, el reintento da `409` y, como el servidor tiene justo eso, se adopta la versión sin preguntar.
- El guardado en el servidor no espera a la copia. Las escrituras se confirman en el acto (`commit`), porque el aviso de
  salida detiene el hilo y una transacción abierta dejaba esperando a las demás pestañas. Leer, escribir y borrar
  copias tiene un límite de 3 s; si al abrir una escena no se pueden leer, se muestra en solo lectura hasta que se pueda.
- Cerrar sesión avisa a las demás pestañas (`BroadcastChannel`): dejan de escribir copias, lo dicen y conservan el texto
  en pantalla hasta que se vuelva a ingresar.
- Queda sin cifrar en el navegador. Al cerrar sesión se intenta guardar lo pendiente, se avisa si algo no se pudo y se
  borran las copias de la cuenta.

## Conflicto

Dos salidas y ninguna pierde texto, con vista previa de ambos desde cerca de la primera diferencia:

- **Guardar la mía como escena nueva** (destacada): se crea, se guarda y se mueve debajo de la original. Reintentar usa
  la misma escena, también tras recargar (el avance va en la copia local); si ya no existe o tiene otro texto, se crea
  otra.
- **Quedarme con la mía:** antes se copia el texto del servidor al historial (que todavía no tiene interfaz). Si
  el texto del servidor cambió desde que se mostró, se vuelve a enseñar antes de reemplazar nada.

## Menciones

- **Extensión oficial** (`@tiptap/extension-mention` y `@tiptap/suggestion`, misma versión que el resto) en vez de un nodo
  propio: resuelve la composición de acentos, Escape y el nodo atómico. Ajustes: se guarda solo `{id, label}`, sin `@`;
  Retroceso borra la mención entera; copiar da el nombre sin `@`; la lista y su accesibilidad son propias.
- **Cuándo se abre:** solo con la transacción que escribe la `@`, al comienzo del párrafo, tras un espacio o tras un signo
  de apertura. Ni al mover el cursor, ni al pegar o deshacer: así no se reabre tras Escape
  ([#7371](https://github.com/ueberdosis/tiptap/issues/7371)). La búsqueda de la `@` es propia: la de serie, al admitir
  espacios, toma la primera del párrafo y no ve una segunda escrita tras `—` o `(`.
- **Cuándo se cierra:** Escape, un espacio justo después de `@`, sin coincidencias y más de 3 palabras, pulsar fuera o
  perder el foco. El cierre por clic fuera es propio
  ([#8975](https://github.com/ueberdosis/tiptap/issues/8975)).
- **Lista:** sin mayúsculas ni acentos; primero lo que empieza igual y el libro antes que la saga. Con resultados, Intro
  inserta el primero; sin ellos nada queda preseleccionado, para no crear una ficha sin querer. Crear pide solo nombre y
  tipo y la deja en el libro. Si no se sabe si llegó, se recarga la lista antes de dejar repetir. Mientras la
  lista carga no se ofrece crear (la ficha podría existir); si no se pudo cargar, sí.
- **Nombre actual:** las fichas disponibles se piden al abrir el libro y al volver a la pestaña. Se muestra el nombre
  actual sin tocar el documento; el guardado (`label`) se actualiza solo cuando el autor edita la escena. Al comparar
  documentos, un cambio de nombre no cuenta: ni conflicto ni guardado. Si una ficha se crea, se lee o se borra con la
  lista en camino, la lista se vuelve a pedir.
- **Ficha no disponible:** se ve el último nombre con subrayado punteado y una línea sobre la hoja; la escena se puede
  editar. Solo se marca si la lista cargó bien y no la contiene, o el servidor la devolvió en `ignoredMentions`.
- **Abrir la ficha:** en la escena abierta, el clic coloca el cursor y **Ctrl/Cmd+clic** abre; con teclado,
  **Ctrl/Cmd+Intro** junto a la mención; en pantalla táctil, un toque. En una escena no abierta, el clic sobre la mención
  abre la ficha sin entrar en ella.
- **Resaltar menciones:** preferencia de la cuenta `highlightMentions`, apagada por defecto, con interruptor en la cabecera.

## Panel de la ficha

> El contenido del panel y el resaltado cambiaron en SW-17: ver el [ADR 0016](0016-panel-de-fichas-y-resaltado.md).

- Solo lectura: campos básicos y de la plantilla con contenido (ni vacíos ni valores de campos borrados). La ficha se pide
  de nuevo cada vez que se muestra, y distingue «ya no existe» de «no está disponible en este libro».
- Columna fija desde 1280 px (activar una mención la despliega y el foco sigue en el texto). Por debajo se superpone,
  empieza cerrada, no toca la cuenta, toma el foco y Escape lo devuelve. Los dos paneles superpuestos nunca están abiertos
  a la vez.

## Paneles y preferencias

- El plegado de la estructura y la letra de la hoja se guardan en la cuenta y se leen en el servidor, sin parpadeo.
- **En pantallas estrechas** el panel se superpone, empieza cerrado y abrirlo o cerrarlo no toca la cuenta: la
  preferencia manda en escritorio. Se resuelve con CSS (sin medir al hidratar). Se cierra con Escape, devolviendo el foco
  al botón, o al salir el foco de él.
- **Botones de borde** (SW-22): con un panel cerrado, un botón pegado a su borde del texto lo abre; el de la barra se
  mantiene. Hace lo mismo que el de la barra en cada ancho. Se ve al acercar el ratón (48 px) o al llegar con Tab, y
  siempre en dispositivos con alguna pantalla táctil (`any-pointer: coarse`). Mientras se arrastra desde el texto no
  recibe el puntero, para que la selección no salte; con solo ratón tampoco aparece. Mide 24×48 px y cabe en el margen
  de la hoja. Va dentro de la zona que se desplaza, pegado al centro (`sticky`) y sin ocupar alto: la rueda y el dedo
  que empiezan sobre él mueven el texto, y el derecho queda antes de la barra sin medirla. Al abrir, el foco pasa al
  panel, porque el botón desaparece. Con la papelera o la búsqueda en el panel izquierdo fijo, cuenta como abierto.
  **Excepción aceptada:** en estrecho, el botón visible tapa un tramo de 48 px del anillo de foco de la hoja y de su
  área pulsable, a cada lado; el texto no. El margen no da para más y no se amplía.
- Por debajo de `sm` el estado de guardado enseña solo el icono, para que la cabecera quepa; el texto se sigue
  anunciando y los errores se explican en el aviso de debajo.
- El tema sigue en la cookie (ADR 0007): sincronizarlo con la cuenta queda para otro ticket.

## Límites conocidos

- Al cerrar sesión se esperan 200 ms tras avisar a las demás pestañas antes de borrar las copias. Una pestaña congelada
  por el navegador recibe el aviso al volver: no llega a escribir copias, pero si se cierra o se descarta antes, su
  texto sin guardar se pierde (ya se confirmó al cerrar sesión).
- Sin Web Locks no se sabe qué pestañas siguen abiertas: todas se toman por cerradas y una escena abierta podría
  recuperar la copia de una pestaña viva.
- Lo tecleado en los últimos ~300 ms puede perderse si el navegador se cierra de golpe (hay aviso al cerrar).
- No hay pruebas de componentes ni de extremo a extremo: solo de la lógica sin navegador.
- Volver a ingresar lleva a la biblioteca; el texto se recupera al abrir la escena.
- `@dnd-kit` no publica versiones desde diciembre de 2024.
- Menciones: la composición en Android ([#4947](https://github.com/ueberdosis/tiptap/issues/4947)) y con Pinyin en Mac
  ([#6800](https://github.com/ueberdosis/tiptap/issues/6800)) no se ha probado. Tampoco el cursor y el borrado junto a una
  mención en Firefox ([#4886](https://github.com/ueberdosis/tiptap/issues/4886),
  [#3320](https://github.com/ueberdosis/tiptap/issues/3320)).
