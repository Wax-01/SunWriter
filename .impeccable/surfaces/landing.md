---
version: 1
slug: "landing"
primary_target: "src/components/landing/LandingContent.tsx"
related_targets: ["src/app/[lang]/(landing)/page.tsx", "src/components/landing/landing.css", "src/components/landing/LandingBar.tsx", "src/components/landing/LandingFooter.tsx", "src/components/demo/DemoButton.tsx"]
---

# Landing

Brief aprobado por el usuario el 2026-12-24 (`/impeccable shape landing`). El contexto de producto está en `PRODUCT.md` y los colores, letras y reglas en `DESIGN.md`; aquí va solo lo de esta página.

Lo marcado como **(propuesta)** lo sugirió Claude y quedó aprobado con el brief. Es lo más flexible si al construir la página hace falta ajustar algo.

El 2026-12-28 el usuario eligió la composición **«Libro»** entre tres variantes. El mismo día decidió que **la identidad de la app es el verde de las plantas** y eligió los colores verdes de la landing. Las secciones de abajo ya describen las dos cosas.

## Modo y audiencia

- **Modo: Persuade.** Quien llega decide si SunWriter es un buen sitio para su obra.
- **Principal:** novelistas que hoy escriben en Word o Google Docs y buscan algo tranquilo y ordenado.
- **Secundario:** reclutadores que llegan desde el README o el vídeo y quieren ver la app en pocos minutos.

## Resultado

- **Mensaje (del usuario):** un lugar tranquilo y sencillo para escribir, con todo lo necesario, que te apoya mientras creas tus obras. Las menciones con `@` **no** son el centro: son una parte más de la gestión de la obra.
- **Acción principal: «Crear cuenta»**. «Probar la demo» es secundaria, pero visible desde el principio. «Ingresar» va en la barra.
- **Éxito:** quien visita la página sabe qué es SunWriter sin desplazarse y encuentra cómo empezar al principio y al final.

## Dirección elegida: «Un día de escritura»

La página recorre un día al desplazarse. La luz cambia y cada momento presenta una forma en que la app acompaña al autor. El color de cada sección ocupa todo el ancho. Con el tema oscuro el recorrido va del anochecer a las 3 de la mañana: mismos textos, con otros fondos, iconos y capturas.

Cada momento empieza con un separador como el de un libro y el icono de su hora: en claro, amanecer (junto al nombre), sol, atardecer en el mar y luna; en oscuro, atardecer, luna, luna con estrellas y lámpara.

| Momento | Ilustración (propuesta) | Qué cuenta | Fondo claro | Fondo oscuro |
|---|---|---|---|---|
| 1. Mañana | Campo de girasoles con el sol bajo | Qué es SunWriter y cómo empezar | `#ffffff` | `#141414` |
| 2. Tarde | Mesa junto a una ventana, con libros y notas | Ordenar la obra: capítulos, escenas, fichas y escaletas | `#eff5ee` | `#0f0f0f` |
| 3. Atardecer | El mar en calma bajo un cielo naranja | Lo que SunWriter cuida por el autor | `#dfecdc` | `#0a0a0a` |
| 4. Noche | El faro blanco y rojo, encendido | El cierre: título, «Crear cuenta», la demo y el nombre junto a «SW» | `#0a0a0a` | `#000000` |

- **Momento central:** el paso del atardecer a la noche, cuando se enciende el faro y vuelve a aparecer «Crear cuenta».
- **Ilustración:** acuarela con tinta, original. Las cuatro escenas comparten horizonte, trazo y grano para leerse como un mismo lugar.
- **Letras:** títulos en Sofia Sans Extra Condensed en mayúsculas y texto en Sofia Sans, como la app.
- **Color:** el verde manda en los títulos, los botones y los enlaces; el fondo va del blanco al negro. En claro, texto `#13231a`, secundario `#34483b` y verde `#187a3c` (`#156d35` en el atardecer). En la noche y con el tema oscuro, texto `#f0f5ef` y verde `#7fd46b`, con títulos `#7ddb6a`. Unos títulos van en verde y otros en el color del texto, para que el verde destaque. `landing.test.ts` comprueba el contraste.
- **Ilustraciones y verde:** las cuatro escenas se propusieron con los colores de Girasol; hay que revisarlas con esta identidad antes de encargarlas.
- **La madera no se usa** como paleta (propuesta): los cuatro momentos ya cubren el color. Puede aparecer en la mesa de la ilustración de la tarde.

## Contenido por sección

Los textos en español (propuesta) están aprobados con el brief. La versión en inglés se redacta al implementar, no se traduce palabra por palabra.

1. **Mañana**
   - Título: «Un lugar tranquilo para escribir tu historia».
   - Texto: «Capítulos, escenas, personajes y lugares en un solo sitio. Tú escribes; SunWriter mantiene la obra en orden».
   - Botones: «Crear cuenta» y «Probar la demo», con la nota «La demo dura 24 horas y no pide registro».
