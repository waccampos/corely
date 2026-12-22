import { fold } from "@/lib/text";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";
import { EmojiScreen } from "@/screens/emoji";
import { buildIndex, loadEmojis, pushRecent, searchEmojis, MAX_RECENT } from "@/screens/emoji/lib.emoji";
import { parseEmojiQuery } from "@/screens/emoji/useEmojiActions";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string) =>
    Promise.resolve(cmd === "get_items" || cmd === "get_clipboard_history" ? [] : null),
  );
});

const search = () => screen.getByPlaceholderText("Buscar apps, arquivos, ações...");

describe("lib.emoji (dados reais do emojibase)", () => {
  it("indexa ~1900 emojis sem componentes de tom de pele", async () => {
    const list = await loadEmojis();
    expect(list.length).toBeGreaterThan(1800);
    expect(list.some((e) => e.label === "pele clara")).toBe(false);
    expect(list.some((e) => e.label.startsWith("indicador regional"))).toBe(false);
  });

  it("busca em português (com e sem acento) e em inglês", async () => {
    const list = await loadEmojis();
    const top = (q: string) => searchEmojis(list, q, 3).map((e) => e.emoji);
    expect(top("coração vermelho")[0]).toBe("❤️");
    expect(top("coracao vermelho")[0]).toBe("❤️");
    expect(top("red heart")[0]).toBe("❤️");
    // "s2" is a tag on 21 hearts; ties keep the standard emoji order.
    expect(searchEmojis(list, "s2", 25).map((e) => e.emoji)).toContain("❤️");
    expect(top("joia")[0]).toBe("👍");
    expect(top("fogo")[0]).toBe("🔥");
  });

  it("exige que todas as palavras casem", async () => {
    const list = await loadEmojis();
    expect(searchEmojis(list, "gato xyzw", 5)).toEqual([]);
  });

  it("sem termo devolve na ordem padrão", async () => {
    const list = await loadEmojis();
    expect(searchEmojis(list, "  ", 2)).toEqual(list.slice(0, 2));
  });

  it("buildIndex junta pt+en e descarta o que não tem grupo", () => {
    const idx = buildIndex(
      [
        { hexcode: "1F600", label: "rosto sorridente", unicode: "😀", group: 0, order: 1, tags: ["feliz"] },
        { hexcode: "1F1E6", label: "indicador regional A", unicode: "🇦" },
        { hexcode: "1F3FB", label: "pele clara", unicode: "🏻", group: 2, order: 9 },
      ],
      [{ hexcode: "1F600", label: "grinning face", unicode: "😀", tags: ["happy"] }],
    );
    expect(idx).toHaveLength(1);
    expect(idx[0].labelEn).toBe("grinning face");
    expect(idx[0].terms).toEqual(["rosto sorridente", "feliz", "grinning face", "happy"]);
  });

  it("fold e recentes", () => {
    expect(fold("  Ação ")).toBe("acao");
    expect(pushRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(
      pushRecent(
        Array.from({ length: MAX_RECENT }, (_, i) => String(i)),
        "x",
      ),
    ).toHaveLength(MAX_RECENT);
  });
});

describe("parseEmojiQuery", () => {
  it("reconhece 'emoji termo' e ':termo'", () => {
    expect(parseEmojiQuery("emoji coração")).toEqual({ term: "coração", shorthand: false });
    expect(parseEmojiQuery("Emoji ")).toEqual({ term: "", shorthand: false });
    expect(parseEmojiQuery(":fogo")).toEqual({ term: "fogo", shorthand: true });
  });
  it("ignora o resto, incluindo emoticons", () => {
    for (const q of [
      "emoji",
      "emojis legais",
      ":",
      ": fogo",
      "10:30",
      "firefox",
      ":)",
      ":-)",
      ":D",
      ":P",
      ":(",
    ])
      expect(parseEmojiQuery(q)).toBeNull();
  });
});

describe("Emoji — regressões da revisão", () => {
  it("'coração' e 'heart' trazem ❤️ primeiro; 'red heart' também", async () => {
    const list = await loadEmojis();
    expect(searchEmojis(list, "coração", 8)[0].emoji).toBe("❤️");
    expect(searchEmojis(list, "heart", 8)[0].emoji).toBe("❤️");
    expect(searchEmojis(list, "red heart", 8)[0].emoji).toBe("❤️");
  });

  it("recentes não duplicam na lista sem termo", async () => {
    localStorage.setItem("corely-emoji-recent", JSON.stringify(["😀", "❤️"]));
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "emoji ");
    await screen.findAllByText("rosto risonho", {}, { timeout: 3000 });
    expect(screen.getAllByText("rosto risonho")).toHaveLength(1);
  });

  it("snippet com palavra-chave ':sol' mantém o Enter", async () => {
    localStorage.setItem(
      "corely-snippets",
      JSON.stringify([{ id: "s", keyword: ":sol", name: "Sol", content: "texto do sol" }]),
    );
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), ":sol");
    await screen.findByText("Sol");
    await screen.findByText("sol", {}, { timeout: 3000 }); // emoji row also loaded
    await user.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith("write_clipboard", { text: "texto do sol" }),
    );
  });
});

