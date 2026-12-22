import { Switch } from "@/components/ui/switch";
import { useApp } from "@/context/AppContext";

export function ExtensionsSection() {
  const { exts, toggleExt } = useApp();

  return (
    <div>
      {exts.map((ext) => (
        <div
          key={ext.id}
          className="flex items-center py-3.5 border-b border-zinc-200/60 dark:border-zinc-800/60"
        >
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 mr-3"
            style={{ background: ext.color + "20" }}
          >
            {ext.emoji}
          </div>
          <div className="flex-1 pr-4 min-w-0">
            <div className="text-sm font-medium text-zinc-800 dark:text-zinc-100">{ext.name}</div>
            <div className="text-xs text-zinc-500 mt-0.5 truncate">{ext.desc}</div>
          </div>
          <Switch checked={ext.enabled} onChange={() => toggleExt(ext.id)} />
        </div>
      ))}
    </div>
  );
}
