import { useEffect, useState } from "react";
import { KeyHints } from "@/components/KeyHints";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { useFocusNavigation } from "@/hooks/useFocusNavigation";
import { copyQr, generateQr, saveQr } from "@/lib/api";
import { useExpiringState } from "@/hooks/useExpiringState";
import { GhostButton, PrimaryButton, SectionLabel, TextArea } from "@/components/ui/field";
import { takePendingQrText, toSvgPath } from "./lib.qrcode";

const DELAY_MS = 120;

interface Result {
  /** The text these rows encode: the buttons act on it. */
  text: string;
  rows: string[];
}

export function QrCodeScreen() {
  const [text, setText] = useState(() => takePendingQrText() ?? "");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useExpiringState<string>(5000);

  useEffect(() => {
    if (!text.trim()) {
      setResult(null);
      setError(null);
      return;
    }
    let stale = false;
    const t = setTimeout(() => {
      generateQr(text)
        .then((rows) => {
          if (stale) return;
          setResult({ text, rows });
          setError(null);
        })
        .catch((e) => {
          if (stale) return;
          setResult(null);
          setError(String(e));
        });
    }, DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [text]);

  // Never copy or save the code of a text that has just changed.
  const ready = result !== null && result.text === text;

  const attempt = (action: () => Promise<string>) => {
    action()
      .then((msg) => {
        setError(null);
        setNotice(msg);
      })
      .catch((e) => setError(String(e)));
  };

  const copyImage = () => attempt(() => copyQr(text).then(() => "Imagem copiada."));
  useUnsavedWork(text.trim() !== "");
  const { panelProps } = useFocusNavigation({ primary: true });

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div
        {...panelProps}
        className="flex flex-1 gap-5 p-5 overflow-hidden"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.ctrlKey) {
            e.preventDefault();
            if (ready && !e.repeat) copyImage();
            return;
          }
          panelProps.onKeyDown(e);
        }}
      >
        <div className="flex flex-1 flex-col min-w-0">
          <SectionLabel>Texto ou link</SectionLabel>
          <TextArea
            autoFocus
            aria-label="Texto do QR Code"
            className="flex-1"
            placeholder="https://…"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="h-9 flex items-center text-xs">
            {error ? (
              <span role="alert" className="text-red-500 truncate">
                {error}
              </span>
            ) : (
              <span role="status" className="text-zinc-500 truncate" title={notice ?? undefined}>
                {notice ?? "Gerado no seu computador: nada é enviado para a internet."}
              </span>
            )}
          </div>
        </div>
        <div className="flex w-[340px] shrink-0 flex-col items-center gap-3">
          <div className="flex size-[340px] items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            {result ? (
              // Always black on white: many readers can't handle inverted codes.
              <svg
                role="img"
                aria-label="QR Code"
                viewBox={`0 0 ${result.rows.length} ${result.rows.length}`}
                shapeRendering="crispEdges"
                className="size-full bg-white"
              >
                <path d={toSvgPath(result.rows)} fill="#000" />
              </svg>
            ) : (
              <span className="text-sm text-zinc-500">O QR Code aparece aqui.</span>
            )}
          </div>
          <div data-nav-row className="flex gap-2">
            <PrimaryButton disabled={!ready} onClick={copyImage}>
              Copiar imagem
            </PrimaryButton>
            <GhostButton
              className="h-9 disabled:opacity-40"
              disabled={!ready}
              onClick={() => attempt(() => saveQr(text).then((path) => `Salvo em ${path}`))}
            >
              Salvar PNG
            </GhostButton>
          </div>
        </div>
      </div>
      <KeyHints
        keys={[
          ["Ctrl+↵", "copiar imagem"],
          ["↓", "botões"],
          ["←→", "entre botões"],
          ["Esc", "voltar"],
        ]}
      />
    </div>
  );
}
