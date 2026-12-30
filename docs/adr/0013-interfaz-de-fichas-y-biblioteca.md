# ADR 0013 — Interfaz de las fichas, las plantillas y la biblioteca desplegable

- **Estado:** aceptada (2026-12-24)
- **Código:** `src/app/[lang]/(site)/projects/`, `(site)/templates/`, `src/components/entities/`,
  `src/components/library/`, `src/lib/entities/`, `src/lib/library/`.
- **Contexto:** el backend ya existía (ADR 0004, 0005 y 0006). Sin cambios en el backend ni migraciones.
- **Cambios (SW-27, ADR 0020):** `?kind=` pasa a `?group=`; `/templates/[kind]` se sustituye por
  `/projects/[projectId]/groups`; los valores de campos quitados se muestran con su nombre; todos los campos son
  editables. El guardado, los conflictos y el pegado de campos siguen como aquí.

## Rutas

- `/[lang]/projects/[projectId]/entities` (lista, con el filtro en `?kind=`), `/new` (alta) y `/[entityId]` (ficha). La
  pantalla es por libro: las fichas de la saga se ven y se editan desde cualquiera de sus libros, con un aviso.
- Una ficha que no es del libro ni de su saga es «no encontrado» en la ruta de ese libro, igual que un libro ajeno.
- `/[lang]/templates/[kind]`: la plantilla es del autor, no de un libro. Es ruta protegida.

## Guardado y conflictos

- Guardado con botón. Se envían solo los campos cambiados, con `baseVersion`; en `extra`, solo las keys tocadas.
- Ante un 409 se lee la ficha guardada, lo escrito sigue en el formulario y se comparan los campos que difieren:
  «Guardar lo mío» o «Usar lo guardado» (con confirmación). Como solo viaja lo cambiado, lo demás se respeta.
- Sin respuesta (corte de red), se vuelve a leer: si ya tiene lo escrito se da por guardado; si no, se elige como en un
  conflicto, avisando de que no se sabe si se guardó.
- La ficha y la plantilla se vuelven a pedir al volver a la pestaña. Lo escrito se conserva.
- Los valores de campos quitados de la plantilla se ven aparte, de solo lectura, para copiar o borrar (el borrado se
  envía al guardar y antes se puede deshacer). No se muestra su nombre antiguo: la API no lo guarda.
- Si el campo desaparece mientras se escribía en él, ese texto no se puede guardar: se enseña como «sin guardar», junto
  al valor guardado, y «Guardar» avisa de que sigue pendiente. No entra en la comparación de un conflicto ni lo descarta
  «Usar lo guardado». Solo se pierde si se borra y se guarda o se sale de la página.
- En la plantilla, ante un 409 los cambios propios se vuelven a aplicar sobre la versión guardada y se revisan antes de
  guardar. Los cambios sobre un campo que el otro quitó se pierden y se avisa de cuáles.

## Pegar varios campos en la plantilla

- Un cuadro en la misma pantalla, solo en la interfaz: el servidor ya recibe la lista completa. La lista editable de
  siempre sirve para corregir, y nada se guarda hasta pulsar «Guardar».
- Las líneas y los tabuladores separan siempre; las comas, solo si hay una única línea sin tabuladores, porque pueden ser
  parte del nombre. Los espacios nunca separan. Se quitan viñetas, numeración («1.», «1)») y los dos puntos finales.
- Lo pegado entra como «Texto largo». Los repetidos, los de más de 100 caracteres y los que pasan de 50 se quedan en el
  cuadro con su motivo.
- Los que coinciden con un campo básico se agregan; se avisa en la vista previa y después de agregar. Se comparan solo en el idioma activo.

## Biblioteca

- Cada libro se despliega con un botón aparte del enlace que lo abre. Capítulos y fichas se piden al desplegar, por
  separado: si una lista falla, la otra se ve.
- Los capítulos salen de la estructura del libro, que no trae el texto.
- Los accesos a fichas abren otra pestaña y lo dicen en su nombre accesible; los capítulos, la misma.
- «Nuevo capítulo» son dos peticiones (capítulo y escena). Si falla la escena, el capítulo se queda con «Crear la
  escena». Si no se sabe si algo se creó, se vuelve a leer la lista antes de permitir repetir. Una ruta que cree los dos
  a la vez se descartó por ahora.

## Volver y vista de proyectos (SW-22)

- Las páginas de fichas, plantillas y Cuenta vuelven con un mismo componente (`BackLink`): un enlace con aspecto de botón,
  flecha y el destino en el texto, que avisa de los cambios sin guardar donde los hay. La barra del editor, la papelera,
  la búsqueda y el aviso del alta de ficha no cambian.
- La biblioteca se ve en filas (inicial) o en recuadros. La elección es la preferencia `projectsView`, sin migración, y se
  lee en el servidor, sin parpadeo. El cambio se ve al momento; si no se guarda, la vista se queda y se muestra el error.
- Los recuadros son una excepción aceptada a la regla de no usar rejillas de tarjetas: es una vista opcional y muestran lo
  mismo que la fila. Uno desplegado ocupa todo el ancho, así que puede quedar un hueco en la fila anterior.

## Límites conocidos

- El aviso de cambios sin guardar cubre cerrar, recargar y los enlaces de la app. El botón «atrás» del navegador no se
  puede frenar de forma fiable en Next: la página suele conservar lo escrito al volver, pero no siempre.
- El aviso de envío demasiado grande (64 KB) pide guardar por partes: no se parte el envío solo.
- No se puede mover una ficha a la saga ni convertir sus menciones en texto al borrarla.
