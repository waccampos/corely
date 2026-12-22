import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import App from "@/App";
import { AppProvider } from "@/context/AppContext";
import { DockerScreen } from "@/screens/docker";
import { ProcessesScreen } from "@/screens/processes";
import { QuicklinksScreen } from "@/screens/quicklinks";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
let log: string[];
let containers: { id: string; name: string; state: string }[];
let processes: number[];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  log = [];
  containers = Array.from({ length: 12 }, (_, i) => ({
    id: `id${i + 1}`,
    name: `app${i + 1}`,
    state: "running",
  }));
  processes = [11, 22, 33, 44];
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
    switch (cmd) {
      case "get_answer":
        return null;
      case "list_containers":
        return containers.map((c) => ({ ...c, image: "img", exitCode: null, ports: [], project: null }));
      case "container_action":
        log.push(`${args!.action} ${args!.id}`);
        containers = containers.map((c) => (c.id === args!.id ? { ...c, state: "exited" } : c));
        return null;
      case "container_logs":
        log.push(`logs ${args!.id}`);
        return "linha";
      case "top_processes":
      case "find_processes": {
        const list = processes.map((pid) => ({
          pid,
          name: "p",
          command: "p",
          ports: [],
          memoryKb: 1,
          critical: false,
        }));
        return cmd === "top_processes" ? list : { processes: list };
      }
      case "kill_process":
        log.push(`kill ${args!.pid} ${args!.force}`);
        processes = processes.filter((p) => p !== args!.pid);
        return null;
      case "open_url":
        log.push(`open ${args!.url}`);
        return null;
      default:
        return [];
    }
  });
});

const app = (el: React.ReactElement) => render(<AppProvider>{el}</AppProvider>);
/** Text of the one highlighted row. */
const marked = () => {
  const rows = document.querySelectorAll('[aria-current="true"]');
  expect(rows).toHaveLength(1);
  return rows[0].textContent!;
};
const openDocker = async () => {
  const user = userEvent.setup();
  app(<DockerScreen />);
  await screen.findByText("app1");
  return user;
};

describe("#54 e #63 Docker pelas setas", () => {
  it("abre com o primeiro marcado, e ↓↓↓ Enter abre os logs do 4º", async () => {
    const user = await openDocker();
    expect(marked()).toContain("app1");
    await user.keyboard("{ArrowDown>3/}");
    expect(marked()).toContain("app4");
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Logs de app4")).toBeTruthy();
  });

  it("#58 Esc nos logs volta para o mesmo container", async () => {
    const user = await openDocker();
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await screen.findByText("Logs de app3");
    await user.keyboard("{Escape}");
    expect(marked()).toContain("app3");
  });

  it("↓↓↓ →→ Enter Enter para o 4º, e End vai ao 12º", async () => {
    const user = await openDocker();
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowRight}{ArrowRight}{Enter}");
    expect(log).toEqual([]);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(log).toEqual(["stop id4"]));
    expect(marked()).toContain("app4");
    await user.keyboard("{End}");
    expect(marked()).toContain("app12");
  });

  it("com foco em 'Parar' do 1º, ↓ cinco vezes e Enter não mexe no 1º", async () => {
    const user = await openDocker();
    act(() => screen.getByLabelText("Parar app1").focus());
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{Enter}");
    expect(await screen.findByText("Logs de app6")).toBeTruthy();
    expect(log).toEqual(["logs id6"]);
  });

  it("mudar de linha e voltar cancela a confirmação", async () => {
    const user = await openDocker();
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}{ArrowDown}{ArrowUp}{ArrowRight}{ArrowRight}{Enter}");
    expect(log).toEqual([]);
  });

  it("Esc sai da ação, depois limpa a busca", async () => {
    const user = await openDocker();
    await user.keyboard("app{ArrowDown}{ArrowRight}{Enter}{Escape}");
    expect(document.querySelector('[data-marked="true"]')).toBeNull();
    expect(marked()).toContain("app2");
    await user.keyboard("{Escape}");
    expect((screen.getByLabelText("Filtrar containers") as HTMLInputElement).value).toBe("");
    expect(log).toEqual([]);
  });

  it("← e → movem o cursor do texto até a primeira seta vertical", async () => {
    const user = await openDocker();
    await user.keyboard("ap{ArrowLeft}x");
    expect((document.activeElement as HTMLInputElement).value).toBe("axp");
  });

  it("segurar ↓ para no fim; um toque novo dá a volta", async () => {
    await openDocker();
    const input = document.activeElement!;
    fireEvent.keyDown(input, { key: "End" });
    fireEvent.keyDown(input, { key: "ArrowDown", repeat: true });
    expect(marked()).toContain("app12");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(marked()).toContain("app1");
  });

  it("digitar volta ao filtro mesmo com o foco em um botão", async () => {
    const user = await openDocker();
    act(() => screen.getByLabelText("Atualizar").focus());
    await user.keyboard("app7");
    expect((screen.getByLabelText("Filtrar containers") as HTMLInputElement).value).toBe("app7");
    expect(marked()).toContain("app7");
  });
});