describe("Emoji no launcher", () => {
  it("':fogo' mostra 🔥 e Enter copia, guarda nos recentes e fecha", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), ":fogo");
    expect(await screen.findByText("fogo", {}, { timeout: 3000 })).toBeTruthy();
    await user.keyboard("{Enter}");
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("write_clipboard", { text: "🔥" }));
    expect(mockInvoke).toHaveBeenCalledWith("hide_window");
    expect(JSON.parse(localStorage.getItem("corely-emoji-recent")!)).toEqual(["🔥"]);
  });

  it("'emoji ' sem termo mostra os recentes primeiro", async () => {
    localStorage.setItem("corely-emoji-recent", JSON.stringify(["🔥"]));
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), "emoji ");
    expect(await screen.findByText("fogo", {}, { timeout: 3000 })).toBeTruthy();
  });

  it("termo sem resultado avisa", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LauncherScreen />
      </AppProvider>,
    );
    await user.type(search(), ":xyzwq");
    expect(await screen.findByText('Nenhum emoji para "xyzwq"', {}, { timeout: 3000 })).toBeTruthy();
  });
});

describe("Tela de Emoji", () => {
  it("filtra, copia ao clicar sem fechar e atualiza os recentes", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <EmojiScreen />
      </AppProvider>,
    );
    await user.type(await screen.findByLabelText("Buscar emoji"), "joia");
    await user.click(await screen.findByRole("button", { name: "polegar para cima" }, { timeout: 3000 }));
    expect(mockInvoke).toHaveBeenCalledWith("write_clipboard", { text: "👍" });
    expect(mockInvoke).not.toHaveBeenCalledWith("hide_window");
    expect(screen.getByText("👍 copiado!")).toBeTruthy();
    await user.clear(screen.getByLabelText("Buscar emoji"));
    expect(screen.getByText("Recentes")).toBeTruthy();
  });

  it("sem filtro, Enter copia o primeiro recente (o que aparece primeiro)", async () => {
    localStorage.setItem("corely-emoji-recent", JSON.stringify(["🐱"]));
    const user = userEvent.setup();
    render(
      <AppProvider>
        <EmojiScreen />
      </AppProvider>,
    );
    await screen.findByText("Recentes", {}, { timeout: 3000 });
    await user.type(screen.getByLabelText("Buscar emoji"), "{Enter}");
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("write_clipboard", { text: "🐱" }));
  });

  it("Enter na busca copia o primeiro e fecha", async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <EmojiScreen />
      </AppProvider>,
    );
    await screen.findByRole("button", { name: "rosto risonho" }, { timeout: 3000 });
    await user.type(screen.getByLabelText("Buscar emoji"), "fogo{Enter}");
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("write_clipboard", { text: "🔥" }));
    expect(mockInvoke).toHaveBeenCalledWith("hide_window");
  });
});
