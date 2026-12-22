import { render, screen, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const shutdown = {
  type: "system", id: "system.shutdown", name: "Desligar", description: "Desligar o computador",
  exec: "systemctl poweroff", icon: null, keywords: ["shutdown"], confirm: true,
};

beforeEach(() => {
  localStorage.clear();
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string) =>
    Promise.resolve(cmd === "get_items" ? [shutdown] : cmd === "calculate" ? null : [])
  );
});

const search = () => screen.getByPlaceholderText("Buscar apps, arquivos, ações...") as HTMLInputElement;

describe("#2 Enter segurado não confirma Desligar", () => {
  it("a repetição automática da tecla é ignorada", async () => {
    const user = userEvent.setup();
    render(<AppProvider><LauncherScreen /></AppProvider>);
    await user.type(search(), "desligar");
    await screen.findByText("Desligar");
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(await screen.findByText(/Pressione Enter de novo/)).toBeTruthy();
    for (let i = 0; i < 5; i++) fireEvent.keyDown(search(), { key: "Enter", repeat: true });
    expect(mockInvoke).not.toHaveBeenCalledWith("launch_app", expect.anything());
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(mockInvoke).toHaveBeenCalledWith("launch_app", expect.objectContaining({ id: "system.shutdown" }));
  });
});

describe("#39 busca antiga não gruda na nova", () => {
  it("ao reabrir, o texto anterior fica selecionado para ser substituído", async () => {
    const user = userEvent.setup();
    render(<AppProvider><LauncherScreen /></AppProvider>);
    await user.type(search(), "metade esquerda");
    act(() => { fireEvent.blur(window); fireEvent.focus(window); });
    const el = search();
    expect([el.selectionStart, el.selectionEnd]).toEqual([0, el.value.length]);
  });

  it("uma ação que fecha o Corely limpa a busca", async () => {
    localStorage.setItem("corely-exts", JSON.stringify({}));
    const user = userEvent.setup();
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    render(<AppProvider><LauncherScreen /></AppProvider>);
    await user.type(search(), "g gatos");
    await screen.findByText('Buscar "gatos" no Google');
    fireEvent.keyDown(search(), { key: "Enter" });
    await vi.waitFor(() => expect(search().value).toBe(""));
    hasFocus.mockRestore();
  });
});

import { SnippetsScreen, discardSnippetDraft } from "@/screens/snippets";
import { executeScript } from "@/screens/scripts/useScriptActions";
import { noteUserActivity } from "@/screens/scripts/lib.scripts";

describe("#42 excluir snippet pode ser desfeito", () => {
  it("Excluir mostra Desfazer, que traz o snippet de volta no lugar", async () => {
    discardSnippetDraft();
    const user = userEvent.setup();
    render(<AppProvider><SnippetsScreen /></AppProvider>);
    const name = (screen.getByLabelText("Nome") as HTMLInputElement).value;
    await user.click(screen.getByLabelText("Excluir snippet"));
    expect(screen.queryAllByText(name).filter((el) => el.closest("button")).length).toBe(0);
    await user.click(await screen.findByText("Desfazer"));
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe(name);
    expect(screen.getAllByText(name).length).toBeGreaterThan(0);
  });
});

describe("#48 variável entra no cursor", () => {
  it("{data} é inserido onde está o cursor", async () => {
    discardSnippetDraft();
    const user = userEvent.setup();
    render(<AppProvider><SnippetsScreen /></AppProvider>);
    const content = screen.getByLabelText("Conteúdo") as HTMLTextAreaElement;
    await user.clear(content);
    await user.type(content, "Olá mundo");
    content.setSelectionRange(4, 4);
    await user.click(screen.getByRole("button", { name: "{data}" }));
    expect(content.value).toBe("Olá {data}mundo");
  });
});

describe("#43 script lento não esconde o Corely depois que a pessoa seguiu em frente", () => {
  it("se a busca mudou durante a execução, não esconde", async () => {
    let finish!: (o: unknown) => void;
    mockInvoke.mockImplementation((cmd: string) =>
      cmd === "run_script" ? new Promise((r) => { finish = r; }) : Promise.resolve(null)
    );
    const s = { path: "/s/lento.sh", fileName: "lento.sh", title: "Lento", description: null, icon: null, mode: "silent" as const, argument: null };
    const done = executeScript(s, null, () => {});
    noteUserActivity(); // the user typed another search
    finish({ stdout: "", stderr: "", code: 0, timedOut: false });
    await done;
    expect(mockInvoke).not.toHaveBeenCalledWith("hide_window");
  });
});
