import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";
import { SnippetsScreen, discardSnippetDraft } from "@/screens/snippets";
import {
  DEFAULT_SNIPPETS,
  expandSnippet,
  sanitizeSnippet,
  searchSnippets,
  validateSnippet,
} from "@/screens/snippets/lib.snippets";
import { uuidV4 } from "@/screens/snippets/useSnippetActions";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const ctx = { now: new Date(2026, 11, 21, 9, 5), clipboard: "colado", uuid: () => "UUID" };

beforeEach(() => {
  discardSnippetDraft();
  localStorage.clear();
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string) => {
    if (cmd === "get_items" || cmd === "get_clipboard_history") return Promise.resolve([]);
    if (cmd === "read_clipboard") return Promise.resolve("texto do clipboard");
    return Promise.resolve(null);
  });
});

const search = () => screen.getByPlaceholderText("Buscar apps, arquivos, ações...");

describe("lib.snippets", () => {
  it("expande placeholders em português e inglês", () => {
    expect(expandSnippet("{data} {hora} | {date} {time}", ctx)).toBe("21/12/2026 09:05 | 21/12/2026 09:05");
    expect(expandSnippet("{datahora} {iso} {diasemana}", ctx)).toBe(
      "21/12/2026 09:05 2026-12-21 segunda-feira",
    );
    expect(expandSnippet("{clipboard}/{uuid}/{CLIPBOARD}", ctx)).toBe("colado/UUID/colado");
  });

  it("mantém placeholders desconhecidos e chaves soltas", () => {
    expect(expandSnippet("{foo} { data } {}", ctx)).toBe("{foo} { data } {}");
  });

  it("nomes do Object.prototype não são placeholders", () => {
    expect(expandSnippet("{constructor} {toString} {valueOf}", ctx)).toBe(
      "{constructor} {toString} {valueOf}",
    );
  });

  it("busca por conteúdo ignora nomes de placeholder", () => {
    expect(searchSnippets(DEFAULT_SNIPPETS, "data").map((s) => s.id)).toEqual(["today"]);
  });

  it("gera um UUID v4 novo a cada uso", () => {
    const a = expandSnippet("{uuid}", { ...ctx, uuid: uuidV4 });
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(expandSnippet("{uuid} {uuid}", { ...ctx, uuid: uuidV4 }).split(" ")[0]).not.toBe(
      expandSnippet("{uuid} {uuid}", { ...ctx, uuid: uuidV4 }).split(" ")[1],
    );
  });

  it("busca: palavra-chave exata, prefixo, nome e conteúdo", () => {
    const ids = (q: string) => searchSnippets(DEFAULT_SNIPPETS, q).map((s) => s.id);
    expect(ids("sig")).toEqual(["signature"]);
    expect(ids("da")).toEqual(["today"]);
    expect(ids("assinatura")).toEqual(["signature"]);
    expect(ids("atenciosamente")).toEqual(["signature"]);
    expect(ids("firefox")).toEqual([]);
  });

  it("valida e sanitiza", () => {
    const draft = { keyword: "Sig", name: "Outra", content: "x" };
    expect(validateSnippet(draft, DEFAULT_SNIPPETS)).toMatch(/já existe/);
    expect(validateSnippet(draft, DEFAULT_SNIPPETS, "signature")).toBeNull();
    expect(validateSnippet({ ...draft, keyword: "novo", content: "" }, DEFAULT_SNIPPETS)).toMatch(/vazio/);
    expect(validateSnippet({ ...draft, keyword: "novo", content: "   \n " }, DEFAULT_SNIPPETS)).toMatch(
      /vazio/,
    );
    expect(sanitizeSnippet(null)).toBeNull();
    expect(sanitizeSnippet({ id: "a", keyword: " A B ", name: "n", content: "c" })).toEqual({
      id: "a",
      keyword: "ab",
      name: "n",
      content: "c",
    });
  });
});

