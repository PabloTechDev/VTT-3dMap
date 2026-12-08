# PR 1 — Config + Geo + Estado + Store

> **Escopo exato:** seções 1, 2 e 3 de `mapa3d.js` (linhas 1–616),
> mais o `persistSoon()` original (debounce de 300 ms).
> Nada além disso. Não reescreve o `mapa3d.js` inteiro, não toca
> em árvores, estruturas, veículos, tokens, câmera, celular ou
> Firebase, e **não muda nada em `mapa3d.html`**.

## O que entra

| Arquivo novo | Origem | Conteúdo |
|---|---|---|
| `src/config/constants.js` | Seção 1 | `CELL_METERS`, `MID_LAT`, `METERS_PER_DEG_*`, `DLON`/`DLAT`, `GRID_COLS`/`GRID_ROWS`, `WEST`/`SOUTH`, `VISION_MULT`, `SIZE_METERS`, `ICON_CHOICES`, `SAVE_VERSION = 3`, `MAX_OBJECTS = 800` (só referência, ver abaixo), chaves de storage, `SYNC_CHANNEL`, debounces |
| `src/config/regions/diadema.js` | Seção 1 | Região Diadema: `PLAY_AREA`, `OLD_GRID`, `INITIAL_VIEW`, `DEFAULT_PINS` |
| `src/config/regions.js` | Novo | Registro de regiões (`getRegion(id)`, só `diadema` por enquanto) |
| `src/core/utils.js` | Seção 2 | `clamp`, `$`, `ic`, `escapeHTML`, `initials`, `validImage` |
| `src/core/geo.js` | Seção 1 | `createGeo(region)`: `cellToCenter`, `lngLatToCell`, `clampCell`, `cellIndex`, `clampLngLat`, `effVision`, `tokenPosition` |
| `src/core/state.js` | Seção 2 | `createState(region)`, `createRuntime(region)`, `effVisionForState()` |
| `src/core/store.js` | Seção 3 | `createStore()`: `encodeRLE`/`decodeRLE`, `remapExplored`, `migrateV1`, `sanitizeCam/Token/Pin`, `buildSavePayload`, `applyPayload`, `loadInitialState`, `persistState`, `persistSoon` |
| `src/core/index.js` | Novo | Barrel para o `main.js` futuro |
| `src/adapter.js` | Novo | Exemplo fino de como o mapa antigo importaria estes módulos (não integrado) |
| `tests/store.test.mjs` | Novo | 21 testes Node, sem dependências |

## O que NÃO entra

- Árvores (`treeParts`, `generateTrees`, vento) — PR 2.
- Estruturas, veículos, postes (`sanitizeObject`, `isVehicle`, `MAX_OBJECTS` como regra viva, `getObject`) — PR 3.
- Tokens, pins como UI, iniciativa, minimapa — PR 4/5.
- Câmera, `BroadcastChannel`/`sendSync`, `broadcastStateSoon` — PR 7.
- Celular, Firebase, auth, salas — PR 8.
- Redesign preto e branco, branding Xandre — PR separado de UI.
- Nenhuma mudança em `mapa3d.html`, `mapa3d.css`, `portal.*` ou `firebase-config.js`.

## Decisões

### 1. ES Modules nativos, sem bundler, sem npm
O projeto hoje é estático (Vercel / Live Server) e precisa continuar
assim. `"use strict"` em todos os módulos, comentários em pt-BR.
Os módulos importam entre si por caminho relativo (`./`, `../`) e
rodam em Node (testes) e no navegador sem nenhuma etapa de build.

### 2. O que era global virou argumento
No original, `BOUNDS`, `GRID_COLS`, `state`, `localStorage` e
`location.search` eram globais lidos de qualquer lugar. Aqui:
- `createGeo(region)` fecha sobre **uma** região;
- `createState(region, { isWideScreen })` cria o estado;
- `createStore({ state, geo, region, deps, storage, env, hooks })`
  recebe todo o resto. Nada fora desses construtores é lido.

### 3. Dependências circulares resolvidas por injeção
| Dependência original | Solução no PR 1 |
|---|---|
| `effVision()` lia `state.lightPreset` | Função pura `effVision(token, lightPreset)` em `geo.js`; wrapper `effVisionForState(state, token)` em `state.js` |
| `tokenPosition()` usava `getObject()` (5a) e `state.snapToGrid` | `tokenPosition(geo, token, { getObject, snapToGrid })`; sem `getObject`, token com `inCar` cai no centro da célula — igual ao original quando o carro não existe |
| `applyPayload()` usava `sanitizeObject()`, `isVehicle()`, `MAX_OBJECTS` (5a) | `createStore({ deps })`; sem elas, só falha **quando precisa delas** (há desenhos para sanitizar ou passageiro para conferir), com erro claro: `"<nome> ainda não migrado (PR 3) — injete a dependência da seção 5a em createStore({ deps: { <nome> } })."` |
| `persistState()` usava `broadcastStateSoon()` (12b), `showToast()` (11) e `$("#save-info")` | Hooks `{ onBroadcast, notify, saveInfoEl }`, defaults seguros (no-op / `console.warn`). O `onBroadcast` será ligado ao `broadcastStateSoon()` (120 ms) no PR 7; o `notify` ao `showToast()` no PR 6 |
| `loadInitialState()` usava `showToast()` | Mesmo `notify`, com o `setTimeout` de 800 ms original |
| `sanitizeToken()`/`sanitizePin()` usavam `validImage()`, `clampCell()`, `clampLngLat()`, `SIZE_METERS`, `ICON_CHOICES` | Importados de `utils`/`geo`/`config` — nenhuma duplicação |

