import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { LogsView } from "@/screens/docker/components/LogsView";

const container = {
  id: "a",
  name: "api",
  image: "i",
  state: "running",
  status: "",
  exitCode: null,
  ports: [],
  project: null,
};

describe("#58 logs do Docker pelo teclado", () => {
  it("abre com o texto em foco; ↑ e ↓ rolam, → vai aos botões e Esc volta", async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    (invoke as ReturnType<typeof vi.fn>).mockResolvedValue("linha");
    render(<LogsView container={container} onBack={onBack} />);
    await screen.findByText("linha");
    const area = screen.getByLabelText("Texto dos logs");
    expect(document.activeElement).toBe(area);
    Object.defineProperty(area, "clientHeight", { value: 200 });
    area.scrollTop = 500;
    fireEvent.keyDown(area, { key: "ArrowUp" });
    expect(area.scrollTop).toBeLessThan(500);
    const before = area.scrollTop;
    fireEvent.keyDown(area, { key: "PageUp" });
    expect(before - area.scrollTop).toBeGreaterThan(100);
    fireEvent.keyDown(area, { key: "Home" });
    expect(area.scrollTop).toBe(0);
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement!.textContent).toContain("Voltar");
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement!.textContent).toContain("Copiar");
    await user.keyboard("{ArrowDown}");
    expect(area.scrollTop).toBeGreaterThan(0);
    await user.keyboard("{Escape}");
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
