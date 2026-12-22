import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import App from "@/App";
import { AppProvider } from "@/context/AppContext";
import { ColorPickerScreen } from "@/screens/colorpicker";
import { JsonFormatterScreen } from "@/screens/jsonformatter";
import { SnippetsScreen, discardSnippetDraft } from "@/screens/snippets";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;

beforeEach(() => {
  discardSnippetDraft();
  localStorage.clear();
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string) =>
    Promise.resolve(["get_items", "get_clipboard_history", "get_shortcuts"].includes(cmd) ? [] : null),
  );
});

describe("#7 trabalho não salvo", () => {
  it("a tela atual é mantida quando a janela volta a ter foco", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByLabelText("Configurações"));
    expect(await screen.findByText("Aparência")).toBeTruthy();
    fireEvent.blur(window);
    fireEvent.focus(window);
    expect(screen.getByText("Aparência")).toBeTruthy();
  });

  it("JSON Formatter guarda a entrada ao sair e voltar; campo com foco ao abrir", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <AppProvider>
        <JsonFormatterScreen />
      </AppProvider>,
    );
    const input = screen.getByLabelText("Entrada JSON");
    expect(document.activeElement).toBe(input); // #25
    await user.type(input, '{{"a":1}');
    unmount();
    render(
      <AppProvider>
        <JsonFormatterScreen />
      </AppProvider>,
    );
    expect((screen.getByLabelText("Entrada JSON") as HTMLTextAreaElement).value).toBe('{"a":1}');
  });

  it("#26 recuo explicado e aplicado na hora", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <JsonFormatterScreen />
      </AppProvider>,
    );
    const input = screen.getByLabelText("Entrada JSON") as HTMLTextAreaElement;
    await user.clear(input);
    await user.type(input, '{{"a":1}');
    await user.click(screen.getByText("Formatar"));
    expect(screen.getByText(/"a": 1/).textContent).toBe('{\n "a": 1\n}');
    await user.click(screen.getByText("2 espaços"));
    expect(screen.getByText(/"a": 1/).textContent).toBe('{\n  "a": 1\n}');
  });

  it("snippet editado e não salvo continua lá ao voltar à tela", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <AppProvider>
        <SnippetsScreen />
      </AppProvider>,
    );
    const content = screen
      .getAllByRole("textbox")
      .find((el) => el.tagName === "TEXTAREA") as HTMLTextAreaElement;
    await user.type(content, " EDITADO");
    unmount();
    render(
      <AppProvider>
        <SnippetsScreen />
      </AppProvider>,
    );
    const again = screen
      .getAllByRole("textbox")
      .find((el) => el.tagName === "TEXTAREA") as HTMLTextAreaElement;
    expect(again.value).toMatch(/EDITADO$/);
  });
});

describe("#6 Color Picker", () => {
  it("o seletor nativo não esconde o Corely com 'Fechar ao perder foco'", async () => {
    render(<App />);
    mockInvoke.mockClear();
    // open color picker screen through context is awkward; use the helper directly
    const { suspendAutoHide } = await import("@/lib/autoHide");
    suspendAutoHide();
    fireEvent.blur(window);
    expect(mockInvoke).not.toHaveBeenCalledWith("hide_window");
    fireEvent.focus(window);
    fireEvent.blur(window);
    expect(mockInvoke).toHaveBeenCalledWith("hide_window");
  });

  it("captura da tela aplica a cor e a cor é lembrada", async () => {
    mockInvoke.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "pick_screen_color" ? "#123abc" : null),
    );
    const user = userEvent.setup();
    const { unmount } = render(
      <AppProvider>
        <ColorPickerScreen />
      </AppProvider>,
    );
    await user.click(screen.getByText("🎯 Capturar da tela"));
    expect(await screen.findByText("#123ABC")).toBeTruthy();
    unmount();
    render(
      <AppProvider>
        <ColorPickerScreen />
      </AppProvider>,
    );
    expect((screen.getByLabelText("Código hexadecimal") as HTMLInputElement).value).toBe("#123ABC");
  });

  it("erro da captura aparece", async () => {
    mockInvoke.mockImplementation((cmd: string) =>
      cmd === "pick_screen_color"
        ? Promise.reject("A captura de cor da tela só funciona em sessões X11.")
        : Promise.resolve(null),
    );
    const user = userEvent.setup();
    render(
      <AppProvider>
        <ColorPickerScreen />
      </AppProvider>,
    );
    await user.click(screen.getByText("🎯 Capturar da tela"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/X11/);
  });
});
