import { fold } from "@/lib/text";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";
import { clipMatches, expandQuery, rank, scoreText, scoreWithSynonyms } from "@/screens/launcher/search";

const listeners: Record<string, (e: { payload: unknown }) => void> = {};
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn((name: string, cb: (e: { payload: unknown }) => void) => {
    listeners[name] = cb;
    return Promise.resolve(() => {});
  }),
}));

const mockInvoke = invoke as ReturnType<typeof vi.fn>;

const app = (name: string, extra: Record<string, unknown> = {}) => ({
  type: "app",
  id: name,
  name,
  exec: name.toLowerCase(),
  icon: null,
  description: null,
  keywords: [],
  ...extra,
});
const sys = (id: string, name: string, confirm = false, keywords: string[] = []) => ({
  type: "system",
  id,
  name,
  exec: `cmd ${id}`,
  icon: null,
  description: null,
  keywords,
  confirm,
});

let items: unknown[];
let files: unknown[];
let clip: { id: number; type: string; content: string; timestamp: number }[];
let calc: unknown;

beforeEach(() => {
  localStorage.clear();
  items = [];
  files = [];
  clip = [];
  calc = null;
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string) => {
    switch (cmd) {
      case "get_items":
        return Promise.resolve(items);
      case "search_files":
        return Promise.resolve(files);
      case "get_clipboard_history":
        return Promise.resolve(clip);
      case "get_answer":
        return Promise.resolve(calc);
      case "open_path":
        return Promise.resolve(null);
      default:
        return Promise.resolve(null);
    }
  });
});

const search = () => screen.getByPlaceholderText("Buscar apps, arquivos, ações...") as HTMLInputElement;

describe("search helpers", () => {
  it("ignora acentos e caixa", () => {
    expect(fold("  Configurações  do Corely ")).toBe("configuracoes do corely");
    expect(scoreText(fold("relatorio"), "Relatório final")).toBe(0);
  });

  it("ranking: começo do nome > começo de palavra > palavras > extra > contém", () => {
    expect(scoreText("as", "Ask")).toBe(0);
    expect(scoreText("as", "Mark As Read")).toBe(1);
    expect(scoreText("volume 100", "Mudar volume para 100")).toBe(2);
    expect(scoreText("calc", "GNOME Thing", ["Calculator"])).toBe(3);
    expect(scoreText("ass", "1Password")).toBe(4);
    expect(scoreText("as", "1Password")).toBeNull();
    const ranked = rank(
      ["1Password", "Ask", "Mark As Read"],
      (n) => scoreText("as", n),
      (n) => n,
    );
    expect(ranked).toEqual(["Ask", "Mark As Read"]);
  });

  it("sinônimos pt/en", () => {
    expect(expandQuery("calculadora")).toContain("calculator");
    expect(scoreWithSynonyms("calculadora", "Calculator")).toBe(3);
    expect(scoreWithSynonyms("configuracoes", "Settings")).toBe(3);
  });

  it("clipboard só casa no começo do texto ou de uma palavra perto do início", () => {
    expect(clipMatches("corely", "corely-teste-um")).toBe(true);
    expect(clipMatches("seg", "o segundo texto")).toBe(true);
    expect(clipMatches("calculadora", "x".repeat(300) + " calculadora")).toBe(false);
    expect(clipMatches("ul", "calculadora")).toBe(false);
  });
});

