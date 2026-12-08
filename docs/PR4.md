# PR 4 — Tokens + Pins

> **Escopo exato:** seções 7 (linhas 3392–3864, Tokens) e 8
> (linhas 3865–4062, Pins editáveis) de `mapa3d.js`.
>
> Nada além disso. Não toca em iniciativa/minimapa/hover
> (seção 9), mapa 3D init (seção 10), interface geral
> (seção 11), eventos/teclado (seção 12), câmera/sync,
> celular ou Firebase, e não muda nada em `mapa3d.html`.

## O que entra

| Arquivo novo | Origem | Conteúdo |
|---|---|---|
| `src/core/history.js` | Seção 7, 3583–3611 | `HISTORY_LIMIT = 20`, `pushHistory`, `updateHistoryButtons`, `applyMoveAction`, `undoMove`, `redoMove`, `createHistory()` |
| `src/entities/tokens.js` | Seção 7, 3392–3864 | `tokenSignature`, `getSelectedToken`, `isTokenVisibleToPlayers`, `resizeImageSize`, `fileToDataURL`, `createTokens()`: marcadores, visibilidade, seleção, alcance do Stand, `moveTokenToCell`, `deleteToken`, `focusToken`, diálogo e formulário de token |
| `src/entities/pins.js` | Seção 8, 3865–4062 | `createPins()`: `buildPinMarkers`, `updatePinVisibility`, `renderPinList`, `renderIconPicker`, `fillPinForm`, `readPinForm`, `openPinDialog`, `savePinFromForm`, `deletePinFromForm`, `startPlacing`, `endPlacing` |
| `src/entities/index.js` | Atualizado (PR 3) | + `tokens.js` e `pins.js` |
| `src/core/index.js` | Atualizado (PR 3) | + `history.js` |
| `tests/tokens.test.mjs` | Novo | 29 testes Node, sem dependências |
| `tests/pins.test.mjs` | Novo | 13 testes Node, sem dependências |
| `README.md` | Atualizado (PR 3) | Estado PR 4 |

## O que NÃO entra

- Iniciativa/minimapa/hover (seção 9): `renderInitiative`,
  `drawMinimap`, `clearHoverHelpers` — aqui só como hooks.
- Interface geral (seção 11): `renderTokenList`, `setStatus`,
  `showToast`, `openConfirm` — aqui só como hooks.
- Câmera/sync (seção 12b), celular (12c), online (12e),
  mapa 3D init (seção 10) — fora do escopo, como nos PRs 1–3.
- Nenhuma mudança em `mapa3d.html`, `mapa3d.css`, `portal.*`
  ou `firebase-config.js`.

## Decisões

### 1. Histórico em `src/core/`, não em tokens

`pushHistory` é usado por tokens (este PR), veículos (PR 3,
`groupMoveBy`) e estruturas (PR 5, quando mover/rotacionar
objetos empilhar histórico). Por isso vive em `src/core/`:
`pushHistory(state, action, hooks)`, `applyMoveAction`,
`undoMove`, `redoMove` são puros sobre o `state` (com hooks
de sincronização), e `createHistory({ state, hooks })`
devolve as versões ligadas. O limite de 20 ações e o
`shift()` da mais antiga são verbatim.

### 2. Puro + factory, no mesmo padrão dos PRs 1–3

O que é regra é função pura e exportada com argumentos
explícitos (`tokenSignature(t)`,
`isTokenVisibleToPlayers(state, geo, token, poleLit)`,
`resizeImageSize(w, h, maxSide)`,
`fileToDataURL(file, opts)`). O que é estado de runtime
vive dentro de um factory: `createTokens()`,
`createPins()`. Um factory por mesa, como um `state` por mesa.

### 3. Hooks lidos a cada chamada (não fotografados)

Os hooks de sincronização (`refreshFog`,
`updatePoleLighting`, `persistState`, `renderTokenList`,
`selectObject`, `moveTokenToCell`, `pushHistory`) são lidos
do objeto `hooks` (ou do objeto `fog`/`poles`/`vehicles`/
`store` passado) **a cada chamada**, como o PR 3 faz com
`hooks.refreshCars`. Isso destrava o que os PRs 2 e 3
esperavam:

- `vehicles.groupMoveBy()` (PR 3) lê `hooks.moveTokenToCell`
  e `hooks.pushHistory` — o `main.js` (PR 7) passa
  `tokens.moveTokenToCell` e `tokens.pushHistory`.