2. **Tarde**
   - Título: «Toda tu obra, en su sitio».
   - Lista que el visitante puede reordenar: reordenar capítulos y escenas; fichas de personajes y lugares con campos propios; en qué escenas aparece cada uno; escaleta. Al pulsar una se abre su ficha con una explicación corta y «Probar la demo». El orden no se guarda.
   - **Escaleta, marcada como «Próximamente»** (decisión del usuario). Sin fecha, sin captura, sin demo y sin detallar cómo funcionará: su diseño está pendiente de la entrevista.
3. **Atardecer**
   - Título: «Tú escribes, SunWriter cuida el resto».
   - Índice de libro: una fila por función, con icono y nombre a un lado y la frase al otro, separadas por líneas finas: guardado automático, papelera de 7 días, privacidad, verificación en dos pasos opcional, exportar a Word o PDF y búsqueda.
4. **Noche**
   - Título: «Tu historia te espera».
   - Botones «Crear cuenta» y «Probar la demo», con la nota de la demo. Debajo, «SunWriter» junto a «SW».

**Prueba real:** capturas de la app con el libro de ejemplo de la demo, hechas con el estilo Jardín (2026-12-28). Al menos una del editor en la primera o la segunda sección (propuesta).

**No se puede afirmar:**
- usuarios, testimonios, métricas, premios ni precios;
- sagas o historial de versiones como funciones disponibles: aún no tienen pantallas;
- cifrado de los textos, trabajo sin conexión, colaboración ni app móvil;
- «nunca pierdes nada» como garantía absoluta;
- que la demo se puede convertir en cuenta: su contenido no se traslada.

## Distribución e interacción

- **Primera pantalla:** portada de libro, centrada: nombre, icono de la hora, título, texto y botones, con la captura del editor debajo. En escritorio y en móvil, «Crear cuenta» se ve sin desplazarse. La acuarela, cuando exista, no puede restar calma al texto.
- **Barra:** propia de la landing, con el nombre, un solo botón de claro u oscuro e «Ingresar». Sin elección manda el sistema.
- **Pie:** «Acerca de» con un texto breve, el idioma, y Términos, Privacidad, Cookies y Contacto como texto, sin enlace hasta que existan.
- **Secciones:** todas centradas, como las páginas de un libro. La tarde lleva la lista reordenable y, debajo, la captura de fichas; el atardecer, el índice; la noche, el cierre con «SW» iluminado.
- **Texto e imagen:** el texto va siempre sobre color plano o una zona casi lisa, nunca sobre detalle pintado. El contraste se vuelve a medir sobre la imagen final.
- **Movimiento (propuesta):** el faro se enciende una vez. La franja gradual solo está entre el atardecer y la noche, en claro. Nada bloquea ni secuestra el desplazamiento. Con `prefers-reduced-motion`, todo aparece en su estado final.
- **Móvil:** una columna, con la ilustración recortada para ese formato y no solo reducida.
- **Modo oscuro:** recorrido nocturno, del anochecer a las 3, cada momento más oscuro que el anterior. El estilo elegido en la app no afecta a la landing.

## Estados

- **Con sesión completa:** se redirige a `/[lang]/projects`, como ahora.
- **Demo:** se conserva todo lo que ya resuelve `DemoButton`: preparando, límite de demos por conexión, sin conexión y sesión ya iniciada. Sus mensajes deben leerse sobre los cuatro fondos.
- **Imágenes sin cargar o sin JavaScript:** el color de fondo, el texto y los enlaces siguen funcionando.
- **Textos en inglés y español:** los títulos admiten distinta longitud sin desbordarse, desde 320px de ancho.

## Alcance

- **Entra:** la página `/[lang]`, sus textos en ambos idiomas, las cuatro ilustraciones y las capturas.
- **No entra:** registro, ingreso, biblioteca, editor, precios, blog ni analítica. Tampoco el selector de temas.
- **Orden:** primero se aplican Jardín y las letras a la app. La landing depende de esos tokens y de capturas actualizadas.

## Restricciones

- WCAG 2.2 AA: un solo `h1`, orden de encabezados correcto, uso con teclado y texto alternativo (vacío si la imagen es decorativa).
- Next.js con cambios respecto a versiones conocidas: leer `node_modules/next/dist/docs/` antes de escribir código.
- Despliegue en el plan gratuito de Vercel: imágenes optimizadas y con dimensiones fijas para que la página no salte al cargar.
- Nada de `Referencia/` se incluye tal cual. Se evita también lo genérico: crema, serifa grande y terracota.

## Decisiones abiertas

- **Logo:** no hay uno definitivo. «SunWriter» y «SW» en `Referencia/` son pruebas de concepto y el icono de la aplicación va a cambiar. Mientras tanto, el nombre se escribe con la letra de los títulos.
- **Herramienta para las ilustraciones** y quién las crea. Bloquea la versión final, no la estructura.
- **Textos en inglés:** redactarlos y aprobarlos.
