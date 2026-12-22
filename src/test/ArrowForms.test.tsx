import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider } from "@/context/AppContext";
import { PasswordScreen } from "@/screens/password";
import { SettingsScreen } from "@/screens/settings";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const calls = (cmd: string) => mockInvoke.mock.calls.filter(([c]) => c === cmd).map(([, args]) => args);
const app = (el: React.ReactElement) => render(<AppProvider>{el}</AppProvider>);
const focused = () => document.activeElement as HTMLElement;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(async (cmd: string) =>
    cmd === "get_shortcuts" ? [{ action: "Abrir Corely", keys: ["⌃", "\\"] }] : null,
  );
});

describe("#54, #55 e #64 Password pelas setas", () => {
  it("abre em 'Copiar senha': Enter copia", async () => {
    const user = userEvent.setup();
    render(<PasswordScreen />);
    expect(focused().textContent).toContain("Copiar senha");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(mockInvoke.mock.calls.length).toBeGreaterThan(0));
  });

  it("↓ dá a volta até o comprimento, sem mudar o valor; → chega ao controle", async () => {
    const user = userEvent.setup();
    render(<PasswordScreen />);
    await user.keyboard("{ArrowDown}");
    const range = screen.getByLabelText("Comprimento") as HTMLInputElement;
    expect(focused()).toBe(range);
    expect(fireEvent.keyDown(range, { key: "ArrowRight" })).toBe(true);
    await user.keyboard("{ArrowDown}");
    expect(range.value).toBe("16");
    expect(focused().textContent).toBe("A–Z");
    await user.keyboard("{ArrowRight}{ArrowDown}");
    expect(focused().textContent).toBe("!@#");
    await user.keyboard("{Enter}");
    expect(focused().getAttribute("aria-pressed")).toBe("false");
    await user.keyboard("{ArrowDown}");
    expect(focused().textContent).toContain("Gerar senha");
  });
});

describe("#54 e #60 Configurações pelas setas", () => {
  const section = () => document.querySelector('[aria-current="true"]')!.textContent!.trim();

  it("↑ e ↓ abrem as seções; ↓↓ → ↓↓ Enter desliga a 3ª extensão", async () => {
    const user = userEvent.setup();
    app(<SettingsScreen />);
    expect(section()).toBe("Aparência");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(section()).toBe("Extensões");
    await user.keyboard("{ArrowRight}{ArrowDown}{ArrowDown}");
    const third = screen.getAllByRole("switch")[2];
    expect(focused()).toBe(third);
    expect(third.getAttribute("aria-checked")).toBe("true");
    await user.keyboard("{Enter}");
    expect(third.getAttribute("aria-checked")).toBe("false");
    await user.keyboard("{ArrowLeft}{ArrowUp}");
    expect(section()).toBe("Atalhos");
  });

  it("na Aparência, → anda pelas cores, e a cor em uso não usa outline", async () => {
    const user = userEvent.setup();
    app(<SettingsScreen />);
    await user.keyboard("{ArrowRight}{ArrowDown}");
    const first = focused();
    expect(first.style.outline).toBe("");
    expect(first.style.boxShadow).not.toBe("");
    await user.keyboard("{ArrowRight}{Enter}");
    expect(focused()).not.toBe(first);
    expect(focused().querySelector("svg")).toBeTruthy();
  });

  it("#60 a cor personalizada mostra o foco em volta", () => {
    app(<SettingsScreen />);
    const input = screen.getByLabelText("Cor personalizada");
    expect(input.closest("label")!.className).toContain("nav-focus-within");
  });

  it("a captura de atalho recebe as setas, e o foco volta ao atalho", async () => {
    const user = userEvent.setup();
    app(<SettingsScreen />);
    await user.keyboard("{ArrowDown}");
    await screen.findByLabelText("Editar atalho Abrir Corely");
    await user.keyboard("{ArrowRight}{Enter}");
    const box = screen.getByLabelText("Novo atalho para Abrir Corely");
    expect(focused()).toBe(box);
    act(() => void fireEvent.keyDown(box, { key: "ArrowDown", ctrlKey: true }));
    await waitFor(() => expect(focused()).toBe(screen.getByLabelText("Editar atalho Abrir Corely")));
    expect(calls("save_shortcut")).toHaveLength(1);
  });
});
