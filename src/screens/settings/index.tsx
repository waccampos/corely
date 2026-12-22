import type { ComponentType, ReactNode } from "react";
import { Info, Keyboard, Layers, Palette, SlidersHorizontal } from "@/icons";
import { KeyHints } from "@/components/KeyHints";
import { useFocusNavigation } from "@/hooks/useFocusNavigation";
import { useListNavigation } from "@/hooks/useListNavigation";
import { cn } from "@/lib/utils";
import { AboutSection } from "./components/AboutSection";
import { AppearanceSection } from "./components/AppearanceSection";
import { ExtensionsSection } from "./components/ExtensionsSection";
import { GeneralSection } from "./components/GeneralSection";
import { ShortcutsSection } from "./components/ShortcutsSection";

type SectionId = "Geral" | "Aparência" | "Atalhos" | "Extensões" | "Sobre";

const SECTIONS: { id: SectionId; icon: ReactNode; Content: ComponentType }[] = [
  { id: "Geral", icon: <SlidersHorizontal size={14} />, Content: GeneralSection },
  { id: "Aparência", icon: <Palette size={14} />, Content: AppearanceSection },
  { id: "Atalhos", icon: <Keyboard size={14} />, Content: ShortcutsSection },
  { id: "Extensões", icon: <Layers size={14} />, Content: ExtensionsSection },
  { id: "Sobre", icon: <Info size={14} />, Content: AboutSection },
];

export function SettingsScreen() {
  const nav = useListNavigation({
    items: SECTIONS,
    getId: (s) => s.id,
    initialId: "Aparência",
    // Marking opens the section: it can't follow a mouse just passing by.
    hover: false,
    onEnter: () => focusFirst(),
    onRight: () => focusFirst(),
  });
  const section = nav.selectedId;
  const { focusFirst, panelProps } = useFocusNavigation({
    onLeft: nav.focusHome,
    onEscape: nav.focusHome,
  });

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-1 overflow-hidden">
        {/* Sub-nav */}
        <div
          {...nav.homeProps}
          tabIndex={0}
          className="w-44 border-r border-zinc-200 dark:border-zinc-800 p-2 shrink-0 outline-none"
        >
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              {...nav.rowProps(s)}
              tabIndex={-1}
              onMouseDown={(e) => {
                e.preventDefault();
                nav.focusHome();
              }}
              onClick={() => nav.select(s.id)}
              className={cn(
                "flex items-center gap-2.5 w-full text-left px-3 py-2 rounded-lg text-sm mb-0.5 transition-colors duration-100 cursor-pointer",
                section === s.id
                  ? "bg-[var(--accent-dim)] text-[var(--accent-color)] font-medium"
                  : "text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60",
              )}
            >
              {s.icon} {s.id}
            </button>
          ))}
        </div>

        {/* Content */}
        <div {...panelProps} className="flex-1 overflow-y-auto px-5 py-4">
          {SECTIONS.map(({ id, Content }) => id === section && <Content key={id} />)}
        </div>
      </div>
      <KeyHints
        keys={[
          ["↑↓", "navegar"],
          ["→", "opções"],
          ["↵", "escolher"],
          ["←", "seções"],
          ["Esc", "voltar"],
        ]}
      />
    </div>
  );
}
