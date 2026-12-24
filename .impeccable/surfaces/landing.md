---
version: 1
slug: "landing"
primary_target: "src/app/[lang]/(site)/page.tsx"
related_targets: ["src/components/SiteShell.tsx", "src/components/AppBar.tsx", "src/components/demo/DemoButton.tsx"]
---

# Landing

Brief aprobado por el usuario el 2026-12-24 (`/impeccable shape landing`). El contexto de producto está en `PRODUCT.md` y los colores, letras y reglas en `DESIGN.md`; aquí va solo lo de esta página.

Lo marcado como **(propuesta)** lo sugirió Claude y quedó aprobado con el brief. Es lo más flexible si al construir la página hace falta ajustar algo.

## Modo y audiencia

- **Modo: Persuade.** Quien llega decide si SunWriter es un buen sitio para su obra.
- **Principal:** novelistas que hoy escriben en Word o Google Docs y buscan algo tranquilo y ordenado.
- **Secundario:** reclutadores que llegan desde el README o el vídeo y quieren ver la app en pocos minutos.

## Resultado

- **Mensaje (del usuario):** un lugar tranquilo y sencillo para escribir, con todo lo necesario, que te apoya mientras creas tus obras. Las menciones con `@` **no** son el centro: son una parte más de la gestión de la obra.
- **Acción principal: «Crear cuenta»**. «Probar la demo» es secundaria, pero visible desde el principio. «Ingresar» va en la barra.
- **Éxito:** quien visita la página sabe qué es SunWriter sin desplazarse y encuentra cómo empezar al principio y al final.

## Dirección elegida: «Un día de escritura»

La página recorre un día al desplazarse. La luz cambia y cada momento presenta una forma en que la app acompaña al autor. El color de cada sección ocupa todo el ancho.

| Momento | Ilustración (propuesta) | Qué cuenta | Fondo (propuesta) |
|---|---|---|---|
| 1. Mañana | Campo de girasoles con el sol bajo | Qué es SunWriter y cómo empezar | `#fff3dc` |
| 2. Tarde | Mesa junto a una ventana, con libros y notas | Ordenar la obra: capítulos, escenas, fichas y búsqueda | `#fbdda8` |
| 3. Atardecer | El mar en calma bajo un cielo naranja | El texto está a salvo y es solo tuyo | `#fbdcc2` |
| 4. Noche | El faro blanco y rojo, encendido | Exportar la obra terminada y crear la cuenta | `#0f1922` |

- **Momento central:** el paso del atardecer a la noche, cuando se enciende el faro y vuelve a aparecer «Crear cuenta».
- **Ilustración:** acuarela con tinta, original. Las cuatro escenas comparten horizonte, trazo y grano para leerse como un mismo lugar.
- **Letras:** títulos en Sofia Sans Extra Condensed en mayúsculas y texto en Sofia Sans, como la app.
- **Color de los textos:** en los tres primeros momentos, texto `#26221f`, secundario `#5d5046` y acento `#1f5e8c`. En la noche, `#eeebe4`, `#b4c0c9` y `#93c5e8`. Todos cumplen 4,5:1 sobre el color plano de su fondo.
- **La madera no se usa** como paleta (propuesta): los cuatro momentos ya cubren el color. Puede aparecer en la mesa de la ilustración de la tarde.

## Contenido por sección

Los textos en español (propuesta) están aprobados con el brief. La versión en inglés se redacta al implementar, no se traduce palabra por palabra.

1. **Mañana**
   - Título: «Un lugar tranquilo para escribir tu historia».
   - Texto: «Capítulos, escenas, personajes y lugares en un solo sitio. Tú escribes; SunWriter mantiene la obra en orden».
   - Botones: «Crear cuenta» y «Probar la demo», con la nota «La demo dura 24 horas y no pide registro».
2. **Tarde**
   - Título: «Toda tu obra, en su sitio».
   - Capítulos y escenas que se reordenan; fichas de personajes y lugares con los campos que elija el autor; en qué escenas aparece cada uno; búsqueda en todo el libro.
   - **Escaleta, marcada como «Próximamente»** (decisión del usuario). Sin fecha, sin captura y sin detallar cómo funcionará: su diseño está pendiente de la entrevista.
