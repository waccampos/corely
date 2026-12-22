import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider } from "@/context/AppContext";
import { ColorPickerScreen } from "@/screens/colorpicker";
import { JsonFormatterScreen } from "@/screens/jsonformatter";
import { QrCodeScreen } from "@/screens/qrcode";
import { TimersScreen } from "@/screens/timers";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const calls = (cmd: string) => mockInvoke.mock.calls.filter(([c]) => c === cmd).map(([, args]) => args);
const app = (el: React.ReactElement) => render(<AppProvider>{el}</AppProvider>);
const focused = () => document.activeElement as HTMLElement;
type T = { id: number; label: string; dueAt: number; durationMs: number | null };
let timers: T[];

beforeEach(() => {
  localStorage.clear();
  timers = [1, 2, 3].map((id) => ({ id, label: `t${id}`, dueAt: Date.now() + id * 3.6e6, durationMs: null }));
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(async (cmd: string, args?: Record<string, any>) => {
    switch (cmd) {
      case "list_timers":
        return [...timers];
      case "cancel_timer":
        timers = timers.filter((t) => t.id !== args!.id);
        return null;
      case "create_timer":
        timers.push({ id: 9, label: args!.label, dueAt: args!.dueAt, durationMs: args!.durationMs });
        return null;
      case "generate_qr":
        return ["10", "01"];
      default:
        return null;
    }
  });
});

describe("#54 Timers pelas setas", () => {
  it("↓↓↓↓ Enter cancela o 3º, o vizinho recebe o foco e Ctrl+Z desfaz", async () => {
    const user = userEvent.setup();
    app(<TimersScreen />);
    await screen.findByText("t3");
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(focused().getAttribute("aria-label")).toBe("Cancelar t3");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByText("t3")).toBeNull());
    await waitFor(() => expect(focused().getAttribute("aria-label")).toBe("Cancelar t2"));
    await user.keyboard("{Control>}z{/Control}");
    expect(await screen.findByText("t3")).toBeTruthy();
  });

  it("↓ vai aos tempos prontos e → escolhe outro", async () => {
    const user = userEvent.setup();
    app(<TimersScreen />);
    await screen.findByText("t3");
    await user.keyboard("{ArrowDown}{ArrowRight}{Enter}");
    await waitFor(() => expect(calls("create_timer")).toHaveLength(1));
    expect(calls("create_timer")[0].durationMs).toBe(600_000);
  });
});

describe("#54, #55 e #60 Color Picker pelas setas", () => {
  it("abre no código; → vai aos formatos, Enter copia e ← volta", async () => {
    const user = userEvent.setup();
    app(<ColorPickerScreen />);
    const code = screen.getByLabelText("Código hexadecimal");
    expect(focused()).toBe(code);
    await user.keyboard("{ArrowRight}{ArrowDown}{Enter}");
    expect(calls("write_clipboard")).toEqual([{ text: "rgb(0, 230, 118)" }]);
    await user.keyboard("{ArrowLeft}");
    expect(focused()).toBe(code);
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(focused()).toBe(screen.getByLabelText("Escolher cor"));
    expect(focused().closest("label")!.className).toContain("nav-focus-within");
  });

  it("passar pelas opções não mexe nas cores recentes", async () => {
    const user = userEvent.setup();
    app(<ColorPickerScreen />);
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowDown}");
    expect(localStorage.getItem("corely-recent-colors")).toBeNull();
  });
});

describe("#54 e #65 JSON pelas setas", () => {
  it("Ctrl+Enter formata; ↓ vai aos botões, → anda, ↑ volta; a saída rola", async () => {
    const user = userEvent.setup();
    app(<JsonFormatterScreen />);
    await user.click(screen.getByLabelText("Entrada JSON"));
    await user.keyboard('{{"a":1}');
    await user.keyboard("{Control>}{Enter}{/Control}");
    const output = screen.getByLabelText("Saída JSON");
    expect(output.textContent).toContain('"a": 1');
    await user.keyboard("{ArrowDown}");
    expect(focused().textContent).toBe("1 espaço");
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{Enter}");
    expect(output.textContent).toBe('{"a":1}');
    await user.keyboard("{ArrowDown}");
    expect(focused()).toBe(output);
    Object.defineProperty(output, "clientHeight", { value: 100 });
    fireEvent.keyDown(output, { key: "ArrowDown" });
    expect(output.scrollTop).toBeGreaterThan(0);
    act(() => screen.getByText("1 espaço").focus());
    await user.keyboard("{ArrowUp}");
    expect(focused()).toBe(screen.getByLabelText("Entrada JSON"));
  });
});

describe("#54 QR Code pelas setas", () => {
  it("↓ e → chegam aos botões, e Ctrl+Enter copia a imagem", async () => {
    const user = userEvent.setup();
    app(<QrCodeScreen />);
    await user.keyboard("oi");
    await screen.findByLabelText("QR Code");
    await user.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(calls("copy_qr")).toHaveLength(1));
    await user.keyboard("{ArrowDown}");
    expect(focused().textContent).toBe("Copiar imagem");
    await user.keyboard("{ArrowRight}");
    expect(focused().textContent).toBe("Salvar PNG");
    await user.keyboard("{ArrowUp}");
    expect(focused()).toBe(screen.getByLabelText("Texto do QR Code"));
  });
});
