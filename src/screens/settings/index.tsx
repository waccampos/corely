import type { ComponentType, ReactNode } from "react";
import { useState } from "react";
import { Info, Keyboard, Layers, Palette, SlidersHorizontal } from "@/icons";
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
  const [section, setSection] = useState<SectionId>("Aparência");

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* Sub-nav */}
      <div className="w-44 border-r border-zinc-200 dark:border-zinc-800 p-2 shrink-0">
        {SECTIONS.map(({ id, icon }) => (
          <button
            key={id}
            onClick={() => setSection(id)}
            className={cn(
              "flex items-center gap-2.5 w-full text-left px-3 py-2 rounded-lg text-sm mb-0.5 transition-colors duration-100 cursor-pointer",
              section === id
                ? "bg-[var(--accent-dim)] text-[var(--accent-color)] font-medium"
                : "text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60",
            )}
          >
            {icon} {id}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {SECTIONS.map(({ id, Content }) => id === section && <Content key={id} />)}
      </div>
    </div>
  );
}
