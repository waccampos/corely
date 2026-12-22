import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider, resolveAccent } from "@/context/AppContext";
import { SettingsScreen } from "@/screens/settings";
import { captureCombo } from "@/screens/settings/lib.settings";
import { ACCENT_PRESETS } from "@/data";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
let shortcuts: { action: string; keys: string[] }[];
let saveError: string | null;

beforeEach(() => {
  localStorage.clear();
  shortcuts = [
    { action: "Abrir Corely", keys: ["⌃", "\\"] },
    { action: "Histórico do Clipboard", keys: ["⌃", "⌥", "V"] },
  ];
  saveError = null;
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string) => {
    if (cmd === "get_shortcuts") return Promise.resolve(shortcuts);
    if (cmd === "save_shortcut") return saveError ? Promise.reject(saveError) : Promise.resolve(null);
    return Promise.resolve(null);
  });
});

/** Contrast ratio between two hex colors (WCAG). */
function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const [r, g, b2] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

async function openSection(name: string) {
  const user = userEvent.setup();
  render(
    <AppProvider>
      <SettingsScreen />
    </AppProvider>,
  );
  await user.click(screen.getByText(name));
  return user;
}

describe("#5 trocar atalho", () => {
  it("captureCombo funciona (KEY_DISPLAY agora é importado)", () => {
    const ev = (key: string, mods: Partial<KeyboardEvent> = {}) =>
      ({ key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods }) as KeyboardEvent;
    expect(captureCombo(ev("f", { ctrlKey: true, shiftKey: true }))).toEqual(["⌃", "⇧", "F"]);
    expect(captureCombo(ev(" ", { ctrlKey: true }))).toEqual(["⌃", "Espaço"]);
    expect(captureCombo(ev("F9"))).toEqual(["F9"]);
    expect(captureCombo(ev("Control", { ctrlKey: true }))).toBeNull();
  });

  it("a nova combinação é salva e aparece", async () => {
    const user = await openSection("Atalhos");
    await user.click(await screen.findByLabelText("Editar atalho Abrir Corely"));
    const field = screen.getByLabelText("Novo atalho para Abrir Corely");
    fireEvent.keyDown(field, { key: "f", ctrlKey: true, shiftKey: true });
    await vi.waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith("save_shortcut", { index: 0, keys: ["⌃", "⇧", "F"] }),
    );
    expect(await screen.findByText("F")).toBeTruthy();
  });

  it("combinação recusada mostra o motivo e mantém a antiga", async () => {
    saveError = "Essa combinação já está em uso por outro programa.";
    const user = await openSection("Atalhos");
    await user.click(await screen.findByLabelText("Editar atalho Abrir Corely"));
    fireEvent.keyDown(screen.getByLabelText("Novo atalho para Abrir Corely"), { key: "a", ctrlKey: true });
    expect((await screen.findByRole("alert")).textContent).toMatch(/em uso/);
    expect(screen.getByText("\\")).toBeTruthy();
  });

  it("#20 só atalhos reais: globais editáveis e teclas do launcher fixas", async () => {
    await openSection("Atalhos");
    expect(await screen.findByText("Histórico do Clipboard")).toBeTruthy();
    expect(screen.queryByText("Ver ações do item")).toBeNull();
    expect(screen.queryByText("Busca de arquivos")).toBeNull();
    expect(screen.getByText("No launcher (fixos)")).toBeTruthy();
  });
});

describe("#19 Configurações sem opções falsas", () => {
  it("as opções que não faziam nada sumiram; Animações funciona", async () => {
    const user = await openSection("Geral");
    expect(screen.queryByText("Executar em segundo plano")).toBeNull();
    expect(screen.queryByText("Som ao abrir")).toBeNull();
    const row = screen.getByText("Animações de interface").parentElement!.parentElement!;
    await user.click(row.querySelector("button, [role=switch]") as HTMLElement);
    expect(document.documentElement.classList.contains("no-anim")).toBe(true);
    expect(localStorage.getItem("corely-animations")).toBe("false");
  });
});

describe("#30/#31 cor de destaque por tema", () => {
  it("preset segue o tema; cor personalizada não", () => {
    expect(resolveAccent("#00e676", "light")).toBe(ACCENT_PRESETS[0].light);
    expect(resolveAccent(ACCENT_PRESETS[0].light, "dark")).toBe("#00e676");
    expect(resolveAccent("#123456", "light")).toBe("#123456");
  });

  it("variantes claras têm contraste ≥ 4.5:1 com o fundo claro", () => {
    for (const p of ACCENT_PRESETS) expect(contrast(p.light, "#fafafa"), p.label).toBeGreaterThanOrEqual(4.5);
  });

  it("a cor escolhida continua marcada ao trocar de tema", async () => {
    localStorage.setItem("corely-theme", "dark");
    localStorage.setItem("corely-accent", "#00e676");
    const user = await openSection("Aparência");
    await user.click(screen.getByText("Claro"));
    const green = screen.getByTitle("Verde neon");
    expect(green.querySelector("svg")).toBeTruthy(); // check mark
  });
});
