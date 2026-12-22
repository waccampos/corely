import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider, useApp } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";
import { ScriptsScreen } from "@/screens/scripts";
import type { ScriptInfo, ScriptOutput } from "@/screens/scripts/lib.scripts";
import { failureMessage, matchScripts, publishRun } from "@/screens/scripts/lib.scripts";
import { act } from "@testing-library/react";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const script = (title: string, extra: Partial<ScriptInfo> = {}): ScriptInfo => ({
  path: `/home/u/.config/corely/scripts/${title.toLowerCase().replace(/\s+/g, "-")}.sh`,
  fileName: `${title.toLowerCase().replace(/\s+/g, "-")}.sh`,
  title,
  description: null,
  icon: null,
  mode: "silent",
  argument: null,
  ...extra,
});
const ok = (stdout = ""): ScriptOutput => ({ stdout, stderr: "", code: 0, timedOut: false });

let scripts: ScriptInfo[];
let output: ScriptOutput;
let runs: { path: string; argument: string | null }[];

beforeEach(() => {
  localStorage.clear();
  scripts = [];
  output = ok();
  runs = [];
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string, args?: { path?: string; argument?: string | null }) => {
    switch (cmd) {
      case "list_scripts":
        return Promise.resolve(scripts);
      case "run_script":
        runs.push({ path: args!.path!, argument: args!.argument ?? null });
        return Promise.resolve(output);
      case "open_scripts_folder":
        return Promise.resolve("/home/u/.config/corely/scripts");
      case "calculate":
        return Promise.resolve(null);
      default:
        return Promise.resolve([]);
    }
  });
});

const search = () => screen.getByPlaceholderText("Buscar apps, arquivos, ações...");
function CurrentScreen() {
  const { screen: s } = useApp();
  return <div data-testid="screen">{s}</div>;
}

describe("lib.scripts", () => {
  const list = [script("Limpar Downloads"), script("Olá", { argument: "nome" }), script("Backup")];

  it("título exato é explícito; parcial é sugestão", () => {
    expect(matchScripts(list, "limpar downloads")).toMatchObject([{ explicit: true, argument: null }]);
    expect(matchScripts(list, "limp")).toMatchObject([{ explicit: false }]);
    expect(matchScripts(list, "l")).toEqual([]);
  });

  it("'título argumento' passa o argumento preservando o texto original", () => {
    expect(matchScripts(list, "ola Ana Maria")).toMatchObject([{ explicit: true, argument: "Ana Maria" }]);
    // Script without an argument doesn't take one.
    expect(matchScripts(list, "backup agora").filter((m) => m.explicit)).toEqual([]);
  });

  it("argumento correto com acentos decompostos (NFD) e títulos de várias palavras", () => {
    const nfd = [script("A\u0303o", { argument: "x" }), script("Limpar Pasta", { argument: "p" })];
    expect(matchScripts(nfd, "a\u0303o Ana")[0].argument).toBe("Ana");
    expect(matchScripts(nfd, "ão Ana")[0].argument).toBe("Ana");
    expect(matchScripts(nfd, "LIMPAR   pasta  /tmp/a b")[0].argument).toBe("/tmp/a b");
  });

  it("mensagem de falha usa a última linha do stderr", () => {
    const s = script("X");
    expect(failureMessage(s, { stdout: "", stderr: "a\nboom\n", code: 2, timedOut: false })).toBe(
      "X saiu com código 2: boom",
    );
    expect(failureMessage(s, { stdout: "", stderr: "", code: null, timedOut: true })).toBe(
      "X: tempo esgotado (30 s)",
    );
  });
});

