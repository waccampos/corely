import { useApp } from "@/context/AppContext";
import { SettingsRow } from "./SettingsRow";
import { SliderRow } from "./SliderRow";

export function GeneralSection() {
  const {
    closeOnBlur,
    setCloseOnBlur,
    fileSearch,
    setFileSearch,
    animations,
    setAnimations,
    maxResults,
    setMaxResults,
  } = useApp();

  return (
    <>
      <SettingsRow
        label="Fechar ao perder foco"
        desc="Fecha o launcher ao clicar fora da janela"
        val={closeOnBlur}
        onChange={setCloseOnBlur}
      />
      <SettingsRow
        label="Busca de arquivos"
        desc="Inclui arquivos e pastas nos resultados"
        val={fileSearch}
        onChange={setFileSearch}
      />
      <SettingsRow
        label="Animações de interface"
        desc="Transições e micro-animações"
        val={animations}
        onChange={setAnimations}
      />
      <SliderRow
        label="Máximo de resultados"
        desc="Itens exibidos por categoria"
        min={3}
        max={20}
        value={maxResults}
        onChange={setMaxResults}
      />
    </>
  );
}
