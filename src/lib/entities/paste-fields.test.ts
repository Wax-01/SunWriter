import { describe, expect, it } from "vitest";
import { basicMatches, classifyNames, splitNames } from "./paste-fields";

const fields = (...labels: string[]) => labels.map((label) => ({ label }));
const names = (count: number, prefix = "Campo") => Array.from({ length: count }, (_, i) => `${prefix} ${i}`);

describe("splitNames", () => {
  it("separa por líneas, con los saltos de Windows y de Word", () => {
    expect(splitNames("Edad real\r\nColor de ojos\nOficio\vMote\rMiedo\u2028Voz")).toEqual(
      ["Edad real", "Color de ojos", "Oficio", "Mote", "Miedo", "Voz"],
    );
  });

  it("separa por tabuladores, también en una sola línea", () => {
    expect(splitNames("Oficio\tMote\nMiedo")).toEqual(["Oficio", "Mote", "Miedo"]);
    expect(splitNames("Miedos, fobias\tMote")).toEqual(["Miedos, fobias", "Mote"]);
  });

  it("separa por comas solo si hay una única línea con texto", () => {
    expect(splitNames("Oficio, Mote,Miedo,")).toEqual(["Oficio", "Mote", "Miedo"]);
    expect(splitNames("\nOficio, Mote\n\n")).toEqual(["Oficio", "Mote"]);
    expect(splitNames("Miedos, fobias\nMote")).toEqual(["Miedos, fobias", "Mote"]);
    expect(splitNames("Miedos, fobias", { commas: false })).toEqual(["Miedos, fobias"]);
  });

  it("no separa por espacios", () => {
    expect(splitNames("Color de ojos")).toEqual(["Color de ojos"]);
  });

  it("quita viñetas, numeración y dos puntos finales", () => {
    expect(splitNames("1)Apodo\n• Edad\n- Mote\n* Voz\n– Miedo\n1. Oficio:\n2) Deseo :\n•Casa\n1.1. Meta\n- 3. Don"))
      .toEqual(["Apodo", "Edad", "Mote", "Voz", "Miedo", "Oficio", "Deseo", "Casa", "Meta", "Don"]);
  });

  it("conserva lo que no es claramente una viñeta o un número", () => {
    const text = "3 deseos\n3.5 metros\n1.Edad\n-5 grados\nHora: la de salida\n1.º amor\no quizá";
    expect(splitNames(text)).toEqual(text.split("\n"));
  });

  it("no cuenta las líneas en blanco ni las viñetas o números sueltos", () => {
    expect(splitNames("")).toEqual([]);
    expect(splitNames(" \n\t\n")).toEqual([]);
    expect(splitNames("-\n•\n1.\n2)\n:\nEdad")).toEqual(["Edad"]);
  });

  it("lee una lista copiada de Word", () => {
    expect(splitNames("•\tEdad\r\n1.\tMote\r\no\tVoz\r\n\uf0b7\tMiedo")).toEqual(["Edad", "Mote", "Voz", "Miedo"]);
    expect(splitNames("•\tEdad, aproximada")).toEqual(["Edad, aproximada"]);
  });
});

describe("classifyNames", () => {
  it("rechaza los repetidos con la lista y entre sí, sin distinguir mayúsculas", () => {
    expect(classifyNames(["oficio", "Mote", "MOTE", "Móte"], fields(" Oficio "))).toEqual({
      accepted: ["Mote", "Móte"],
      rejected: [{ name: "oficio", reason: "duplicate" }, { name: "MOTE", reason: "duplicate" }],
    });
  });

  it("admite 100 caracteres y rechaza 101", () => {
    const fits = "x".repeat(100);
    const long = "y".repeat(101);
    expect(classifyNames([fits, long], [])).toEqual({ accepted: [fits], rejected: [{ name: long, reason: "tooLong" }] });
  });

  it("no pasa de 50 y los rechazados no gastan cupo", () => {
    const current = fields(...names(48, "Actual"));
    const result = classifyNames(["Actual 0", "Uno", "uno", "Dos", "Tres"], current);
    expect(result.accepted).toEqual(["Uno", "Dos"]);
    expect(result.rejected.map((r) => r.reason)).toEqual(["duplicate", "duplicate", "limit"]);
    expect(classifyNames(names(51), []).rejected).toEqual([{ name: "Campo 50", reason: "limit" }]);
  });
});

describe("basicMatches", () => {
  it("encuentra los que ya son campos básicos, sin distinguir mayúsculas", () => {
    expect(basicMatches(["edad", "Mote", "ORIGEN"], ["Nombre", "Edad", "Origen"])).toEqual(["edad", "ORIGEN"]);
  });
});
