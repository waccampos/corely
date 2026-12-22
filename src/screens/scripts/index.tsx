import { useEffect, useState } from "react";
import { listScripts, openScriptsFolder, runScript } from "@/lib/api";
import type { ScriptInfo } from "@/types/backend";
import { useApp } from "@/context/AppContext";
import { GhostButton, PrimaryButton, TextField } from "@/components/ui/field";
import { RotateCcw } from "@/icons";
import type { ScriptRun } from "./lib.scripts";
import { subscribeRuns, succeeded, takePendingRun, takePendingSelection, withRunGuard } from "./lib.scripts";

const MODE_LABEL: Record<ScriptInfo["mode"], string> = {
  silent: "executa e fecha",
  output: "mostra a saída",
  copy: "copia a saída",
};

export function ScriptsScreen() {
  const { setScreen } = useApp();
  const [scripts, setScripts] = useState<ScriptInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Opened from the launcher to type a missing argument.
  const [askArgumentFor] = useState(takePendingSelection);
  const [selected, setSelected] = useState<string | null>(askArgumentFor);
  const [argument, setArgument] = useState("");
  const [run, setRun] = useState<ScriptRun | null>(() => takePendingRun());
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  // Results of launcher runs that finish while this screen is open.
  useEffect(
    () =>
      subscribeRuns((r) => {
        setRun(r);
        setSelected(r.script.path);
      }),
    [],
  );

  useEffect(() => {
    let alive = true;
    listScripts()
      .then((l) => {
        if (!alive) return;
        setScripts(l ?? []);
        setError(null);
      })
      .catch((e) => {
        if (alive) {
          setScripts([]);
          setError(String(e));
        }
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  const current = scripts?.find((s) => s.path === (selected ?? run?.script.path)) ?? null;

  const execute = async (s: ScriptInfo) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const arg = s.argument && argument.trim() ? argument.trim() : null;
    try {
      const output = await withRunGuard(s, () => runScript(s.path, arg));
      setRun({ script: s, argument: arg, output });
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const openFolder = () =>
    openScriptsFolder().catch((e) => setError(`Não foi possível abrir a pasta: ${String(e)}`));

  return (
    <div className="flex flex-1 overflow-hidden">
      <div className="w-56 shrink-0 border-r border-zinc-200 dark:border-zinc-800 flex flex-col">
        <div className="flex items-center gap-1 p-2 border-b border-zinc-200 dark:border-zinc-800">
          <GhostButton onClick={openFolder} className="flex-1">
            Abrir pasta
          </GhostButton>
          <GhostButton aria-label="Recarregar scripts" onClick={() => setTick((n) => n + 1)}>
            <RotateCcw size={12} />
          </GhostButton>
        </div>
        <div className="flex-1 overflow-y-auto p-1">
          {scripts?.length === 0 && (
            <div className="text-xs text-zinc-500 p-3">
              Nenhum script executável na pasta. Use "Abrir pasta" e adicione arquivos com{" "}
              <code>chmod +x</code>.
            </div>
          )}
          {scripts?.map((s) => (
            <button
              key={s.path}
              onClick={() => {
                setSelected(s.path);
                setArgument("");
              }}
              className={`w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs ${
                current?.path === s.path
                  ? "bg-[var(--accent-dim)]"
                  : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
              }`}
            >
              <span>{s.icon ?? "📜"}</span>
              <span className="truncate text-zinc-800 dark:text-zinc-100">{s.title}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        {error && (
          <div role="alert" className="m-3 mb-0 rounded-lg bg-red-500/10 text-red-500 text-xs px-3 py-2">
            {error}
          </div>
        )}
        {!current ? (
          <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
            Selecione um script
          </div>
        ) : (
          <>
            <div className="p-3 border-b border-zinc-200 dark:border-zinc-800 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-xl">{current.icon ?? "📜"}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-zinc-800 dark:text-zinc-100 truncate">
                    {current.title}
                  </div>
                  <div className="text-[10px] text-zinc-500 truncate">
                    {current.fileName} · {MODE_LABEL[current.mode]}
                    {current.description ? ` · ${current.description}` : ""}
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                {current.argument && (
                  <TextField
                    aria-label={`Argumento: ${current.argument}`}
                    placeholder={current.argument}
                    value={argument}
                    onChange={(e) => setArgument(e.target.value)}
                    autoFocus={current.path === askArgumentFor}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) execute(current);
                    }}
                    className="flex-1"
                  />
                )}
                <PrimaryButton onClick={() => execute(current)} disabled={busy}>
                  {busy ? "Executando…" : "Executar"}
                </PrimaryButton>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-3 font-mono text-[11px]">
              {run && run.script.path === current.path ? (
                <>
                  <div
                    className={`mb-2 text-[10px] ${succeeded(run.output) ? "text-emerald-500" : "text-red-500"}`}
                  >
                    {run.output.timedOut
                      ? "Tempo esgotado (30 s): o script foi encerrado"
                      : `Código de saída ${run.output.code ?? "?"}`}
                    {run.argument ? ` · argumento: ${run.argument}` : ""}
                  </div>
                  {run.output.stdout && (
                    <pre aria-label="Saída" className="whitespace-pre-wrap text-zinc-800 dark:text-zinc-200">
                      {run.output.stdout}
                    </pre>
                  )}
                  {run.output.stderr && (
                    <pre aria-label="Erros" className="whitespace-pre-wrap text-red-500 mt-2">
                      {run.output.stderr}
                    </pre>
                  )}
                  {!run.output.stdout && !run.output.stderr && (
                    <div className="text-zinc-500">(sem saída)</div>
                  )}
                </>
              ) : (
                <div className="text-zinc-500">Execute o script para ver a saída aqui.</div>
              )}
            </div>
          </>
        )}
        <div className="h-9 border-t border-zinc-200 dark:border-zinc-800 flex items-center px-3 text-[10px] text-zinc-500">
          <button className="hover:text-zinc-300" onClick={() => setScreen("launcher")}>
            ← Voltar ao launcher
          </button>
          <span className="ml-auto">
            Cabeçalho: # @corely.title · @corely.mode silent|output|copy · @corely.argument
          </span>
        </div>
      </div>
    </div>
  );
}
