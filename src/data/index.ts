export interface AppItem {
  id: number;
  emoji: string;
  iconSlug?: string;
  color: string;
  name: string;
  sub: string;
  cat: string;
  shortcut?: string;
}

export interface Extension {
  id: number;
  emoji: string;
  color: string;
  name: string;
  desc: string;
  enabled: boolean;
  official: boolean;
  screen?: string;
}

export interface AccentPreset {
  label: string;
  dark: string;
  light: string;
}

/** Light variants keep ≥ 4.5:1 contrast on the light background. */
export const ACCENT_PRESETS: AccentPreset[] = [
  { label: "Verde neon", dark: "#00e676", light: "#15803d" },
  { label: "Azul",       dark: "#3b82f6", light: "#2563eb" },
  { label: "Roxo",       dark: "#a855f7", light: "#9333ea" },
  { label: "Laranja",    dark: "#f97316", light: "#c2410c" },
  { label: "Rosa",       dark: "#ec4899", light: "#be185d" },
  { label: "Âmbar",      dark: "#eab308", light: "#a16207" },
];

export interface Shortcut {
  action: string;
  keys: string[];
}

export const EXTENSIONS_DATA: Extension[] = [
  { id: 1, emoji: "📋", color: "#9b59b6", name: "Clipboard History",  desc: "Acesse itens recentes do clipboard",          enabled: true,  official: true,  screen: "clipboard" },
  { id: 2, emoji: "🎨", color: "#3b82f6", name: "Color Picker",        desc: "Capture cores de qualquer ponto da tela",     enabled: true,  official: true,  screen: "colorpicker"   },
  { id: 3, emoji: "🔑", color: "#e67e22", name: "Password Generator",  desc: "Gere senhas fortes com um atalho",            enabled: true,  official: true,  screen: "password"      },
  { id: 4, emoji: "🔢", color: "#10b981", name: "JSON Formatter",       desc: "Formate e valide JSON instantaneamente",      enabled: true,  official: true,  screen: "jsonformatter" },
  { id: 10, emoji: "🔗", color: "#06b6d4", name: "Quicklinks",          desc: "Busque em sites com uma palavra-chave: g, yt, gh…", enabled: true, official: true, screen: "quicklinks" },
  { id: 11, emoji: "✂️", color: "#f43f5e", name: "Snippets",            desc: "Textos prontos com variáveis como {data} e {clipboard}", enabled: true, official: true, screen: "snippets" },
  { id: 12, emoji: "⛔", color: "#ef4444", name: "Processos",           desc: "Encerre processos por nome, PID ou porta: kill node, porta 3000", enabled: true, official: true, screen: "processes" },
  { id: 13, emoji: "😀", color: "#eab308", name: "Emoji",               desc: "Busque emojis em português: emoji coração ou :coração", enabled: true, official: true, screen: "emoji" },
  { id: 14, emoji: "📜", color: "#64748b", name: "Scripts",             desc: "Rode seus scripts de ~/.config/corely/scripts pelo launcher", enabled: true, official: true, screen: "scripts" },
  { id: 15, emoji: "🪟", color: "#0ea5e9", name: "Janelas",             desc: "Encaixe a janela em foco: metades, cantos, maximizar, centralizar (X11)", enabled: true, official: true, screen: "windows" },
//  { id: 5, emoji: "⚡", color: "#f59e0b", name: "Git Commands",         desc: "Atalhos para os comandos Git mais usados",    enabled: true,  official: true  },
//  { id: 6, emoji: "🐳", color: "#0ea5e9", name: "Docker Manager",       desc: "Gerencie containers sem abrir o terminal",    enabled: false, official: false },
//  { id: 7, emoji: "🌦️", color: "#60a5fa", name: "Weather",             desc: "Previsão do tempo com localização automática",enabled: true,  official: false },
//  { id: 8, emoji: "📦", color: "#ef4444", name: "NPM Scripts",          desc: "Execute scripts do package.json diretamente", enabled: false, official: false },
];
