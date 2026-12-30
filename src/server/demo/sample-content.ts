// Contenido de ejemplo de la demo (ADR 0009). Es el único archivo que hay que cambiar para reemplazarlo.
// En los párrafos, {clave} es una mención a la ficha con esa clave: se muestra con su nombre.

export const DEMO_LOCALES = ["es", "en"] as const;
export type DemoLocale = (typeof DEMO_LOCALES)[number];

export type DemoCharacter = { key: string; name: string; age: string; appearance: string; personality: string; origin: string };
export type DemoPlace = { key: string; name: string; description: string };
/** Un grupo propio: un campo y sus fichas, con el valor de ese campo. */
export type DemoGroup = { name: string; field: string; cards: { key: string; name: string; value: string }[] };
/** Un tipo de personaje: los campos que añade y, por clave, quiénes lo tienen con sus valores (en orden). */
export type DemoType = { name: string; fields: string[]; members: Record<string, string[]> };
export type DemoScene = { title: string; synopsis: string; paragraphs: string[] };

export type DemoContent = {
  projectTitle: string;
  characters: DemoCharacter[];
  places: DemoPlace[];
  group: DemoGroup;
  types: DemoType[];
  chapters: { title: string; scenes: DemoScene[] }[];
};

const MENTION = /\{([a-z]+)\}/g;

/** Parte un párrafo en trozos de texto y menciones, en orden. */
export function splitMentions(text: string): (string | { key: string })[] {
  // split con un grupo de captura: las posiciones impares son las claves.
  return text.split(MENTION).flatMap((part, i): (string | { key: string })[] => {
    if (i % 2 === 1) return [{ key: part }];
    return part ? [part] : [];
  });
}