- `createFog().refreshFog()` (PR 2) lê
  `hooks.onTokensVisibility` / `hooks.onPinsVisibility` — o
  `main.js` passa `tokens.updateTokenVisibility` e
  `pins.updatePinVisibility`.
- `createPoles().updatePoleLighting()` (PR 3) lê
  `hooks.onTokensVisibility` — idem.

Como `createTokens()` precisa de `vehicles` (para
`getSelectedTokens`/`selectedCar`) e `createVehicles()`
precisa de `tokens` (para `moveTokenToCell`), o `main.js`
deve criá-los com caixas mutáveis e ligar depois:

```js
const vehiclesBox = {};
const tokens = createTokens({ state, geo, region, runtime, fog, vehicles: vehiclesBox, hooks });
const vehicles = createVehicles({ state, geo, runtime, fog, poles, hooks: {
  ...hooks,
  moveTokenToCell: tokens.moveTokenToCell,
  pushHistory: tokens.pushHistory,
  getSelectedToken: tokens.getSelectedToken,
  syncTokenMarkers: tokens.syncTokenMarkers,
  updateStandRange: tokens.updateStandRange,
  selectToken: tokens.selectToken,
  isTokenVisibleToPlayers: tokens.isTokenVisibleToPlayers,
} });
Object.assign(vehiclesBox, vehicles);
```

Os testes usam exatamente esse padrão (`makeCtx` em
`tests/tokens.test.mjs`).

### 4. `fileToDataURL` isolada e testável

`FileReader`/`Image`/criação de canvas são injetáveis
(`opts.FileReader`, `opts.Image`, `opts.createCanvas`); sem
eles, usa os globais do navegador e lança erro claro se não
existirem. A matemática do redimensionamento (maior lado
320 px, proporção mantida, mínimo 1 px) é a função pura
`resizeImageSize()`. Limites preservados: imagem < 1,5 MB
(`validImage`, PR 1), nome 40 chars e descrição 240 chars
(`sanitizeToken`/`sanitizePin`, PR 1).

### 5. Marcadores continuam no runtime

`tokenMarkers`/`pinMarkers` (Maps do `createRuntime()`,
PR 1) e `tokenDraft`/`pinDraft` nunca vão para o save. A
criação do marcador MapLibre passa por
`hooks.createMarker(el, opts)` (default: `maplibregl.Marker`
global quando existe; sem ele, o marcador é ignorado e só
a lógica roda). A criação de elementos DOM passa por
`hooks.document` (default: o `document` global); os campos
de formulário passam por `hooks.getEl` (default: `$`).

## Hooks deste PR (para onde vai cada um)

| Hook / dependência | Quem liga (PR futuro) |
|---|---|
| `renderTokenList` | PR 5 (seção 11) |
| `selectObject` | PR 5 (seção 5a, interação) |
| `clearHoverHelpers` | PR 5 (seção 9) |
| `setStatus`, `notify` (= `showToast`) | PR 5 (seção 11) |
| `drawMinimap` | PR 5 (seção 9) |
| `renderInitiative` | PR 5 (seção 9) |
| `openConfirm` (pins) | PR 5 (seção 11) |
| `drawVisionFogSoon` | PR 7 (seção 12d) |
| `map`, `createMarker`, fontes `stand-range-source` / `fog-source` | PR 7 (seção 10, init do mapa) |
| `getSelectedTokens`, `isTokenSelected`, `refreshTokenSelectionUI`, `selectedCar` | PR 3 (`createVehicles()`, já existe — ligar no PR 7) |
| `updatePoleLighting` | PR 3 (`createPoles()`, já existe — ligar no PR 7) |
| `persistState` | PR 1 (`createStore()`, já existe — ligar no PR 7) |
| `refreshFog` / `applyFogCircle` | PR 2 (`createFog()`, já existe — ligar no PR 7) |

## Divergências intencionais (documentadas)

1. **DOM nulo não lança.** No original, `$("tk-preview")`,
   `$("dlg-token")` etc. lançavam `TypeError` se o elemento
   não existisse. Aqui, `getEl()` sem elemento faz a função
   sair sem efeito (mesma divergência intencional do PR 1
   com `saveInfoEl` e do PR 2 com o selo `#fog-percent`).
   Em produção os elementos existem; em Node/testes, não.
