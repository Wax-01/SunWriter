import { afterEach, describe, expect, it, vi } from "vitest";
import { outlineApi } from "./client";

afterEach(() => vi.unstubAllGlobals());

function stub(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("outlineApi", () => {
  it("usa la ruta, el método y el cuerpo de cada llamada", async () => {
    const fetchMock = stub({});
    await outlineApi.get("p");
    await outlineApi.updateColumns("p", { baseVersion: 1, columns: [] });
    await outlineApi.updateChapter("c", { baseVersion: 2, storyDate: "x" });
    await outlineApi.updateSynopsis("s", { baseVersion: 3, synopsis: "y" });
    expect(fetchMock.mock.calls.map(([path, init]) => [init.method, path, init.body])).toEqual([
      ["GET", "/api/projects/p/outline", undefined],
      ["PATCH", "/api/projects/p/outline/columns", '{"baseVersion":1,"columns":[]}'],
      ["PATCH", "/api/chapters/c/outline", '{"baseVersion":2,"storyDate":"x"}'],
      ["PATCH", "/api/scenes/s/synopsis", '{"baseVersion":3,"synopsis":"y"}'],
    ]);
  });

  it("al quitar una columna con contenido dice a cuántos capítulos afecta", async () => {
    const usage = { chapters: 2, columns: [{ key: "c_a", chapters: 2 }] };
    stub({ error: { code: "column_not_empty", message: "m", details: usage } }, 409);
    const result = await outlineApi.updateColumns("p", { baseVersion: 1, columns: [] });
    expect(result).toMatchObject({ ok: false, error: { code: "column_not_empty", usage } });
  });
});
