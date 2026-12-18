# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Principal: novelistas**, incluidas las sagas de varios libros, tanto profesionales como aficionados. Escriben sobre todo **en el ordenador y en sesiones largas**; el móvil es secundario.
  Su trabajo: escribir y ordenar un manuscrito sin perder el hilo de sus personajes y lugares.
- **También: quien escribe otra ficción** (relato, fanfic). Usa las mismas funciones, pero no guía las decisiones.
- **No es para escritura académica** (tesis, artículos): sus funciones (personajes, lugares, escenas, sagas) son de ficción.
- **Secundario: reclutadores.** SunWriter es un proyecto de portafolio. Un reclutador debe poder entrar con un usuario de demo temporal, entender qué hace la app y probarla en pocos minutos.

## Product Purpose

SunWriter es una app web para escribir ficción. El manuscrito se organiza en proyectos, capítulos y escenas, y el mundo de la historia (personajes y lugares) vive en fichas conectadas con el texto.

Éxito: quien escribe puede trabajar horas seguidas sin perder texto y saber en todo momento dónde aparece cada personaje o lugar. Un reclutador entiende el valor y la calidad técnica en una demo corta.

## Positioning

Lo que la distingue de escribir en Word o Google Docs:

1. **Fichas ligadas al texto.** Las menciones conectan personajes y lugares con las escenas, así que la app puede responder "¿en qué escenas aparece este personaje?". Al renombrar una ficha, el cambio se refleja en todas las escenas.
2. **Privacidad y seguridad.** Solo el autor ve sus manuscritos: autenticación propia con 2FA opcional, RLS en la base de datos y ningún perfil público.

Las sagas y la escaleta existen o están previstas, pero el usuario no las eligió como centrales para el posicionamiento.

## Operating Context

- Escritura larga en el navegador de un ordenador, con autoguardado continuo.
- Una entrevista con una escritora sigue pendiente. De ella dependen la escaleta y varias decisiones de las fichas (ver `docs/PLAN.md`, "Guía para la entrevista").
- El manuscrito sale de la app exportado a Word o PDF, por ejemplo para editoriales o concursos.
- Los reclutadores llegan desde el README del repositorio, desde un vídeo demo de 2 a 3 minutos y desde la demo desplegada.

## Capabilities and Constraints

Estado al 2026-12-18. La fuente de verdad es `docs/PLAN.md`; las decisiones técnicas están en `docs/adr/`.

- **Hecho (backend, sin UI):** cuentas con autenticación propia y 2FA TOTP opcional con códigos de respaldo; proyectos, capítulos y escenas con orden, autoguardado con bloqueo optimista e historial de versiones; sagas (carpetas de libros ordenados que comparten fichas); fichas de personaje y de lugar con plantilla de campos propia de cada autor.
- **Pendiente:** el editor TipTap y toda la interfaz; las menciones con `@` y la sincronización `scene_entities`; la búsqueda por texto de apariciones; la escaleta (después de la entrevista); la exportación DOCX/PDF mediante una cola de trabajos; el despliegue.
- **Idioma de la interfaz:** español e inglés desde el inicio.
- **Personalizable por quien escribe:** la distribución de la ventana (paneles y su disposición) y la paleta de color, con varias paletas para elegir. Los detalles se definen función a función.
- **Restricciones técnicas:** Vercel en el plan gratuito y Supabase solo como base de datos Postgres. No hay recuperación de contraseña ni verificación de correo, porque requerirían enviar emails.
- **Terminología:** proyecto (= libro), capítulo, escena, saga, ficha (personaje o lugar), plantilla, mención, escaleta.
- **Sin decidir:** los campos y las relaciones de la ficha de lugar; los alias o apodos; si las sagas son de un nivel o anidadas; qué pasa con las fichas de saga al borrar la saga; cuántas versiones del historial conservar; el diseño completo de la escaleta.

## Brand Commitments

- Nombre: **SunWriter**.
- **La escritura es arte.** La marca es artística y viva, no la de una herramienta de oficina. La landing puede ser muy expresiva; la app, viva pero al servicio del texto.
- **Lo contrario de Scrivener:** nada de aspecto retro, y nada de muchas funciones que se ven igual de planas, sin jerarquía, y que no explican para qué sirven.
- Todavía no hay logo, voz de marca ni activos visuales; los SVG de `public/` son los de ejemplo de Next.js. La dirección visual la decide el autor del proyecto.
- Las referencias visuales de terceros viven en `Referencia/`, ignorada por git: sirven de inspiración y nunca se incluyen en el producto.

## Evidence on Hand

- Documentación técnica real: `docs/PLAN.md` y los ADR de `docs/adr/` (0001–0005).
- Pruebas automáticas del backend, incluidas las pruebas de aislamiento RLS y los vectores TOTP del RFC 6238.
- **No hay** usuarios, testimonios, métricas de uso, capturas ni resultados de la entrevista. No deben inventarse.

## Product Principles

1. **El texto del autor nunca se pierde.** Autoguardado, historial y bloqueo optimista. Los valores de un campo borrado de la plantilla se conservan.
2. **Las fichas sirven a la escritura.** El mundo de la historia se consulta y se enlaza desde el texto, sin sacar al autor de la escena.
3. **Privado por defecto.** Cada manuscrito es solo de su autor; la seguridad es parte del producto, no un añadido.
4. **Hecho para escribir horas en el ordenador.** La experiencia principal se optimiza para sesiones largas de escritorio.
5. **Pocas funciones, cada una clara.** Mejor menos y bien ordenadas que muchas sin jerarquía; cada función deja claro para qué sirve.
6. **Se entiende en minutos.** Un usuario nuevo, o un reclutador con la demo, debe captar qué hace la app sin explicaciones externas.

## Accessibility & Inclusion

- Objetivo: **WCAG 2.2 AA**. Incluye contraste suficiente, uso completo con teclado (también en el editor y al reordenar con arrastrar y soltar) y etiquetas para lectores de pantalla.
- Interfaz bilingüe (español e inglés), con el atributo `lang` correcto en cada idioma.