2. **`updateStandRange` protege `setPaintProperty`.** O
   original chamava `map.setPaintProperty` direto; aqui há
   um `typeof ... === "function"` antes. No MapLibre real
   o método sempre existe.
3. **`deletePinFromForm` sem `openConfirm` não exclui.**
   O original sempre tinha o diálogo (seção 11). Sem o
   hook ligado (PR 5), a exclusão é cancelada com um
   `console.warn` — nunca apaga sem confirmação. Nos testes,
   injeta-se um confirm que executa o `onConfirm` na hora.
4. **`syncTokenMarkers` sem `maplibregl` ignora o marcador.**
   Sem `createMarker` e sem o global, a entrada não é
   criada (a lógica de visibilidade/alcance continua).
5. **`fileToDataURL` sem `FileReader`/`Image` lança erro
   claro** (em vez de `ReferenceError` do global ausente).
6. **Fallback de `getSelectedTokens` não normaliza.**
   A versão de `vehicles` (PR 3) normaliza
   `selectedTokenIds` a partir de `selectedTokenId`; o
   fallback interno de `createTokens()` (usado só sem o
   `vehicles`) apenas mapeia os ids. Em produção o
   `vehicles` é passado.

## Sem dados — confirmado

As seções 7–8 não têm nenhuma referência a dados. A palavra
"dados" aparece no `mapa3d.js` só fora delas: no comentário
de cabeçalho ("dados animados", linha 3 — histórico, os
dados foram removidos a pedido), e como "dados" = dados de
aplicação, não dados de jogo (linhas 5899, 6846, 6934).
Nada foi reintroduzido nem movido.

## Testes

`node --test tests/tokens.test.mjs tests/pins.test.mjs tests/entities.test.mjs tests/map.test.mjs tests/store.test.mjs`:
**102 pass, 0 fail** — 29 novos de tokens + 13 novos de pins
+ 26 do PR 3 + 13 do PR 2 + 21 do PR 1, sem regressão.

Cobertura dos novos: histórico (limite 20, undo/redo,
botões), visibilidade (jogador/inimigo/névoa/poste),
seleção (simples, aditiva, modo player, carro selecionado),
movimento (mesma célula, clamp fora do grid, `quiet`/
`noHistory`, animação de 230 ms até o destino, inimigo sem
visão), marcadores (cria/recria por assinatura/remove
órfão, sem mapa), alcance do Stand (círculo de 64 passos,
sem token, no carro, mapa descarregado), diálogo e
formulário (cria no centro da tela, edição, clamps de
range/visão, sem nome), `fileToDataURL` (redimensiona,
imagem inválida, sem FileReader), pins (marcadores,
visibilidade gm/player/`gmOnly`/fora do grid, clique,
lista, picker, formulário ida/volta, salvar, excluir com e
sem confirmação, placing), integração com o store do PR 1
(salva o token movido e recarrega) e com `groupMoveBy`
dos veículos do PR 3 (grupo com um único `pushHistory`).

3 falhas apareceram na primeira rodada e eram erros dos
meus testes, não do código: radios falsos sem comportamento
de grupo, valores do formulário preenchidos antes do
`openTokenDialog` (que os reseta, como no original) e a
célula do token novo — que é a do centro da tela (98), não
a do meio do grid (o fallback do meio só vale quando o
centro está fora do mapa).

## Como rodar os testes

O PR 4 é só o delta e importa os módulos dos PRs 1–3 (já na
`main`). Para rodar fora do repositório, sobreponha esta
pasta sobre uma cópia da `main` (ou dos diretórios dos
PRs 1, 2 e 3) e rode:

```sh
node --test tests/tokens.test.mjs tests/pins.test.mjs tests/entities.test.mjs tests/map.test.mjs tests/store.test.mjs
```

## Próximo passo sugerido

PR 5 — UI de construção/edição (linhas 1828–2560 e
2576–2687: `makeShape`, gizmo, roda de rotação, painel do
objeto, modos de desenho) + seção 9 (iniciativa, minimapa,
hover/medição/clique no mapa), que destrava os hooks
`renderTokenList`, `selectObject`, `clearHoverHelpers`,
`setStatus`, `drawMinimap`, `renderInitiative` e
`openConfirm` injetados aqui.
