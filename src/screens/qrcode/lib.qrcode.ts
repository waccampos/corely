import { splitKeyword } from "@/extensions/actions";

const WORDS = ["qr", "qrcode"];

/** The text after "qr ", or null when it isn't a QR command. */
export function parseQrQuery(query: string): string | null {
  const [word, text, hadSpace] = splitKeyword(query);
  return hadSpace && WORDS.includes(word.toLowerCase()) ? text : null;
}

/** SVG path with one rectangle per horizontal run of dark modules. */
export function toSvgPath(rows: string[]): string {
  return rows
    .flatMap((row, y) =>
      [...row.matchAll(/1+/g)].map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`),
    )
    .join("");
}

/** Text the launcher asked to show, kept for the screen's next mount. */
let pendingText: string | null = null;

export function requestQrText(text: string) {
  pendingText = text;
}

export function takePendingQrText(): string | null {
  const text = pendingText;
  pendingText = null;
  return text;
}
