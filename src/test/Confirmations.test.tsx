import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import App from "@/App";
import { AppProvider } from "@/context/AppContext";
import { DockerScreen } from "@/screens/docker";
import { ProcessesScreen } from "@/screens/processes";
import { QuicklinksScreen } from "@/screens/quicklinks";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
let actions: string[];
let killed: string[];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  actions = [];
  killed = [];
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
    switch (cmd) {
      case "get_answer":
        return null;
      case "list_containers":
        return ["api", "db"].map((name) => ({
          id: `id-${name}`,
          name,
          image: "img",
          state: "running",
          exitCode: null,
          ports: [],
          project: null,
        }));
      case "container_action":
        actions.push(`${args!.action} ${args!.id}`);
        return null;
      case "top_processes":
        return [100, 200].map((pid) => ({
          pid,
          name: "node",
          command: "node",
          ports: [],
          memoryKb: 1024,
          critical: false,
        }));
      case "kill_process":
        killed.push(`${args!.pid} ${args!.force}`);
        return null;
      default:
        return [];
    }
  });
});

const app = (el: React.ReactElement) => render(<AppProvider>{el}</AppProvider>);
const focus = async (label: string) => {
  const el = await screen.findByLabelText(label);
  act(() => el.focus());
};

describe("#63 ações com risco pedem um segundo Enter", () => {
  it.each([
    ["Parar", "stop"],
    ["Reiniciar", "restart"],
  ])("Docker: %s", async (label, action) => {
    const user = userEvent.setup();
    app(<DockerScreen />);
    await focus(`${label} api`);
    await user.keyboard("{Enter}");
    expect(actions).toEqual([]);
    expect(screen.getByText(/Enter de novo/)).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(actions).toEqual([`${action} id-api`]);
  });

  it.each([
    ["Encerrar", false],
    ["Forçar", true],
  ])("Processos: %s", async (label, force) => {
    const user = userEvent.setup();
    app(<ProcessesScreen />);
    await focus(`${label} node 100`);
    await user.keyboard("{Enter}");
    expect(killed).toEqual([]);
    expect(screen.getByText(/Enter de novo/)).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(killed).toEqual([`100 ${force}`]);
  });

  it("mudar de linha cancela a confirmação", async () => {
    const user = userEvent.setup();
    app(<DockerScreen />);
    await focus("Parar api");
    await user.keyboard("{Enter}");
    await focus("Parar db");
    await user.keyboard("{Enter}");
    await focus("Parar api");
    await user.keyboard("{Enter}");
    expect(actions).toEqual([]);
  });

  it("segurar Enter em um botão não conta como novo toque", async () => {
    render(<App />);
    const gear = screen.getByLabelText("Configurações");
    act(() => gear.focus());
    // A cancelled keydown doesn't click the button.
    expect(fireEvent.keyDown(gear, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(gear, { key: "Enter", repeat: true })).toBe(false);
  });
});

describe("#59 remover quicklink pode ser desfeito", () => {
  const names = () => screen.getAllByLabelText(/^Abrir /).map((b) => b.getAttribute("aria-label"));

  it("pelo botão, volta para o mesmo lugar", async () => {
    const user = userEvent.setup();
    app(<QuicklinksScreen />);
    const before = names();
    await user.click(screen.getByLabelText("Remover YouTube"));
    expect(names()).not.toContain("Abrir YouTube");
    await user.click(screen.getByText("Desfazer"));
    expect(names()).toEqual(before);
    expect(screen.queryByText("Desfazer")).toBeNull();
    expect(JSON.parse(localStorage.getItem("corely-quicklinks")!)).toHaveLength(before.length);
  });

  it("com Ctrl+Z", async () => {
    const user = userEvent.setup();
    app(<QuicklinksScreen />);
    const before = names();
    await user.click(screen.getByLabelText("Remover Google"));
    await user.keyboard("{Control>}z{/Control}");
    expect(names()).toEqual(before);
  });
});
