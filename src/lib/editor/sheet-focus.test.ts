import { beforeEach, describe, expect, it } from "vitest";
import { cancelSheetFocus, requestSheetFocus, takeSheetFocus } from "./sheet-focus";

beforeEach(() => cancelSheetFocus()); // sin argumento: Vitest pasaría el contexto como `sceneId`

describe("pedir el foco para la hoja", () => {
  it("se consume una vez, y solo para la escena pedida", () => {
    requestSheetFocus("a");
    expect(takeSheetFocus("b")).toBe(false);
    expect(takeSheetFocus("a")).toBe(true);
    expect(takeSheetFocus("a")).toBe(false);
  });

  it("si al montarse la hoja la persona está en otra cosa, se descarta y no queda pendiente", () => {
    let free = false;
    requestSheetFocus("a", () => free);
    expect(takeSheetFocus("a")).toBe(false);
    free = true;
    expect(takeSheetFocus("a")).toBe(false);
  });

  it("una petición cancelada no actúa", () => {
    requestSheetFocus("a");
    cancelSheetFocus();
    expect(takeSheetFocus("a")).toBe(false);
  });

  it("cancelar la de una escena no borra la pedida después para otra", () => {
    requestSheetFocus("b");
    cancelSheetFocus("a");
    expect(takeSheetFocus("b")).toBe(true);
    requestSheetFocus("a");
    cancelSheetFocus("a");
    expect(takeSheetFocus("a")).toBe(false);
  });
});
