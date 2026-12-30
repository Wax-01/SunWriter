# ADR 0011 — Exportación del manuscrito a DOCX y PDF

- **Estado:** aceptada (2026-12-23)
- **Código:** `db/migrations/0008_export_jobs.sql`, `src/server/exports/`, `src/app/api/projects/[projectId]/exports/`,
  `src/app/api/exports/`, `src/app/api/jobs/process/`, `scripts/process-exports.ts`, `assets/fonts/liberation-serif/`,
  `next.config.ts`, `vercel.json`.
- **Contexto:** una escritora necesita entregar su libro como archivo. Convertirlo puede tardar, así que se pide, se
  procesa en segundo plano y se descarga. El backend llegó con SW-11 y la interfaz con SW-14.

## API

| Método | Ruta | Qué hace | Respuestas |
|---|---|---|---|
| POST | `/api/projects/[projectId]/exports` | Encola. Cuerpo: `{ format: "docx"\|"pdf", locale: "es"\|"en", includeAuthor?: boolean }` | 202 con el trabajo; 400; 403 `forbidden_origin`; 404; 429 `rate_limited` con `Retry-After` |
| GET | `/api/projects/[projectId]/exports` | Trabajos del libro, el más reciente primero | 200 `{exports}`; 404 |
| GET | `/api/exports/[exportId]` | Estado, formato, fechas, `error.code` y `downloadable` | 200; 404 |
| GET | `/api/exports/[exportId]/file` | Descarga (`Content-Disposition: attachment`) | 200; 404; 409 `export_not_ready` o `export_failed`; 410 `export_expired` |
| GET | `/api/jobs/process` | Procesa la cola. Exige `Authorization: Bearer <CRON_SECRET>` | 200 `{done, retry, failed, skipped, errors}`; 500 con el mismo cuerpo si algo no se pudo procesar; 401 |

El `error.code` de un trabajo fallido es `file_too_large`, `paragraph_too_large`, `too_many_elements`,
`conversion_failed` o `interrupted`. El 410 dura hasta que pasa el mantenimiento; después, la fila ya no existe y es
404.

## Decisiones: la cola

- **Una tabla, `export_jobs`**, con estados `pending` → `processing` → `done` o `failed`. Los `CHECK` impiden estados
  contradictorios (hay archivo si y solo si está `done`).
- **Disparador: `after()` y un rescate**, en lugar de QStash. El trabajo empieza al responder, sin otra cuenta ni llaves
  nuevas. `after()` es de mejor esfuerzo (no reintenta y muere con la función), así que un schedule de Vercel llama cada
  15 minutos a `/api/jobs/process` para lo que quedó atrás. La tabla sigue siendo la cola: cambiar a QStash cambiaría
  solo quién dispara.
- **Tomar un trabajo** es un `UPDATE` sobre un `SELECT … FOR UPDATE SKIP LOCKED`: dos procesos no toman el mismo, y el
  segundo no espera.
- **Tres intentos**, uno por pasada. Un trabajo que lleva más de 10 minutos en `processing` es de un proceso que murió
  (una función dura como mucho 5): se recupera, o pasa a `failed` si era el último intento.
- **Un proceso lento no pisa a otro:** guardar exige que el trabajo siga en `processing` y con el mismo número de
  intento.
- **Sin duplicados en curso:** un índice único parcial sobre libro, formato, idioma y `includeAuthor` para lo `pending`
  o `processing`. Pedirlo otra vez devuelve el mismo trabajo y no gasta el límite, también con peticiones simultáneas.
  Si ya terminó, se crea otro, porque el texto pudo cambiar.
- **RLS y el rescate:** buscar trabajos de todas las cuentas choca con el aislamiento. `sunwriter_app` recibe permiso
  para leer **solo** las columnas de la cola (id, dueño, estado, intentos y fechas) y para borrar **solo** lo vencido.
  No puede leer `file`. Tomar, convertir y guardar ocurre dentro de `withUser()` del dueño. La alternativa, recorrer
  todas las cuentas como hace la papelera (ADR 0009), sería demasiado cara cada 15 minutos.
- **Lectura coherente:** el libro se lee en una transacción `REPEATABLE READ`, para no mezclar dos momentos si se está
  editando. Se exporta lo que hay al procesar, no al pedir.
- **Vencimiento:** 24 horas desde que termina, también los fallidos. Los borra el mantenimiento (ADR 0009).

## Decisiones: el archivo

- **Un modelo común** (párrafos y separadores) del que parten los dos conversores. Recorrido iterativo. Un nodo
  desconocido sale como su texto; si es un bloque de TipTap metido dentro de un párrafo, con salto de línea para que no
  se pegue. Se quitan los caracteres de control, que romperían el XML.
