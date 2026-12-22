import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "node_modules", "src-tauri"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      "no-console": ["error", { allow: ["warn", "error"] }],
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // Every Tauri command goes through the typed wrappers in src/lib/api.ts.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/api.ts", "src/test/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { paths: [{ name: "@tauri-apps/api/core", importNames: ["invoke"], message: "Use @/lib/api." }] },
      ],
    },
  },
  {
    files: ["src/test/**"],
    languageOptions: { globals: globals.vitest },
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  prettier,
);
