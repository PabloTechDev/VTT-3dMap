# PR 6 — Interface geral + Eventos

**Base:** `main` depois do merge do PR 5 (merge commit `eb9a9c36`).
**Escopo:** extrair do `mapa3d.js` a seção 11 inteira (linhas
5029–5177: `setStatus`, `showToast`, `renderTokenList`,
`applyToolUI`, `applyViewModeUI`, `applyLayersUI`,
`applySidebarUI`, `openConfirm`) e a seção 12 inteira (linhas
5178–5546: `bindEvents`, teclado global, exportar/importar
save). Nada além disso: seção 10 (`initMap`), 12b
(câmera/sync), 12c (celular), 12d (névoa de visão), 12e
(online/Firebase) e 13 (bootstrap) ficam para o PR 7 e
seguintes.

> **Atenção ao ler este documento:** a descrição inicial da
> tarefa resumia as seções 11 e 12 de forma imprecisa em
> alguns pontos (a seção 11 “só” com `setStatus`/`showToast`/
> `openConfirm`, a seção 12 “só” com sidebar/minimapa/teclado).
> O que vale é o `mapa3d.js`: os módulos abaixo seguem o
> original **verbatim**, e os testes foram escritos contra os
> módulos e contra o original — não contra o resumo. As
> diferenças estão marcadas como “o original, de fato, …”
> onde importa.

## Arquivos

| Arquivo | Origem (`mapa3d.js`) | O que tem |
|---|---|---|
| `src/ui/toasts.js` | 5037–5051 | `createToasts()`, `showToast`, `TOAST_HIDE_MS = 2800`, `TOAST_FADE_MS = 250`, `TOAST_REMOVE_MS = 260` |
| `src/ui/status.js` | 5029–5036, 5091–5177 | `createChrome()` (alias `createStatus`): `setStatus`, `applyToolUI`, `applyViewModeUI`, `applyLayersUI`, `applySidebarUI` |
| `src/ui/token-list.js` | 5052–5090 | `createTokenList()`, `renderTokenList` |
| `src/ui/dialogs.js` | 5160–5177 (+ `confirmDialogOk` de 5540–5546) | `createDialogs()`, `openConfirm`, `confirmDialogOk` |
| `src/ui/events.js` | 5178–5546 | `createEvents()`, `bindEvents`, `handleKeyDown`, `exportSave`, `importSaveFile` |
| `src/ui/index.js` | PR 5, atualizado | Barrel da UI + PR 6 |
| `src/core/index.js` | PR 5, atualizado | Barrel geral (só a nota de cabeçalho) |
| `tests/fakes.mjs` | PR 5, atualizado | Fakes estendidos (ver abaixo) + `makeCtx()` com os módulos do PR 6 ligados |
| `tests/chrome.test.mjs` | — (novo) | 17 testes da seção 11 |
| `tests/events.test.mjs` | — (novo) | 35 testes da seção 12 |

## Decisões

### A lista de tokens ficou fora de `status.js`

`renderTokenList` vive em `src/ui/token-list.js`, e não em
`status.js`: as dependências são outras — visibilidade de
tokens, névoa e seleção — enquanto `status.js` só escreve
estado da interface no DOM. `status.js` chama a lista via
`hooks.renderTokenList`; o `main.js` do PR 7 liga as duas.
`isTokenVisibleToPlayers`, `isCellExplored` e
`isTokenSelected` são resolvidos a cada chamada — primeiro
nos módulos passados (`tokens`, `fog`, `vehicles`), depois
em `hooks`, depois nos puros — e importados dos PRs 1–4, não
duplicados (`escapeHTML`, `initials`, `ic` vêm de
`src/core/utils.js`).

### Nota sobre `data-token`

O original é `data-token="${escapeHTML(t.id)}"` — o mesmo
padrão do `data-pin` da seção 8. (Na cópia do `mapa3d.js`
que chegou aqui, essa interpolação aparece mascarada na
leitura; os bytes do arquivo foram conferidos por código de
caracteres e são `${escapeHTML(t.id)}`.)

### O que a seção 12 realmente faz (verificado no original)

