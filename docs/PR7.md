# PR 7 — main.js: init do mapa + câmera/sync + bootstrap

## Escopo

Este PR fecha o núcleo da refatoração: o `src/main.js`
(`createApp(ctx)`) cria todos os módulos dos PRs 1–6 + PR 7
e os liga uns aos outros, exatamente como a seção 13 de
`mapa3d.js` fazia no monólito. Junto com ele vêm as três
últimas seções que faltavam migrar do `mapa3d.js`:

- **Seção 10** (linhas 4510–5028): init do mapa 3D;
- **Seção 12b** (linhas 5547–5893): câmera dos jogadores,
  sync entre abas e câmera em 3ª pessoa do carro;
- **Seção 13** (linhas 7476–7531): `bootstrapPlayers`,
  `bootstrap` e o `DOMContentLoaded`.

Nada além disso. **Não** entram neste PR:

- **12c celular** (linhas 5894–6459: `initPhone`,
  `phoneToggle`, `phoneEscape`);
- **12d névoa de visão** (linhas 7337–7475:
  `bindVisionFogEvents`, `addVisionFogLayers`,
  `drawVisionFogSoon`);
- **12e online/Firebase** (linhas 6460–7336:
  `bindOnlineEvents`, `cloudPlayerBoot`, `cloud`/`cloudSend`).

Esses três ficam para PRs próprios, sem mudar comportamento:
onde o original os chamava, o PR 7 deixa hooks injetados com
default no-op (ver "Hooks e PRs futuros").

O `mapa3d.html` atual continua carregando o `mapa3d.js`
antigo — este PR **não** muda o HTML e **não** integra o
novo `main.js` ao mapa ainda. A integração é o próximo passo,
depois dos PRs 8+ (ver "Próximo passo").

## Mapa seção/linhas → arquivo

| Original (`mapa3d.js`) | Novo arquivo | O que foi |
|---|---|---|
| Seção 10, 4510–5028 | `src/map/map.js` | `updateScaleVars`, `initMap`, `stylizeGround`, `addGroundPatches`, `enhanceBuildings`, `GROUND_FILL`, `ROAD_RE` |
| Seção 12b, 5547–5893 | `src/camera/camera.js` | `CHASE`, `CHASE_TYPE`, `camToJump`, `currentMapCam`, `setCamControl`, `onControlledMove`, `setPlayerCamHere`, `setCamMode`, `renderCamCars`, `renderCamUI`, `updatePcamMarker`, `bindCamEvents`, `chaseTick`, `playersKeys` |
| Seção 12b, 5547–5893 | `src/camera/sync.js` | `sendSync`, `broadcastStateNow`, `broadcastStateSoon`, `sendCam`, `sendCars`, `openPlayersTab`, `onSyncMessage`, `applyRemoteState`, `applyRemoteCam`, `applyRemoteCars` |
| Seção 13, 7476–7531 | `src/main.js` | `createApp(ctx)`, `bootstrapPlayers`, `bootstrap`, registro do `DOMContentLoaded` |
| — | `src/camera/index.js` | barrel da câmera |
| — | `src/map/index.js` | barrel atualizado (acrescenta `map.js`) |
| — | `src/core/index.js` | barrel atualizado (acrescenta `camera/`) |

## Ordem das camadas (invariante)

O MapLibre não aceita `fill-extrusion-opacity` por feição,
por isso há uma camada por nível de transparência
(`ghost-20/40/60/80`) e a **ordem de `addLayer` é a ordem
de desenho**. `MAP_LAYER_ORDER` (em `src/map/map.js`)
registra a ordem das chamadas em `initMap()`:

```
grid-lines, stand-range-fill, stand-range-outline,
hover-cell-fill, hover-cell-outline, measure-line,
drawings-3d, pole-glow, beam-glow, props-3d, sway-3d,
ghost-20, ghost-40, ghost-60, ghost-80, fire-3d,
lamps-3d, cars-3d, smoke-3d, trees-trunks,
trees-canopy-lower, trees-canopy-upper, fog-layer,
world-mask-fill, board-frame-glow, board-frame-line,
selected-outline, obj-hover-line
```

Duas exceções, documentadas no código e testadas:

1. **`pole-glow` e `beam-glow` são inseridas ANTES de
   `drawings-3d`** (argumento `beforeId` do `addLayer`).
   Na renderização elas ficam ABAIXO das estruturas, embora
   sejam adicionadas depois na lista de chamadas.
   `MAP_RENDER_ORDER` registra essa ordem efetiva.
2. **`ground-patches` não está na lista**: ele é inserido
   por `addGroundPatches()` (dentro de `stylizeGround()`,
   antes das camadas da seção 10), logo abaixo da primeira
   camada de água/estrada do estilo base.

