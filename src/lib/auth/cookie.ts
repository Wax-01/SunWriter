// Nombre de la cookie de sesión, para el proxy. Es el mismo que `sessionCookieName` del backend
// (src/server/auth/http.ts), pero sin importarlo: ese módulo arrastra la base de datos y el proxy no la necesita.
// Una prueba comprueba que ambos coinciden.
export const sessionCookieNameFor = (secure: boolean) => (secure ? "__Host-sw_session" : "sw_session");
