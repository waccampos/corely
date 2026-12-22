import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider } from "@/context/AppContext";
import { ClipboardScreen } from "@/screens/clipboard";
import { ScriptsScreen } from "@/screens/scripts";
import { SnippetsScreen, discardSnippetDraft } from "@/screens/snippets";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const calls = (cmd: string) => mockInvoke.mock.calls.filter(([c]) => c === cmd).map(([, args]) => args);
const app = (el: React.ReactElement) => render(<AppProvider>{el}</AppProvider>);
const marked = () => {
  const rows = document.querySelectorAll('[aria-current="true"]');
  expect(rows).toHaveLength(1);
  return rows[0].textContent!;
};
const scrollable = (el: HTMLElement) => {
  Object.defineProperty(el, "clientHeight", { value: 100 });
  return el;
};

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  discardSnippetDraft();
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(async (cmd: string, args?: Record<string, any>) => {
    switch (cmd) {
      case "get_clipboard_history":
        return ["um", "dois", "três"].map((content, i) => ({
          id: i + 1,
          type: "text",
          content,
          timestamp: 0,
        }));
      case "list_scripts":
        return ["A", "B", "C"].map((title) => ({
          path: `/${title}`,
          fileName: title,
          title,
          icon: null,
          description: null,
          mode: "output",
          argument: title === "B" ? "nome" : null,
        }));
      case "run_script":
        return { code: 0, stdout: `saída de ${args!.path}`, stderr: "", timedOut: false };
      default:
        return null;
    }
  });
});

describe("Histórico: lista e painel", () => {
  const open = async () => {
    const user = userEvent.setup();
    render(<ClipboardScreen />);
    await screen.findAllByText("um");
    return user;
  };

  it("↑ no primeiro vai ao último, e → entra no painel em Copiar", async () => {
    const user = await open();
    await user.keyboard("{ArrowUp}");
    expect(marked()).toContain("três");
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement!.textContent).toContain("Copiar");
    await user.keyboard("{Enter}");
    expect(calls("write_clipboard")).toEqual([{ text: "três" }]);
    expect(calls("paste_text")).toEqual([]);
    await user.keyboard("{ArrowRight}{Enter}");
    expect(calls("paste_text")).toEqual([{ text: "três" }]);
  });

  it("#65 no painel, ↓ rola o texto; ← e Esc voltam à lista", async () => {
    const user = await open();
    await user.keyboard("{ArrowRight}");
    const text = scrollable(screen.getByLabelText("Texto copiado"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(text.scrollTop).toBeGreaterThan(0);
    expect(marked()).toContain("um");
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement!.tagName).toBe("INPUT");
    await user.keyboard("{ArrowRight}{Escape}");
    expect(document.activeElement!.tagName).toBe("INPUT");
  });
});

describe("#54, #55 e #56 Snippets pelas setas", () => {
  const seed = ["um", "dois", "três"].map((n) => ({
    id: n,
    keyword: n,
    name: `S ${n}`,
    content: `texto ${n}`,
  }));
  const stored = () => JSON.parse(localStorage.getItem("corely-snippets")!);
  const open = () => {
    localStorage.setItem("corely-snippets", JSON.stringify(seed));
    const user = userEvent.setup();
    app(<SnippetsScreen />);
    return user;
  };
  const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

  it("abre com o filtro em foco e o primeiro marcado; ↓ mostra a prévia e Enter copia", async () => {
    const user = open();
    expect(document.activeElement).toBe(field("Filtrar snippets"));
    expect(marked()).toContain("S um");
    await user.keyboard("{ArrowDown}");
    expect(marked()).toContain("S dois");
    expect(field("Conteúdo").value).toBe("texto dois");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(calls("write_clipboard")).toEqual([{ text: "texto dois" }]));
  });

  it("passar pela lista não salva nem bloqueia, e o rascunho inválido continua lá", async () => {
    const user = open();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(field("Nome"));
    await user.clear(field("Palavra-chave"));
    await user.type(field("Palavra-chave"), "dois");
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(field("Filtrar snippets"));
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(field("Nome").value).toBe("S três");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(stored()).toEqual(seed);
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(field("Palavra-chave").value).toBe("dois");
    expect(stored()).toEqual(seed);
  });

  it("entrar em outro com rascunho inválido volta ao rascunho e explica", async () => {
    const user = open();
    await user.keyboard("{ArrowRight}");
    await user.clear(field("Palavra-chave"));
    await user.type(field("Palavra-chave"), "dois");
    await user.keyboard("{Escape}{ArrowDown}{ArrowRight}");
    expect(screen.getByRole("alert").textContent).toMatch(/já existe/);
    expect(field("Nome").value).toBe("S um");
    expect(marked()).toContain("S um");
  });

  it("'Novo snippet' leva o cursor ao nome, e o rascunho novo não se perde nas setas", async () => {
    const user = open();
    act(() => screen.getByLabelText("Novo snippet").focus());
    await user.keyboard("{Enter}Meu");
    expect(document.activeElement).toBe(field("Nome"));
    await user.keyboard("{Escape}{ArrowDown}");
    expect(field("Nome").value).toBe("S um");
    await user.keyboard("{ArrowUp}");
    expect(field("Nome").value).toBe("Meu");
    expect(stored()).toEqual(seed);
  });

  it("Ctrl+Enter salva de qualquer campo, e excluir marca o vizinho", async () => {
    const user = open();
    await user.keyboard("{ArrowDown}{ArrowRight}X");
    await user.click(field("Conteúdo"));
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(stored()[1].name).toContain("X");
    act(() => screen.getByLabelText("Excluir snippet").focus());
    await user.keyboard("{Enter}");
    expect(marked()).toContain("S três");
    await user.keyboard("{Control>}z{/Control}");
    expect(stored()).toHaveLength(3);
  });
});

describe("#54, #55, #57 e #65 Scripts pelas setas", () => {
  const open = async () => {
    const user = userEvent.setup();
    app(<ScriptsScreen />);
    await waitFor(() => expect(document.querySelector('[aria-current="true"]')).not.toBeNull());
    return user;
  };

  it("↓↓ Enter executa o 3º e o foco vai para a saída", async () => {
    const user = await open();
    expect(marked()).toContain("A");
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await screen.findByText("saída de /C");
    const output = screen.getByLabelText("Resultado do script");
    await waitFor(() => expect(document.activeElement).toBe(output));
    scrollable(output);
    await user.keyboard("{ArrowDown}");
    expect(output.scrollTop).toBeGreaterThan(0);
    await user.keyboard("{Escape}{ArrowUp}");
    expect(marked()).toContain("B");
  });

  it("Enter em um script com argumento leva ao campo, e Enter ali executa", async () => {
    const user = await open();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(document.activeElement).toBe(screen.getByLabelText("Argumento: nome"));
    expect(calls("run_script")).toEqual([]);
    await user.keyboard("ana{Enter}");
    await waitFor(() => expect(calls("run_script")).toHaveLength(1));
  });
});

describe("#57 lista que fica vazia", () => {
  it("remover o último item pelo painel devolve o foco à busca", async () => {
    const user = userEvent.setup();
    let items = [{ id: 1, type: "text", content: "único", timestamp: 0 }];
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "delete_clipboard_item") items = [];
      return cmd === "get_clipboard_history" ? items : null;
    });
    render(<ClipboardScreen />);
    await screen.findAllByText("único");
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{Enter}");
    await screen.findByText("Nenhum item no histórico");
    expect(document.activeElement!.tagName).toBe("INPUT");
  });
});