A névoa (`fog-layer`) tem altura 60 m e opacidade **0,48**
no mestre e **0,99** nos jogadores — a opacidade é lida de
`state.viewMode`, que o `bootstrapPlayers` define como
`"player"` antes do `initMap()`.

## Ordem de init (invariante)

### `bootstrap()` (mestre)

1. Se `PLAYERS_MODE`, delega para `bootstrapPlayers()` e retorna.
2. `renderIconPicker()`
3. `loadInitialState()`
4. `bindEvents()` (que chama `bindBuildEvents()`,
   `bindCamEvents()` — via hook —, `bindVisionFogEvents()`
   e `bindOnlineEvents()` — hooks no-op neste PR)
5. `applySidebarUI()`
6. `applyToolUI()`
7. `applyViewModeUI()`
8. `applyLayersUI()`
9. Checkboxes: `chk-wind`, `chk-shadows`,
   `chk-light-sidebar`, `chk-map-labels` ← `state.*`
10. `syncBuildUI()`
11. `updateHistoryButtons()`
12. `setInterval(swayTrees, 120)`,
    `setInterval(tickPoleFlicker, 70)`,
    `setInterval(tickSmoke, 100)`
13. `renderTokenList()`
14. `renderPinList()`
15. `updateExploredBadge()`
16. `initMap()`

### `bootstrapPlayers()` (aba dos jogadores)

1. `body`: remove `sb-open`, adiciona `players-only`;
   `document.title = "JoJo VTT — Visão dos jogadores"`.
2. `loadInitialState()`; `state.viewMode = "player"`;
   limpa as seleções.
3. Os mesmos 3 intervalos (120 / 70 / 100 ms).
4. `initMap()`
5. `initPhone()` — hook no-op até o PR do celular.
6. Se `PLAYERS_ONLINE`, `cloudPlayerBoot()` (hook no-op
   até o PR do online); senão, se houver `syncChan`:
   `syncChan.onmessage = onSyncMessage` e
   `syncChan.postMessage({ t: "hello" })`.
7. `window.addEventListener("keydown", playersKeys)`
8. `requestAnimationFrame(chaseTick)`

## Decisões

### 1. `createApp(ctx)` não toca no DOM real sem `ctx`

`document`, `window`, `location`, `storage`, `MapLibre`,
`BroadcastChannel`, `requestAnimationFrame` e os relógios
vêm de `ctx` (ou dos globais do navegador, quando existem).
Em Node sem `ctx`, o app monta com fakes nulos e o
bootstrap não lança — as funções que precisam do DOM saem
sem efeito, como nos PRs 1–6. `registerDomContentLoaded:
false` desliga o registro do `DOMContentLoaded` (usado nos
testes, que chamam `bootstrap()` direto).

### 2. Ordem de criação dos módulos

Os factories capturam alguns hooks **na criação**
(`store` captura `onBroadcast`/`notify`; `pins` captura
`openConfirm`; `fog` captura `onTokensVisibility`/
`onPinsVisibility`; `vehicles`/`tokens`/`build` capturam
`persistState`/`notify`/`setStatus`). Por isso o `main.js`
monta primeiro um `hooks` com **delegações** para as caixas
mutáveis `boxes` (padrão do PR 4) — `notify` →
`toasts.showToast`, `setStatus` → `chrome.setStatus`,
`onBroadcast` → `sync.broadcastStateSoon`, `persistState`/
`persistSoon` → `store`, `openConfirm` →
`dialogs.openConfirm`, `refreshFog` → `fog.refreshFog` —
e só depois cria os módulos, nesta ordem:

`sync` → `store` → `poles` → `fog` → `drawings` →
`vehicles` → `tokens` → `pins` → `gizmo` → `build` →
`initiative` → `minimap` → `wind` → `hover` → `chrome` →
`toasts` → `dialogs` → `tokenList` → `events` → `camera` →
`mapApp`.

O `sync` é criado antes do `store` porque o `store`
captura `onBroadcast` na criação; o `sync` recebe o store
por thunk (`getStore: () => boxes.store`), lido a cada
chamada. O `events` é criado por último entre os PRs 1–6
porque recebe todos os colaboradores explicitamente. A
`camera` e o `mapApp` fecham a lista porque leem `deps`
a cada chamada.

### 3. `camRuntime`: a caixa compartilhada entre câmera e sync

`gmCamBackup`, `camSendRAF`, `pcamMarker`, `chaseOn`,
`chaseCur`, `chaseStart`, `chaseLast`, `lastRemoteSmoke` e
`playersGotFirst` eram globais da seção 12b e são lidos e
escritos pelos dois lados (`applyRemoteState`/
`applyRemoteCam` desligam o chase; `applyRemoteCars`
marca a fumaça remota; `map.js` lê `playersGotFirst`).
O `main.js` cria **uma** caixa e a passa para
`createCamera()` e `createSync()`; sem ela, cada factory
cria a sua (só para testes isolados).

