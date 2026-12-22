import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { useFocusNavigation } from "@/hooks/useFocusNavigation";

function Form({ onLeave, onEscape }: { onLeave?: () => void; onEscape?: () => void }) {
  const { panelProps } = useFocusNavigation({ primary: true, onLeft: onLeave, onEscape });
  const [rows, setRows] = useState(["um", "dois", "três"]);
  return (
    <div {...panelProps}>
      <textarea aria-label="texto" defaultValue={"a\nb"} />
      <div data-nav-row>
        <button>A</button>
        <button disabled>X</button>
        <button>B</button>
      </div>
      <input type="range" aria-label="valor" defaultValue={50} />
      <div data-nav-row data-nav-cols={2}>
        <button>g1</button>
        <button>g2</button>
        <button>g3</button>
        <button>g4</button>
      </div>
      {rows.map((r) => (
        <button key={r} onClick={() => setRows(rows.filter((x) => x !== r))}>
          {r}
        </button>
      ))}
    </div>
  );
}
const focus = (el: HTMLElement) => act(() => el.focus());
const at = () => document.activeElement!.textContent || document.activeElement!.getAttribute("aria-label");

describe("navegação com foco real (formulários e painéis)", () => {
  it("↑ e ↓ andam pelas linhas, → e ← dentro da linha, sem passar por desativados", async () => {
    const user = userEvent.setup();
    render(<Form />);
    focus(screen.getByText("A"));
    await user.keyboard("{ArrowRight}");
    expect(at()).toBe("B");
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowRight}{ArrowDown}");
    expect(at()).toBe("g4");
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(at()).toBe("valor");
  });

  it("no texto, as setas só saem na primeira e na última linha", async () => {
    const user = userEvent.setup();
    render(<Form />);
    const text = screen.getByLabelText("texto") as HTMLTextAreaElement;
    focus(text);
    text.setSelectionRange(0, 0);
    expect(fireEvent.keyDown(text, { key: "ArrowDown" })).toBe(true);
    expect(at()).toBe("a\nb");
    text.setSelectionRange(3, 3);
    await user.keyboard("{ArrowDown}");
    expect(at()).toBe("A");
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(text);
  });

  it("#64 no controle deslizante só ← e → chegam ao navegador", () => {
    render(<Form />);
    const range = screen.getByLabelText("valor");
    for (const key of ["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]) {
      focus(range);
      expect(fireEvent.keyDown(range, { key })).toBe(false);
      expect(document.activeElement).not.toBe(range);
    }
    focus(range);
    expect(fireEvent.keyDown(range, { key: "ArrowRight" })).toBe(true);
    expect(document.activeElement).toBe(range);
  });

  it("quando o item em foco some, o seguinte recebe o foco", async () => {
    const user = userEvent.setup();
    render(<Form />);
    focus(screen.getByText("dois"));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(at()).toBe("três"));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(at()).toBe("um"));
  });

  it("sem foco em nada, uma seta volta para onde estava", async () => {
    const user = userEvent.setup();
    render(<Form />);
    focus(screen.getByText("B"));
    act(() => (document.activeElement as HTMLElement).blur());
    await user.keyboard("{ArrowDown}");
    expect(at()).toBe("B");
  });

  it("← no primeiro item da linha e Esc saem do painel", async () => {
    const user = userEvent.setup();
    const onLeave = vi.fn();
    const onEscape = vi.fn();
    render(<Form onLeave={onLeave} onEscape={onEscape} />);
    focus(screen.getByText("B"));
    await user.keyboard("{ArrowLeft}");
    expect(onLeave).not.toHaveBeenCalled();
    await user.keyboard("{ArrowLeft}{Escape}");
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
});
