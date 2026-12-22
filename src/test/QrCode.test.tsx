import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import App from "@/App";
import { parseQrQuery, toSvgPath } from "@/screens/qrcode/lib.qrcode";

const mockInvoke = invoke as ReturnType<typeof vi.fn>;
let clipboard: string;

beforeEach(() => {
  localStorage.clear();
  clipboard = "";
  mockInvoke.mockReset();
  mockInvoke.mockImplementation((cmd: string, args?: { text?: string }) => {
    switch (cmd) {
      case "get_answer":
        return Promise.resolve(null);
      case "read_clipboard":
        return Promise.resolve(clipboard);
      case "generate_qr":
        return args!.text === "longo"
          ? Promise.reject("Texto longo demais para um QR Code.")
          : Promise.resolve(["010", "111", "000"]);
      case "save_qr":
        return Promise.resolve("/home/ana/Downloads/qrcode.png");
      default:
        return Promise.resolve([]);
    }
  });
});

const search = () => screen.getByPlaceholderText("Buscar apps, arquivos, ações...");

describe("QR Code", () => {
  it("reconhece qr e qrcode", () => {
    expect(parseQrQuery("qr https://a.b")).toBe("https://a.b");
    expect(parseQrQuery("QRCODE oi")).toBe("oi");
    expect(parseQrQuery("qr ")).toBe("");
    expect(parseQrQuery("qr")).toBeNull();
    expect(parseQrQuery("qrx oi")).toBeNull();
  });

  it("desenha só os módulos escuros", () => {
    expect(toSvgPath(["010", "110"])).toBe("M1 0h1v1h-1zM0 1h2v1h-2z");
  });

  it("do launcher abre a tela com o código; copia e salva o texto atual", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(search(), "qr https://a.b");
    await screen.findByText("Gerar QR Code");
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("img", { name: "QR Code" })).toBeTruthy();
    await user.click(screen.getByText("Copiar imagem"));
    expect(mockInvoke).toHaveBeenCalledWith("copy_qr", { text: "https://a.b" });
    expect(await screen.findByText("Imagem copiada.")).toBeTruthy();
    await user.click(screen.getByText("Salvar PNG"));
    expect(await screen.findByText("Salvo em /home/ana/Downloads/qrcode.png")).toBeTruthy();
  });

  it("sem texto usa o que foi copiado, ou avisa que não há nada", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(search(), "qr ");
    await screen.findByText("Gerar QR Code do texto copiado");
    await user.keyboard("{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain("não há texto copiado");
    clipboard = "copiado";
    await user.keyboard("{Enter}");
    expect(((await screen.findByLabelText("Texto do QR Code")) as HTMLTextAreaElement).value).toBe("copiado");
  });

  it("texto longo demais mostra o erro e desativa os botões", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(search(), "qr longo");
    await screen.findByText("Gerar QR Code");
    await user.keyboard("{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain("longo demais");
    expect(screen.getByText("Copiar imagem").closest("button")!.disabled).toBe(true);
  });
});
