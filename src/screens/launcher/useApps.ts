import { useEffect, useState } from "react";
import { getItems } from "@/lib/api";
import type { LauncherItem } from "@/types/launcher";

export function useApps() {
  const [apps, setApps] = useState<LauncherItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getItems()
      .then(setApps)
      .finally(() => setLoading(false));
  }, []);

  return { apps, loading };
}