describe("Launcher — correções do relatório", () => {
  it("#1 arquivo abre com o programa padrão (open_path), nunca é executado", async () => {
    files = [
      { type: "file", id: "/h/zebraexec.sh", name: "zebraexec.sh", path: "/h/zebraexec.sh", isDir: false },
    ];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "zebraexec");
    await screen.findByText("zebraexec.sh", {}, { timeout: 2000 });
    expect(screen.getByText("abrir arquivo")).toBeTruthy();
    await user.keyboard("{Enter}");
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("open_path", { path: "/h/zebraexec.sh" }));
    expect(mockInvoke).not.toHaveBeenCalledWith("launch_app", expect.anything());
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("hide_window"));
  });

  it("#1 falha ao abrir mostra erro e não esconde", async () => {
    files = [{ type: "file", id: "/h/a b.txt", name: "a b.txt", path: "/h/a b.txt", isDir: false }];
    mockInvoke.mockImplementation((cmd: string) =>
      cmd === "search_files"
        ? Promise.resolve(files)
        : cmd === "open_path"
          ? Promise.reject("Não foi possível abrir a b.txt")
          : Promise.resolve(cmd === "get_items" || cmd === "get_clipboard_history" ? [] : null),
    );
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "a b");
    await screen.findByText("a b.txt", {}, { timeout: 2000 });
    await user.keyboard("{Enter}");
    expect(await screen.findByText(/Não foi possível abrir a b.txt/)).toBeTruthy();
    expect(mockInvoke).not.toHaveBeenCalledWith("hide_window");
  });

  it("#2 desligar pede confirmação e limpa a busca depois", async () => {
    items = [sys("system.shutdown", "Desligar", true)];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "desligar");
    await screen.findByText("Desligar");
    await user.keyboard("{Enter}");
    expect(mockInvoke).not.toHaveBeenCalledWith("launch_app", expect.anything());
    expect(screen.getByText(/Pressione Enter de novo para confirmar/)).toBeTruthy();
    expect(screen.getByText("confirmar")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(mockInvoke).toHaveBeenCalledWith("launch_app", {
      id: "system.shutdown",
      exec: "cmd system.shutdown",
    });
    expect(search().value).toBe("");
  });

  it("#2 a confirmação se perde ao mudar a busca", async () => {
    items = [sys("system.reboot", "Reiniciar", true)];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "reinic");
    await screen.findByText("Reiniciar");
    await user.keyboard("{Enter}");
    await user.type(search(), "i");
    await user.keyboard("{Enter}");
    expect(mockInvoke).not.toHaveBeenCalledWith("launch_app", expect.anything());
  });

  it("#11 clipboard fica depois das ações e não casa no meio de texto longo", async () => {
    items = [app("Calculator")];
    clip = [
      {
        id: 1,
        type: "text",
        content: "Um briefing longo que fala de calculadora e canto superior",
        timestamp: 0,
      },
    ];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "calculadora");
    const calcRow = await screen.findByText("Calculator");
    const clipRow = await screen.findByText(/Um briefing longo/);
    // The app comes first (and keeps Enter); the clipboard is the last group.
    expect(calcRow.compareDocumentPosition(clipRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(mockInvoke).toHaveBeenCalledWith("launch_app", { id: "Calculator", exec: "calculator" });
  });

  it("#12/#13 acentos, sinônimos, palavras-chave e Configurações do Corely", async () => {
    items = [
      app("Calculator", { keywords: ["math", "calculadora"] }),
      sys("system.shutdown", "Desligar", true, ["shutdown"]),
      sys("system.volume.100", "Mudar volume para 100", false, ["volume"]),
      sys("system.lock", "Bloquear tela", false, ["lock"]),
    ];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    for (const [q, expected] of [
      ["calculadora", "Calculator"],
      ["shutdown", "Desligar"],
      ["volume 100", "Mudar volume para 100"],
      ["bloquear", "Bloquear tela"],
      ["configuracoes", "Configurações do Corely"],
      ["configurações", "Configurações do Corely"],
    ] as const) {
      await user.clear(search());
      await user.type(search(), q);
      expect(await screen.findByText(expected), q).toBeTruthy();
    }
  });

  it("#14 'tr' não traz Janelas pela descrição", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "tr");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("Janelas")).toBeNull();
  });

  it("#15 item copiado depois de abrir aparece na busca", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await vi.waitFor(() => expect(listeners["clipboard-updated"]).toBeTruthy());
    clip = [{ id: 2, type: "text", content: "corely-teste-um", timestamp: 0 }];
    await act(async () => listeners["clipboard-updated"]({ payload: null }));
    await user.type(search(), "corely-teste");
    expect(await screen.findByText("corely-teste-um")).toBeTruthy();
  });

  it("#29 divisão por zero mostra a mensagem e Enter não copia", async () => {
    calc = {
      expression: "1/0",
      value: "Não é possível dividir por zero",
      detail: null,
      kind: "error",
      color: null,
    };
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "1/0");
    expect(await screen.findByText("Não é possível dividir por zero")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(mockInvoke).not.toHaveBeenCalledWith("write_clipboard", expect.anything());
  });

  it("#32/#33/#34/#20 plural, rótulo do Enter, erro limpo ao digitar, sem ⌘K", async () => {
    items = [app("Ask")];
    files = [{ type: "file", id: "/x", name: "zzz.txt", path: "/x", isDir: false }];
    mockInvoke.mockImplementation((cmd: string) =>
      cmd === "get_items"
        ? Promise.resolve(items)
        : cmd === "search_files"
          ? Promise.resolve(files)
          : cmd === "open_path"
            ? Promise.reject("boom")
            : Promise.resolve(cmd === "get_clipboard_history" ? [] : null),
    );
    localStorage.setItem("corely-exts", JSON.stringify({ 10: false })); // no "Buscar na web" row
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    expect(screen.queryByText("⌘K")).toBeNull();
    await user.type(search(), "ask");
    expect(await screen.findByText("1 resultado")).toBeTruthy();
    await user.clear(search());
    await user.type(search(), "zzz");
    await screen.findByText("zzz.txt", {}, { timeout: 2000 });
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("alert")).toBeTruthy();
    await user.type(search(), "z");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