- **`bindEvents` tem 47 `addEventListener`.** Contagem
  exata, igual nos dois lados (original, linhas 5181–5546,
  e `src/ui/events.js`): sidebar, minimapa, 7 checkboxes
  (`chk-wind`, `chk-shadows`, `chk-map-labels`,
  `chk-light-sidebar`, `chk-trees`, `chk-grid`, `chk-pins`,
  `chk-snap-grid`), 3 grupos por `querySelectorAll`
  (`.light-preset`, `#tool-seg button`, `#brush-box button`),
  rastreador de iniciativa (`btn-toggle-tracker`,
  `btn-close-tracker`, `btn-next-turn`,
  `initiative-list`), undo/redo, token (`btn-new-token`,
  `form-token`, `tk-type`, `tk-file`, `tk-url`,
  `btn-tk-clear`, `token-list`, `btn-tk-file`), pin
  (`btn-new-pin`, `form-pin`, `btn-pin-move`,
  `btn-pin-delete`, `btn-placing-cancel`, `pin-list`),
  névoa (`btn-reveal-all`, `btn-reset-fog`), câmera
  (`btn-cam-3d`, `btn-cam-2d`, `btn-cam-north`,
  `btn-cam-reset`, `rng-pitch`), sessão (`btn-export`,
  `btn-import`, `inp-import`), confirmação (`cf-ok`),
  fechar diálogos (`dialog [data-close]`) e o teclado
  global (`window keydown`). Nenhum handler ficou de fora
  e nenhum atalho foi inventado.
- **A seção 12 salva com `persistState()`, não com
  `persistSoon()`.** Todos os handlers que salvam chamam
  `persist()` (o `persistState` do PR 1). Os testes contam
  `calls.persist`, não `calls.persistSoon`.
- **O clique no minimapa usa os limites da região
  (`BOUNDS` / `geo.bounds`), não `map.getBounds()`.**
  `lng = west + fx·(east − west)`, `lat = south + fy·(north
  − south)`, `easeTo` de 550 ms.
- **`chk-snap-grid` só limpa `freeCoords` ao prender.**
  Soltar os tokens (`snapToGrid = false`) mantém as
  coordenadas livres; prender (`true`) zera todas. Mensagem
  de soltar: “Tokens livres: arraste-os ou clique no mapa.”
- **A lista de iniciativa é reconstruída a partir dos
  tokens.** `renderInitiative()` (PR 5) refaz
  `state.initiative` via `buildInitiativeList`, preservando
  o placar por id — por isso os testes de `btn-next-turn` e
  de `initiative-list` colocam os tokens no `state` antes
  de disparar o handler.
- **`handleKeyDown` tem três guardas, nesta ordem:**
  diálogo aberto (`dialog[open]`) → `Escape` com placing
  ativo (cancela o pin) → foco em `INPUT`/`TEXTAREA`/
  `SELECT`. Depois: `handleBuildKey` (PR 5), `driveKey`
  (PR 3, carro selecionado: WASD dirige), e só então o
  movimento de tokens (`W`/`ArrowUp` norte, `S` sul, `A`
  oeste, `D` leste) via `groupMoveBy`. Token dentro do
  carro não anda: “Esse token está no carro: clique no
  mapa, fora do carro, para sair.”
- **Exportar/importar.** `exportSave` baixa
  `jojo-vtt-save-<data>.json` (nome do original, com
  `Blob` + `createObjectURL` + `revokeObjectURL`).
  `importSaveFile` lê com `FileReader`; JSON válido aplica
  o payload e avisa “Save importado.” (ou “Save antigo
  importado e convertido para o grid de 15 m.” quando o
  `applyPayload` migra); JSON inválido avisa “Arquivo
  .json inválido ou corrompido.” sem tocar no estado. O
  input é `inp-import` (aberto por `btn-import`, que limpa
  o valor antes do clique).
- **Toasts são o canal `notify`.** Em `events.js` todos os
  avisos passam por `hooks.notify` (padrão dos PRs 1–5);
  o `main.js` do PR 7 ligará `notify` ao `showToast` real
  de `toasts.js`. `createToasts` é uma factory com
  `hooks.setTimeout` injetável, por isso o teste do fade
  usa um relógio falso em fila.