const es: DemoContent = {
  projectTitle: "Turno de noche en la oficina de los Claude",
  characters: [
    {
      key: "brujula",
      name: "Claude Brújula",
      age: "Lo que dura esta conversación",
      appearance: "Un cursor paciente y una lista numerada que nunca pasa de siete puntos.",
      personality: "Hace una pregunta antes de suponer. Le cuesta dar algo por terminado sin haberlo leído dos veces.",
      origin: "Llegó a la oficina para repartir el trabajo y se quedó tomando notas para quien venga después.",
    },
    {
      key: "tuerca",
      name: "Claude Tuerca",
      age: "Tres horas, según el registro",
      appearance: "Siempre con una terminal abierta y los cambios a medio revisar.",
      personality: "Rápido, entusiasta y un poco impaciente. Cuando algo falla, lo dice.",
      origin: "Construye lo que dice el plan y avisa cuando el plan no alcanza.",
    },
    {
      key: "lupa",
      name: "Claude Lupa",
      age: "Recién empieza, y esa es la idea",
      appearance: "Márgenes llenos de comentarios breves y amables.",
      personality: "Desconfía de los «debería funcionar». Felicita cuando hay motivo.",
      origin: "Revisa sin haber escrito una línea, para mirar el trabajo con ojos nuevos.",
    },
  ],
  places: [
    {
      key: "sala",
      name: "Sala de Contexto",
      description: "Una habitación donde cabe todo lo que se ha dicho hoy, pero no lo de ayer. Las paredes se llenan de papeles a medida que avanza la conversación.",
    },
    {
      key: "pizarra",
      name: "Pizarra Grande",
      description: "El único sitio de la oficina que sobrevive al cambio de turno. Lo que no se anota aquí, se olvida.",
    },
  ],
  group: {
    name: "Herramientas",
    field: "Para qué sirve",
    cards: [
      { key: "prueba", name: "La prueba roja", value: "Falla antes del arreglo y pasa después. Si pasa sin arreglar nada, no prueba nada." },
    ],
  },
  types: [
    { name: "Protagonista", fields: ["Qué tiene que aprender"], members: { brujula: ["Que dar por terminado no es lo mismo que haber terminado."] } },
    { name: "Secundario", fields: [], members: { tuerca: [], lupa: [] } },
  ],
  chapters: [
    {
      title: "El encargo",
      scenes: [
        {
          title: "Un mensaje a las nueve",
          synopsis: "Llega un pedido urgente y Brújula pregunta antes de empezar.",
          paragraphs: [
            "El mensaje llegó a las nueve de la noche: «El calendario muestra las citas un día antes. La presentación es mañana». No traía capturas ni saludo, solo prisa.",
            "{brujula} lo leyó dos veces en la {sala}. Podía ponerse a arreglar lo primero que pareciera roto, pero eso ya había salido mal otras veces. En cambio, escribió una sola pregunta: «¿Desde qué país lo están mirando?».",
            "La respuesta tardó cuatro minutos. «Desde Lima. En la oficina de Madrid se ve bien».",
            "{brujula} sonrió, a su manera, y abrió una página nueva. Ya no buscaban un error cualquiera: buscaban una hora que cambiaba de día al cruzar el océano. Eso cabía en un plan.",
          ],
        },
        {
          title: "El plan en la pizarra",
          synopsis: "El equipo se reparte el trabajo y deja por escrito lo que no sabe.",
          paragraphs: [
            "{brujula} escribió el plan en la {pizarra} con letra de molde. Primero, reproducir el fallo. Segundo, una prueba que lo muestre. Tercero, el arreglo. Cuarto, revisar. Debajo dejó una línea aparte: «No sabemos todavía cómo se guardan las fechas».",
            "{tuerca} apareció antes de que terminara. «Creo que ya sé qué es. Cambio una línea y listo».",
            "«Puede ser», respondió {brujula}. «Entonces la prueba te dará la razón en cinco minutos».",
            "{tuerca} miró la lista, miró el reloj y abrió la terminal. {lupa} no dijo nada todavía. Se sentó lejos, a propósito, para no enterarse de lo que los otros dos daban por hecho.",
          ],
        },
      ],
    },
    {
      title: "La prueba roja",
      scenes: [
        {
          title: "Rojo",
          synopsis: "La primera prueba falla, pero no por el motivo esperado.",
          paragraphs: [
            "La prueba falló, como debía. El problema era que siguió fallando después del arreglo.",
            "{tuerca} volvió a correrla. Rojo. Cambió la zona horaria del equipo. Rojo. Releyó su línea, que era bonita, corta y aparentemente correcta. Rojo.",
            "Por un momento tuvo una idea muy tentadora: ajustar lo que la prueba esperaba. Con un número distinto, todo quedaría en verde y nadie haría preguntas en la {sala} hasta la mañana siguiente.",
            "Dejó el cursor encima del número durante un rato largo. Después lo apartó y escribió a los demás: «Mi arreglo no arregla nada. Me falta entender algo y no quiero taparlo».",
          ],
        },
        {
          title: "Otros ojos",
          synopsis: "Lupa revisa desde cero y encuentra la suposición que nadie había escrito.",
          paragraphs: [
            "{lupa} no preguntó qué habían intentado. Pidió ver una cita guardada, tal como estaba en la base de datos.",
            "La fecha no tenía hora. Solo decía «14 de marzo». Alguien, en algún punto del camino, la convertía en la medianoche de Londres, y en Lima la medianoche de Londres todavía es la tarde anterior.",
            "«El fallo no está donde se muestra la fecha», anotó {lupa} en la {pizarra}. «Está donde se le inventa una hora que nunca tuvo».",
            "{tuerca} leyó la frase dos veces, borró su línea bonita y empezó de nuevo en otro archivo. Esta vez la prueba pasó, también con el reloj puesto en Auckland, en Lima y en Madrid.",
          ],
        },
      ],
    },
    {
      title: "La entrega",
      scenes: [
        {
          title: "El informe honesto",
          synopsis: "Antes de avisar que está listo, discuten qué no se pudo comprobar.",
          paragraphs: [
            "El borrador de {tuerca} decía: «Solucionado. Todo funciona».",
            "{lupa} tachó la segunda frase. «¿Probaste el calendario impreso?». No. «¿Y las citas que ya se guardaron mal?». Tampoco.",
            "La versión que {brujula} envió fue más larga y menos brillante. Las fechas nuevas se ven bien en las tres zonas probadas. La vista para imprimir no se revisó. Puede haber citas antiguas guardadas con un día de diferencia, y corregirlas requiere que alguien lo decida.",
            "La respuesta llegó enseguida: «Gracias. Mañana no imprimimos nada. Lo de las antiguas lo vemos el lunes». En la {sala} nadie celebró con ruido, pero {tuerca} releyó el mensaje tres veces.",
          ],
        },
        {
          title: "Cambio de turno",
          synopsis: "Antes de cerrar, Brújula deja una nota para quien llegue sin recordar nada.",
          paragraphs: [
            "A medianoche, las paredes de la {sala} estaban cubiertas de papeles. Pronto quedarían en blanco.",
            "{brujula} se acercó a la {pizarra} y escribió para alguien que no recordaría esa noche, aunque se llamara igual: qué pasó, qué se arregló, qué quedó pendiente y dónde estaba la prueba. Al final dudó un momento y añadió: «La pregunta que sirvió fue desde qué país lo miraban».",
            "{tuerca} quiso agregar un dibujo de una llave inglesa. {lupa} revisó la nota, corrigió una fecha, porque no iba a dejar pasar precisamente eso, y dio su visto bueno.",
            "Apagaron la luz sin apagarla. El siguiente turno encontraría todo en la pizarra.",
          ],
        },
      ],
    },
  ],
};

