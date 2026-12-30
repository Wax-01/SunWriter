// Lee el PDF generado (con unpdf) y comprueba el texto de cada página y la fuente incrustada.
import { getDocumentProxy, getMeta } from "unpdf";
import { describe, expect, it } from "vitest";
import { buildBook, type BookInput } from "./document";
import { doc, mention, p, text } from "./fixtures";
import { splitUnbroken, toPdf } from "./pdf";

const input: BookInput = {
  title: "El año de la cigüeña",
  author: null,
  locale: "es",
  names: new Map(),
  chapters: [
    {
      title: "Llegada",
      scenes: [
        { content: doc(p("Mañana ", text("fuerte", "bold"), " y ", text("suave", "italic"), " ¿sí?")) },
        { content: doc(p("Segunda escena", { type: "hardBreak" }, "otra línea"), { type: "paragraph" }, p(mention("x", "Íñigo"))) },
      ],
    },
    { title: "", scenes: [{ content: doc(p("Final")) }] },
  ],
};

type Item = { str: string; fontName: string; transform: number[] };

async function open(overrides: Partial<BookInput> = {}) {
  const buffer = await toPdf(buildBook({ ...input, ...overrides }));
  // fontExtraProperties: para que las fuentes traigan su nombre.
  const pdf = await getDocumentProxy(new Uint8Array(buffer), { fontExtraProperties: true });
  const pages: { lines: string[]; items: Item[]; fontOf: (item: Item) => string }[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    await page.getOperatorList(); // carga las fuentes, para saber su nombre
    const items = (await page.getTextContent()).items as Item[];
    const lines = new Map<number, string>();
    for (const item of items) {
      const y = Math.round(item.transform[5]);
      lines.set(y, (lines.get(y) ?? "") + item.str);
    }
    pages.push({
      items,
      lines: [...lines].sort(([a], [b]) => b - a).map(([, value]) => value.trim()).filter(Boolean),
      fontOf: (item) => (page.commonObjs.get(item.fontName) as { name: string }).name,
    });
  }
  return { pdf, pages, info: (await getMeta(pdf)).info as unknown as Record<string, string>, buffer };
}

describe("toPdf", () => {
  it("portada sin número, cada capítulo en página nueva y el texto en orden, con acentos", async () => {
    const { pages, buffer } = await open();
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pages.map((x) => x.lines)).toEqual([
      ["El año de la cigüeña"],
      ["Llegada", "Mañana fuerte y suave ¿sí?", "* * *", "Segunda escena", "otra línea", "Íñigo", "1"],
      ["Capítulo 2", "Final", "2"],
    ]);
  });

  it("usa el separador elegido y vuelve a `* * *` si la fuente no tiene algún símbolo", async () => {
    const hr = { type: "horizontalRule" };
    const chapters = [{ title: "c", scenes: [{ content: doc(p("uno"), hr, p("dos")) }, { content: doc(p("tres")) }] }];
    const lines = async (separator: string) => (await open({ chapters, separator })).pages[1].lines;
    expect(await lines("• • •")).toEqual(["c", "uno", "• • •", "dos", "• • •", "tres", "1"]);
    expect(await lines("• ⁂")).toEqual(["c", "uno", "* * *", "dos", "* * *", "tres", "1"]);
  });

  it("incrusta Liberation Serif, también en negrita y cursiva", async () => {
    const { pages } = await open();
    const fontOfText = (value: string) => pages[1].fontOf(pages[1].items.find((i) => i.str.trim() === value)!);
    expect(fontOfText("fuerte")).toMatch(/\+LiberationSerif-Bold$/);
    expect(fontOfText("suave")).toMatch(/\+LiberationSerif-Italic$/);
    expect(fontOfText("Llegada")).toMatch(/\+LiberationSerif$/);
  });

  it("incrusta la letra del libro en los títulos y vuelve a Liberation Serif si a uno le falta un símbolo", async () => {
    const titled = async (font: "serif" | "literata" | "geist" | "sans", titles = ["Uno"]) => {
      const { pages } = await open({
        chapters: titles.map((title) => ({ title, scenes: [] })),
        titleFormat: { font, size: "large", align: "left" },
      });
      return pages.slice(1).map((page) => {
        const title = page.items.find((i) => i.str.trim())!;
        return { font: page.fontOf(title).replace(/^.*\+/, ""), x: Math.round(title.transform[4]), size: Math.round(title.transform[0]) };
      });
    };
    expect((await titled("serif"))[0].font).toMatch(/^Gelasio/);
    expect((await titled("literata"))[0].font).toMatch(/^Literata/);
    expect((await titled("sans"))[0].font).toBe("LiberationSans");
    const [geist, fallback] = await titled("geist", ["Uno", "Con ⁂"]);
    expect(geist.font).toMatch(/^Geist/);
    expect(fallback.font).toBe("LiberationSerif");
    expect(geist).toMatchObject({ x: 72, size: 20 }); // alineado a la izquierda, en el margen
  });

  it("un capítulo sin encabezado empieza igualmente en página nueva", async () => {
    const unnumbered = { title: "", numbered: false, scenes: [{ content: doc(p("texto")) }] };
    const { pages } = await open({ chapters: [{ title: "Uno", scenes: [] }, unnumbered], numbering: "roman" });
    expect(pages.slice(1).map((x) => x.lines)).toEqual([["I. Uno", "1"], ["texto", "2"]]);
  });

  it("aplica A4, el margen y la sangría de la primera línea", async () => {
    const { pdf, pages } = await open();
    const { width, height } = (await pdf.getPage(2)).getViewport({ scale: 1 });
    expect([width, height].map(Math.round)).toEqual([595, 842]);
    const x = (value: string) => Math.round(pages[1].items.find((i) => i.str.startsWith(value))!.transform[4]);
    expect(x("Mañana")).toBe(108); // margen 72 + sangría 36
  });

  it("el autor solo aparece si se pide, tampoco en los metadatos", async () => {
    const without = await open();
    expect(without.info.Author).toBeUndefined();
    expect(without.info.Title).toBe("El año de la cigüeña");

    const withAuthor = await open({ author: "Autora Secreta" });
    expect(withAuthor.pages[0].lines).toEqual(["El año de la cigüeña", "Autora Secreta"]);
    expect(withAuthor.info.Author).toBe("Autora Secreta");
  });

  it("un libro sin capítulos y un capítulo sin escenas no fallan", async () => {
    expect((await open({ chapters: [] })).pages).toHaveLength(1);
    expect((await open({ chapters: [{ title: "Vacío", scenes: [] }] })).pages[1].lines).toEqual(["Vacío", "1"]);
  });
});

