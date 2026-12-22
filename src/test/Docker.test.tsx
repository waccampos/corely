import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import App from "@/App";
import { filterContainers, mainAction, parseDockerQuery, stateLabel } from "@/screens/docker/lib.docker";
import type { Container } from "@/types/backend";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
const box = (name: string, extra: Partial<Container> = {}): Container => ({
  id: `id-${name}`,
  name,
  image: `${name}:latest`,
  state: "running",
  exitCode: null,
  ports: [],
  project: null,
  ...extra,
});

let list: Container[];
let actions: string[];
let failure: string | null;
let release: (() => void) | null;

beforeEach(() => {
  // jsdom has no scrolling.
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  list = [box("api", { ports: ["3000"], project: "loja" }), box("db", { state: "exited", exitCode: 0 })];
  actions = [];
  failure = null;
  release = null;
  mockInvoke.mockReset();
  mockInvoke.mockImplementation(async (cmd: string, args?: { id?: string; action?: string }) => {
    switch (cmd) {
      case "get_answer":
        return null;
      case "list_containers":
        if (failure) throw failure;
        return list;
      case "container_logs":
        return "linha 1\nlinha 2";
      case "container_action":
        actions.push(`${args!.action} ${args!.id}`);
        await new Promise<void>((r) => (release = r));
        list = list.map((c) =>
          c.id === args!.id ? { ...c, state: args!.action === "stop" ? "exited" : "running" } : c,
        );
        return null;
      default:
        return [];
    }
  });
});

const type = async (text: string) => {
  const user = userEvent.setup();
  render(<App />);
  await user.type(screen.getByPlaceholderText("Buscar apps, arquivos, ações..."), text);
  return user;
};

describe("lib.docker", () => {
  it("reconhece o comando e filtra por nome, imagem ou projeto", () => {
    expect(parseDockerQuery("docker api")).toBe("api");
    expect(parseDockerQuery("docker")).toBeNull();
    expect(parseDockerQuery("dockerfile x")).toBeNull();
    expect(filterContainers(list, "LOJA api").map((c) => c.name)).toEqual(["api"]);
    expect(filterContainers(list, "")).toHaveLength(2);
  });

  it("escolhe a ação pelo estado", () => {
    expect(mainAction(box("x")).action).toBe("stop");
    expect(mainAction(box("x", { state: "exited" })).action).toBe("start");
    expect(mainAction(box("x", { state: "paused" })).action).toBe("unpause");
    expect(stateLabel(box("x", { state: "exited", exitCode: 137 }))).toBe("parado (código 137)");
  });
});

describe("Docker no launcher", () => {
  it("para um container uma única vez, mesmo com Enter repetido", async () => {
    const user = await type("docker api");
    expect(await screen.findByText("Parar api")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Parando api…")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(actions).toEqual(["stop id-api"]);
    release!();
    expect(await screen.findByText("Iniciar api")).toBeTruthy();
  });

  it("explica quando o Docker não responde", async () => {
    failure = "O Docker não está rodando.";
    await type("docker ");
    expect(await screen.findByText("O Docker não está rodando.")).toBeTruthy();
  });
});

describe("Painel do Docker", () => {
  it("mostra os logs, e Esc volta para a lista sem sair da tela", async () => {
    const user = await type("docker nada");
    await user.click(await screen.findByText("Abrir painel do Docker"));
    await user.click(await screen.findByLabelText("Logs de api"));
    expect(await screen.findByText(/linha 2/)).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(await screen.findByLabelText("Filtrar containers")).toBeTruthy();
    await user.click(await screen.findByLabelText("Reiniciar api"));
    expect(actions).toEqual(["restart id-api"]);
  });
});
