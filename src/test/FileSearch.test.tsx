import { act, renderHook } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { useFileSearch } from "@/screens/launcher/useFileSearch";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const file = (name: string) => ({ type: "file", id: name, name, path: `/home/u/${name}`, isDir: false });

afterEach(() => vi.useRealTimers());

it("uma busca antiga e lenta não substitui a mais recente", async () => {
  vi.useFakeTimers();
  const pending: Record<string, (files: unknown[]) => void> = {};
  mockInvoke.mockImplementation(
    (_cmd: string, { query }: { query: string }) => new Promise((resolve) => (pending[query] = resolve)),
  );

  const { result, rerender } = renderHook(({ q }) => useFileSearch(q, true), { initialProps: { q: "re" } });
  act(() => vi.advanceTimersByTime(300));
  rerender({ q: "relatorio" });
  act(() => vi.advanceTimersByTime(300));

  await act(async () => pending["relatorio"]([file("relatorio.pdf")]));
  await act(async () => pending["re"]([file("receita.txt")]));

  expect(result.current.map((f) => f.name)).toEqual(["relatorio.pdf"]);
});
