import { describe, expect, it } from "vitest";
import { formatDayTime, formatNumber } from "./format";

// Fechas construidas en hora local: la prueba no depende de la zona horaria.
const now = new Date(2026, 11, 24, 12, 0);
const time = (lang: string, date: Date) => new Intl.DateTimeFormat(lang, { timeStyle: "short" }).format(date);

describe.each([
  ["es", "hoy", "mañana", "ayer"],
  ["en", "today", "tomorrow", "yesterday"],
])("formatDayTime (%s)", (lang, today, tomorrow, yesterday) => {
  it.each([
    [today, new Date(2026, 11, 24, 23, 59)],
    [tomorrow, new Date(2026, 11, 25, 0, 1)],
    [yesterday, new Date(2026, 11, 23, 23, 59)],
  ])("dice «%s» según el día del calendario", (word, date) => {
    expect(formatDayTime(date, lang, now)).toBe(`${word}, ${time(lang, date)}`);
  });

  it("más lejos, pone la fecha", () => {
    const date = new Date(2026, 11, 27, 9, 5);
    expect(formatDayTime(date, lang, now)).toBe(new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(date));
  });
});

describe("formatNumber", () => {
  it("separa los miles según el idioma, también con cuatro cifras", () => {
    expect([150, 2150, 12340].map((n) => formatNumber(n, "es"))).toEqual(["150", "2.150", "12.340"]);
    expect([150, 2150, 12340].map((n) => formatNumber(n, "en"))).toEqual(["150", "2,150", "12,340"]);
  });
});