### 4. `BroadcastChannel` é aberto aqui

No `createRuntime` do PR 1, `syncChan` só foi declarado
(`null`), como documentado lá. `createSync()` abre o canal
`SYNC_CHANNEL` (`"jojo_vtt_sync_v1"`) e registra
`onSyncMessage` nele. Em Node/teste, sem `BroadcastChannel`
(nem global, nem injetado em `hooks.BroadcastChannel`), o
canal vira no-op: `runtime.syncChan` fica `null`, `sendSync`
só tenta a nuvem, e nada lança — divergência intencional
documentada (o original lançaria `ReferenceError` fora do
navegador). O `main.js` também passa `hooks.clearTimeout`
para o sync, para o debounce ser testável com relógio falso.

### 5. `MapLibre` é injetado, nunca importado

`initMap` usa `hooks.mapLib.Map` (via `ctx.mapLib` no
`main.js`); sem ele, retorna `null`. `updatePcamMarker`
usa `hooks.mapLib.Marker` ou `hooks.createMarker`. Pins e
tokens criam marcadores por `hooks.createMarker(el, opts)`;
o `main.js` adapta o `Marker` do MapLibre para essa forma
quando `ctx.createMarker` não foi injetado, e sem nenhum
dos dois os factories usam o fallback do `maplibregl`
global (e, sem ele, ignoram os marcadores em vez de
lançar — comportamento dos PRs 1–6).

### 6. `GROUND_BG_DAY` não foi duplicada

Ela já vive em `src/map/wind.js` (PR 5, seção 9, onde o
`applyMapLight` a usa). O `map.js` não precisa dela e não
a define nem a re-exporta. `GROUND_FILL` e `ROAD_RE` são
locais da seção 10 e continuam definidos em `map.js`.

### 7. `SYNC_CHANNEL` no barrel

`SYNC_CHANNEL` existe em `config/constants.js` e em
`camera/sync.js` com o mesmo valor. O `src/core/index.js`
resolve a ambiguidade do `export *` com um export
explícito a partir de `config/constants.js` — mesmo padrão
do `MAX_OBJECTS` (PR 6).

### 8. Divergências intencionais (todas documentadas no código)

- Sem `mapLib`, `initMap()` retorna `null` em vez de lançar.
- Sem `BroadcastChannel`, o sync vira no-op (item 4).
- `updateScaleVars()` sem o elemento `#map` sai sem efeito.
- Os 4 checkboxes do bootstrap (`chk-wind` etc.) são
  guardados com `if (el)` em vez de atribuir direto — no
  navegador eles sempre existem; em Node sem DOM, não lançar
  é o comportamento dos PRs 1–6.
- `openPlayersTab()` sem `location`/`window` avisa por toast
  em vez de lançar (o original usaria os globais).
- `setCamMode()` com carro sem passageiros volta para
  `"free"` no `renderCamCars()` — comportamento original
  (a UI só oferece carros com passageiros); o teste cobre isso.

## Hooks e PRs futuros

| Hook (`hooks.*`) | Quem liga | PR |
|---|---|---|
| `initPhone`, `phoneToggle`, `phoneEscape` | celular | 12c |
| `addVisionFogLayers`, `drawVisionFogSoon`, `bindVisionFogEvents` | névoa de visão | 12d |
| `cloud`, `cloudSend`, `cloudPlayerBoot`, `bindOnlineEvents` | online/Firebase | 12e |
| `bindCamEvents` | câmera (PR 7, já ligada via `boxes.camera`) | — |

`bindEvents()` (PR 6) já chama `hooks.bindCamEvents`,
`hooks.bindVisionFogEvents` e `hooks.bindOnlineEvents` a
cada chamada — o `main.js` define os três no `hooks`
compartilhado antes de criar qualquer factory, então o
`bindCamEvents` real da câmera já funciona no bootstrap
deste PR e os outros dois viram no-op até os PRs deles.

## Invariantes

- **A aba dos jogadores NUNCA grava o save**: `persistState()`
  retorna sem gravar quando `env.playersMode` está ativo
  (PR 1); `onSyncMessage`/`applyRemoteState` não chamam
  `persistState` em nenhum caminho. Testado: após o
  `bootstrapPlayers` e após um `persistState()` explícito,
  o storage continua vazio.
