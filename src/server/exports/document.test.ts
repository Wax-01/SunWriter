import type { ChapterNumbering } from "../../lib/editor/chapter-label";
import { describe, expect, it } from "vitest";
import type { DocNode } from "../manuscript/content";
import { buildBook, cleanLine, countElements, docToBlocks, longestParagraph, type Block } from "./document";
import { doc, mention, p, text } from "./fixtures";

const NONE = new Map<string, string>();
/** Cada bloque como texto, con **negrita** e _cursiva_. */
const show = (blocks: Block[]) => blocks.map((b) => b.type === "separator" ? "---" : b.runs
  .map((r) => {
    const italic = r.italic ? `_${r.text}_` : r.text;
    return r.bold ? `**${italic}**` : italic;
  })
  .join(""));

describe("docToBlocks", () => {
  it("un documento vacío no da bloques", () => {
    expect(docToBlocks(doc(), NONE)).toEqual([]);
    expect(docToBlocks({ type: "doc" }, NONE)).toEqual([]);
  });

  it("conserva párrafos, negrita, cursiva, separador y salto de línea", () => {
    const d = doc(
      p("Año ", text("nuevo", "bold"), " y ", text("canción", "italic"), text(" ambas", "bold", "italic")),
      { type: "horizontalRule" },
      p("uno", { type: "hardBreak" }, "dos"),
      { type: "paragraph" },
      p("fin"),
    );
    expect(show(docToBlocks(d, NONE))).toEqual([
      "Año **nuevo** y _canción_**_ ambas_**", "---", "uno\ndos", "", "fin",
    ]);
  });

  it("la mención usa el nombre actual de la ficha y, si ya no existe, el guardado; sin @ ni marcas", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const d = doc(p(
      { ...mention(id.toUpperCase(), "Ana"), marks: [{ type: "bold" }] }, " y ",
      mention("22222222-2222-4222-8222-222222222222", "Bruno"), " y ", { type: "mention" },
    ));
    expect(docToBlocks(d, new Map([[id, "Ana María"]]))).toEqual([
      { type: "paragraph", runs: [{ text: "Ana María y Bruno y ", bold: false, italic: false }] },
    ]);
  });

  it("un nodo desconocido sale como su texto, sin perder nada", () => {
    const d = doc(
      { type: "blockquote", content: [p("cita uno"), p("cita dos")] },
      { type: "bulletList", content: [{ type: "listItem", content: [p("ítem")] }] },
      { type: "heading", content: [text("Título "), { type: "insignia", content: [text("interior")] }] },
      p("antes ", { type: "raro", text: "propio" }, " ", { type: "envoltorio", content: [text("dentro")] }),
      { type: "bloqueConTexto", text: "suelto" },
      { type: "imagen", attrs: { src: "x.png" } },
    );
    expect(show(docToBlocks(d, NONE))).toEqual([
      "cita uno", "cita dos", "ítem", "Título interior", "antes propio dentro", "suelto",
    ]);
  });

  it("un bloque anidado junto a texto directo no se pega a él, ni antes ni después", () => {
    const d = doc(
      { type: "desconocido", content: [text("uno"), { type: "heading", content: [text("dos")] }, text("tres", "bold")] },
      { type: "otro", content: [
        text("a"), { type: "bulletList", content: [{ type: "listItem", content: [p("b")] }, { type: "listItem", content: [p("c")] }] },
      ] },
      p("x", { type: "hardBreak" }, { type: "heading", content: [text("y")] }),
      p({ type: "heading", content: [text("solo")] }),
    );
    expect(show(docToBlocks(d, NONE))).toEqual(["uno\ndos\n**tres**", "a\nb\nc", "x\ny", "solo"]);
  });

  it("quita los caracteres que romperían el XML y conserva emojis y saltos", () => {
    const d = doc(p("a\u0000b\u0007c\u001bd\uFFFEe\uD800f\tg\r\nh 🌅"));
    expect(show(docToBlocks(d, NONE))).toEqual(["abcdef g\nh 🌅"]);
  });

  it("un documento muy anidado no desborda la pila", () => {
    let node: DocNode = p("fondo");
    for (let i = 0; i < 20_000; i++) node = { type: "caja", content: [node] };
    expect(show(docToBlocks(doc(node), NONE))).toEqual(["fondo"]);
  });
});

