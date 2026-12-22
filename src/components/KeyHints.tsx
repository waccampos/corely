import type { ReactNode } from "react";
import { Kbd } from "@/components/ui/kbd";

/** Footer with the keys of a screen: [key, what it does]. */
export function KeyHints({ keys, children }: { keys: [string, string][]; children?: ReactNode }) {
  return (
    <div className="h-9 border-t border-zinc-200 dark:border-zinc-800 flex items-center px-4 gap-4 shrink-0">
      {keys.map(([key, label]) => (
        <div key={key} className="flex items-center gap-1.5 shrink-0">
          <Kbd>{key}</Kbd>
          <span className="text-[10px] text-zinc-600">{label}</span>
        </div>
      ))}
      <div className="flex-1 min-w-0 flex justify-end items-center gap-2 text-[10px] text-zinc-600">
        {children}
      </div>
    </div>
  );
}
