// Diccionario en español. Su forma define el tipo `Dictionary`: `en` debe tener exactamente las mismas claves.
// Los textos con {valor} se rellenan en el código (ver `fill` en src/i18n/format.ts).
export const es = {
  meta: {
    title: "SunWriter",
    description: "App web para escribir ficción: proyectos, capítulos y escenas, con fichas de personajes y lugares.",
  },
  common: {
    appName: "SunWriter",
    skipToContent: "Saltar al contenido",
    loading: "Cargando…",
    notFoundTitle: "No encontramos esta página",
    notFoundBody: "La dirección no existe o ya no está disponible.",
    notFoundAction: "Volver al inicio",
  },
  nav: {
    homeLabel: "SunWriter, ir al inicio",
    languageLabel: "Idioma",
    languageNames: { es: "Español", en: "English" },
    themeLabel: "Tema",
    themeSystem: "Sistema",
    themeLight: "Claro",
    themeDark: "Oscuro",
  },
  landing: {
    login: "Ingresar",
    register: "Crear cuenta",
  },
  auth: {
    errorSummaryTitle: "No se pudo continuar",
    showPassword: "Mostrar contraseña",
    hidePassword: "Ocultar contraseña",
    login: {
      title: "Ingresar",
      emailLabel: "Correo electrónico",
      passwordLabel: "Contraseña",
      submit: "Ingresar",
      submitting: "Ingresando…",
      noAccount: "¿No tienes cuenta?",
      registerLink: "Crear cuenta",
    },
    register: {
      title: "Crear cuenta",
      nameLabel: "Nombre",
      emailLabel: "Correo electrónico",
      passwordLabel: "Contraseña",
      passwordHint: "Entre 8 y 256 caracteres.",
      submit: "Crear cuenta",
      submitting: "Creando cuenta…",
      hasAccount: "¿Ya tienes cuenta?",
      loginLink: "Ingresar",
    },
    mfaPending: {
      title: "Esta cuenta usa verificación en dos pasos",
      body: "Todavía no podemos pedirte el segundo paso, así que cerramos la sesión por seguridad. Cuando esa pantalla esté disponible podrás ingresar con ella.",
    },
  },
  projects: {
    title: "Proyectos",
    greeting: "Hola, {name}",
    body: "Aquí aparecerán tus proyectos.",
    logout: "Cerrar sesión",
    loggingOut: "Cerrando sesión…",
  },
  errors: {
    validation: {
      nameRequired: "Escribe tu nombre.",
      nameTooLong: "El nombre admite hasta 100 caracteres. Acórtalo.",
      emailRequired: "Escribe tu correo electrónico.",
      emailInvalid: "Este correo no es válido. Revisa que tenga la forma nombre@dominio.com.",
      passwordRequired: "Escribe tu contraseña.",
      passwordTooShort: "La contraseña necesita al menos 8 caracteres. Agrega más.",
      passwordTooLong: "La contraseña admite hasta 256 caracteres. Acórtala.",
    },
    field: {
      name: "Revisa el nombre: es obligatorio y admite hasta 100 caracteres.",
      email: "Revisa el correo: debe tener la forma nombre@dominio.com.",
      password: "Revisa la contraseña: debe tener entre 8 y 256 caracteres.",
    },
    api: {
      email_taken: "Ya existe una cuenta con este correo. Ingresa con ella o usa otro correo.",
      invalid_credentials: "El correo o la contraseña no son correctos. Revísalos e inténtalo de nuevo.",
      rate_limited: "Hiciste demasiados intentos. Espera {wait} e inténtalo de nuevo.",
      rate_limited_unknown: "Hiciste demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
      unauthenticated: "Tu sesión terminó. Ingresa de nuevo para continuar.",
      invalid_input: "Algunos datos no son válidos. Revisa los campos marcados.",
      forbidden_origin: "No pudimos confirmar el origen de la solicitud. Recarga la página e inténtalo de nuevo.",
      payload_too_large: "Los datos son demasiado largos. Acórtalos e inténtalo de nuevo.",
      internal: "Algo falló de nuestro lado. Inténtalo de nuevo en unos minutos.",
      network: "No hay conexión con el servidor. Revisa tu conexión e inténtalo de nuevo.",
      unknown: "No pudimos completar la acción. Inténtalo de nuevo.",
    },
    time: {
      secondOne: "1 segundo",
      secondOther: "{n} segundos",
      minuteOne: "1 minuto",
      minuteOther: "{n} minutos",
    },
  },
};

export type Dictionary = typeof es;
