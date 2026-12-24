# ADR 0017 — Criterios para las pruebas

- **Estado:** aceptada (2026-12-24)
- **Código:** `vitest.config.mts`, `src/**/*.test.ts`, `.github/workflows/ci.yml`.
- **Contexto:** se revisaron las pruebas existentes para quitar repeticiones. Había pocas. Este ADR fija cómo decidir
  qué prueba se escribe, cuál se quita y qué hace falta demostrar para quitarla. No cambia la configuración de Vitest,
  el CI ni el código de producción.

## Qué se prueba y en qué capa

| Capa | Proyecto | Qué le toca |
|---|---|---|
| Función pura | `unit` | Reglas, validación y todos sus casos límite |
| Servicio | `integration` | Lo que depende de Postgres: transacciones, concurrencia, restricciones, RLS |
| HTTP | `integration` | Códigos de estado, cabeceras, CSRF, sesión, forma de la respuesta y aislamiento de la ruta |
| Cliente de la API | `unit` | Ruta, método, cuerpo y lo que se hace con la respuesta |

Cada caso de validación se prueba una vez, en la capa más baja que la tiene. Arriba basta con comprobar que la capa
está conectada. Un código común no necesita una fila por cada estado si todas recorren la misma línea.

## Qué no se prueba

- **Lo que garantiza el tipo.** Si `npm run typecheck` ya lo impide, no se repite en una prueba (por ejemplo, que los
  dos diccionarios tengan las mismas claves).
- **Cifras de contenido.** Cuántos capítulos o palabras tiene el contenido de ejemplo es editorial. Si una prueba
  necesita la cifra, la deriva del contenido.
- **Redacciones.** Se comprueba el `code` del error o la parte del mensaje que importa, no la frase completa. Se
  exceptúan los casos en que el texto es la única forma de observar el comportamiento (plurales, redondeos).

## Cuándo se repite a propósito

- **Aislamiento:** cada ruta conserva su prueba de que otro usuario no ve ni toca datos ajenos, aunque el servicio y la
  RLS ya lo prueben. Un fallo en el cableado de una ruta no lo detecta la prueba de otra capa.
- **Capas de defensa distintas:** validación en el servicio, restricción en la base y código HTTP fallan por motivos
  diferentes.

## Qué está protegido

Lo que cubre seguridad, RLS, autenticación, 2FA, límites o pérdida de datos. Una prueba protegida solo se fusiona o se
elimina si otra que queda comprueba lo mismo. Ante la duda, se quedan las dos.

Para demostrar la equivalencia:

1. Comparar caso por caso: mismas operaciones, mismos datos relevantes y una comprobación igual o más fuerte.
2. Romper a propósito, con un cambio mínimo, la condición del código de producción.
3. Ver fallar la prueba que queda, por ese motivo.
4. Revertir el cambio y confirmar que no queda ninguna modificación en el código de producción.

El título de una prueba no basta como evidencia: hay que leer qué ejecuta y qué comprueba.

## Consecuencias aceptadas

`npm test` por sí solo detecta menos que antes. El CI corre además `npm run typecheck`, que cubre los dos primeros
puntos.

- Una clave que falte o sobre en un diccionario solo la detecta `typecheck`.
- Quitar `light` de los modos o `serif` de las letras de la hoja no hace fallar ninguna prueba: son los valores por
  defecto, y un valor inválido se lee como el de por defecto. Solo lo detecta `typecheck`.
- Nada comprueba las cifras del contenido de la demo (capítulos, escenas, fichas y palabras por escena). El
  [ADR 0009](0009-demo-y-mantenimiento.md) las documenta, y pueden dejar de coincidir sin aviso.