describe("buildBook", () => {
  const scene = (...content: DocNode[]) => ({ content: doc(...content) });
  const chapters = [
    {
      title: "  El\nprincipio ",
      scenes: [
        scene({ type: "paragraph" }, p("primera"), { type: "paragraph" }),
        scene({ type: "paragraph" }), // vacía: no deja un separador de más
        scene(p("segunda")),
      ],
    },
    { title: "", scenes: [] },
  ];

  it("separa las escenas con texto, sin párrafos vacíos en sus extremos, y numera lo que no tiene título", () => {
    const book = buildBook({ title: "Mi\tlibro", author: null, locale: "es", chapters, names: NONE });
    expect(book.title).toBe("Mi libro");
    expect(book.author).toBeNull();
    expect(book.chapters.map((c) => [c.heading, show(c.blocks)])).toEqual([
      ["El principio", ["primera", "---", "segunda"]],
      ["Capítulo 2", []],
    ]);
  });

  it("lleva el separador elegido y, sin él, `* * *`", () => {
    const input = { title: "t", author: null, locale: "es" as const, chapters, names: NONE };
    expect(buildBook(input).separator).toBe("* * *");
    expect(buildBook({ ...input, separator: "~" }).separator).toBe("~");
  });

  it("en inglés: Chapter N", () => {
    const book = buildBook({ title: "t", author: "Autora", locale: "en", chapters, names: NONE });
    expect(book.chapters[1].heading).toBe("Chapter 2");
    expect(book.author).toBe("Autora");
  });
});

describe("longestParagraph", () => {
  const measure = (...content: DocNode[]) => longestParagraph(buildBook({
    title: "t".repeat(50), author: null, locale: "es", names: NONE,
    chapters: [{ title: "c".repeat(40), scenes: [{ content: doc(...content) }] }],
  }));

  it("suma los tramos de un párrafo, no los párrafos entre sí ni los títulos", () => {
    expect(measure()).toBe(0);
    expect(measure(p("abc", text("de", "bold")), p("fg"), { type: "horizontalRule" })).toBe(5);
  });
});

describe("textos sin largo máximo", () => {
  it("cleanLine deja una sola línea, sin líneas vacías ni espacios alrededor", () => {
    expect(cleanLine("  uno  dos \r\n\n \t tres\t\ncuatro  ")).toBe("uno  dos tres cuatro");
    expect(cleanLine(" \n \n ")).toBe("");
    expect(cleanLine("   ")).toBe("");
  });

  // Con un coste cuadrático, cualquiera de estas dos tardaría minutos.
  it("un label de mención de 1 000 000 de espacios termina enseguida", () => {
    const d = doc(p("a", { type: "mention", attrs: { label: " ".repeat(1_000_000) } }, "b"));
    expect(show(docToBlocks(d, NONE))).toEqual(["ab"]);
  }, 5000);

  it("muchos bloques anidados tras un texto largo terminan enseguida", () => {
    const nested = Array.from({ length: 50_000 }, () => ({ type: "heading", content: [text("b")] }));
    const [block] = docToBlocks(doc(p("a".repeat(1_000_000), ...nested)), NONE);
    expect(show([block])[0].length).toBe(1_000_000 + 2 * 50_000);
  }, 5000);
});

describe("countElements", () => {
  const count = (...chapters: DocNode[][]) => countElements(buildBook({
    title: "t", author: "a", locale: "es", names: NONE,
    chapters: chapters.map((scenes) => ({ title: "c", scenes: scenes.map((content) => ({ content })) })),
  }));

  it("cuenta títulos de capítulo, párrafos, separadores, tramos de más y saltos de línea", () => {
    expect(count()).toBe(0);
    expect(count([], [])).toBe(2); // dos títulos
    expect(count([doc(p("a"))])).toBe(2); // título y párrafo
    expect(count([doc(p("a"), p(), p("b"))])).toBe(4); // el párrafo vacío de en medio también
    expect(count([doc(p("a")), doc(p("b"))])).toBe(4); // y el separador entre escenas
    expect(count([doc(p("a", text("b", "bold"), text("c", "italic")))])).toBe(4); // dos tramos de más
    expect(count([doc(p("a\n\nb", { type: "hardBreak" }, text("\nc", "bold")))])).toBe(7); // cuatro saltos y un tramo
  });
});