- **Secuencias sin espacios en el PDF:** `pdfmake` parte una palabra más ancha que la línea midiendo todo lo que queda,
  línea tras línea, y `pdfkit` guarda cada medición: con 20 000 letras seguidas se agotaban 2 GB y moría el proceso.
  Además, si la secuencia alternaba negrita o cursiva, la ponía entera en una línea, fuera de la página. Cada 30
  caracteres sin espacio (caben en una línea aun siendo los más anchos) el carácter va en un tramo con `wordBreak:
  "break-all"`, que abre ahí un punto de corte sin agregar texto. Lo mismo cada 30 espacios seguidos: solo se podía
  cortar después del último, y 125 000 tardaban 52 s (250 000, más de 120 s; con el corte, 2,3 s). El DOCX no lo
  necesita: lo parte Word.
- **Contenido:** portada con el título (el autor solo con `includeAuthor`, que es `false` por defecto, porque el nombre
  de la cuenta puede no ser el seudónimo y algunos concursos piden manuscritos anónimos); capítulos en orden, los que no
  tienen título como "Capítulo N"; entre dos escenas con texto, `* * *`, salvo que el autor ya haya
  puesto uno al final de la primera o al principio de la segunda (los suyos no se tocan). Sin sinopsis ni títulos de
  escena. Lo de la papelera no sale. Desde el ADR 0019, `* * *` es el separador que haya elegido el dueño (en el PDF,
  solo si su letra tiene todos los símbolos).
- **Menciones:** el nombre actual de la ficha, sin `@` ni marcas; si la ficha ya no existe, el guardado en el texto.
- **Formato:** A4, márgenes de 2,54 cm, Times 12, interlineado doble, sangría de 1,27 cm, alineado a la izquierda, cada
  capítulo en página nueva y número de página desde el primer capítulo. Todo en `format.ts`, para ajustarlo tras hablar
  con escritoras.
- **Librerías:** `docx` para Word y `pdfmake` para PDF, las dos JS puro (sin Chromium).
- **Fuente del PDF: Liberation Serif 2.1.5**, licencia SIL OFL 1.1 (incluida junto a los archivos), con las medidas de
  Times New Roman. El DOCX pide "Times New Roman" y no la incrusta. Origen:
  [publicación oficial](https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5),
  `liberation-fonts-ttf-2.1.5.tar.gz`, SHA-256 `7191c669bf38899f73a2094ed00f7b800553364f90e2637010a69c0e268f25d0`.
- **Archivo en `bytea`:** sin otro servicio de almacenamiento, y la descarga pasa por la misma RLS que el texto.

## Topes

