import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { ClipboardScreen } from "@/screens/clipboard";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
type Item = { id: number; type: string; content: string; timestamp: number };
let history: Item[];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  history = ["primeiro", "segundo", "terceiro"].map((content, i) => ({
    id: i + 1,
    type: "text",
    content,
    timestamp: 0,
  }));
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(async (cmd: string, args?: { id: number; item: Item; index: number }) => {
    if (cmd === "get_clipboard_history") return [...history];
    if (cmd === "delete_clipboard_item") history = history.filter((h) => h.id !== args!.id);
    if (cmd === "restore_clipboard_item") history.splice(args!.index, 0, args!.item);
    return null;
  });
});

const calls = (cmd: string) => mockInvoke.mock.calls.filter(([c]) => c === cmd).map(([, args]) => args);
const open = async () => {
  const user = userEvent.setup();
  render(<ClipboardScreen />);
  await screen.findAllByText("primeiro");
  return user;
};
const button = (text: RegExp | string) => screen.getByText(text).closest("button")!;

describe("Histórico: Enter age só no que está em foco", () => {
  it("#50 Enter em 'Colar agora' cola uma única vez", async () => {
    const user = await open();
    act(() => button(/Colar agora/).focus());
    await user.keyboard("{Enter}");
    expect(calls("paste_text")).toEqual([{ text: "primeiro" }]);
  });

  it("#51 Enter em 'Copiar' só copia", async () => {
    const user = await open();
    act(() => button("Copiar").focus());
    await user.keyboard("{Enter}");
    expect(calls("write_clipboard")).toEqual([{ text: "primeiro" }]);
    expect(calls("paste_text")).toEqual([]);
  });

  it("#51 Enter na lixeira só remove, e em 'Desfazer' só restaura", async () => {
    const user = await open();
    act(() => screen.getByLabelText("Remover do histórico").focus());
    await user.keyboard("{Enter}");
    expect(calls("delete_clipboard_item")).toEqual([{ id: 1 }]);
    act(() => button("Desfazer").focus());
    await user.keyboard("{Enter}");
    expect(calls("restore_clipboard_item")).toHaveLength(1);
    expect(calls("paste_text")).toEqual([]);
  });

  it("Enter na busca continua colando o item, e segurar a tecla não repete", async () => {
    await open();
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter", repeat: true });
    expect(calls("paste_text")).toEqual([{ text: "primeiro" }]);
  });
});

describe("#52 Delete na busca do histórico", () => {
  it("com texto depois do cursor apaga a letra, não o item", async () => {
    const user = await open();
    await user.keyboard("segu{ArrowLeft}{Delete}");
    expect((document.activeElement as HTMLInputElement).value).toBe("seg");
    expect(calls("delete_clipboard_item")).toEqual([]);
  });

  it("com o texto selecionado também não remove o item", async () => {
    const user = await open();
    await user.keyboard("seg");
    (document.activeElement as HTMLInputElement).select();
    await user.keyboard("{Delete}");
    expect(calls("delete_clipboard_item")).toEqual([]);
  });

  it("com o cursor no fim remove o item selecionado", async () => {
    const user = await open();
    await user.keyboard("seg{Delete}");
    expect(calls("delete_clipboard_item")).toEqual([{ id: 2 }]);
  });
});
