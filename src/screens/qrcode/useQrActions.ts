import { useMemo } from "react";
import type { ActionEntry } from "@/types/launcher";
import type { ActionGroup } from "@/extensions/actions";
import { useApp } from "@/context/AppContext";
import { readClipboard } from "@/lib/api";
import { parseQrQuery, requestQrText } from "./lib.qrcode";

export function useQrActions(query: string, enabled = true): ActionGroup[] {
  const { setScreen } = useApp();
  return useMemo(() => {
    const text = enabled ? parseQrQuery(query) : null;
    if (text === null) return [];
    const show = (value: string) => {
      requestQrText(value);
      setScreen("qrcode");
    };
    const item: ActionEntry = text
      ? {
          type: "action",
          id: "qr:text",
          icon: "🔳",
          name: "Gerar QR Code",
          subtitle: text,
          run: () => show(text),
        }
      : {
          type: "action",
          id: "qr:clipboard",
          icon: "🔳",
          name: "Gerar QR Code do texto copiado",
          subtitle: "Ou continue digitando: qr https://…",
          run: async () => {
            const copied = (await readClipboard()).trim();
            if (!copied) throw new Error("não há texto copiado");
            show(copied);
          },
        };
    return [{ title: "QR Code", position: "top", items: [item] }];
  }, [query, enabled, setScreen]);
}