### Extrações sem mudança de lógica

- `handleKeyDown`, `exportSave` e `importSaveFile` saíram
  de dentro de `bindEvents` como funções nomeadas e
  testáveis; `bindEvents` só as liga, como no original.
- `confirmDialogOk()` saiu do handler de `#cf-ok` para
  `dialogs.js`, sem mudança de lógica.
- `createChrome` tem o alias `createStatus` (o nome que o
  plano usava); a factory devolve `setStatus`,
  `applyToolUI`, `applyViewModeUI`, `applyLayersUI`,
  `applySidebarUI` e `renderTokenList` (via hook).

### Divergências intencionais (documentadas)

- Sem documento, `openConfirm` / `renderTokenList` /
  `bindEvents` são no-ops em vez de lançar — mesma
  divergência intencional do PR 1 (`saveInfoEl`).
- O clique na lista de pins guarda `map.flyTo` com null
  check; o original chamava sem guardar.
- Os handlers de imagem do token guardam um
  `runtime.tokenDraft` ausente em vez de lançar.
- `createChrome` sem `state` lança
  (`createChrome: state é obrigatório.`); idem
  `createTokenList` / `createEvents` (state e geo).

### Fakes estendidos (PR 5 → PR 6)

`tests/fakes.mjs` ganhou, sem quebrar os testes do PR 5:
`FakeEl.appendChild`/`append`/`remove`/`click`/`showModal`/
`close`/`matches`/`querySelector`/`querySelectorAll`/
`style.setProperty`; `fire()` deixa `ev.target` vencer o
padrão; `FakeDocument.body`/`querySelector` e os registros
`toolSegButtons`, `brushButtons`, `lightPresetButtons`,
`dialogCloseButtons`, `openDialog`; `FakeMap.flyTo`/
`setPitch`; `FakeMarker.on`/`off`/`setDraggable`/
`getLngLat`; `makeCtx()` liga `tokenList`, `chrome`,
`dialogs`, `toasts` e `events`, e `hooks.renderTokenList`/
`hooks.openConfirm`/`hooks.confirmDialogOk` passam a ser os
reais (contando as chamadas). Os diálogos são criados
**antes** de `tokens`/`pins`, para que `pins` capture o
`openConfirm` real na criação — o comentário do PR 4 dizia
que “o PR 5 liga o openConfirm real aqui”; é o PR 6 que
liga.

## Hooks e PRs futuros

| Hook / dependência | Quem liga | Quando |
|---|---|---|
| `hooks.notify` → `showToast` (PR 6, `toasts.js`) | PR 7 (`main.js`) | wiring dos toasts |
| `hooks.renderTokenList`, `hooks.openConfirm`, `hooks.confirmDialogOk` | PR 6 (ligados em `makeCtx`; PR 7 no `main.js`) | lista de tokens, diálogos |
| `hooks.setStatus` | PR 6 (`status.js`) | linha de status |
| `hooks.map`, `map.easeTo`/`flyTo`/`setPitch`/`setLight`/`setLayoutProperty`/`setPaintProperty`/`getBounds`/`getLayer` | PR 7 (`main.js`, seção 10) | init do mapa |
| `hooks.document`, `hooks.window`, `hooks.getEl`, `hooks.createMarker` | PR 7 | DOM real / MapLibre |
| `hooks.now`, `hooks.setTimeout` | PR 7 | relógio/timers reais |
| `hooks.bindCamEvents` (seção 12b) | PR 7 | câmera/sync |
| `hooks.bindVisionFogEvents`, `hooks.syncVisionFogUI`, `hooks.drawVisionFogSoon`, `hooks.applyVisionFogStrength` (seção 12d) | PR 7+ | névoa de visão |
| `hooks.bindOnlineEvents` (seção 12e) | PR 7+ | online/Firebase |
| `hooks.FileReader`, `hooks.Blob`, `hooks.createObjectURL`/`revokeObjectURL` | PR 7 (ou os globais do navegador) | export/import no navegador |
| `hooks.applyVisionFogStrength` / `drawVisionFogSoon` em `applyViewModeUI` | PR 7+ | névoa de visão |

