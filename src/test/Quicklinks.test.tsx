import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AppProvider } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";
import { QuicklinksScreen } from "@/screens/quicklinks";
import {
  DEFAULT_QUICKLINKS,
  buildUrl,
  matchQuicklinks,
  validateQuicklink,
} from "@/screens/quicklinks/lib.quicklinks";
import { openAndHide } from "@/screens/quicklinks/useQuicklinkActions";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const mockOpen = openUrl as ReturnType<typeof vi.fn>;
const google = DEFAULT_QUICKLINKS[0];

beforeEach(() => {
  localStorage.clear();
  mockOpen.mockClear();
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string) =>
    Promise.resolve(cmd === "get_items" || cmd === "get_clipboard_history" ? [] : null),
  );
});

describe("lib.quicklinks", () => {
  it("monta a URL codificando o termo", () => {
    expect(buildUrl(google, "café & pão")).toBe("https://www.google.com/search?q=caf%C3%A9%20%26%20p%C3%A3o");
  });

  it("sem termo abre o próprio site", () => {
    expect(buildUrl(google, "")).toBe("https://www.google.com");
    expect(buildUrl({ ...google, url: "https://example.com/x" }, "")).toBe("https://example.com/x");
  });

  it("palavra-chave exata + espaço busca o termo", () => {
    const m = matchQuicklinks(DEFAULT_QUICKLINKS, "yt", "lofi", true);
    expect(m).toHaveLength(1);
    expect(m[0].url).toBe("https://www.youtube.com/results?search_query=lofi");
  });

  it("sem espaço sugere por palavra-chave ou nome", () => {
    const names = matchQuicklinks(DEFAULT_QUICKLINKS, "you", "", false).map((m) => m.link.name);
    expect(names).toEqual(["YouTube"]);
    expect(matchQuicklinks(DEFAULT_QUICKLINKS, "firefox", "", false)).toEqual([]);
  });

  it("{query} no domínio sem termo não gera URL inválida", () => {
    const link = { ...google, url: "https://{query}.example.com" };
    expect(buildUrl(link, "")).toBe("");
    expect(matchQuicklinks([{ ...link, keyword: "ex" }], "ex", "", false)).toEqual([]);
  });

  it("openAndHide recusa URLs que não são http(s)", async () => {
    await openAndHide("mailto:alguem@example.com");
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it("valida o formulário", () => {
    const ok = { keyword: "so", name: "Stack Overflow", url: "https://stackoverflow.com/search?q={query}" };
    expect(validateQuicklink(ok, DEFAULT_QUICKLINKS)).toBeNull();
    expect(validateQuicklink({ ...ok, keyword: "G" }, DEFAULT_QUICKLINKS)).toMatch(/já existe/);
    expect(validateQuicklink({ ...ok, url: "javascript:alert(1)" }, DEFAULT_QUICKLINKS)).toMatch(/http/);
    expect(validateQuicklink({ ...ok, keyword: " " }, DEFAULT_QUICKLINKS)).toMatch(/palavra-chave/);
  });
});

describe("Quicklinks no launcher", () => {
  const type = async (text: string) => {
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Buscar apps, arquivos, ações..."), text);
    return user;
  };

  it("'g gatos' busca no Google e Enter abre a URL e esconde a janela", async () => {
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    const user = await type("g gatos");
    expect(await screen.findByText('Buscar "gatos" no Google')).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(mockOpen).toHaveBeenCalledWith("https://www.google.com/search?q=gatos");
    expect(mockInvoke).toHaveBeenCalledWith("hide_window");
  });

  it("qualquer busca oferece 'Buscar na web' no fim", async () => {
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await type("receita de bolo");
    expect(await screen.findByText("Buscar na web")).toBeTruthy();
    expect(screen.getByText('Buscar "receita de bolo" no Google')).toBeTruthy();
  });

  it("desativar a extensão remove os resultados", async () => {
    localStorage.setItem("corely-exts", JSON.stringify({ 10: false }));
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await type("g gatos");
    await screen.findByText(/Sem resultados para/);
    expect(screen.queryByText('Buscar "gatos" no Google')).toBeNull();
  });
});

describe("Quicklinks — regressões da revisão", () => {
  const apps = [
    {
      type: "app",
      id: "transmission",
      name: "Transmission",
      exec: "transmission-gtk",
      icon: null,
      description: null,
    },
    { type: "app", id: "gimp", name: "GIMP", exec: "gimp", icon: null, description: null },
  ];

  it.each([
    ["tr", "transmission-gtk"],
    ["gi", "gimp"],
  ])("'%s' + Enter abre o app, não a sugestão de quicklink", async (query, exec) => {
    mockInvoke.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "get_items" ? apps : cmd === "get_clipboard_history" ? [] : null),
    );
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await screen.findByText("Transmission");
    await user.type(screen.getByPlaceholderText("Buscar apps, arquivos, ações..."), query);
    await user.keyboard("{Enter}");
    expect(mockInvoke).toHaveBeenCalledWith("launch_app", expect.objectContaining({ exec }));
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it("dados corrompidos no localStorage não quebram o launcher", async () => {
    localStorage.setItem("corely-quicklinks", JSON.stringify([null, { id: "x" }, 42]));
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(screen.getByPlaceholderText("Buscar apps, arquivos, ações..."), "g gatos");
    expect(await screen.findByText('Buscar "gatos" no Google')).toBeTruthy();
  });

  it("itens válidos sobrevivem e a palavra-chave é normalizada", async () => {
    localStorage.setItem(
      "corely-quicklinks",
      JSON.stringify([
        null,
        {
          id: "so",
          keyword: " SO ",
          name: "Stack Overflow",
          url: "https://stackoverflow.com/search?q={query}",
        },
      ]),
    );
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(screen.getByPlaceholderText("Buscar apps, arquivos, ações..."), "so rust");
    expect(await screen.findByText('Buscar "rust" no Stack Overflow')).toBeTruthy();
  });
});

describe("Tela de Quicklinks", () => {
  it("restaurar padrões pede um segundo clique", async () => {
    localStorage.setItem(
      "corely-quicklinks",
      JSON.stringify([{ id: "a", keyword: "a", name: "Meu site", url: "https://a.com" }]),
    );
    const user = userEvent.setup();
    render(
      <AppProvider>
        <QuicklinksScreen />
      </AppProvider>,
    );
    await user.click(screen.getByText("Restaurar padrões"));
    expect(screen.getByText("Meu site")).toBeTruthy();
    await user.click(screen.getByText("Clique de novo para apagar os personalizados"));
    expect(screen.queryByText("Meu site")).toBeNull();
    expect(screen.getByText("Google")).toBeTruthy();
  });

  it("adiciona, valida e remove quicklinks", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <QuicklinksScreen />
      </AppProvider>,
    );
    expect(screen.getByText("Google")).toBeTruthy();

    await user.type(screen.getByLabelText("Palavra-chave"), "so");
    await user.type(screen.getByLabelText("Nome"), "Stack Overflow");
    await user.type(screen.getByLabelText("URL"), "ftp://x");
    await user.click(screen.getByText("Adicionar"));
    expect(screen.getByRole("alert").textContent).toMatch(/http/);

    await user.clear(screen.getByLabelText("URL"));
    await user.type(screen.getByLabelText("URL"), "https://stackoverflow.com/search?q={{query}");
    await user.click(screen.getByText("Adicionar"));
    expect(screen.getByText("Stack Overflow")).toBeTruthy();
    expect(
      JSON.parse(localStorage.getItem("corely-quicklinks")!).some(
        (l: { keyword: string }) => l.keyword === "so",
      ),
    ).toBe(true);

    fireEvent.click(screen.getByLabelText("Remover Stack Overflow"));
    expect(screen.queryByText("Stack Overflow")).toBeNull();
  });
});
