import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import App from "@/App";
import { buildGroups, matchApps, matchExtensions } from "@/screens/launcher/groups";
import type { LauncherItem } from "@/types/launcher";
import type { Extension } from "@/data";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(async (cmd: string) => (cmd === "get_answer" ? null : []));
});

const rows = () => [...document.querySelectorAll('[aria-current="true"]')].map((r) => r.textContent);
const search = () => screen.getByPlaceholderText(/Buscar apps/) as HTMLInputElement;
const open = async () => {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByText("Extensões");
  await user.click(search());
  return user;
};

describe("#66 tela inicial: setas de qualquer ponto", () => {
  it("↓ com o foco na engrenagem move a seleção e devolve o foco à busca", async () => {
    const user = await open();
    const [first] = rows();
    act(() => screen.getByLabelText("Configurações").focus());
    await user.keyboard("{ArrowDown}");
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).not.toBe(first);
    expect(document.activeElement).toBe(search());
  });

  it("↑ no primeiro dá a volta, e segurar a tecla para na ponta", async () => {
    await open();
    const [first] = rows();
    fireEvent.keyDown(search(), { key: "ArrowUp", repeat: true });
    expect(rows()[0]).toBe(first);
    fireEvent.keyDown(search(), { key: "ArrowUp" });
    expect(rows()[0]).not.toBe(first);
  });
});

describe("#57 limpar a busca pelo X", () => {
  it("devolve o foco ao campo e fica fora do Tab", async () => {
    const user = await open();
    await user.keyboard("abc");
    const clear = screen.getByLabelText("Limpar busca");
    expect(clear.tabIndex).toBe(-1);
    await user.click(clear);
    expect(search().value).toBe("");
    expect(document.activeElement).toBe(search());
  });
});

describe("#61 nome exato de extensão vem primeiro", () => {
  const app = (name: string, keywords: string[]): LauncherItem =>
    ({ type: "app", id: name, name, exec: name, keywords }) as LauncherItem;
  const ext = (id: number, name: string) =>
    ({ id, name, desc: "", emoji: "", color: "", screen: "x", enabled: true }) as unknown as Extension;
  const groups = (q: string, apps: LauncherItem[], exts: Extension[]) =>
    Object.keys(
      buildGroups({
        q,
        answer: null,
        actions: { top: [], auto: [], bottom: [] },
        apps: matchApps(q, apps),
        extensions: matchExtensions(q, exts),
        clipboard: [],
        maxResults: 8,
      }),
    );

  it("na frente de apps que só combinam por sinônimo", () => {
    expect(groups("emoji", [app("Characters", ["emoji"])], [ext(1, "Emoji")])[0]).toBe("Extensões");
  });
  it("mas não quando o nome só começa igual, nem na frente de um app de mesmo nome", () => {
    expect(groups("emo", [app("Characters", ["emo"])], [ext(1, "Emoji")])[0]).toBe("Aplicativos");
    expect(groups("docker", [app("Docker", [])], [ext(1, "Docker")])[0]).toBe("Aplicativos");
  });
});