describe("#54 e #57 Processos pelas setas", () => {
  it("depois de encerrar, o seguinte fica marcado", async () => {
    const user = userEvent.setup();
    app(<ProcessesScreen />);
    await screen.findByText("PID 11");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(log).toEqual([]);
    await user.keyboard("{Enter}");
    expect(log).toEqual(["kill 22 false"]);
    await waitFor(() => expect(screen.queryByText("PID 22")).toBeNull(), { timeout: 2000 });
    expect(marked()).toContain("PID 33");
  });

  it("→→ marca Forçar", async () => {
    const user = userEvent.setup();
    app(<ProcessesScreen />);
    await screen.findByText("PID 11");
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}{Enter}");
    expect(log).toEqual(["kill 11 true"]);
  });

  it("segurar Enter não confirma", async () => {
    app(<ProcessesScreen />);
    await screen.findByText("PID 11");
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter", repeat: true });
    expect(log).toEqual([]);
  });

  it("a lista que muda sozinha não troca o item marcado", async () => {
    const user = userEvent.setup();
    app(<ProcessesScreen />);
    await screen.findByText("PID 11");
    await user.keyboard("{ArrowDown}");
    processes = [44, 33, 11, 22];
    await user.click(screen.getByLabelText("Atualizar"));
    await waitFor(() => expect(document.querySelector('[aria-current="true"]')).not.toBeNull());
    expect(marked()).toContain("PID 22");
  });
});

describe("#54, #55 e #56 Quicklinks pelas setas", () => {
  const open = () => {
    const user = userEvent.setup();
    app(<QuicklinksScreen />);
    return user;
  };
  const names = () => screen.getAllByLabelText(/^Abrir /).map((b) => b.getAttribute("aria-label")!.slice(6));

  it("abre com o primeiro link marcado, e ↓↓→ Enter edita o 3º com o cursor no formulário", async () => {
    const user = open();
    const [first, , third] = names();
    expect(marked()).toContain(first);
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowRight}{Enter}");
    expect(screen.getByText("Editar quicklink")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Palavra-chave"));
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe(third);
    await user.keyboard("{Escape}");
    expect(screen.getByText("Novo quicklink")).toBeTruthy();
    expect(marked()).toContain(third);
  });

  it("Esc com o foco na lista cancela a edição em vez de sair", async () => {
    const user = open();
    await user.keyboard("{ArrowRight}{Enter}");
    act(() => screen.getByLabelText(`Abrir ${names()[0]}`).focus());
    await user.keyboard("{Escape}");
    expect(screen.getByText("Novo quicklink")).toBeTruthy();
  });

  it("Esc no formulário de um link novo volta à lista sem apagar o texto", async () => {
    const user = open();
    await user.click(screen.getByLabelText("Nome"));
    await user.keyboard("Meu site{Escape}");
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("Meu site");
    expect(document.activeElement!.tagName).toBe("DIV");
  });

  it("remover marca o seguinte, e Desfazer traz de volta", async () => {
    const user = open();
    const [first, second] = names();
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}");
    expect(names()[0]).toBe(second);
    expect(marked()).toContain(second);
    await user.keyboard("{Control>}z{/Control}");
    expect(names()[0]).toBe(first);
    expect(marked()).toContain(first);
  });
});

describe("Esc e navegação dentro do app", () => {
  it("Esc em uma ação do Docker não volta para o início", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(screen.getByPlaceholderText(/Buscar apps/), "docker");
    await user.click((await screen.findAllByText("Docker"))[0]);
    await screen.findByText("app1");
    await user.keyboard("{ArrowDown}{ArrowRight}{Escape}");
    expect(screen.getByLabelText("Filtrar containers")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText("Filtrar containers")).toBeNull();
  });
});
