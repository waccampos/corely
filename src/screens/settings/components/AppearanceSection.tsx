import { SectionLabel } from "@/components/ui/field";
import { useApp } from "@/context/AppContext";
import { ACCENT_PRESETS } from "@/data";
import { Check, Moon, Sun } from "@/icons";
import { suspendAutoHide } from "@/lib/autoHide";
import { cn } from "@/lib/utils";
import { SettingsRow } from "./SettingsRow";
import { SliderRow } from "./SliderRow";

export function AppearanceSection() {
  const {
    theme,
    setTheme,
    accentChoice,
    setAccent,
    compact,
    setCompact,
    showIcons,
    setShowIcons,
    transparency,
    setTransparency,
    transparencyAmount,
    setTransparencyAmount,
  } = useApp();

  return (
    <>
      {/* Tema */}
      <div className="mb-5">
        <SectionLabel className="text-zinc-600 mb-2.5">Tema</SectionLabel>
        <div data-nav-row className="flex gap-2">
          {[
            { id: "dark" as const, label: "Escuro", icon: <Moon size={14} /> },
            { id: "light" as const, label: "Claro", icon: <Sun size={14} /> },
          ].map((th) => (
            <button
              key={th.id}
              onClick={() => setTheme(th.id)}
              className={cn(
                "flex-1 flex flex-col items-center gap-2 py-3 rounded-xl border text-xs font-medium transition-all duration-150 cursor-pointer",
                theme === th.id
                  ? "border-[var(--accent-border)] bg-[var(--accent-dim)] text-[var(--accent-color)]"
                  : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-500 hover:border-zinc-300 dark:hover:border-zinc-700 hover:text-zinc-700 dark:hover:text-zinc-300",
              )}
            >
              {th.icon} {th.label}
            </button>
          ))}
        </div>
      </div>

      {/* Cor de destaque */}
      <div className="mb-5">
        <SectionLabel className="text-zinc-600 mb-2.5">Cor de destaque</SectionLabel>
        <div data-nav-row className="flex gap-2 items-center flex-wrap">
          {ACCENT_PRESETS.map((p) => {
            const color = theme === "dark" ? p.dark : p.light;
            // The saved choice may be the other theme's variant.
            const isActive = accentChoice === p.dark || accentChoice === p.light;
            return (
              <button
                key={p.dark}
                onClick={() => setAccent(color)}
                title={p.label}
                className="w-7 h-7 rounded-full flex items-center justify-center transition-transform duration-100 cursor-pointer"
                style={{
                  background: color,
                  // Not `outline`: that one shows where the focus is.
                  boxShadow: isActive ? `0 0 0 2px var(--ring-gap), 0 0 0 4px ${color}` : undefined,
                  transform: isActive ? "scale(1.15)" : "scale(1)",
                }}
              >
                {isActive && <Check size={12} color="#000" strokeWidth={3} />}
              </button>
            );
          })}
          <label
            className="nav-focus-within relative w-7 h-7 rounded-full cursor-pointer overflow-hidden"
            title="Personalizada"
            style={{ background: "conic-gradient(red,orange,yellow,green,cyan,blue,violet,red)" }}
          >
            <input
              type="color"
              aria-label="Cor personalizada"
              value={accentChoice}
              onClick={suspendAutoHide}
              onChange={(e) => setAccent(e.target.value)}
              className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
            />
          </label>
        </div>
      </div>

      {/* Layout */}
      <SectionLabel className="text-zinc-600 mb-1">Layout</SectionLabel>
      <SettingsRow
        label="Modo compacto"
        desc="Remove subtítulos e reduz ícones no launcher"
        val={compact}
        onChange={setCompact}
      />
      <SettingsRow
        label="Ícones nos resultados"
        desc="Exibe ícones ao lado dos itens"
        val={showIcons}
        onChange={setShowIcons}
      />
      <SettingsRow
        label="Efeito de transparência"
        desc="Fundo desfocado (frosted glass)"
        val={transparency}
        onChange={setTransparency}
      />
      {transparency && (
        <SliderRow
          label="Opacidade do fundo"
          desc="Quanto maior, menos se vê o que está atrás"
          min={15}
          max={100}
          value={transparencyAmount}
          onChange={setTransparencyAmount}
          suffix="%"
        />
      )}
    </>
  );
}
