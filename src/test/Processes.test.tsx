import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";
import { ProcessesScreen } from "@/screens/processes";
import type { ProcessInfo } from "@/screens/processes/useProcessActions";
import { formatMemory, mergeRows, parseProcessQuery } from "@/screens/processes/useProcessActions";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const proc = (pid: number, name: string, extra: Partial<ProcessInfo> = {}): ProcessInfo => ({
  pid,
  name,
  command: `${name} server.js`,
  ports: [],
  memoryKb: 120 * 1024,
  critical: false,
  ...extra,
});
const node = proc(4242, "node", { ports: [3000] });

let alive: ProcessInfo[];
let killed: { pid: number; force: boolean }[];
let otherUserPort = false;

beforeEach(() => {
  localStorage.clear();
  alive = [node];
  killed = [];
  otherUserPort = false;
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(
    (cmd: string, args?: { query?: string; portsOnly?: boolean; pid?: number; force?: boolean }) => {
      switch (cmd) {
        case "find_processes": {
          const q = args!.query!;
          const processes = alive.filter(
            (p) =>
              p.ports.includes(Number(q)) ||
              (!args!.portsOnly && (p.name.includes(q) || String(p.pid) === q)),
          );
          return Promise.resolve({
            processes,
            portOwnedByOtherUser: otherUserPort && processes.length === 0,
          });
        }
        case "top_processes":
          return Promise.resolve(alive);
        case "kill_process":
          killed.push({ pid: args!.pid!, force: args!.force! });
          return Promise.resolve(null);
        case "calculate":
          return Promise.resolve(null);
        default:
          return Promise.resolve([]);
      }
    },
  );
});

const search = () => screen.getByPlaceholderText("Buscar apps, arquivos, ações...");

describe("parseProcessQuery / helpers", () => {
  it("reconhece kill/matar/encerrar e porta (só números)", () => {
    expect(parseProcessQuery("kill node")).toEqual({ term: "node", portsOnly: false });
    expect(parseProcessQuery("matar 3000")).toEqual({ term: "3000", portsOnly: false });
    expect(parseProcessQuery("Encerrar chrome")).toEqual({ term: "chrome", portsOnly: false });
    expect(parseProcessQuery("porta 5173")).toEqual({ term: "5173", portsOnly: true });
    expect(parseProcessQuery("kill ")).toEqual({ term: "", portsOnly: false });
  });

  it("ignora o resto", () => {
    for (const q of ["kill", "killer queen", "porta retrato", "firefox"])
      expect(parseProcessQuery(q)).toBeNull();
  });

  it("formata memória", () => {
    expect(formatMemory(512)).toBe("512 KB");
    expect(formatMemory(120 * 1024)).toBe("120 MB");
    expect(formatMemory(3 * 1024 * 1024)).toBe("3.0 GB");
  });

  it("mergeRows mantém as posições e acrescenta novos no fim", () => {
    const a = proc(1, "a"),
      b = proc(2, "b"),
      c = proc(3, "c"),
      d = proc(4, "d");
    expect(mergeRows([a, b, c], [b, c, d]).map((p) => p.pid)).toEqual([1, 2, 3, 4]);
  });
});

