import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider, useApp } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";
import { ScriptsScreen } from "@/screens/scripts";
import { QuicklinksScreen } from "@/screens/quicklinks";
import type { ScriptInfo, ScriptOutput } from "@/screens/scripts/lib.scripts";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const script = (title: string, extra: Partial<ScriptInfo> = {}): ScriptInfo => ({
  path: `/s/${title.toLowerCase()}.sh`,
  fileName: `${title.toLowerCase()}.sh`,
  title,
  description: null,
  icon: null,
  mode: "silent",
  argument: null,
  ...extra,
});
const ok: ScriptOutput = { stdout: "", stderr: "", code: 0, timedOut: false };

let scripts: ScriptInfo[];
let runs: string[];
let finish: ((o: ScriptOutput) => void) | null;

beforeEach(() => {
  localStorage.clear();
  scripts = [];
  runs = [];
  finish = null;
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string, args?: { path?: string }) => {
    if (cmd === "list_scripts") return Promise.resolve(scripts);
    if (cmd === "run_script") {
      runs.push(args!.path!);
      return new Promise((r) => {
        finish = r;
      });
    }
    if (cmd === "calculate") return Promise.resolve(null);
    return Promise.resolve([]);
  });
});

const search = () => screen.getByPlaceholderText("Buscar apps, arquivos, ações...");
function Router() {
  const { screen: s } = useApp();
  return s === "scripts" ? <ScriptsScreen /> : <LauncherScreen />;
}

describe("#22 script que pede argumento", () => {
  it("sem argumento, Enter abre a tela de Scripts com o campo focado em vez de executar", async () => {
    scripts = [script("Olá", { argument: "nome" })];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <Router />
      </AppProvider>,
    );
    await user.type(search(), "olá");
    expect(await screen.findByText(/Enter pede o argumento/)).toBeTruthy();
    await user.keyboard("{Enter}");
    const field = await screen.findByLabelText("Argumento: nome");
    expect(document.activeElement).toBe(field);
    expect(runs).toEqual([]);
  });
});

describe("#23 indicador de execução", () => {
  it("mostra 'Executando…' no rodapé enquanto o script roda", async () => {
    scripts = [script("Lento")];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "lento");
    await screen.findAllByText("Lento");
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Executando Lento…")).toBeTruthy();
    await act(async () => finish!(ok));
    await vi.waitFor(() => expect(screen.queryByText("Executando Lento…")).toBeNull());
  });
});

describe("#24 editar quicklink", () => {
  it("o botão Editar preenche o formulário e Salvar altera no lugar", async () => {
    const user = userEvent.setup();
    render(<QuicklinksScreen />);
    const before = screen.getAllByRole("button", { name: /^Editar / }).length;
    await user.click(screen.getByRole("button", { name: "Editar Google" }));
    expect(screen.getByText("Editar quicklink")).toBeTruthy();
    const name = screen.getByLabelText("Nome") as HTMLInputElement;
    expect(name.value).toBe("Google");
    await user.clear(name);
    await user.type(name, "Google BR");
    await user.click(screen.getByText("Salvar"));
    expect(screen.getByText("Google BR")).toBeTruthy();
    expect(screen.queryByText("Google")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Editar / })).toHaveLength(before);
    expect(screen.getByText("Novo quicklink")).toBeTruthy();
  });

  it("Cancelar descarta a edição", async () => {
    const user = userEvent.setup();
    render(<QuicklinksScreen />);
    await user.click(screen.getByRole("button", { name: "Editar Google" }));
    await user.type(screen.getByLabelText("Nome"), " X");
    await user.click(screen.getByText("Cancelar"));
    expect(screen.getByText("Google")).toBeTruthy();
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("");
  });
});