describe("Scripts no launcher", () => {
  it("modo silent: executa e fecha", async () => {
    scripts = [script("Backup", { icon: "💾" })];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "backup");
    expect(await screen.findByText("Backup")).toBeTruthy();
    await user.keyboard("{Enter}");
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("hide_window"));
    expect(runs).toEqual([{ path: scripts[0].path, argument: null }]);
  });

  it("modo copy: copia a saída sem a quebra de linha final", async () => {
    scripts = [script("IP", { mode: "copy" })];
    output = ok("192.168.0.10\n");
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "ip");
    await screen.findByText("IP");
    await user.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith("write_clipboard", { text: "192.168.0.10" }),
    );
  });

  it("passa o argumento digitado depois do título", async () => {
    scripts = [script("Olá", { argument: "nome" })];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "olá Ana");
    expect(await screen.findByText(/argumento: Ana/)).toBeTruthy();
    await user.keyboard("{Enter}");
    await vi.waitFor(() => expect(runs).toEqual([{ path: scripts[0].path, argument: "Ana" }]));
  });

  it("falha aparece no rodapé e não fecha", async () => {
    scripts = [script("Backup")];
    output = { stdout: "", stderr: "disco cheio\n", code: 1, timedOut: false };
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "backup");
    await screen.findByText("Backup");
    await user.keyboard("{Enter}");
    expect(await screen.findByText(/Backup saiu com código 1: disco cheio/)).toBeTruthy();
    expect(mockInvoke).not.toHaveBeenCalledWith("hide_window");
  });

  it("modo output abre a tela de scripts com o resultado", async () => {
    scripts = [script("Status", { mode: "output" })];
    output = ok("tudo certo\n");
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
        <CurrentScreen />
      </AppProvider>,
    );
    await user.type(search(), "status");
    await screen.findByText("Status");
    await user.keyboard("{Enter}");
    await vi.waitFor(() => expect(screen.getByTestId("screen").textContent).toBe("scripts"));
  });

  it("Enter repetido não roda o mesmo script duas vezes ao mesmo tempo", async () => {
    scripts = [script("Lento")];
    let finish!: (o: ScriptOutput) => void;
    mockInvoke.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "list_scripts") return Promise.resolve(scripts);
      if (cmd === "run_script") {
        runs.push({ path: args!.path!, argument: null });
        return new Promise((r) => {
          finish = r;
        });
      }
      return Promise.resolve(cmd === "calculate" ? null : []);
    });
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "lento");
    await screen.findByText("Lento");
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");
    expect(runs).toHaveLength(1);
    expect(await screen.findByText(/Lento já está rodando/)).toBeTruthy();
    finish(ok());
  });

  it("se o launcher foi reaberto durante a execução, não fecha a janela", async () => {
    scripts = [script("Lento")];
    let finish!: (o: ScriptOutput) => void;
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === "list_scripts") return Promise.resolve(scripts);
      if (cmd === "run_script")
        return new Promise((r) => {
          finish = r;
        });
      return Promise.resolve(cmd === "calculate" ? null : []);
    });
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "lento");
    await screen.findByText("Lento");
    await user.keyboard("{Enter}");
    window.dispatchEvent(new Event("focus")); // hidden and summoned again
    await act(async () => finish(ok()));
    expect(mockInvoke).not.toHaveBeenCalledWith("hide_window");
  });

  it("extensão desativada não lista scripts", async () => {
    localStorage.setItem("corely-exts", JSON.stringify({ 14: false }));
    scripts = [script("Backup")];
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "backup");
    await new Promise((r) => setTimeout(r, 100));
    expect(mockInvoke).not.toHaveBeenCalledWith("list_scripts");
  });
});

describe("Tela de scripts", () => {
  it("lista, executa com argumento e mostra saída e erros", async () => {
    scripts = [script("Olá", { argument: "nome", mode: "output" })];
    output = { stdout: "Olá, Ana!\n", stderr: "aviso\n", code: 0, timedOut: false };
    const user = userEvent.setup();
    render(
      <AppProvider>
        <ScriptsScreen />
      </AppProvider>,
    );
    await user.click(await screen.findByText("Olá"));
    await user.type(screen.getByLabelText("Argumento: nome"), "Ana{Enter}");
    expect(runs).toEqual([{ path: scripts[0].path, argument: "Ana" }]);
    expect((await screen.findByLabelText("Saída")).textContent).toBe("Olá, Ana!\n");
    expect(screen.getByLabelText("Erros").textContent).toBe("aviso\n");
    expect(screen.getByText(/Código de saída 0/)).toBeTruthy();
  });

  it("mostra tempo esgotado e abre a pasta", async () => {
    scripts = [script("Lento")];
    output = { stdout: "", stderr: "", code: null, timedOut: true };
    const user = userEvent.setup();
    render(
      <AppProvider>
        <ScriptsScreen />
      </AppProvider>,
    );
    await user.click(await screen.findByText("Lento"));
    await user.click(screen.getByText("Executar"));
    expect(await screen.findByText(/Tempo esgotado/)).toBeTruthy();
    await user.click(screen.getByText("Abrir pasta"));
    expect(mockInvoke).toHaveBeenCalledWith("open_scripts_folder");
  });

  it("resultado do launcher chega à tela já aberta (e não fica pendente)", async () => {
    const s = script("Status", { mode: "output" });
    scripts = [s];
    const { unmount } = render(
      <AppProvider>
        <ScriptsScreen />
      </AppProvider>,
    );
    await screen.findByText("Status");
    act(() => publishRun({ script: s, argument: null, output: ok("novo resultado\n") }));
    expect((await screen.findByLabelText("Saída")).textContent).toBe("novo resultado\n");
    unmount();
    render(
      <AppProvider>
        <ScriptsScreen />
      </AppProvider>,
    );
    await screen.findByText("Status");
    expect(screen.queryByLabelText("Saída")).toBeNull();
  });

  it("botão Executar respeita a trava de execução", async () => {
    scripts = [script("Lento")];
    let finish!: (o: ScriptOutput) => void;
    mockInvoke.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "list_scripts") return Promise.resolve(scripts);
      if (cmd === "run_script") {
        runs.push({ path: args!.path!, argument: null });
        return new Promise((r) => {
          finish = r;
        });
      }
      return Promise.resolve([]);
    });
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
        <ScriptsScreen />
      </AppProvider>,
    );
    await user.type(search(), "lento");
    await screen.findAllByText("Lento");
    await user.keyboard("{Enter}");
    await user.click(screen.getByText("Lento", { selector: "button span" }));
    await user.click(screen.getByText("Executar"));
    expect(runs).toHaveLength(1);
    expect(await screen.findByText(/já está rodando/, { selector: "[role=alert]" })).toBeTruthy();
    await act(async () => finish(ok()));
  });

  it("pasta vazia explica como adicionar", async () => {
    render(
      <AppProvider>
        <ScriptsScreen />
      </AppProvider>,
    );
    expect(await screen.findByText(/Nenhum script executável/)).toBeTruthy();
  });
});