### 4. `MAX_OBJECTS = 800` está em `constants.js` só como referência
O valor é o original da seção 5a. O store **não** o usa por padrão:
`applyPayload()` só aplica o limite quando `deps.maxObjects` é
injetado. Assim nenhum comportamento da seção 5a vaza para o PR 1
sem ser explícito.

### 5. `resolveEnv()` em vez de ler `location` no import
`PLAYERS_MODE`, `PLAYERS_ONLINE`, `CLOUD_OK`, `ROOM_PARAM` e a
`STORAGE_KEY` por campanha são resolvidos por `resolveEnv({ search,
firebaseConfig, firebaseGlobal })`, com `resolveBrowserEnv()` para o
navegador. Em Node/testes, o default é "mestre, sem sala". A
sanitização do `?room=` é verbatim: maiúsculas, só A–Z0–9, máx 8.

### 6. `saveInfoEl` não quebra sem DOM — divergência intencional
No original, `$("save-info")` nulo dentro do `try` de `persistState()`
caía no `catch` e mostrava um toast de erro de salvamento. Aqui o
elemento é só atualizado quando existe. O save em si é idêntico;
só removemos um falso erro quando a página não tem o elemento.

### 7. `syncChan` não é aberto no `createRuntime()`
O original criava o `BroadcastChannel` na carga. Aqui o runtime
guarda `syncChan: null` e `syncChannelName: "jojo_vtt_sync_v1"`.
Motivo prático: `new BroadcastChannel()` em Node mantém o processo
vivo (travou a primeira verificação deste PR) e a abertura do canal
pertence à camada de sincronia (PR 7). No navegador o comportamento
final será o mesmo.

## Mapa seção original → arquivo novo

| Seção 1 — Geografia e grid | `config/constants.js` + `config/regions/diadema.js` + `core/geo.js` |
|---|---|
| Seção 1 — `PLAYERS_MODE`/`CLOUD_OK`/`ROOM_PARAM`/`STORAGE_KEY` | `core/store.js` (`resolveEnv`/`resolveBrowserEnv`) |
| Seção 2 — `state` | `core/state.js` (`createState`) |
| Seção 2 — runtime (`map`, `poleLit`, marcadores, drafts) | `core/state.js` (`createRuntime`) |
| Seção 2 — utils (`$`, `ic`, `escapeHTML`, `initials`, `validImage`) | `core/utils.js` |
| Seção 3 — RLE, `remapExplored`, `migrateV1` | `core/store.js` |
| Seção 3 — `sanitizeCam/Token/Pin` | `core/store.js` |
| Seção 3 — `buildSavePayload`, `applyPayload` | `core/store.js` |
| Seção 3 — `loadInitialState`, `persistState` | `core/store.js` |
| `persistSoon()` (debounce 300 ms) | `core/store.js` |

## Invariantes preservados (conferidos por diff/grep)

- `CELL_METERS = 15`, `MID_LAT = -23.6575`, `METERS_PER_DEG_LAT = 111132`,
  `METERS_PER_DEG_LON = 111320 * cos(MID_LAT)`, `GRID_COLS = 285`,
  `GRID_ROWS = 335`, `WEST = -46.6345`, `SOUTH = -23.6785`.
- `PLAY_AREA`: 23 pares de coordenadas, **na ordem original**,
  conferidos número a número contra o `mapa3d.js` (script de
  verificação em Python, normalizando só o espaço em branco).
  São 22 vértices únicos + o ponto de fechamento, que repete o primeiro.
- `OLD_GRID` (73×113, 50 m), `INITIAL_VIEW` (centro, zoom 14.6,
  pitch 55, bearing -15).
- `DEFAULT_PINS`: 6 pins, ids/coordenadas/descrições conferidos
  tripla a tripla contra o original.
- `VISION_MULT = { day: 1.5, dusk: 1, night: 0.5 }`.
- Save `version: 3`, `exploredRLE`, e a lista completa de `settings`
  de `buildSavePayload`/`applyPayload` (18 chaves, conferidas no teste).
