import { render, screen } from "@testing-library/react";
import { AppProvider } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";
import { invoke } from "@tauri-apps/api/core";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  mockInvoke.mockImplementation((cmd: string) => {
    if (cmd === "get_items") return Promise.resolve([]);
    if (cmd === "get_clipboard_history")
      return Promise.resolve([
        { id: 1, type: "text", content: "npm install tailwindcss", timestamp: 1700000000 },
      ]);
    return Promise.resolve(null);
  });
});

describe("LauncherScreen — grupos", () => {
  it("exibe o grupo 'Extensões' com extensões ativas", async () => {
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    expect(await screen.findByText("Extensões")).toBeTruthy();
    expect(await screen.findByText("Clipboard History")).toBeTruthy();
  });

  it("não exibe extensões inativas (Docker Manager está disabled por padrão)", async () => {
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await screen.findByText("Clipboard History");
    expect(screen.queryByText("Docker Manager")).toBeNull();
  });

  it("exibe o grupo 'Clipboard' com itens do histórico", async () => {
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    expect(await screen.findByText("Clipboard")).toBeTruthy();
    expect(await screen.findByText("npm install tailwindcss")).toBeTruthy();
  });
});

describe("LauncherScreen — calculadora inline", () => {
  const typeQuery = async (text: string) => {
    const { default: userEvent } = await import("@testing-library/user-event");
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Buscar apps, arquivos, ações..."), text);
    return user;
  };

  beforeEach(() => {
    mockInvoke.mockImplementation((cmd: string, args?: { query?: string }) => {
      if (cmd === "get_items") return Promise.resolve([]);
      if (cmd === "get_clipboard_history") return Promise.resolve([]);
      if (cmd === "get_answer") {
        const results: Record<string, object> = {
          "2+2": { expression: "2+2", value: "4", detail: null, kind: "math", color: null },
          "50 usd": {
            expression: "50 USD to BRL",
            value: "283.77 BRL",
            kind: "currency",
            color: null,
            detail: "1 USD = 5.68 BRL · cotação atual · open.er-api.com",
          },
          "#ff8800": {
            expression: "#ff8800",
            value: "rgb(255, 136, 0)",
            kind: "color",
            color: "#ff8800",
            detail: "hsl(32, 100%, 50%)",
          },
        };
        return Promise.resolve(results[args?.query ?? ""] ?? null);
      }
      return Promise.resolve(null);
    });
  });

  it("mostra o resultado no grupo 'Calculadora'", async () => {
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await typeQuery("2+2");
    expect(await screen.findByText("Calculadora")).toBeTruthy();
    expect(await screen.findByText("4")).toBeTruthy();
  });

  it("Enter copia o resultado e esconde a janela", async () => {
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    const user = await typeQuery("2+2");
    await screen.findByText("4");
    await user.keyboard("{Enter}");
    expect(mockInvoke).toHaveBeenCalledWith("write_clipboard", { text: "4" });
    expect(mockInvoke).toHaveBeenCalledWith("hide_window");
  });

  it("não mostra a calculadora para buscas comuns", async () => {
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await typeQuery("firefox");
    await screen.findByText("Buscar na web");
    expect(screen.queryByText("Calculadora")).toBeNull();
  });

  it("câmbio mostra grupo próprio e a linha de detalhe com a cotação", async () => {
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await typeQuery("50 usd");
    expect(await screen.findByText("Câmbio")).toBeTruthy();
    expect(await screen.findByText("283.77 BRL")).toBeTruthy();
    expect(screen.getByText(/cotação atual/)).toBeTruthy();
  });

  it("cores mostram uma amostra da cor", async () => {
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await typeQuery("#ff8800");
    expect(await screen.findByText("rgb(255, 136, 0)")).toBeTruthy();
    expect(screen.getByTestId("answer-swatch").style.background).toBe("rgb(255, 136, 0)");
  });
});
