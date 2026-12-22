import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { EmojiScreen } from "@/screens/emoji";
import { WindowsScreen } from "@/screens/windows";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const calls = (cmd: string) => mockInvoke.mock.calls.filter(([c]) => c === cmd).map(([, args]) => args);
const marked = () => {
  const rows = document.querySelectorAll('[aria-current="true"]');
  expect(rows).toHaveLength(1);
  return rows[0];
};
const cells = (from: Element) => [...from.parentElement!.children];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  mockInvoke.mockReset();
  mockInvoke.mockResolvedValue(null);
});

describe("#54 e #62 Emoji pelas setas", () => {
  const open = async (recent: string[] = []) => {
    localStorage.setItem("corely-emoji-recent", JSON.stringify(recent));
    const user = userEvent.setup();
    render(<EmojiScreen />);
    await waitFor(() => expect(document.querySelector('[aria-current="true"]')).not.toBeNull(), {
      timeout: 5000,
    });
    return user;
  };
  const footer = () => screen.getByTestId("emoji-name").textContent;

  it("→ vai ao vizinho, ↓ à linha de baixo, e o rodapé acompanha", async () => {
    const user = await open();
    const all = cells(marked());
    await user.keyboard("{ArrowRight}");
    expect(marked()).toBe(all[1]);
    await user.keyboard("{ArrowDown}");
    expect(marked()).toBe(all[20]);
    expect(footer()).toBe(all[20].getAttribute("aria-label"));
  });

  it("Enter copia o marcado e fecha; Ctrl+Enter copia e mantém aberto", async () => {
    const user = await open();
    await user.keyboard("{ArrowRight}");
    const emoji = marked().textContent;
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(calls("write_clipboard")).toEqual([{ text: emoji }]);
    expect(calls("hide_window")).toHaveLength(0);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(calls("hide_window")).toHaveLength(1));
    expect(calls("write_clipboard")).toHaveLength(2);
  });

  it("↓ sai de Recentes para Todos", async () => {
    const user = await open(["😀", "😂"]);
    const recent = cells(marked());
    expect(recent).toHaveLength(2);
    await user.keyboard("{ArrowRight}{ArrowDown}");
    expect(recent).not.toContain(marked());
    expect(cells(marked()).indexOf(marked())).toBe(1);
  });
});

describe("#54 e #55 Janelas pelas setas", () => {
  it("abre com 'Metade esquerda' marcada, e ↓↓ →→ Enter maximiza", async () => {
    const user = userEvent.setup();
    render(<WindowsScreen />);
    expect(marked().textContent).toContain("Metade esquerda");
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowRight}{ArrowRight}");
    expect(marked().textContent).toContain("Maximizar");
    await user.keyboard("{Enter}");
    expect(calls("window_action")).toEqual([{ action: "maximize" }]);
  });
});