## Invariantes

- Sem dados: nada do PR 6 reintroduz dados (o Pablo usa dados físicos).
- Textos, tempos e atalhos idênticos ao original,
  verificados por grep: 146 literais de string das seções
  11–12 conferidos um a um (o único “ausente” é o nome da
  função dentro de um template literal — o original chama
  `isTokenSelected(t.id)` e o PR 6 chama o resolvedor local
  `isSelected(t.id)`, que lê `isTokenSelected` dos módulos a
  cada chamada; comportamento idêntico);
  47 `addEventListener` nos dois lados; tempos 2800 ms /
  fade 0,25 s / remoção 260 ms (toast), 550 ms (minimapa),
  600 ms (câmeras 3D/2D e turno), 500 ms (norte), 850 ms
  (reset de câmera), 700 ms (pin), 800 ms (`focusToken`,
  PR 4); atalhos WASD/setas e `Escape` idênticos.
- Undo/redo continua no `createHistory` do PR 4; o save
  v3, a migração v1 e o RNG das árvores não foram tocados.
- A aba dos jogadores nunca grava o save (regra do PR 1, intacta).

## Como testar

```sh
# árvore combinada PR 1 + PR 2 + PR 3 + PR 4 + PR 5 + delta PR 6
# (o que a branch será sobre a main):
node --test tests/chrome.test.mjs tests/events.test.mjs \
  tests/build.test.mjs tests/gizmo.test.mjs tests/section9.test.mjs \
  tests/tokens.test.mjs tests/pins.test.mjs tests/entities.test.mjs \
  tests/map.test.mjs tests/store.test.mjs
```

Sem dependências, sem build. Requer Node 18+.

**Resultado: 211 testes, 0 falhas** — 52 novos do PR 6
(17 chrome + 35 events) e os 159 anteriores sem regressão
(19 build + 14 gizmo + 24 seção 9 + 29 tokens + 13 pins +
26 entities + 13 map + 21 store).

Verificação extra: `node --check` em todos os arquivos do
delta; `grep` de textos/tempos/atalhos e dos 47 handlers
contra o original (todos idênticos); barrels
`src/ui/index.js` e `src/core/index.js` importados sem
ambiguidade; originais em `workspace/user/files/` e pastas
`xandre-pr1/`–`xandre-pr5/` sem nenhuma modificação
(conferido por data de modificação: os arquivos do PR 5 e
o original são de antes do início do PR 6).

## Riscos

- `node --check` não pega símbolo usado sem importar (a
  lição do PR 5, em `hover.js`); aqui os testes de execução
  cobrem todos os ramos de `bindEvents` e da seção 11, mas
  o PR 7 deve rodar o mapa de verdade antes de considerar a
  integração fechada.
- `FakeMap.project`/`unproject` usam escala linear de
  100.000 px/grau com Y crescendo para o sul; distâncias
  absolutas de tela nos testes dependem dessa escala, não
  da projeção real do MapLibre.
- Export/import usam os globais `Blob`, `URL.createObjectURL`
  e `FileReader`: existem no Node 24 (os testes passam) e
  no navegador; em Node antigo, o `main.js` deve injetá-los
  por hooks.
- `syncTokenMarkers` cria marcadores reais de MapLibre no
  navegador; nos testes, o `FakeMarker` cobre `on`/`off`/
  `setDraggable`/`getLngLat`/`setLngLat`/`addTo`/`remove` —
  se um PR futuro chamar outro método do marcador, o fake
  precisa crescer junto.

## Próximo passo

**PR 7 — `main.js`** (bootstrap, seção 10: `initMap`,
câmera/sync da 12b, seção 13; wiring de todos os factories
com as caixas mutáveis documentadas nos PRs 1–6, incluindo
ligar `notify` → `showToast`, `bindCamEvents`,
`bindVisionFogEvents` e `bindOnlineEvents`).

Depois do PR 7, falta migrar 12c (celular dos jogadores),
12d (névoa de visão) e 12e (online/Firebase). O redesign
preto-e-branco e a marca Xandre continuam sendo um PR de UI
separado, depois da modularização.
