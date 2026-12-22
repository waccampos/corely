import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import App from "@/App";
import { discardSnippetDraft } from "@/screens/snippets";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
let handlers: Record<string, Set<(e: { payload: unknown }) => void>> = {};
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (event: string, h: (e: { payload: unknown }) => void) => {
    (handlers[event] ??= new Set()).add(h);
    return () => handlers[event]?.delete(h);
  },
}));
const emit = (event: string, payload?: unknown) =>
  act(async () => handlers[event]?.forEach((h) => h({ payload })));
const goTo = (target: string) => emit("corely://navigate", target);
const hides = () => mockInvoke.mock.calls.filter(([c]) => c === "hide_window").length;
const marked = () => document.querySelector('[aria-current="true"]')?.textContent;
const search = () => screen.queryByPlaceholderText(/Buscar apps/);

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  discardSnippetDraft();
  handlers = {};
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(async (cmd: string) => (cmd === "get_answer" ? null : []));
});

const open = async () => {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByText("Extensões");
  await user.click(search()!);
  return user;
};

describe("#49 Tab circula dentro da janela", () => {
  it("do último elemento volta ao primeiro, e Shift+Tab faz o contrário", async () => {
    await open();
    const gear = screen.getByLabelText("Configurações");
    // Canceled: the browser would leave the page, and the window would close.
    expect(fireEvent.keyDown(search()!, { key: "Tab" })).toBe(false);
    expect(document.activeElement).toBe(gear);
    expect(fireEvent.keyDown(gear, { key: "Tab", shiftKey: true })).toBe(false);
    expect(document.activeElement).toBe(search());
  });

  it("Shift+Tab chega sem nome no WebKitGTK, e mesmo assim não sai da janela", async () => {
    await open();
    const gear = screen.getByLabelText("Configurações");
    act(() => gear.focus());
    expect(fireEvent.keyDown(gear, { key: "Unidentified", code: "Tab", shiftKey: true })).toBe(false);
    expect(document.activeElement).toBe(search());
  });

  it("passa por todas as áreas da tela, uma parada por lista", async () => {
    const user = await open();
    await goTo("quicklinks");
    const stops = new Set<Element>();
    for (let i = 0; i < 12; i++) {
      await user.keyboard("{Tab}");
      expect(document.activeElement).not.toBe(document.body);
      stops.add(document.activeElement!);
    }
    // Gear, 3 fields, add, list and restore.
    expect(stops.size).toBe(7);
  });

  it("clicar fora continua fechando", async () => {
    await open();
    act(() => void window.dispatchEvent(new Event("blur")));
    expect(hides()).toBe(1);
  });

  it("a captura de atalho ainda recebe o Tab", async () => {
    mockInvoke.mockImplementation(async (cmd: string) =>
      cmd === "get_shortcuts"
        ? [{ action: "Abrir Corely", keys: ["⌃", "\\"] }]
        : cmd === "get_answer"
          ? null
          : [],
    );
    const user = await open();
    await goTo("settings");
    await user.keyboard("{ArrowDown}");
    await user.click(await screen.findByLabelText("Editar atalho Abrir Corely"));
    fireEvent.keyDown(screen.getByLabelText("Novo atalho para Abrir Corely"), { key: "Tab", ctrlKey: true });
    await screen.findByLabelText("Editar atalho Abrir Corely");
    expect(mockInvoke.mock.calls.find(([c]) => c === "save_shortcut")?.[1].keys).toEqual(["⌃", "⇥"]);
  });
});

describe("#53 abrir pelo atalho principal", () => {
  it("volta à tela inicial, com a busca em foco e o primeiro item", async () => {
    await open();
    await goTo("processes");
    expect(search()).toBeNull();
    await emit("corely://opened");
    expect(search()).toBeTruthy();
    expect(document.activeElement).toBe(search());
  });

  it("na tela inicial, marca de novo o primeiro item", async () => {
    const user = await open();
    const first = marked();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(marked()).not.toBe(first);
    await emit("corely://opened");
    expect(marked()).toBe(first);
  });

  it.each([
    ["snippets", "Nome"],
    ["quicklinks", "Nome"],
    ["jsonformatter", "Entrada JSON"],
    ["qrcode", "Texto do QR Code"],
    ["timers", "Novo timer ou lembrete"],
  ])("#7 com texto não salvo, %s continua aberta", async (target, label) => {
    const user = await open();
    await goTo(target);
    await user.type(screen.getByLabelText(label), "abc");
    await emit("corely://opened");
    expect(search()).toBeNull();
    expect((screen.getByLabelText(label) as HTMLInputElement).value).toContain("abc");
    await user.clear(screen.getByLabelText(label));
  });
});
