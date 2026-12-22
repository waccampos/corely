import { nextIndex } from "@/lib/navigation";

describe("nextIndex em lista", () => {
  it("anda e dá a volta nas pontas", () => {
    expect(nextIndex("ArrowDown", 0, 3)).toBe(1);
    expect(nextIndex("ArrowDown", 2, 3)).toBe(0);
    expect(nextIndex("ArrowUp", 0, 3)).toBe(2);
  });
  it("Home, End e páginas", () => {
    expect(nextIndex("Home", 5, 20)).toBe(0);
    expect(nextIndex("End", 5, 20)).toBe(19);
    expect(nextIndex("PageDown", 5, 20)).toBe(13);
    expect(nextIndex("PageDown", 15, 20)).toBe(19);
    expect(nextIndex("PageUp", 5, 20)).toBe(0);
  });
  it("← e → não mudam de item, e lista vazia não tem item", () => {
    expect(nextIndex("ArrowRight", 1, 3)).toBe(1);
    expect(nextIndex("ArrowDown", 0, 0)).toBe(-1);
  });
});

describe("nextIndex em grade", () => {
  const grid = (key: string, i: number) => nextIndex(key, i, 11, { cols: 3 });
  it("↓ e ↑ mudam de linha na mesma coluna", () => {
    expect(grid("ArrowDown", 0)).toBe(3);
    expect(grid("ArrowUp", 4)).toBe(1);
  });
  it("a última linha incompleta para no último item", () => {
    expect(grid("ArrowDown", 8)).toBe(10);
    expect(grid("ArrowUp", 2)).toBe(10);
    expect(grid("ArrowDown", 10)).toBe(1);
  });
  it("→ e ← vão ao vizinho", () => {
    expect(grid("ArrowRight", 2)).toBe(3);
    expect(grid("ArrowLeft", 0)).toBe(10);
  });
  it("seções são grades separadas: a primeira pode ter a última linha incompleta", () => {
    const at = (key: string, i: number) => nextIndex(key, i, 9, { cols: 3, sections: [4, 5] });
    expect(at("ArrowDown", 1)).toBe(3);
    expect(at("ArrowDown", 3)).toBe(4);
    expect(at("ArrowUp", 6)).toBe(3);
    expect(at("ArrowDown", 6)).toBe(8);
  });
});
