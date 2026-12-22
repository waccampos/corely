import { cn } from "@/lib/utils";
import { SettingsField } from "./SettingsRow";

interface SliderRowProps {
  label: string;
  desc: string;
  min: number;
  max: number;
  value: number;
  onChange: (v: number) => void;
  suffix?: string;
}

/** A numeric setting. */
export function SliderRow({ label, desc, min, max, value, onChange, suffix = "" }: SliderRowProps) {
  return (
    <SettingsField label={label} desc={desc}>
      <div className="flex items-center gap-3 w-44">
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="flex-1 accent-[var(--accent-color)]"
        />
        <span className={cn("text-xs font-mono text-zinc-500 text-right", suffix ? "w-8" : "w-6")}>
          {value}
          {suffix}
        </span>
      </div>
    </SettingsField>
  );
}