- `STORAGE_KEY` por campanha (`?room=`, maiúsculas, só A–Z0–9,
  máx 8), `BASE_STORAGE_KEY = "jojo_vtt_fontes_ipiranga_v2"`,
  `OLD_STORAGE_KEY` v1, `SYNC_CHANNEL = "jojo_vtt_sync_v1"`.
- A aba dos jogadores **nunca grava** o save (`persistState` retorna
  cedo quando `playersMode` é verdadeiro).
- Correção do pin Residência: save com a posição provisória antiga
  `[-46.6215, -23.676]` é atualizado para `[-46.6142, -23.6698]`
  com a descrição nova; pin mexido pelo mestre é respeitado.
- Migração v1: filtra `tok-jotaro`, `tok-josuke` e `tok-enemy`.

### Divergências encontradas no material de referência

1. **O `PROJETO_JOJO_VTT.md` §2 diz `GRID_COLS = 199`, mas o código
   diz 285.** Vale o código: a rodada 4 (§16 do mesmo documento)
   alargou de 199 para 285 colunas. Foi usado 285 em todo o PR 1.
2. **O documento diz "PLAY_AREA (22 pontos)".** O código tem 23
   pares: 22 vértices únicos + o ponto de fechamento. Mantidos os 23.
3. **`persistSoon()` não está nas seções 1–3** (está no meio da
   seção de construção), mas o escopo do PR 1 pedia o debounce de
   300 ms — ele foi incluído no store, verbatim.

## Como testar

```sh
node --check src/config/constants.js src/config/regions.js \
  src/config/regions/diadema.js src/core/utils.js src/core/geo.js \
  src/core/state.js src/core/store.js src/core/index.js \
  src/adapter.js tests/store.test.mjs
node --test tests/store.test.mjs
```

### Resultado (2026-12-08, Node, sem dependências)

```
✔ RLE: ida e volta preservam a névoa
✔ decodeRLE: runs inválidos não quebram e não escrevem fora
✔ remapExplored: 199 → 285 colunas, mesma origem
✔ migrateV1: tokens fora do grid antigo e névoa remapeada
✔ sanitizeToken: cor inválida, size inválido, visão de inimigo = 0
✔ sanitizePin: ícone inválido vira 'pin', cor inválida vira dourado
✔ applyPayload v3, mesmo grid: tokens, pins, settings e seleção
✔ applyPayload: grid alargado (199 cols) remapeia a névoa
✔ applyPayload v1: migra, filtra os 3 tokens fixos e aplica settings
✔ applyPayload: sem deps da seção 5a, desenhos lançam erro claro (PR 3)
✔ applyPayload: passageiro sem carro volta para o mapa; com carro, fica
✔ buildSavePayload: version 3 e settings completos
✔ loadInitialState sem save: pins padrão, sem tokens, névoa zerada
✔ loadInitialState: pin Residência na posição antiga é corrigido
✔ persistState em PLAYERS_MODE não grava (a aba dos jogadores nunca grava)
✔ persistState grava o payload e atualiza #save-info; persistSoon tem debounce de 300 ms
✔ resolveEnv: ?room= sanitiza para A-Z0-9, maiúsculas, máx 8
✔ getRegion: id desconhecido lança erro claro
✔ effVision pura: dia 1.5x, noite 0.5x, visão 0 → 0
✔ tokenPosition: carro → freeCoords → centro da célula
✔ geo: cellToCenter / lngLatToCell são inversas; fora do grid é null
ℹ tests 21
ℹ pass 21
ℹ fail 0
ℹ duration_ms 592
```

`node --check` passou nos 10 arquivos `.js`. O barrel
(`src/core/index.js`) e o `src/adapter.js` foram importados em Node
com sucesso (`createGeo`/`createState`/`createStore`/`getRegion`
funcionando; adapter com grid 285×335 e `storageKey` base).
`~/workspace/user/files/` não foi modificado (mtimes intactos,
só leitura).

## Riscos

- **Falso erro de save removido (ver decisão 6):** se algum fluxo
  dependia do toast de erro quando `#save-info` não existe, ele
  some. Não há fluxo assim no `mapa3d.html` atual — o elemento
  sempre existe lá.
- **Stubs de teste ≠ seção 5a real:** `sanitizeObject`/`isVehicle`
  dos testes são mínimos. Quando o PR 3 chegar, os testes de
  `applyPayload` com desenhos precisam ser re-rodados contra o
  `sanitizeObject` real (o erro "ainda não migrado" garante que
  ninguém esqueça).
- **`$` em Node devolve `null`:** divergência só fora do navegador;
  no navegador o comportamento é o original.

## Próximos passos (PR 2)

`map/` — grid visual, névoa (`fog.js`), árvores (`trees.js`) com a
sequência de `rand()` intacta, e `ground.js`. O PR 2 depende deste:
usa `createGeo()`, `createState()` e o `poleLit` do runtime.
Depois dele, PR 3 (`entities/` — `sanitizeObject`, `isVehicle`,
`MAX_OBJECTS` de verdade) destrava o `applyPayload()` completo.