- **Ordem das camadas** (acima) e **ordem de init** (acima).
- **Tempos originais**: `swayTrees` 120 ms,
  `tickPoleFlicker` 70 ms, `tickSmoke` 100 ms, debounce do
  `broadcastStateSoon` 120 ms, primeiro envio da aba dos
  jogadores 1200 ms.
- **`CHASE`** (`zoom 20.7, pitch 66, ahead 16, posRate 6,
  angRate 3.2`) e **`CHASE_TYPE`** (bus/metro/bike) idênticos.
- **Mensagens de sync idênticas**: `{ t: "state", payload,
  camMode }`, `{ t: "cam", cam, mode, live }`,
  `{ t: "cars", cars: [{ id, cx, cy, rot }] }`,
  `{ t: "hello" }` (a aba dos jogadores pede o estado).
- **Sem dados**: nenhuma funcionalidade nova, nenhum dado
  novo; o `main.js` não reintroduz dados.

## Como testar

```sh
node --test tests/map-init.test.mjs tests/camera.test.mjs tests/main.test.mjs
```

- `tests/map-init.test.mjs` (15 testes): `initMap` cria as
  fontes/camadas na ordem exata (com `ground-patches` antes
  de tudo e `pole-glow`/`beam-glow` abaixo de `drawings-3d`),
  `stylizeGround` aplica o `GROUND_FILL`,
  `addGroundPatches` gera 420 manchas determinísticas,
  `enhanceBuildings`, `updateScaleVars` (ppm e `zoomed-out`).
- `tests/camera.test.mjs` (25 testes): debounce de 120 ms,
  `applyRemoteState`/`Cam`/`Cars` (incluindo o fluxo real
  mestre → jogadores pelo `FakeBroadcastChannel`),
  `setCamMode`, `chaseTick` com relógio falso (rampa de
  1200 ms, ajuste por tipo), `playersKeys`, `openPlayersTab`
  e o sync sem `BroadcastChannel`.
- `tests/main.test.mjs` (11 testes): `createApp` monta
  todos os módulos, bootstrap mestre vs. jogadores,
  `bootstrapPlayers` não grava o save, `DOMContentLoaded`,
  `notify` → `showToast` e `persistState` →
  `broadcastStateSoon`.

`tests/fakes.mjs` foi estendido: `FakeMap` ganhou
`addSource`/`addLayer` (com `beforeId` e ordem),
`on`/`fire`, `stop`, `jumpTo`, `getCamera`,
`setLayerZoomRange`; `FakeMarker` ganhou `setRotation`/
`getElement`; `FakeWindow` ganhou `open`/`setInterval`;
e chegaram `FakeBroadcastChannel` (barramento entre abas)
e `FakeMapLibre` (`Map`/`NavigationControl`/`ScaleControl`/
`Marker`).

Suíte completa na árvore combinada PR 1–6 + PR 7:
**262 testes, 262 passando** (211 anteriores sem regressão
+ 51 novos: 15 + 25 + 11).

## Riscos

- **Integração ainda pendente**: nada deste PR está ligado
  ao `mapa3d.html`; o mapa em produção continua sendo o
  `mapa3d.js` antigo. Qualquer divergência só aparece
  quando a integração acontecer (ver "Próximo passo") —
  por isso os testes cobrem a ordem das camadas, os tempos
  e as mensagens byte a byte.
- **Firebase/WebRTC não testados contra um navegador real**:
  a incerteza dos PRs anteriores continua — o `cloud`/
  `cloudSend` são hooks e o PR do online precisará testar
  o fluxo real.
- **`renderCamCars` reseta o modo**: se o `setCamMode`
  apontar para um carro sem passageiros, o `renderCamUI`
  seguinte volta o modo para `"free"` — é o comportamento
  original, mas quem chamar `setCamMode` diretamente precisa
  saber (o teste documenta isso).

## Próximo passo (integração ao `mapa3d.html`, depois dos PRs 8+)

1. PR 8: celular (12c) — ligar `initPhone`,
   `phoneToggle`, `phoneEscape`.
2. PR 9: névoa de visão (12d) — ligar
   `addVisionFogLayers`, `drawVisionFogSoon`,
   `bindVisionFogEvents`.
3. PR 10: online/Firebase (12e) — ligar `cloud`,
   `cloudSend`, `cloudPlayerBoot`, `bindOnlineEvents`.
4. Integração: trocar o `mapa3d.html` para carregar
   `src/main.js` como módulo (`<script type="module">`) em
   vez de `mapa3d.js`, com `createApp()` recebendo o
   `maplibregl` global e o `window.JOJO_FIREBASE`. O
   `src/adapter.js` (PR 6) documenta como integrar; o
   `main.js` é o ponto de entrada que ele deve ligar.
   Depois da integração, o `mapa3d.js` antigo pode ser
   removido.
