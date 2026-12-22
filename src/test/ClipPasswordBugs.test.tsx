import { render, screen, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { ClipboardScreen } from "@/screens/clipboard";
import { PasswordScreen } from "@/screens/password";
import { generate } from "@/screens/password/lib.password";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
let history: { id: number; type: string; content: string; timestamp: number }[];

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  history = [
    { id: 1, type: "text", content: "primeiro", timestamp: 0 },
    { id: 2, type: "text", content: "segundo", timestamp: 0 },
  ];
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(
    (cmd: string, args?: { id?: number; item?: (typeof history)[number]; index?: number }) => {
      switch (cmd) {
        case "get_clipboard_history":
          return Promise.resolve([...history]);
        case "delete_clipboard_item":
          history = history.filter((h) => h.id !== args!.id);
          return Promise.resolve(null);
        case "restore_clipboard_item":
          history.splice(args!.index!, 0, args!.item!);
          return Promise.resolve(null);
        default:
          return Promise.resolve(null);
      }
    },
  );
});

describe("Clipboard History", () => {
  it("#16 'Colar agora' cola (paste_text), não só copia", async () => {
    const user = userEvent.setup();
    render(<ClipboardScreen />);
    await screen.findAllByText("primeiro");
    await user.click(screen.getByText(/Colar agora/));
    expect(mockInvoke).toHaveBeenCalledWith("paste_text", { text: "primeiro" });
  });

  it("#18 Backspace não apaga; Delete apaga e dá para desfazer", async () => {
    render(<ClipboardScreen />);
    await screen.findAllByText("primeiro");
    fireEvent.keyDown(document, { key: "Backspace" });
    expect(mockInvoke).not.toHaveBeenCalledWith("delete_clipboard_item", expect.anything());
    await act(async () => {
      fireEvent.keyDown(document, { key: "Delete" });
    });
    expect(mockInvoke).toHaveBeenCalledWith("delete_clipboard_item", { id: 1 });
    const user = userEvent.setup();
    await user.click(await screen.findByText("Desfazer"));
    expect(mockInvoke).toHaveBeenCalledWith("restore_clipboard_item", expect.objectContaining({ index: 0 }));
    expect((await screen.findAllByText("primeiro")).length).toBeGreaterThan(0);
  });

  it("#17 botão Copiar tem cor de texto definida no tema escuro", async () => {
    render(<ClipboardScreen />);
    const btn = (await screen.findByText("Copiar")).closest("button")!;
    expect(btn.className).toMatch(/dark:text-zinc-200/);
  });
});

describe("Password Generator", () => {
  it("#21 respeita as opções e garante um caractere de cada tipo", () => {
    for (let i = 0; i < 200; i++) {
      const pw = generate(16, { upper: true, lower: true, nums: true, syms: true });
      expect(pw).toHaveLength(16);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[0-9]/);
      expect(pw).toMatch(/[^A-Za-z0-9]/);
      const only = generate(10, { upper: false, lower: true, nums: true, syms: false });
      expect(only).toMatch(/^[a-z0-9]+$/);
      expect(only).toMatch(/[0-9]/);
    }
  });

  it("#21 a primeira senha segue as opções mostradas e o padrão é 16", async () => {
    render(<PasswordScreen />);
    expect(screen.getByText("16")).toBeTruthy();
    const pw = document.querySelector("span.break-all")!.textContent!;
    expect(pw).toHaveLength(16);
    expect(pw).toMatch(/[A-Z]/);
    expect(pw).toMatch(/[0-9]/);
  });

  it("#8 copia como segredo (fora do histórico)", async () => {
    const user = userEvent.setup();
    render(<PasswordScreen />);
    await user.click(screen.getByText("Copiar senha"));
    expect(mockInvoke).toHaveBeenCalledWith("write_secret_clipboard", { text: expect.any(String) });
    expect(mockInvoke).not.toHaveBeenCalledWith("write_clipboard", expect.anything());
  });
});
