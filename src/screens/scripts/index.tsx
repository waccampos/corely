import { useEffect, useRef, useState } from "react";
import { KeyHints } from "@/components/KeyHints";
import { useFocusNavigation } from "@/hooks/useFocusNavigation";
import { useListNavigation } from "@/hooks/useListNavigation";
import { rowClass } from "@/lib/navigation";
import { cn } from "@/lib/utils";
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
  const [argument, setArgument] = useState("");
  const [run, setRun] = useState<ScriptRun | null>(() => takePendingRun());
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  const nav = useListNavigation({
    items: scripts ?? [],
    getId: (s) => s.path,
    initialId: askArgumentFor ?? run?.script.path,
    // Marking opens the script: it can't follow a mouse just passing by.
    hover: false,
    onEnter: (s) => {
      if (s.argument && !argument.trim()) argumentRef.current?.focus();
      else void execute(s);
    },
    onRight: () => (outputRef.current ?? argumentRef.current ?? runRef.current)?.focus(),
  });
  const { select, selectedId } = nav;
  const current = nav.selected;
  const shownRun = run && run.script.path === current?.path ? run : null;

  const argumentRef = useRef<HTMLInputElement>(null);
  const runRef = useRef<HTMLButtonElement>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const { panelProps } = useFocusNavigation({ onLeft: nav.focusHome, onEscape: nav.focusHome });

  // An argument belongs to the script it was typed for.
  useEffect(() => setArgument(""), [selectedId]);

  /** A run has just finished: its output is what comes next. */
  const finished = useRef(run !== null);
  useEffect(() => {
    if (!finished.current || !shownRun) return;
    finished.current = false;
    outputRef.current?.focus();
  }, [shownRun]);

  // Results of launcher runs that finish while this screen is open.
  useEffect(
    () =>
      subscribeRuns((r) => {
        setRun(r);
        select(r.script.path);
        finished.current = true;
      }),
    [select],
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

  const execute = async (s: ScriptInfo) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const arg = s.argument && argument.trim() ? argument.trim() : null;
    try {
      const output = await withRunGuard(s, () => runScript(s.path, arg));
      finished.current = true;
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
    <div className="flex flex-1 flex-col overflow-hidden">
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
          <div {...nav.homeProps} tabIndex={0} className="flex-1 overflow-y-auto p-1 outline-none">
            {scripts?.length === 0 && (
              <div className="text-xs text-zinc-500 p-3">
                Nenhum script executável na pasta. Use "Abrir pasta" e adicione arquivos com{" "}
                <code>chmod +x</code>.
              </div>
            )}
            {scripts?.map((s) => (
              <button
                key={s.path}
                {...nav.rowProps(s)}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(s.path)}
                className={cn(
                  "w-full text-left flex items-center gap-2 px-2 py-1.5 text-xs",
                  rowClass(s.path === selectedId),
                )}
              >
                <span>{s.icon ?? "📜"}</span>
                <span className="truncate text-zinc-800 dark:text-zinc-100">{s.title}</span>
              </button>
            ))}
          </div>
        </div>

        <div {...panelProps} className="flex-1 flex flex-col overflow-hidden">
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
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-zinc-800 dark:text-zinc-100 truncate">
                      {`${current.icon ?? "📜"} ${current.title}`}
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
                      ref={argumentRef}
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
                  <PrimaryButton
                    ref={runRef}
                    onClick={() => execute(current)}
                    // Not `disabled`: that would drop the focus while it runs.
                    aria-disabled={busy}
                    className="aria-disabled:opacity-40"
                  >
                    {busy ? "Executando…" : "Executar"}
                  </PrimaryButton>
                </div>
              </div>
              <div
                ref={shownRun ? outputRef : null}
                tabIndex={shownRun ? 0 : undefined}
                data-nav-scroll
                aria-label={shownRun ? "Resultado do script" : undefined}
                className="flex-1 overflow-auto p-3 font-mono text-[11px]"
              >
                {shownRun ? (
                  <>
                    <div
                      className={`mb-2 text-[10px] ${succeeded(shownRun.output) ? "text-emerald-500" : "text-red-500"}`}
                    >
                      {shownRun.output.timedOut
                        ? "Tempo esgotado (30 s): o script foi encerrado"
                        : `Código de saída ${shownRun.output.code ?? "?"}`}
                      {shownRun.argument ? ` · argumento: ${shownRun.argument}` : ""}
                    </div>
                    {shownRun.output.stdout && (
                      <pre
                        aria-label="Saída"
                        className="whitespace-pre-wrap text-zinc-800 dark:text-zinc-200"
                      >
                        {shownRun.output.stdout}
                      </pre>
                    )}
                    {shownRun.output.stderr && (
                      <pre aria-label="Erros" className="whitespace-pre-wrap text-red-500 mt-2">
                        {shownRun.output.stderr}
                      </pre>
                    )}
                    {!shownRun.output.stdout && !shownRun.output.stderr && (
                      <div className="text-zinc-500">(sem saída)</div>
                    )}
                  </>
                ) : (
                  <div className="text-zinc-500">Execute o script para ver a saída aqui.</div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      <KeyHints
        keys={[
          ["↑↓", "navegar"],
          ["↵", "executar"],
          ["→", shownRun ? "ler a saída" : "opções"],
          ["Esc", "voltar"],
        ]}
      >
        <span
          className="truncate"
          title="# @corely.title · @corely.mode silent|output|copy · @corely.argument"
        >
          Cabeçalho: # @corely.title · @corely.mode · @corely.argument
        </span>
        <button className="shrink-0 hover:text-zinc-300" onClick={() => setScreen("launcher")}>
          ← Voltar ao launcher
        </button>
      </KeyHints>
    </div>
  );
}
