import { useCallback, useEffect, useRef, useState } from "react";
import { KeyHints } from "@/components/KeyHints";
import { useFocusNavigation } from "@/hooks/useFocusNavigation";
import { pickScreenColor } from "@/lib/api";
import { suspendAutoHide } from "@/lib/autoHide";

import { useCopy } from "@/hooks/useCopy";
import { Copy, Check } from "@/icons";
import { SectionLabel } from "@/components/ui/field";
import { cn } from "@/lib/utils";

import { hexToRgb, isHexColor, rgbToHsl } from "./lib.colorpicker";

const RECENT_KEY = "corely-recent-colors";
const CURRENT_KEY = "corely-color-current";

function loadRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((c): c is string => typeof c === "string" && isHexColor(c)) : [];
  } catch {
    return [];
  }
}

function loadCurrent(): string {
  const c = localStorage.getItem(CURRENT_KEY);
  return c && isHexColor(c) ? c.toLowerCase() : "#00e676";
}

export function ColorPickerScreen() {
  const [color, setColorState] = useState(loadCurrent);
  const [hexInput, setHexInput] = useState(() => loadCurrent().toUpperCase());
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [pickError, setPickError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  // Remembered across screens and restarts.
  const setColor = (c: string) => {
    setColorState(c);
    localStorage.setItem(CURRENT_KEY, c);
  };

  const { copyText, copiedText } = useCopy();

  const rgb = hexToRgb(color);
  const hsl = rgb ? rgbToHsl(rgb.r, rgb.g, rgb.b) : null;

  const formats =
    rgb && hsl
      ? [
          { label: "HEX", value: color.toUpperCase() },
          { label: "RGB", value: `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})` },
          { label: "HSL", value: `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)` },
        ]
      : [];

  const commitColor = useCallback((c: string) => {
    setRecent((prev) => {
      const next = [c, ...prev.filter((x) => x !== c)].slice(0, 12);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const applyColor = (c: string) => {
    setColor(c);
    setHexInput(c.toUpperCase());
    commitColor(c);
  };

  const codeRef = useRef<HTMLInputElement>(null);
  const focusCode = () => {
    const el = codeRef.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  };
  useEffect(focusCode, []);
  const formatsPanel = useFocusNavigation({ onLeft: focusCode, onEscape: focusCode });
  const colorPanel = useFocusNavigation({ primary: true, onRight: formatsPanel.focusFirst });

  /** Color when a field got the focus: passing by it is not using it. */
  const before = useRef(color);
  const commitIfChanged = (c: string) => {
    if (c !== before.current) commitColor(c);
  };

  const pickFromScreen = async () => {
    if (picking) return;
    setPickError(null);
    setPicking(true);
    try {
      const c = await pickScreenColor();
      if (c) applyColor(c);
    } catch (e) {
      setPickError(String(e));
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-1 overflow-hidden">
        {/* Left panel */}
        <div
          {...colorPanel.panelProps}
          className="w-60 border-r border-zinc-200 dark:border-zinc-800 p-5 flex flex-col gap-5 shrink-0"
        >
          <label
            className="nav-focus-within block w-full h-28 rounded-xl cursor-pointer relative overflow-hidden"
            style={{ background: color, boxShadow: `0 0 0 1px ${color}40` }}
          >
            <input
              type="color"
              aria-label="Escolher cor"
              value={color}
              // The chooser dialog takes focus: don't let "Fechar ao perder
              // foco" hide Corely while it's open.
              onClick={suspendAutoHide}
              onChange={(e) => {
                setColor(e.target.value);
                setHexInput(e.target.value.toUpperCase());
              }}
              onFocus={() => (before.current = color)}
              onBlur={(e) => commitIfChanged(e.target.value)}
              className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
            />
            <div className="absolute bottom-2 right-2 text-[10px] font-bold font-mono text-white/60 bg-black/30 px-1.5 py-0.5 rounded">
              Clique para abrir
            </div>
          </label>

          <button
            onClick={pickFromScreen}
            aria-disabled={picking}
            className="h-8 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60 transition-colors"
          >
            {picking ? "Clique em qualquer ponto da tela…" : "🎯 Capturar da tela"}
          </button>
          {pickError && (
            <div role="alert" className="text-[11px] text-red-500 -mt-3">
              {pickError}
            </div>
          )}

          <input
            ref={codeRef}
            type="text"
            aria-label="Código hexadecimal"
            value={hexInput}
            onChange={(e) => {
              const v = e.target.value;
              setHexInput(v);
              if (isHexColor(v)) setColor(v.toLowerCase());
            }}
            onFocus={() => (before.current = color)}
            onBlur={() => {
              if (isHexColor(hexInput)) commitIfChanged(hexInput.toLowerCase());
              else setHexInput(color.toUpperCase());
            }}
            className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono text-center uppercase text-zinc-800 dark:text-zinc-100 outline-none focus:border-[var(--accent-border)] tracking-widest"
          />

          {recent.length > 0 && (
            <div>
              <SectionLabel>Recentes</SectionLabel>
              <div data-nav-row className="flex flex-wrap gap-1.5">
                {recent.map((c) => (
                  <button
                    key={c}
                    title={c.toUpperCase()}
                    onClick={() => applyColor(c)}
                    className="w-6 h-6 rounded-md border border-black/10 dark:border-white/10 transition-transform hover:scale-110 shrink-0"
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right panel */}
        <div {...formatsPanel.panelProps} className="flex-1 p-5 flex flex-col gap-3 min-w-0">
          <SectionLabel className="mb-0">Formatos</SectionLabel>

          {formats.map(({ label, value }) => (
            <div
              key={label}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60"
            >
              <span className="text-[10px] font-bold tracking-widest text-zinc-500 font-mono w-7 shrink-0">
                {label}
              </span>
              <span className="flex-1 text-sm font-mono text-zinc-800 dark:text-zinc-100 tracking-wide truncate">
                {value}
              </span>
              <button
                aria-label={`Copiar ${label}`}
                onClick={() => copyText(value)}
                className={cn(
                  "flex items-center justify-center w-7 h-7 rounded-md transition-colors shrink-0",
                  copiedText === value
                    ? "text-[var(--accent-color)] bg-[var(--accent-dim)]"
                    : "text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60",
                )}
              >
                {copiedText === value ? <Check size={13} /> : <Copy size={13} />}
              </button>
            </div>
          ))}

          {rgb && (
            <div className="mt-1 grid grid-cols-3 gap-2">
              {(
                [
                  ["R", rgb.r, "#ef4444"],
                  ["G", rgb.g, "#22c55e"],
                  ["B", rgb.b, "#3b82f6"],
                ] as [string, number, string][]
              ).map(([ch, val, col]) => (
                <div
                  key={ch}
                  className="flex flex-col items-center py-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60"
                >
                  <span className="text-[10px] font-bold font-mono" style={{ color: col }}>
                    {ch}
                  </span>
                  <span className="text-lg font-bold font-mono text-zinc-800 dark:text-zinc-100 mt-1">
                    {val}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <KeyHints
        keys={[
          ["↑↓", "navegar"],
          ["→", "formatos"],
          ["↵", "copiar ou escolher"],
          ["Esc", "voltar"],
        ]}
      />
    </div>
  );
}
