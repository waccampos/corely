import type { ComponentProps } from "react";
import { cn } from "@/common/utils";

const base =
  "w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-[var(--accent-border)]";

// React 19: `ref` is a regular prop, forwarded through `props`.
export function TextField({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(base, "h-9", className)} {...props} />;
}

export function TextArea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(base, "resize-none font-mono leading-relaxed", className)} {...props} />;
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[10px] font-semibold tracking-widest uppercase text-zinc-500 font-mono mb-2">
      {children}
    </div>
  );
}

export function PrimaryButton({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={cn(
        "flex items-center justify-center gap-2 h-9 px-4 rounded-lg font-medium text-sm transition-opacity hover:opacity-85 bg-[var(--accent-color)] text-black disabled:opacity-40",
        className,
      )}
      {...props}
    />
  );
}

export function GhostButton({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={cn(
        "flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-md text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60 transition-colors",
        className,
      )}
      {...props}
    />
  );
}
