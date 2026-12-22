import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";
import { WindowsScreen } from "@/screens/windows";
import { matchWindowCommands } from "@/screens/windows/lib.windows";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string) => {
    if (cmd === "window_action") return Promise.resolve(null);
    if (cmd === "get_answer") return Promise.resolve(null);
    return Promise.resolve([]);
  });
});

const search = () => screen.getByPlaceholderText("Buscar apps, arquivos, ações...");
const actions = (q: string) => matchWindowCommands(q)?.commands.map((c) => c.action);

describe("matchWindowCommands", () => {
  it("'janela …' é comando explícito e filtra pelo termo", () => {
    expect(matchWindowCommands("janela esquerda")).toMatchObject({ position: "top" });
    expect(actions("janela esquerda")).toEqual(["left-half"]);
    expect(actions("janela esquerdo")).toEqual(["top-left", "bottom-left"]);
    expect(actions("window left")).toEqual(["left-half", "top-left", "bottom-left"]);
    expect(actions("janela ")).toHaveLength(11);
    expect(actions("janela máxi")).toEqual(["maximize", "almost-maximize"]);
  });

  it("verbo/frase exata é 'auto'; prefixo é sugestão", () => {
    expect(matchWindowCommands("maximizar")).toMatchObject({
      position: "auto",
      commands: [{ action: "maximize" }],
    });
    expect(matchWindowCommands("Metade Direita")).toMatchObject({ position: "auto" });
    expect(matchWindowCommands("centra")).toMatchObject({
      position: "bottom",
      commands: [{ action: "center" }],
    });
  });

  it("palavras soltas e buscas comuns não disparam", () => {
    for (const q of ["esquerda", "cima", "centro", "jan", "janela", "firefox", "max", "janela xyz"])
      expect(matchWindowCommands(q)).toBeNull();
    // A bare English direction is only a suggestion at the end of the list.
    expect(matchWindowCommands("left")?.position).toBe("bottom");
  });
});

describe("Janelas no launcher", () => {
  it("'janela esquerda' + Enter chama window_action", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "janela esquerda");
    expect(await screen.findByText("Janela: Metade esquerda")).toBeTruthy();
    await user.keyboard("{Enter}");
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("window_action", { action: "left-half" }));
  });

  it("erro do backend (ex.: Wayland) aparece no rodapé", async () => {
    mockInvoke.mockImplementation((cmd: string) =>
      cmd === "window_action"
        ? Promise.reject("O gerenciamento de janelas só funciona em sessões X11")
        : Promise.resolve(cmd === "get_answer" ? null : []),
    );
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "maximizar");
    await screen.findByText("Janela: Maximizar");
    await user.keyboard("{Enter}");
    expect(await screen.findByText(/só funciona em sessões X11/)).toBeTruthy();
  });

  it("extensão desativada não mostra ações", async () => {
    localStorage.setItem("corely-exts", JSON.stringify({ 15: false }));
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "janela esquerda");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("Janela: Metade esquerda")).toBeNull();
  });
});

describe("Tela de janelas", () => {
  it("botões aplicam a ação e mostram erro", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <WindowsScreen />
      </AppProvider>,
    );
    await user.click(screen.getByText("Centralizar"));
    expect(mockInvoke).toHaveBeenCalledWith("window_action", { action: "center" });
    mockInvoke.mockImplementation(() => Promise.reject("Nenhuma janela para organizar"));
    await user.click(screen.getByText("Maximizar"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Nenhuma janela/);
  });
});
