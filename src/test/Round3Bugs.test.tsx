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