describe("Snippets no launcher", () => {
  it("palavra-chave exata vai ao topo e Enter copia o texto expandido", async () => {
    localStorage.setItem(
      "corely-snippets",
      JSON.stringify([{ id: "c", keyword: "cl", name: "Citar clipboard", content: "> {clipboard}" }]),
    );
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "cl");
    expect(await screen.findByText("Citar clipboard")).toBeTruthy();
    await user.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith("write_clipboard", { text: "> texto do clipboard" }),
    );
    expect(mockInvoke).toHaveBeenCalledWith("hide_window");
  });

  it("sugestões parciais não roubam o Enter dos apps", async () => {
    mockInvoke.mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "get_items"
          ? [{ type: "app", id: "sigil", name: "Sigil", exec: "sigil", icon: null, description: null }]
          : cmd === "get_clipboard_history"
            ? []
            : null,
      ),
    );
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await screen.findByText("Sigil");
    await user.type(search(), "si");
    expect(await screen.findByText("Assinatura de e-mail")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(mockInvoke).toHaveBeenCalledWith("launch_app", expect.objectContaining({ exec: "sigil" }));
  });

  it("palavra-chave exata cede o topo a um app que começa igual ('sig' abre o Sigil)", async () => {
    mockInvoke.mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "get_items"
          ? [{ type: "app", id: "sigil", name: "Sigil", exec: "sigil", icon: null, description: null }]
          : cmd === "get_clipboard_history"
            ? []
            : null,
      ),
    );
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await screen.findByText("Sigil");
    await user.type(search(), "sig");
    expect(await screen.findByText("Assinatura de e-mail")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(mockInvoke).toHaveBeenCalledWith("launch_app", expect.objectContaining({ exec: "sigil" }));
    expect(mockInvoke).not.toHaveBeenCalledWith("write_clipboard", expect.anything());
  });

  it("falha ao copiar aparece no rodapé e a janela não some", async () => {
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === "get_items" || cmd === "get_clipboard_history") return Promise.resolve([]);
      if (cmd === "write_clipboard") return Promise.reject("clipboard indisponível");
      return Promise.resolve(null);
    });
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "uuid");
    await screen.findByText("UUID novo");
    await user.keyboard("{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/clipboard indisponível/);
    expect(mockInvoke).not.toHaveBeenCalledWith("hide_window");
  });

  it("ids duplicados no armazenamento são descartados", async () => {
    localStorage.setItem(
      "corely-snippets",
      JSON.stringify([
        { id: "a", keyword: "aa", name: "Primeiro", content: "1" },
        { id: "a", keyword: "bb", name: "Clone", content: "2" },
      ]),
    );
    render(
      <AppProvider>
        <SnippetsScreen />
      </AppProvider>,
    );
    expect(screen.getAllByText("Primeiro").length).toBeGreaterThan(0);
    expect(screen.queryByText("Clone")).toBeNull();
  });

  it("não lê o clipboard quando o snippet não usa {clipboard}", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "uuid");
    await screen.findByText("UUID novo");
    await user.keyboard("{Enter}");
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("hide_window"));
    expect(mockInvoke).not.toHaveBeenCalledWith("read_clipboard");
  });
});

describe("Tela de Snippets", () => {
  it("cria, edita e exclui um snippet", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <SnippetsScreen />
      </AppProvider>,
    );

    await user.click(screen.getByLabelText("Novo snippet"));
    await user.type(screen.getByLabelText("Nome"), "Endereço");
    await user.type(screen.getByLabelText("Palavra-chave"), "end");
    await user.type(screen.getByLabelText("Conteúdo"), "Rua A, 1");
    await user.click(screen.getByText("Salvar"));
    const stored = () => JSON.parse(localStorage.getItem("corely-snippets")!);
    expect(stored().find((s: { keyword: string }) => s.keyword === "end").content).toBe("Rua A, 1");

    await user.clear(screen.getByLabelText("Conteúdo"));
    await user.type(screen.getByLabelText("Conteúdo"), "Rua B, 2");
    await user.click(screen.getByText("Salvar"));
    expect(stored().filter((s: { keyword: string }) => s.keyword === "end")).toHaveLength(1);
    expect(stored().find((s: { keyword: string }) => s.keyword === "end").content).toBe("Rua B, 2");

    fireEvent.click(screen.getByLabelText("Excluir snippet"));
    expect(stored().some((s: { keyword: string }) => s.keyword === "end")).toBe(false);
  });

  it("trocar de snippet salva a edição pendente", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <SnippetsScreen />
      </AppProvider>,
    );
    // "Data de hoje" is selected first.
    await user.clear(screen.getByLabelText("Nome"));
    await user.type(screen.getByLabelText("Nome"), "Hoje");
    await user.click(screen.getByText("UUID novo"));
    const stored = JSON.parse(localStorage.getItem("corely-snippets")!);
    expect(stored.find((s: { id: string }) => s.id === "today").name).toBe("Hoje");
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("UUID novo");
  });

  it("edição inválida bloqueia a troca e mostra o erro", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <SnippetsScreen />
      </AppProvider>,
    );
    await user.clear(screen.getByLabelText("Palavra-chave"));
    await user.type(screen.getByLabelText("Palavra-chave"), "uuid");
    await user.click(screen.getByText("UUID novo"));
    expect(screen.getByRole("alert").textContent).toMatch(/já existe/);
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("Data de hoje");
  });

  it("insere placeholder e mostra erro de validação", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <SnippetsScreen />
      </AppProvider>,
    );
    await user.click(screen.getByLabelText("Novo snippet"));
    await user.click(screen.getByRole("button", { name: "{data}" }));
    expect((screen.getByLabelText("Conteúdo") as HTMLTextAreaElement).value).toBe("{data}");
    await user.click(screen.getByText("Salvar"));
    expect(screen.getByRole("alert").textContent).toMatch(/nome/);
  });
});
