# Contribuindo com o Corely

## Antes de abrir um PR

```bash
npm run format      # Prettier + cargo fmt
npm run lint        # ESLint
npm run typecheck
npm test
npm run lint:rust   # clippy, avisos contam como erro
npm run test:rust
```

O CI roda as mesmas verificações, e uma release só é publicada se elas passarem.

Para o `git blame` pular o commit de formatação:
`git config blame.ignoreRevsFile .git-blame-ignore-revs`.

## Idioma

- Código, comentários e commits em **inglês**.
- Textos da interface e nomes de testes de frontend em **português**.
- Comentários explicam o **porquê** (um bug evitado, uma limitação do WM), não o que a linha faz.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/pt-br/): `feat:`, `fix:`, `refactor:`, `chore:`…
Não misture formatação com mudança de comportamento.

## Frontend (`src/`)

| Onde              | O quê                                                                     |
| ----------------- | ------------------------------------------------------------------------- |
| `types/`          | `backend.ts`: dados trocados com o Rust. `launcher.ts`: itens do launcher |
| `lib/`            | Funções sem React. `api.ts` é o **único** lugar que chama `invoke`        |
| `hooks/`          | Hooks usados por mais de uma tela                                         |
| `components/`     | Componentes usados por mais de uma tela; `ui/` são os básicos             |
| `extensions/`     | Contrato entre as extensões e o launcher                                  |
| `screens/<tela>/` | Tudo que só aquela tela usa                                               |

Dentro de uma tela:

- `index.tsx`: estado e layout. Passou de ~300 linhas, extraia hooks ou componentes.
- `lib.<tela>.ts`: lógica pura, testável sem renderizar.
- `use<Tela>Actions.ts`: ações que a extensão oferece no launcher.
- `components/`: componentes só dessa tela.

Regras:

- Componentes em `PascalCase.tsx`, hooks em `useAlgo.ts`. Exportações nomeadas.
- `import type` para tipos.
- Antes de criar, procure em `useExpiringState`, `useTauriEvent`, `usePersistedState`, `useStoredList`,
  `lib/text.ts` e `components/ui/field.tsx`.
- Resposta assíncrona que pode chegar atrasada precisa de um guarda (`stale`) no `useEffect`.
- Dado do `localStorage` nunca é confiável: valide ao ler.

### Nova extensão

1. Crie `screens/<tela>/` com a tela e, se ela aparecer na busca, `use<Tela>Actions.ts`.
2. Adicione o nome em `Screen` (`context/AppContext.tsx`) e a tela em `SCREENS` (`App.tsx`).
3. Registre em `EXTENSIONS_DATA` (`data/index.ts`) com um `id` novo. Nunca reutilize um `id`: a preferência do usuário é salva por ele.
4. Inclua o hook em `extensions/useExtensionActions.ts`.

## Backend (`src-tauri/src/`)

| Onde        | O quê                                                               |
| ----------- | ------------------------------------------------------------------- |
| `lib.rs`    | Só monta o app e registra os comandos                               |
| `features/` | Um módulo por funcionalidade: `launcher`, `answers`, `clipboard`…   |
| `platform/` | Integração com o sistema: janela do Corely, bandeja, X11, monitores |
| `shared/`   | Funções puras usadas por mais de um módulo                          |

Dentro de uma funcionalidade:

- `commands.rs`: só os comandos Tauri, finos. A lógica fica nos outros arquivos, testável sem abrir o app.
- `mod.rs`: declara os arquivos e expõe só o que é usado de fora. O resto é privado (`mod`, não `pub mod`).
- Arquivo pequeno não vira pasta (ex.: `color_picker.rs`).

Regras:

- `features` usa `platform` e `shared`, **nunca o contrário**. Uma funcionalidade não importa outra: o que for comum desce para `platform` ou `shared`.
- Todo comando novo entra em `lib.rs` **e** em `src/lib/api.ts`.
- Comando que lê disco, espera ou usa X11 é `async` com `spawn_blocking`. Comando síncrono roda na thread principal e trava a janela.
- Erros vão para o usuário: `Result<_, String>`, com mensagem em português.
- `unwrap()` só em testes, em `Mutex` e onde a falha é impossível por construção. No resto, trate o erro.
- Acesso ao X11 usa `platform/x11.rs`. Termine com `sync`, ou o servidor pode descartar os pedidos.
- `unsafe` exige um comentário `SAFETY:`.
- Testes ficam no próprio arquivo, em `mod tests`. Os que mexem no desktop real são `#[ignore]`.