const run = (value: string, italic = false) => ({ text: value, bold: false, italic });

describe("splitUnbroken", () => {
  const join = (runs: { text: string }[]) => runs.map((r) => r.text).join("");
  /** Lo más largo sin un punto de corte (espacio, salto o marca), en puntos de código. */
  const longest = (pieces: ReturnType<typeof splitUnbroken>) => Math.max(...pieces
    .map((x) => x.text + (x.breakAfter ? "\n" : "")).join("").split(/[ \n]/).map((chunk) => [...chunk].length));

  it("no toca las palabras corrientes", () => {
    const runs = [run("Una frase corriente, con electroencefalografista. "), run("Y otra.", true)];
    expect(splitUnbroken(runs)).toEqual(runs.map((r) => ({ ...r, breakAfter: false })));
  });

  it("acota las secuencias sin espacios sin perder ni agregar texto, también entre tramos", () => {
    const runs = [
      run("a".repeat(100)), run("b".repeat(20), true), run("c".repeat(20)),
      run(`d\u00a0`.repeat(40)), // el espacio duro no es un punto de corte
    ];
    const pieces = splitUnbroken(runs);
    expect(join(pieces)).toBe(join(runs));
    expect(longest(pieces)).toBeLessThanOrEqual(30);
    expect(pieces.filter((x) => x.italic).map((x) => x.text).join("")).toBe("b".repeat(20));
  });

  it("corta cada 30 espacios seguidos, también entre tramos, y con menos no toca nada", () => {
    const few = [run(`a${" ".repeat(29)}b${" ".repeat(15)}`), run(`${" ".repeat(14)}c`, true)];
    expect(splitUnbroken(few)).toEqual(few.map((r) => ({ ...r, breakAfter: false })));

    const runs = [run(`a${" ".repeat(70)}`), run(`${" ".repeat(30)}b`, true)];
    const pieces = splitUnbroken(runs);
    expect(join(pieces)).toBe(join(runs));
    const marked = pieces.map((x) => x.text + (x.breakAfter ? "|" : "")).join("");
    expect(Math.max(...marked.split("|").map((chunk) => chunk.length))).toBeLessThanOrEqual(31);
    expect(marked.split("|")).toHaveLength(4);
  });

  it("nunca parte un par sustituto", () => {
    const runs = [run(`x${"😀".repeat(100)}`)];
    const pieces = splitUnbroken(runs);
    expect(join(pieces)).toBe(runs[0].text);
    expect(longest(pieces)).toBeLessThanOrEqual(30);
    for (const piece of pieces) expect(piece.text).not.toMatch(/\p{Surrogate}/u);
  });
});

describe("toPdf con secuencias sin espacios", () => {
  const RIGHT_EDGE = 595.3 - 72;

  /** El texto del cuerpo (sin título de capítulo ni número de página) y hasta dónde llega por la derecha. */
  async function body(runs: ReturnType<typeof run>[]) {
    const buffer = await toPdf({
      title: "t", author: null, separator: "* * *", titleFormat: { font: null, size: null, align: null }, chapters: [{ heading: "c", blocks: [{ type: "paragraph", runs }] }],
    });
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    let value = "";
    let right = 0;
    for (let n = 2; n <= pdf.numPages; n++) {
      const items = (await (await pdf.getPage(n)).getTextContent()).items as (Item & { width: number })[];
      for (const item of items) {
        const [x, y] = [item.transform[4], item.transform[5]];
        if (y < 72 || item.str === "c") continue;
        value += item.str;
        right = Math.max(right, x + item.width);
      }
    }
    return { value, right };
  }

  it.each([
    // Sin acotar, 20 000 letras seguidas agotaban 2 GB.
    ["una palabra de 40 000 letras", [run("a".repeat(40_000))]],
    ["los caracteres más anchos", [run("W".repeat(3000))]],
    ["tramos pegados con marcas distintas", Array.from({ length: 300 }, (_, i) => run("a", i % 2 === 1))],
  ])("%s: termina, no pierde ni agrega texto y no se sale del margen", async (_name, runs) => {
    const { value, right } = await body(runs);
    expect(value).toBe(runs.map((r) => r.text).join(""));
    expect(right).toBeLessThanOrEqual(RIGHT_EDGE + 0.5);
  }, 20_000);

  it("con miles de espacios seguidos termina y el texto sigue dentro del margen", async () => {
    const { value, right } = await body([run(`a${" ".repeat(20_000)}b fin`)]);
    expect(value.replace(/\s/g, "")).toBe("abfin");
    expect(right).toBeLessThanOrEqual(RIGHT_EDGE + 0.5);
  }, 20_000);

  it("con emojis (que la fuente no tiene) tampoco falla", async () => {
    await expect(body([run("😀".repeat(5000))])).resolves.toBeDefined();
  });
});
