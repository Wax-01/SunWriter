# ADR 0015 — Interfaz de la demo y del segundo factor

- **Estado:** aceptada (2026-12-24).
- **Código:** `src/app/[lang]/(site)/`, `src/components/{auth,demo,account}/`, `src/lib/auth/`, `src/lib/demo/`,
  `src/proxy.ts`.
- **Contexto:** el backend ya existía (ADR 0001 y 0009). Sin cambios en el backend ni migraciones. Sin dirección
  visual (ADR 0007).

## Volver a la página pedida

- El proxy y las páginas protegidas mandan al ingreso con `?next=`, y tras ingresar se vuelve ahí; sin él, a la
  biblioteca. También sin 2FA.
- Solo se acepta una ruta propia, con `/es` o `/en`, que exija sesión. Se descartan `//`, `\`, los esquemas, otros
  orígenes y lo que cambie al interpretar la URL: ante la duda, la biblioteca. Así no sirve para mandar a otro sitio.

## Ingreso en dos pasos

- Una máquina de estados pura (`login-flow.ts`): contraseña → segundo paso → dentro. Un código incorrecto o repetido,
  el límite de intentos y la falta de red se quedan en el segundo paso; con la sesión intermedia perdida se vuelve a
  la contraseña y se explica.
- Al recargar, si la sesión es `mfa_pending`, se sigue en el segundo paso. Cancelar la cierra.

## Activar el segundo factor

- El código QR se genera **en el navegador** (con `uqr`, que no tiene dependencias): la URI `otpauth://` lleva el
  secreto, y mandarla a un servicio que dibuje el QR sería entregarle el segundo factor. Se dibuja en negro sobre
  blanco en los dos modos (muchas cámaras no leen uno invertido) y la clave se muestra además en texto, para
  escribirla a mano.
- Los 8 códigos de respaldo se muestran una sola vez, con copiar y descargar `.txt`, y para cerrar hay que marcar
  «Los guardé». Regenerarlos no tiene ruta: se obtiene un juego nuevo desactivando y activando.
- El secreto y los códigos viven solo en el estado del componente. Next conserva ocultas las páginas anteriores, así
  que se borran al ocultar o abandonar la página.
- Una activación a medias (`PENDING_VERIFICATION`) no pide código al ingresar y se muestra como «no activada».

## Demo

- El botón está en la portada. Entra al libro editado más recientemente; si no, a la biblioteca.
- Un aviso en la biblioteca y el editor dice cuándo vence y que el contenido no pasa a una cuenta nueva. Registro e
  ingreso se abren con una sesión de demo; al entrar desde ella se borran sus copias locales y se recarga la página.
- Viniendo de una demo, vigente o vencida, el ingreso no vuelve a sus libros (serían de otra cuenta): va a la
  biblioteca.
- Cerrar sesión pide confirmación: a una demo no se vuelve a entrar.

### Demo vencida y texto sin guardar

- El ingreso la explica y no redirige, así que no hay bucle. El autoguardado la distingue por `demo_expired`.
- La cuenta ya no existe, así que el texto pendiente solo está en las copias locales (ADR 0010). Se ofrece copiarlo o
  descargarlo, también en la propia confirmación, y se borra al empezar otra demo, tras confirmarlo.
- Para encontrarlas se guarda en `localStorage` el id de la cuenta de demo, que no es secreto. Así no se leen ni se
  borran las copias de otras cuentas de ese navegador. El id no se reemplaza mientras aquella demo tenga copias sin
  borrar.

## Límites conocidos

- El botón «atrás» no avisa (ADR 0013): salir así con los códigos en pantalla los pierde.
- Si se recarga en el segundo paso viniendo de una demo, sus copias locales no se borran al entrar y, como ya no se
  sabe de dónde se venía, un `next` a un libro de la demo puede acabar en «no encontrado».
- Solo se recuerda una demo. Si falla el borrado de las copias de la demo A, se sigue recordando A y no la nueva, B:
  si B vence con texto pendiente, se ofrece el de A; y si al empezar otra demo el borrado de A funciona, se recuerda
  la nueva y las copias de B quedan huérfanas, sin cifrar y sin aviso.
- No hay pruebas de componentes: la parte visual se comprueba a mano.