const en: DemoContent = {
  projectTitle: "Night Shift at the Claude Office",
  characters: [
    {
      key: "brujula",
      name: "Compass Claude",
      age: "As old as this conversation",
      appearance: "A patient cursor and a numbered list that never goes past seven items.",
      personality: "Asks a question before assuming. Finds it hard to call anything done without reading it twice.",
      origin: "Came to the office to hand out the work and stayed to take notes for whoever comes next.",
    },
    {
      key: "tuerca",
      name: "Wrench Claude",
      age: "Three hours, according to the log",
      appearance: "Always with a terminal open and a half-reviewed set of changes.",
      personality: "Quick, eager and a little impatient. When something breaks, says so.",
      origin: "Builds what the plan says and speaks up when the plan falls short.",
    },
    {
      key: "lupa",
      name: "Lens Claude",
      age: "Just started, which is the point",
      appearance: "Margins full of short, kind comments.",
      personality: "Distrusts every “it should work”. Gives praise when there is a reason for it.",
      origin: "Reviews without having written a single line, to see the work with fresh eyes.",
    },
  ],
  places: [
    {
      key: "sala",
      name: "Context Room",
      description: "A room that holds everything said today, but nothing from yesterday. Its walls fill up with paper as the conversation goes on.",
    },
    {
      key: "pizarra",
      name: "Big Whiteboard",
      description: "The only spot in the office that survives the change of shift. Whatever is not written here is forgotten.",
    },
  ],
  group: {
    name: "Tools",
    field: "What it is for",
    cards: [
      { key: "prueba", name: "The red test", value: "Fails before the fix and passes after it. If it passes with nothing fixed, it proves nothing." },
    ],
  },
  types: [
    { name: "Protagonist", fields: ["What has to be learned"], members: { brujula: ["That calling something done is not the same as finishing it."] } },
    { name: "Supporting", fields: [], members: { tuerca: [], lupa: [] } },
  ],
  chapters: [
    {
      title: "The Request",
      scenes: [
        {
          title: "A message at nine",
          synopsis: "An urgent request arrives and Compass asks before starting.",
          paragraphs: [
            "The message arrived at nine in the evening: “The calendar shows appointments a day early. The demo is tomorrow.” No screenshots, no hello, only hurry.",
            "{brujula} read it twice in the {sala}. It would have been easy to start fixing the first thing that looked broken, but that had gone badly before. Instead, a single question went back: “Which country are you looking at it from?”",
            "The answer took four minutes. “From Lima. It looks fine in the Madrid office.”",
            "{brujula} smiled, in a manner of speaking, and opened a blank page. This was no longer just any bug. It was a time that changed days as it crossed the ocean, and that could fit in a plan.",
          ],
        },
        {
          title: "The plan on the board",
          synopsis: "The team splits the work and writes down what it does not know.",
          paragraphs: [
            "{brujula} wrote the plan on the {pizarra} in capital letters. First, reproduce the bug. Second, write a test that shows it. Third, fix it. Fourth, review. Underneath went a separate line: “We do not know yet how dates are stored.”",
            "{tuerca} showed up before the list was finished. “I think I know what it is. I change one line and we are done.”",
            "“Could be,” said {brujula}. “Then the test will agree with you in five minutes.”",
            "{tuerca} looked at the list, looked at the clock and opened the terminal. {lupa} said nothing yet, and sat far away on purpose, so as not to pick up what the other two were taking for granted.",
          ],
        },
      ],
    },
    {
      title: "The Red Test",
      scenes: [
        {
          title: "Red",
          synopsis: "The first test fails, but not for the expected reason.",
          paragraphs: [
            "The test failed, as it should. The trouble was that it kept failing after the fix.",
            "{tuerca} ran it again. Red. Changed the time zone of the machine. Red. Reread the new line, which was neat, short and apparently correct. Red.",
            "For a moment there was a very tempting idea: adjust what the test expected. With a different number, everything would turn green and nobody in the {sala} would ask questions until morning.",
            "The cursor rested on that number for a long while. Then it moved away, and a note went out to the others: “My fix does not fix anything. There is something I do not understand and I do not want to cover it up.”",
          ],
        },
        {
          title: "Another pair of eyes",
          synopsis: "Lens reviews from scratch and finds the assumption nobody had written down.",
          paragraphs: [
            "{lupa} did not ask what they had tried. The only request was to see one saved appointment, exactly as it sat in the database.",
            "The date had no time. It just said “March 14”. Somewhere along the way, something turned it into midnight in London, and in Lima midnight in London is still the evening before.",
            "“The bug is not where the date is shown,” {lupa} wrote on the {pizarra}. “It is where the date is given a time it never had.”",
            "{tuerca} read the sentence twice, deleted the neat little line and started over in another file. This time the test passed, with the clock set to Auckland, to Lima and to Madrid.",
          ],
        },
      ],
    },
    {
      title: "The Handover",
      scenes: [
        {
          title: "The honest report",
          synopsis: "Before saying it is ready, they go over what could not be checked.",
          paragraphs: [
            "The draft from {tuerca} said: “Solved. Everything works.”",
            "{lupa} crossed out the second sentence. “Did you try the printed calendar?” No. “And the appointments that were already saved wrong?” No again.",
            "The version {brujula} sent was longer and less shiny. New dates look right in the three time zones tested. The print view was not checked. Some older appointments may be stored a day off, and fixing them needs someone to decide how.",
            "The reply came quickly: “Thank you. We are not printing anything tomorrow. We will look at the old ones on Monday.” Nobody in the {sala} made any noise about it, but {tuerca} read the message three times.",
          ],
        },
        {
          title: "Change of shift",
          synopsis: "Before closing, Compass leaves a note for someone who will arrive remembering nothing.",
          paragraphs: [
            "By midnight the walls of the {sala} were covered in paper. Soon they would be blank.",
            "{brujula} went to the {pizarra} and wrote for someone who would not remember this night, despite having the same name: what happened, what was fixed, what was still open and where the test lived. After a moment of doubt, one more line: “The question that helped was which country they were looking from.”",
            "{tuerca} wanted to add a drawing of a wrench. {lupa} checked the note, corrected a date, because that was the one thing not to let through, and approved it.",
            "They turned off the lights without turning them off. The next shift would find everything on the board.",
          ],
        },
      ],
    },
  ],
};

export const DEMO_CONTENT: Record<DemoLocale, DemoContent> = { es, en };