3. **Atardecer**
   - Título: «Escribe sin pensar en guardar».
   - Autoguardado, papelera de 7 días, manuscritos que solo ve su autor y verificación en dos pasos opcional.
4. **Noche**
   - Título: «Tu historia te espera».
   - Exportar el libro a Word o PDF. Botón «Crear cuenta» y enlace a la demo.

**Prueba real:** capturas de la app con el libro de ejemplo de la demo, hechas **después** de aplicar Girasol. Al menos una del editor en la primera o la segunda sección (propuesta).

**No se puede afirmar:**
- usuarios, testimonios, métricas, premios ni precios;
- sagas o historial de versiones como funciones disponibles: aún no tienen pantallas;
- cifrado de los textos, trabajo sin conexión, colaboración ni app móvil;
- «nunca pierdes nada» como garantía absoluta;
- que la demo se puede convertir en cuenta: su contenido no se traslada.

## Distribución e interacción

- **Primera pantalla (propuesta):** título, texto y botones a la izquierda sobre una zona tranquila de la acuarela; los girasoles crecen por la derecha y el borde inferior. En escritorio y en móvil, «Crear cuenta» se ve sin desplazarse.
- **Barra:** la general, con idioma, tema y «Ingresar». `AppBar` no tiene hoy ese enlace; se añade solo en la landing.
- **Secciones:** alternan la composición; no se repite la misma cuadrícula de tarjetas con icono, título y texto.
- **Texto e imagen:** el texto va siempre sobre color plano o una zona casi lisa, nunca sobre detalle pintado. El contraste se vuelve a medir sobre la imagen final.
- **Movimiento (propuesta):** la luz cambia entre secciones y el faro se enciende una vez. Nada bloquea ni secuestra el desplazamiento. Con `prefers-reduced-motion`, todo aparece en su estado final.
- **Móvil:** una columna, con la ilustración recortada para ese formato y no solo reducida.
- **Modo oscuro (propuesta):** los cuatro momentos conservan sus colores en ambos modos, porque el recorrido es la idea de la página. La barra sigue el tema elegido.

## Estados

- **Con sesión completa:** se redirige a `/[lang]/projects`, como ahora.
- **Demo:** se conserva todo lo que ya resuelve `DemoButton`: preparando, límite de demos por conexión, sin conexión y sesión ya iniciada. Sus mensajes deben leerse sobre los cuatro fondos.
- **Imágenes sin cargar o sin JavaScript:** el color de fondo, el texto y los enlaces siguen funcionando.
- **Textos en inglés y español:** los títulos admiten distinta longitud sin desbordarse, desde 320px de ancho.

## Alcance

- **Entra:** la página `/[lang]`, sus textos en ambos idiomas, las cuatro ilustraciones y las capturas.
- **No entra:** registro, ingreso, biblioteca, editor, precios, blog ni analítica. Tampoco el selector de temas.
- **Orden:** primero se aplican Girasol y las letras a la app. La landing depende de esos tokens y de capturas actualizadas.

## Restricciones

- WCAG 2.2 AA: un solo `h1`, orden de encabezados correcto, uso con teclado y texto alternativo (vacío si la imagen es decorativa).
- Next.js con cambios respecto a versiones conocidas: leer `node_modules/next/dist/docs/` antes de escribir código.
- Despliegue en el plan gratuito de Vercel: imágenes optimizadas y con dimensiones fijas para que la página no salte al cargar.
- Nada de `Referencia/` se incluye tal cual. Se evita también lo genérico: crema, serifa grande y terracota.

## Decisiones abiertas

- **Logo:** no hay uno definitivo. «SunWriter» y «SW» en `Referencia/` son pruebas de concepto y el icono de la aplicación va a cambiar. Mientras tanto, el nombre se escribe con la letra de los títulos.
- **Herramienta para las ilustraciones** y quién las crea. Bloquea la versión final, no la estructura.
- **Textos en inglés:** redactarlos y aprobarlos.