| Tope | Valor | Por qué |
|---|---|---|
| Vida del archivo | 24 horas | La base gratuita de Supabase es de 500 MB ([precios](https://supabase.com/pricing)) |
| Exportaciones por usuario | 20 por día (UTC) | Con 4 MB, unos 80 MB por cuenta y ventana como mucho |
| Tamaño del archivo | 4 MB; si se pasa, `file_too_large` sin reintentos | Vercel admite 4,5 MB en respuestas sin streaming ([límites](https://vercel.com/docs/functions/limitations)) |
| Párrafo más largo, solo PDF | 250 000 caracteres; con uno más, `paragraph_too_large` sin reintentos | Maquetarlo tarda el cuadrado de su largo (ver "Contenido extremo") |
| Elementos del libro, DOCX y PDF | 100 000; con uno más, `too_many_elements` sin reintentos | Cada uno ocupa memoria: con cientos de miles se agotan 2 GB (ver "Contenido extremo") |

El tope del párrafo se mira **antes** de convertir. 250 000 caracteres tardaron 10,5 s; el doble, 40 s; un millón, 160
s, más de la mitad de los 300 s de una función. Ningún párrafo de una novela se acerca (250 000 son decenas de miles de
palabras). El DOCX no lo tiene: tarda poco y lo maqueta Word. Se cuentan unidades de `String.length` (un emoji vale 2).

Otros límites de la plataforma (consultados el 2026-12-23): en Hobby, una función dura hasta 300 s y tiene 2 GB, y
`after()` comparte ese tiempo ([límites](https://vercel.com/docs/functions/limitations),
[duración](https://vercel.com/docs/functions/configuring-functions/duration)); Vercel Schedules, cada 15 minutos como
mínimo, con hasta 15 de margen y 5000 ejecuciones por periodo
([límites](https://vercel.com/docs/schedules/limits)).

## Medición

Libro sintético de 300 000 palabras (60 capítulos), con un vocabulario de 2268 palabras en español, en un equipo de
desarrollo con Windows y Node 22:

| Formato | Conversión | Memoria máxima del proceso | Archivo |
|---|---|---|---|
| DOCX | 0,6 s | 206 MB | 0,77 MB |
| PDF | 6,1 s | 338 MB | **4,31 MB** |

Tiempo y memoria quedan lejos de los límites. El tamaño del PDF no: **un libro de ese largo supera el tope** y falla con
`file_too_large`. En proporción caben unas 278 000 palabras en PDF. Con un texto muy repetitivo el mismo largo dio
3,41 MB, así que el peso depende del texto. Quitar el kerning apenas lo reducía (4,22 MB) y tardaba mucho más.

### Contenido extremo

Una sola secuencia de letras en el PDF, antes y después de acotarla:

| Letras seguidas | Antes | Después |
|---|---|---|
| 5000 | 0,76 s, 266 MB | 0,13 s, 95 MB |
| 10 000 | 2,80 s, 733 MB | 0,16 s, 100 MB |
| 20 000 | sin memoria (2 GB) | 0,29 s, 113 MB |
| 40 000 | no se probó | 0,40 s, 115 MB |

Un solo párrafo de palabras cortas crece con el cuadrado de su largo, de ahí el tope de 250 000:

| Caracteres en el párrafo | Tiempo | Memoria |
|---|---|---|
| 125 000 | 3,1 s | 143 MB |
| 250 000 | 10,5 s | 155 MB |
| 500 000 | 40 s | 179 MB |
| 1 000 000 | 160 s | 271 MB |

Una escena admite 2 MB; un párrafo así habría pasado de los 300 s (estimado, no medido). Con 64 000 tramos que alternan
cursiva fueron 26 s y 273 MB.

En el DOCX la memoria depende del total de elementos del libro (unos 6 o 7 KB cada uno), repartidos o no:

| Caso | DOCX | PDF |
|---|---|---|
| 200 000 saltos, en un párrafo o en 200 | 4,8 s, 1,2 GB | un párrafo de 125 000: 58 s, 320 MB |
| 400 000 saltos en un párrafo | 15,7 s, 2,1 GB | no se probó |
| 100 000 párrafos de una letra | 3,6 s, 769 MB | 3,6 s, 383 MB |
| 100 000 saltos en un párrafo | 2,4 s, 650 MB | 37,8 s, 276 MB |
| 100 000 tramos con marcas alternas, sin espacios | 3,1 s, 603 MB | 82,4 s, 325 MB |

De ahí el tope de **100 000 elementos por libro**, en los dos formatos y antes de convertir. Elemento es lo que el
conversor crea uno a uno: cada título de capítulo, párrafo y separador, cada tramo después del primero de su párrafo y
cada salto de línea. Un tope por párrafo no serviría para el DOCX. Un libro sintético de 300 000 palabras (6000
párrafos de tres tramos, 240 separadores y 60 capítulos) tiene 18 300: caben más de 5 veces. En el límite, lo peor
medido fueron 769 MB (DOCX) y 82,4 s (PDF).

## Límites conocidos

- El tope de párrafo no cubre un libro con **muchos** párrafos justo por debajo: el tiempo se suma, y unos 28 de 250 000
  caracteres de palabras corrientes pasarían de los 300 s (estimado). El proceso moriría, el rescate lo repetiría hasta
  3 intentos (`interrupted`) y mientras tanto cortaría también esa pasada del rescate. Fuera de Vercel ocuparía el
  servidor varios minutos.
- **Con chino o japonés se llega mucho antes:** se puede cortar tras casi cada carácter, y el tiempo depende de los
  puntos de corte. Un párrafo sin espacios de texto chino variado tardó en PDF 4,0 s con 31 250 caracteres, 11,7 s con
  62 500 y 43,6 s con 125 000 (176 MB). Uno de 250 000 tardaría unos 3 minutos (estimado, no medido): con dos se
  pasarían los 300 s.
- **Leer el libro no tiene tope.** Se cargan todas las escenas a la vez (2 MB cada una, sin máximo de escenas ni de
  capítulos) y los topes se miran después: un libro muy grande puede agotar la memoria al leer, en los dos formatos.
  Tampoco tiene tope la suma del texto (el de elementos no cuenta caracteres). El proceso moriría y el rescate lo
  repetiría, como arriba.
- Los topes son por trabajo: **dos conversiones a la vez en la misma instancia** suman su memoria y su tiempo de CPU.
- En el PDF, una secuencia de 30 o más caracteres sin espacios (una dirección web, por ejemplo) puede pasar de línea en
  un punto que no es el natural.
- En el PDF, tras 30 o más espacios seguidos la línea siguiente puede empezar desplazada, sin perder texto.
- Un bloque desconocido que no sea de los habituales de TipTap, metido junto a texto directo, sale pegado a él.
- Un PDF de más de unas 278 000 palabras no se puede exportar; el DOCX sí.
- El PDF no muestra los caracteres que Liberation Serif no tiene (emojis, chino).
- La conversión ocupa la CPU: mientras dura, las demás peticiones de la misma instancia esperan.
- Si `after()` se corta, el trabajo espera al rescate: 10 minutos de atasco más hasta 15 del schedule, más su margen.
  Un intento fallido también espera a la siguiente pasada, o a que se vuelva a pedir.
- El tope de tamaño actúa después de convertir: un libro enorme gasta el tiempo antes de fallar.
- No se probó en Vercel: la salida `standalone` local incluye la fuente y genera los dos archivos.

## Interfaz (SW-14)

Código: `src/lib/exports/`, `src/components/editor/Export*.tsx`, `src/i18n/export-errors.ts`, `apiDownload`. Sin cambios
en el backend.

- **Solo en el editor.** «Exportar» está en la barra; en pantallas estrechas, dentro de «Opciones». El diálogo es un
  `<dialog>` modal. Como bloquea la página, con él cerrado el botón indica que hay una en curso y al terminar sale un
  aviso que no quita el foco del texto (espera si está el de «Deshacer»).
- **Guardar antes.** Se exporta lo que hay en el servidor y el editor guarda con pausa, así que antes de pedirla se
  guarda lo pendiente de esa pestaña (texto, títulos y cambios de estructura). Si no se puede, la persona elige entre
  cancelar y exportar sin esos cambios. Cerrar el diálogo no cancela nada: se cierra para seguir escribiendo, y lo que
  se escriba después de pedirla no se espera. Si algo sale mal con él cerrado, un aviso lo dice sin abrirlo.
- **Idioma elegible** (por defecto el de la interfaz) y **autor desmarcado**, con el nombre de la cuenta a la vista.
- **Seguimiento:** cada 3 s durante 2 minutos; luego avisa de que tarda y consulta cada 15 s hasta los 30 minutos,
  donde se detiene con «Comprobar ahora». Con la pestaña oculta no consulta. Los plazos cuentan desde que la página la
  sigue, no desde la hora del servidor. Un fallo de red al consultar no es una exportación fallida.
- **Se muestra la última de cada formato**, y la anterior descargable si la última falló. Al recargar salen de la lista
  del libro; solo se avisa de las que se vieron en curso o se pidieron en esa página.
- **Pedir sin repetir:** con las mismas opciones en curso no se pide otra. Si la respuesta del `POST` se pierde, antes
  de repetir se mira la lista: la creada se sigue si está en curso; si ya terminó, se pide otra, porque el texto pudo
  cambiar. Sin la lista no se pide.
- **Descarga con `fetch`:** así un 410 o un 404 (la limpieza ya la borró) se explican en la página, sin abrir otra.
- **Tope diario:** se dice la hora local desde la que se puede volver a exportar, no los minutos.
- **Libro vacío:** se avisa y se deja. **PDF:** aviso fijo sobre emojis y alfabetos; detectarlos pediría lógica nueva.
- **Demo:** exporta con los mismos topes.

Límites: no se detecta el texto sin guardar de **otras pestañas**. Si ya hay una igual **en curso**, se sigue esa
aunque después se haya guardado texto (el servidor hace lo mismo).

## Preguntas probables en una entrevista

- **¿Por qué una tabla como cola y no un servicio de colas?** El volumen es mínimo, Postgres ya está, y
  `SKIP LOCKED` resuelve el reparto. Una pieza menos que desplegar. A cambio, los reintentos y el rescate son míos.
- **¿Qué hace `SKIP LOCKED`?** Al bloquear filas, se salta las que otra transacción ya bloqueó en vez de esperarlas.
- **¿Y si el proceso muere a mitad?** El trabajo queda en `processing`; pasado el plazo otro lo recupera. El número de
  intento evita que el primero, si solo iba lento, sobrescriba el resultado.
- **¿Cómo procesa trabajos de todos sin romper la RLS?** Con permisos por columna: el rol de la app ve que hay un
  trabajo y de quién es, y para tocar el contenido adopta la identidad del dueño.
- **¿Por qué el límite se suma en la misma transacción?** Para que un trabajo rechazado no quede creado, sin pedir una
  segunda conexión al pool mientras se tiene una abierta.
