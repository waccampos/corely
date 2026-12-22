import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { AppProvider } from "@/context/AppContext";
import { LauncherScreen } from "@/screens/launcher";
import { TimersScreen } from "@/screens/timers";
import {
  formatDue,
  formatDuration,
  formatRemaining,
  parseTimer,
  splitTimerQuery,
} from "@/screens/timers/lib.timers";
import type { Timer } from "@/types/backend";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const MIN = 60_000;
/** Terça, 22/12/2026, 10:30. */
const NOW = new Date(2026, 11, 22, 10, 30).getTime();
const at = (day: number, h: number, min = 0, month = 11, year = 2026) =>
  new Date(year, month, day, h, min).getTime();

describe("parseTimer", () => {
  it("entende durações, antes ou depois do texto", () => {
    const timer = (text: string) => {
      const t = parseTimer("timer", text, NOW);
      return t && [t.durationMs! / MIN, t.label];
    };
    expect(timer("10m café")).toEqual([10, "café"]);
    expect(timer("10 min de alongamento")).toEqual([10, "alongamento"]);
    expect(timer("10")).toEqual([10, ""]);
    expect(timer("10 café")).toEqual([10, "café"]);
    expect(timer("1h30 forno")).toEqual([90, "forno"]);
    expect(timer("1 hora e 30 minutos")).toEqual([90, ""]);
    expect(timer("1h 5min 30s")).toEqual([65.5, ""]);
    expect(timer("café 10m")).toEqual([10, "café"]);
  });

  it("recusa o que não é duração", () => {
    for (const text of ["", "café", "0m", "10mx", "999999h", "h"])
      expect(parseTimer("timer", text, NOW)).toBeNull();
  });

  it("entende horários e datas dos lembretes", () => {
    const reminder = (text: string) => {
      const t = parseTimer("reminder", text, NOW);
      return t && [t.dueAt, t.label];
    };
    expect(reminder("15h reunião")).toEqual([at(22, 15), "reunião"]);
    expect(reminder("reunião às 15h")).toEqual([at(22, 15), "reunião"]);
    expect(reminder("às 15 horas sair")).toEqual([at(22, 15), "sair"]);
    expect(reminder("15:45 para ligar")).toEqual([at(22, 15, 45), "ligar"]);
    expect(reminder("9h remédio"), "já passou hoje").toEqual([at(23, 9), "remédio"]);
    expect(reminder("amanhã às 9h30 pagar conta")).toEqual([at(23, 9, 30), "pagar conta"]);
    expect(reminder("sexta 10h")).toEqual([at(25, 10), ""]);
    expect(reminder("terça 9h"), "hoje, mas já passou").toEqual([at(29, 9), ""]);
    expect(reminder("25/12 às 8h presentes")).toEqual([at(25, 8), "presentes"]);
    expect(reminder("10/01 8h"), "no ano que vem").toEqual([at(10, 8, 0, 0, 2027), ""]);
    expect(reminder("15h amanhã dentista")).toEqual([at(23, 15), "dentista"]);
    expect(reminder("amanhã reunião às 15h")).toEqual([at(23, 15), "reunião"]);
    expect(reminder("reunião amanhã às 15h")).toEqual([at(23, 15), "reunião"]);
    expect(reminder("ligar em 20 min")).toEqual([NOW + 20 * MIN, "ligar"]);
    expect(reminder("em 2h tomar água")).toEqual([NOW + 120 * MIN, "tomar água"]);
    expect(reminder("20 min alongar")).toEqual([NOW + 20 * MIN, "alongar"]);
  });

  it("recusa horários e datas que não existem", () => {
    for (const text of [
      "25h",
      "15:75",
      "31/02/2027 10h",
      "conta 31/02 10h",
      "10h 31/02",
      "reunião",
      "amanhã",
    ])
      expect(parseTimer("reminder", text, NOW), text).toBeNull();
  });

  it("só reage às palavras-chave seguidas de espaço", () => {
    expect(splitTimerQuery("timer 5m")).toEqual({ mode: "timer", text: "5m" });
    expect(splitTimerQuery("Lembrar 15h")).toEqual({ mode: "reminder", text: "15h" });
    expect(splitTimerQuery("timer")).toBeNull();
    expect(splitTimerQuery("timers 5m")).toBeNull();
  });

  it("formata durações e horários", () => {
    expect(formatDuration(90 * MIN)).toBe("1 h 30 min");
    expect(formatRemaining(598_000)).toBe("9:58");
    expect(formatRemaining(3_723_000)).toBe("1:02:03");
    expect(formatRemaining(51 * 60 * MIN)).toBe("2 d 3 h");
    expect(formatRemaining(-5)).toBe("0:00");
    expect(formatDue(at(22, 15), NOW)).toBe("hoje às 15:00");
    expect(formatDue(at(23, 9), NOW)).toBe("amanhã às 09:00");
    expect(formatDue(at(10, 8, 0, 0, 2027), NOW)).toBe("10/01/2027 às 08:00");
  });
});

describe("Timers na interface", () => {
  let timers: Timer[];
  beforeEach(() => {
    localStorage.clear();
    timers = [];
    mockInvoke.mockReset();
    mockInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "get_answer") return Promise.resolve(null);
      if (cmd === "list_timers") return Promise.resolve([...timers]);
      if (cmd === "create_timer") {
        const t = { id: timers.length + 1, ...args } as unknown as Timer;
        timers.push(t);
        return Promise.resolve(t);
      }
      if (cmd === "cancel_timer") {
        timers = timers.filter((t) => t.id !== args!.id);
        return Promise.resolve(null);
      }
      return Promise.resolve([]);
    });
  });
  const app = (el: React.ReactElement) => render(<AppProvider>{el}</AppProvider>);

  it("cria pelo launcher e fecha a janela", async () => {
    const user = userEvent.setup();
    app(<LauncherScreen />);
    await user.type(screen.getByPlaceholderText("Buscar apps, arquivos, ações..."), "timer 10m café");
    expect(await screen.findByText("Timer de 10 min: café")).toBeTruthy();
    const before = Date.now();
    await user.keyboard("{Enter}");
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("hide_window"));
    expect(timers).toHaveLength(1);
    expect(timers[0]).toMatchObject({ label: "café", durationMs: 10 * MIN });
    expect(timers[0].dueAt).toBeGreaterThanOrEqual(before + 10 * MIN);
  });

  it("cria, cancela e desfaz pela tela", async () => {
    const user = userEvent.setup();
    app(<TimersScreen />);
    await user.type(screen.getByLabelText("Novo timer ou lembrete"), "10m chá{Enter}");
    await user.click(await screen.findByLabelText("Cancelar chá"));
    expect(await screen.findByText("Nenhum timer ou lembrete ativo.")).toBeTruthy();
    await user.click(screen.getByText("Desfazer"));
    expect(await screen.findByLabelText("Cancelar chá")).toBeTruthy();
  });

  it("mostra o erro e mantém o texto quando não consegue criar", async () => {
    const user = userEvent.setup();
    app(<TimersScreen />);
    mockInvoke.mockImplementation((cmd: string) =>
      cmd === "create_timer" ? Promise.reject("disco cheio") : Promise.resolve([]),
    );
    const input = screen.getByLabelText("Novo timer ou lembrete") as HTMLInputElement;
    await user.type(input, "10m{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain("disco cheio");
    expect(input.value).toBe("10m");
  });
});