describe("Processos no launcher", () => {
  it("Enter envia SIGTERM; só depois de confirmar que segue vivo o Enter força", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "kill 3000");
    expect(await screen.findByText("Encerrar node (PID 4242)")).toBeTruthy();
    expect(screen.getByText(/porta 3000 · 120 MB · node server.js/)).toBeTruthy();

    await user.keyboard("{Enter}");
    expect(killed).toEqual([{ pid: 4242, force: false }]);
    // Refresh shows it survived → escalation offered.
    expect(
      await screen.findByText("node ainda está rodando: Enter força o encerramento", {}, { timeout: 2000 }),
    ).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(killed).toEqual([
      { pid: 4242, force: false },
      { pid: 4242, force: true },
    ]);
    expect(mockInvoke).not.toHaveBeenCalledWith("hide_window");
  });

  it("regressão: após encerrar o 1º, o Enter seguinte não atinge o processo de baixo", async () => {
    alive = [proc(100, "node"), proc(200, "node"), proc(300, "node")];
    mockInvoke.mockImplementation((cmd: string, args?: { pid?: number; force?: boolean }) => {
      if (cmd === "find_processes") return Promise.resolve({ processes: alive, portOwnedByOtherUser: false });
      if (cmd === "kill_process") {
        killed.push({ pid: args!.pid!, force: args!.force! });
        alive = alive.filter((p) => p.pid !== args!.pid); // dies at once
        return Promise.resolve(null);
      }
      return Promise.resolve(cmd === "calculate" ? null : []);
    });
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "kill node");
    await screen.findByText("Encerrar node (PID 100)");
    await user.keyboard("{Enter}");
    expect(await screen.findByText("node (PID 100) encerrado", {}, { timeout: 2000 })).toBeTruthy();
    await user.keyboard("{Enter}"); // same row: now inert
    expect(killed).toEqual([{ pid: 100, force: false }]);
  });

  it("regressão: resultados antigos não ficam clicáveis enquanto o termo muda", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "kill 3000");
    await screen.findByText("Encerrar node (PID 4242)");
    await user.type(search(), "1");
    expect(screen.queryByText("Encerrar node (PID 4242)")).toBeNull();
    expect(screen.getByText("Buscando processos…")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(killed).toEqual([]);
  });

  it("'porta' busca só por porta", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "porta 4242");
    expect(await screen.findByText('Nenhum processo encontrado para "4242"')).toBeTruthy();
    expect(mockInvoke).toHaveBeenCalledWith("find_processes", { query: "4242", portsOnly: true });
  });

  it("processo essencial da sessão pede confirmação", async () => {
    alive = [proc(900, "gnome-shell", { critical: true })];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "kill gnome");
    expect(await screen.findByText(/Processo essencial da sessão/)).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(killed).toEqual([]);
    expect(await screen.findByText(/Confirmar: encerrar gnome-shell/)).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(killed).toEqual([{ pid: 900, force: false }]);
  });

  it("porta de outro usuário tem aviso próprio", async () => {
    alive = [];
    otherUserPort = true;
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "porta 80");
    expect(await screen.findByText("A porta 80 está em uso por um processo de outro usuário")).toBeTruthy();
  });

  it("mostra o erro do backend", async () => {
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === "find_processes")
        return Promise.resolve({ processes: [node], portOwnedByOtherUser: false });
      if (cmd === "kill_process")
        return Promise.reject("Sem permissão: o processo pertence a outro usuário.");
      return Promise.resolve([]);
    });
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "kill node");
    await screen.findByText("Encerrar node (PID 4242)");
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Sem permissão: o processo pertence a outro usuário.")).toBeTruthy();
  });

  it("extensão desativada não varre processos", async () => {
    localStorage.setItem("corely-exts", JSON.stringify({ 12: false }));
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "kill node");
    await new Promise((r) => setTimeout(r, 300));
    expect(mockInvoke).not.toHaveBeenCalledWith("find_processes", expect.anything());
  });
});

describe("Tela de processos", () => {
  it("lista os maiores processos e encerra pelo botão", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <ProcessesScreen />
      </AppProvider>,
    );
    expect(await screen.findByText("node")).toBeTruthy();
    expect(mockInvoke).toHaveBeenCalledWith("top_processes", { limit: 40 });
    await user.click(screen.getByLabelText("Forçar node 4242"));
    expect(killed).toEqual([{ pid: 4242, force: true }]);
  });

  it("processo essencial exige segundo clique", async () => {
    alive = [proc(900, "gnome-shell", { critical: true })];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <ProcessesScreen />
      </AppProvider>,
    );
    await screen.findByText("gnome-shell");
    await user.click(screen.getByLabelText("Encerrar gnome-shell 900"));
    expect(killed).toEqual([]);
    expect(screen.getByRole("alert").textContent).toMatch(/clique de novo/);
    await user.click(screen.getByLabelText("Encerrar gnome-shell 900"));
    expect(killed).toEqual([{ pid: 900, force: false }]);
  });
});
