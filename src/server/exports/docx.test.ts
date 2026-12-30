// Abre el DOCX generado (es un ZIP con XML) y comprueba lo que se leería en Word.
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildBook, type BookInput } from "./document";
import { toDocx } from "./docx";
import { doc, mention, p, text } from "./fixtures";

const input: BookInput = {
  title: "El año de la cigüeña",
  author: null,
  locale: "es",
  names: new Map(),
  chapters: [
    {
      title: "Llegada",
      scenes: [
        { content: doc(p("Mañana ", text("fuerte", "bold"), " y ", text("suave", "italic"), " <&>")) },
        { content: doc(p("Segunda escena", { type: "hardBreak" }, "otra línea"), { type: "horizontalRule" }, p(mention("x", "Íñigo"))) },
      ],
    },
    { title: "", scenes: [] },
  ],
};

async function open(overrides: Partial<BookInput> = {}) {
  const files = unzipSync(await toDocx(buildBook({ ...input, ...overrides })));
  const read = (name: string) => strFromU8(files[name]);
  const xml = read("word/document.xml");
  const paragraphs = [...xml.matchAll(/<w:p[ >].*?<\/w:p>/g)].map(([paragraph]) => ({
    xml: paragraph,
    text: [...paragraph.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(""),
  }));
  return { files, read, xml, paragraphs };
}

/** El XML del primer run con ese texto. */
const runWith = (xml: string, value: string) =>
  [...xml.matchAll(/<w:r>.*?<\/w:r>/g)].map((m) => m[0]).find((run) => run.includes(`>${value}<`))!;

describe("toDocx", () => {
  it("contiene portada, capítulos y escenas en orden, con acentos y separadores", async () => {
    const { paragraphs, xml } = await open();
    expect(paragraphs.map((x) => x.text).filter(Boolean)).toEqual([
      "El año de la cigüeña",
      "Llegada",
      "Mañana fuerte y suave &lt;&amp;&gt;",
      "* * *",
      "Segunda escenaotra línea",
      "* * *",
      "Íñigo",
      "Capítulo 2",
    ]);
    expect(runWith(xml, "fuerte")).toContain("<w:b/>");
    expect(runWith(xml, "fuerte")).not.toContain("<w:i/>");
    expect(runWith(xml, "suave")).toContain("<w:i/>");
    expect(xml).toContain("<w:br/>");
  });

  it("usa el separador elegido, tanto el puesto a mano como el de entre escenas", async () => {
    const { paragraphs } = await open({ separator: "<⁂>" });
    const texts = paragraphs.map((x) => x.text);
    expect(texts.filter((t) => t === "&lt;⁂&gt;")).toHaveLength(2);
    expect(texts).not.toContain("* * *");
  });

  it("aplica el formato de manuscrito: A4, márgenes, fuente, interlineado, sangría, páginas y números", async () => {
    const { xml, read, files } = await open();
    expect(xml).toContain('<w:pgSz w:w="11906" w:h="16838"');
    expect(xml).toContain('w:top="1440"');
    const styles = read("word/styles.xml");
    expect(styles).toContain("Times New Roman");
    expect(styles).toContain('<w:sz w:val="24"/>');
    expect(styles).toContain('w:line="480"');
    expect(styles).toContain('w:firstLine="720"');
    // Portada en su sección; el segundo capítulo, en página nueva; el pie con el número, desde 1.
    expect(xml.match(/<w:sectPr/g)).toHaveLength(2);
    expect(xml.match(/<w:pageBreakBefore/g)).toHaveLength(1);
    expect(xml).toContain('<w:pgNumType w:start="1"');
    const footers = Object.keys(files).filter((f) => /^word\/footer\d+\.xml$/.test(f)).map(read);
    expect(footers.join("")).toContain("PAGE");
  });

  it("el autor solo aparece si se pide, tampoco en los metadatos", async () => {
    const without = await open();
    expect(without.read("docProps/core.xml")).not.toContain("Autora Secreta");
    expect(without.read("docProps/core.xml")).not.toContain("Un-named");

    const withAuthor = await open({ author: "Autora Secreta" });
    expect(withAuthor.paragraphs.map((x) => x.text)).toContain("Autora Secreta");
    expect(withAuthor.read("docProps/core.xml")).toContain("<dc:creator>Autora Secreta</dc:creator>");
  });

  it("aplica a todos los títulos el formato del libro, e incrusta solo Literata y Geist", async () => {
    const titled = (font: "literata" | "sans") => open({
      chapters: [{ title: "Uno", scenes: [] }, { title: "Dos", scenes: [] }],
      titleFormat: { font, size: "xlarge", align: "right" },
    });
    const { paragraphs, xml, read, files } = await titled("literata");
    for (const title of ["Uno", "Dos"]) {
      expect(runWith(xml, title)).toContain('w:ascii="Literata"');
      expect(runWith(xml, title)).toContain('<w:sz w:val="48"/>');
      expect(paragraphs.find((x) => x.text === title)!.xml).toContain('<w:jc w:val="right"/>');
    }
    expect(Object.keys(files).filter((f) => f.startsWith("word/fonts/"))).toHaveLength(1);
    expect(read("word/fontTable.xml")).toContain("Literata");

    const system = await titled("sans");
    expect(runWith(system.xml, "Uno")).toContain('w:ascii="Arial"');
    expect(Object.keys(system.files).filter((f) => f.startsWith("word/fonts/"))).toHaveLength(0);
  });

  it("un capítulo sin encabezado empieza igualmente en página nueva", async () => {
    const unnumbered = { title: "", numbered: false, scenes: [{ content: doc(p("texto")) }] };
    const { paragraphs, xml } = await open({ chapters: [{ title: "Uno", scenes: [] }, unnumbered], numbering: "arabic" });
    expect(paragraphs.map((x) => x.text).filter(Boolean)).toEqual(["El año de la cigüeña", "1. Uno", "texto"]);
    expect(paragraphs.find((x) => x.text === "texto")!.xml).toContain("<w:pageBreakBefore/>");
    expect(xml.match(/<w:pageBreakBefore/g)).toHaveLength(1);
  });

  it("un libro sin capítulos es solo la portada", async () => {
    const { paragraphs, xml } = await open({ chapters: [] });
    expect(paragraphs.map((x) => x.text).filter(Boolean)).toEqual(["El año de la cigüeña"]);
    expect(xml.match(/<w:sectPr/g)).toHaveLength(1);
  });
});
