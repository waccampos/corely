import { useState, useCallback, useEffect, useRef } from "react";

import { KeyHints } from "@/components/KeyHints";
import { useFocusNavigation } from "@/hooks/useFocusNavigation";

import { writeSecretClipboard } from "@/lib/api";
import { Copy, Check, RotateCcw, Eye, EyeOff } from "@/icons";
import { SectionLabel } from "@/components/ui/field";
import { cn } from "@/lib/utils";

import { generate, getStrength } from "./lib.password";
import type { PasswordOpts } from "./types.password";
import { Toggle } from "@/components/ui/toggle";

export const DEFAULT_OPTS: PasswordOpts = { upper: true, lower: true, nums: true, syms: true };
export const DEFAULT_LENGTH = 16;

export function PasswordScreen() {
  const [opts, setOpts] = useState<PasswordOpts>(DEFAULT_OPTS);
  const [length, setLength] = useState(DEFAULT_LENGTH);
  // The first password uses exactly the options shown.
  const [password, setPassword] = useState(() => generate(DEFAULT_LENGTH, DEFAULT_OPTS));
  const [show, setShow] = useState(false);

  const strength = getStrength(password);

  // Copied as a secret: kept out of the clipboard history, cleared after 45 s.
  const [copied, setCopied] = useState(false);
  const copyPassword = async () => {
    try {
      await writeSecretClipboard(password);
    } catch {
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const regenerate = useCallback(() => {
    setPassword(generate(length, opts));
  }, [length, opts]);

  // What the screen is for: Enter right away copies the password.
  const copyRef = useRef<HTMLButtonElement>(null);
  useEffect(() => copyRef.current?.focus(), []);
  const { panelProps } = useFocusNavigation({ primary: true });

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div {...panelProps} className="flex flex-1 overflow-hidden">
        {/* Left: controls */}
        <div className="w-64 border-r border-zinc-200 dark:border-zinc-800 p-5 flex flex-col gap-5 shrink-0">
          <div>
            <div className="flex items-center justify-between mb-2">
              <SectionLabel className="mb-0">Comprimento</SectionLabel>
              <span className="text-sm font-bold font-mono text-zinc-800 dark:text-zinc-100">{length}</span>
            </div>
            <input
              type="range"
              aria-label="Comprimento"
              min={6}
              max={64}
              value={length}
              onChange={(e) => setLength(Number(e.target.value))}
              className="w-full accent-[var(--accent-color)]"
            />
            <div className="flex justify-between text-[10px] text-zinc-600 font-mono mt-1">
              <span>6</span>
              <span>64</span>
            </div>
          </div>

          <div>
            <SectionLabel>Caracteres</SectionLabel>
            <div data-nav-row data-nav-cols={2} className="grid grid-cols-2 gap-1.5">
              <Toggle
                label="A–Z"
                value={opts.upper}
                onChange={() => setOpts((v) => ({ ...v, upper: !v.upper }))}
              />
              <Toggle
                label="a–z"
                value={opts.lower}
                onChange={() => setOpts((v) => ({ ...v, lower: !v.lower }))}
              />
              <Toggle
                label="0–9"
                value={opts.nums}
                onChange={() => setOpts((v) => ({ ...v, nums: !v.nums }))}
              />
              <Toggle
                label="!@#"
                value={opts.syms}
                onChange={() => setOpts((v) => ({ ...v, syms: !v.syms }))}
              />
            </div>
          </div>

          <button
            onClick={regenerate}
            className="flex items-center justify-center gap-2 h-9 rounded-lg font-medium text-sm transition-opacity hover:opacity-85 bg-[var(--accent-color)] text-black"
          >
            <RotateCcw size={13} /> Gerar senha
          </button>
        </div>

        {/* Right: output */}
        <div className="flex-1 p-5 flex flex-col gap-4 min-w-0">
          <SectionLabel className="mb-0">Senha gerada</SectionLabel>

          <div className="flex items-start gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-4 py-4">
            <span
              className={cn(
                "flex-1 font-mono text-sm break-all text-zinc-800 dark:text-zinc-100 leading-relaxed transition-all",
                !show && "blur-[4px] select-none",
              )}
            >
              {password}
            </span>
            <button
              onClick={() => setShow((v) => !v)}
              className="shrink-0 mt-0.5 text-zinc-500 hover:text-zinc-300 transition-colors"
              title={show ? "Ocultar" : "Mostrar"}
            >
              {show ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <SectionLabel className="mb-0">Força</SectionLabel>
              <span className="text-xs font-medium" style={{ color: strength.color }}>
                {strength.label}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${strength.pct}%`, background: strength.color }}
              />
            </div>
          </div>

          <button
            ref={copyRef}
            onClick={copyPassword}
            className={cn(
              "flex items-center justify-center gap-2 h-9 rounded-lg border text-sm font-medium transition-all",
              copied
                ? "border-[var(--accent-border)] bg-[var(--accent-dim)] text-[var(--accent-color)]"
                : "border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60",
            )}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? "Copiado! (fora do histórico, some em 45 s)" : "Copiar senha"}
          </button>
        </div>
      </div>
      <KeyHints
        keys={[
          ["↑↓", "navegar"],
          ["←→", "comprimento e tipos"],
          ["↵", "copiar ou escolher"],
          ["Esc", "voltar"],
        ]}
      />
    </div>
  );
}