it("los separadores de línea de Unicode salen como saltos y cuentan como elementos", () => {
  const book = buildBook({
    title: "t", author: null, locale: "es", names: NONE,
    chapters: [{ title: "c", scenes: [{ content: doc(p("a\u2028b\u2029c")) }] }],
  });
  expect(show(book.chapters[0].blocks)).toEqual(["a\nb\nc"]);
  expect(countElements(book)).toBe(4); // título, párrafo y dos saltos
});

describe("separador entre escenas", () => {
  const hr = { type: "horizontalRule" };
  const blocks = (...scenes: DocNode[]) => show(buildBook({
    title: "t", author: null, locale: "es", names: NONE,
    chapters: [{ title: "c", scenes: scenes.map((content) => ({ content })) }],
  }).chapters[0].blocks);
  const [one, two, sep] = [doc(p("uno")), doc(p("dos")), show([{ type: "separator" }])[0]];

  it("va entre dos escenas con texto", () => {
    expect(blocks(one, two)).toEqual(["uno", sep, "dos"]);
  });

  it("no se añade si el autor ya puso uno al final de la anterior o al principio de la siguiente", () => {
    expect(blocks(doc(p("uno"), hr, p()), two)).toEqual(["uno", sep, "dos"]);
    expect(blocks(one, doc(p(), hr, p("dos")))).toEqual(["uno", sep, "dos"]);
    expect(blocks(one, doc(hr, p()), two)).toEqual(["uno", sep, "dos"]); // una escena que solo tiene "***"
  });

  it("con solo espacio va una línea en blanco, y los del autor se mantienen", () => {
    const spaced = (...scenes: DocNode[]) => show(buildBook({
      title: "t", author: null, locale: "es", names: NONE, spaceBetweenScenes: true,
      chapters: [{ title: "c", scenes: scenes.map((content) => ({ content })) }],
    }).chapters[0].blocks);
    expect(spaced(one, two)).toEqual(["uno", "", "dos"]);
    expect(spaced(doc(p("uno"), hr, p()), two)).toEqual(["uno", sep, "dos"]); // sin hueco de más junto al suyo
    expect(spaced(doc(p("uno"), hr, p("dos")))).toEqual(["uno", sep, "dos"]);
  });

  it("los del autor no se tocan", () => {
    expect(blocks(doc(p("uno"), hr, hr, p("dos")))).toEqual(["uno", sep, sep, "dos"]);
    expect(blocks(doc(p("uno"), hr), doc(hr, p("dos")))).toEqual(["uno", sep, sep, "dos"]);
  });
});

describe("encabezados de capítulo", () => {
  const chapter = (title: string, numbered = true) => ({ title, numbered, scenes: [] });
  const chapters = [chapter("Prólogo", false), chapter(""), chapter("La llegada"), chapter("", false)];
  const headings = (numbering: ChapterNumbering | null, locale: "es" | "en" = "es") =>
    buildBook({ title: "t", author: null, locale, names: NONE, chapters, numbering }).chapters.map((c) => c.heading);

  it("numera por orden saltando los «sin número», que sin título no llevan encabezado", () => {
    expect(headings("arabic")).toEqual(["Prólogo", "Capítulo 1", "2. La llegada", ""]);
    expect(headings("roman", "en")).toEqual(["Prólogo", "Chapter I", "II. La llegada", ""]);
    expect(headings(null)).toEqual(headings("arabic"));
  });

  it("solo el número: la cifra, sin «Capítulo» ni «Chapter»", () => {
    expect(headings("arabic_plain")).toEqual(["Prólogo", "1", "2. La llegada", ""]);
    expect(headings("roman_plain", "en")).toEqual(["Prólogo", "I", "II. La llegada", ""]);
  });

  it("con título propio, el que no lo tiene sale como «Capítulo N»", () => {
    expect(headings("none")).toEqual(["Prólogo", "Capítulo 1", "La llegada", ""]);
  });
});
