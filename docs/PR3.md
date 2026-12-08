# PR 3 — Entidades: estruturas, postes e veículos

> **Escopo exato:** seções 5a (linhas 913–1827 e 2561–2575) e 5b
> (linhas 2688–3197) de `mapa3d.js`. NÃO inclui as linhas
> 3198–3323 (GeoJSON — já no PR 2) nem a interação de
> construção/edição (linhas 1828–2560 e 2576–2687, que ficam
> para o PR 5).
>
> Nada além disso. Não toca em tokens, pins como UI, iniciativa,
> minimapa, câmera, celular, Firebase ou init do mapa 3D, e não
> muda nada em `mapa3d.html`.

## O que entra

| Arquivo novo | Origem | Conteúdo |
|---|---|---|
| `src/entities/specs.js` | Seção 5a, 918–1019 | `OBJ_TYPES`, `SHAPE_MODES`, `PATH_MODES`, `POINT_MODES`, `PROP_TYPES`, `VEHICLE_SPEC`, `isVehicle`, `OBJ_LABEL`, `OBJ_COLOR`, `OBJ_DEF_H`, `GHOST_TIERS`, `BUILD_STATUS`, `MIN_HALF`, `MAX_OBJECTS` (agora REAL), `POLE_TRIGGER_M`, `POLE_LIGHT_FACTOR`, cores de farol/lanterna/lâmpada, `WHEEL_R`, `PICK_LAYERS` |
| `src/entities/objects.js` | Seção 5a, 1020–1562 | `getObject`, `newObjId`, `poleRadius`, `poleLightRadius`, `poleIsOn`, `rotDeg`, `fcOf`, `vehicleLit`, `sanitizeObject`, geometria local, `objectParts`, `vehicleParts`, `vehicleBeams`, `wallParts`, `hutParts`, `campfireParts`, `fireFeatures`, `tickFire`, `palmParts`, `grassParts`, `objectFeatures`, `outlinePts`/`outlineRing`/`lineFC` |
| `src/entities/poles.js` | Seção 5a, 1703–1820 | `createPoleRuntime()`, `createPoles()`: `refreshPoleVisuals`, `updateGlowOpacity`, `updatePoleLighting`, `tickPoleFlicker` |
| `src/entities/drawings.js` | Seção 5a, 1564–1820 + 2561–2575 | `createFeatCache()`, `objSig`, `createDrawings()`: `cachedFeatures`, `refreshDrawings`/`refreshDrawingsNow` (debounce 16 ms), `buildPropsWind`, `propsWindStep`, `swayProps`, `afterPayloadBuild()` |
| `src/entities/vehicles.js` | Seção 5b, 2688–3197 | `SMOKE_LIFE`, `SMOKE_MAX`, `SPIRAL`, `DRIVE_KEYS`, `mixHex`, `emitSmoke`, `carBadgeSig`, `createVehicles()`: carro, passageiros, direção WASD, fumaça, multi-seleção de tokens, caixa de seleção |
| `src/entities/index.js` | Novo | Barrel das entidades |
| `tests/entities.test.mjs` | Novo | 26 testes Node, sem dependências |
| `src/core/index.js` | Atualizado (PR 1+2) | + barrel de `entities/` e export explícito de `MAX_OBJECTS` |
| `README.md` | Atualizado (PR 2) | Estado PR 3 |

## O que NÃO entra

- Interação de construção/edição (linhas 1828–2560 e 2576–2687):
  `makeShape`, `makeWallObj`, `wallLenM`, `placePointObject`,
  `deleteObject`, `deleteSelectedObjects`, `duplicateSelected`,
  `hitFootprint`, `pickObject`, hover/gizmo, `currentPPM`,
  `selectedObjects`, `setObjSelection`, `selectObject`,
  `refreshSelectionOutline`, `clearGizmo`/`buildGizmo`/`positionGizmo`,
  `attachGizmoDrag`, `groupCenter`, roda de rotação
  (`openWheel`/`closeWheel`/`toggleWheel`/`positionWheel`/`bindWheel`),
  `setIfIdle`, `updateObjPanel`, `setDrawMode`, `cancelBuildDrag`,
  `beginDraw`/`updateDraw`/`finishDraw`, `updateBuildHover`,
  `handleBuildClick`, `handleBuildKey`, `syncBuildUI`,
  `bindBuildEvents`, `viewRot`, `afterObjectChange`/`afterObjectsChange`.
  Essas funções continuam no `mapa3d.js` até o PR 5.
  Nenhuma função do PR 3 depende delas — onde o original as
  chamava, o PR 3 injeta um hook com default no-op (ver abaixo).
  `persistSoon()` (linhas 2334–2340) já estava no PR 1
  (`createStore()`); não foi duplicado aqui.
- `swayTrees`/`applyWind` (seção 9/10) e `visionFogGeoJSON()`
  (seção 12d) — fora do escopo, como no PR 2.
- Nenhuma mudança em `mapa3d.html`, `mapa3d.css`, `portal.*`
  ou `firebase-config.js`.

## Decisões

### 1. Puro + factory, no mesmo padrão do PR 1/2

O que é geometria/validação é função pura e exportada com
argumentos explícitos (`sanitizeObject(d, idx)`,
`objectParts(d, poleRuntime)`, `vehicleParts(d, poleRuntime)`).
O que é estado de runtime vive dentro de um factory:
`createPoles()`, `createDrawings()`, `createVehicles()`.
Um factory por mesa, como um `state` por mesa.

### 2. Runtime vs save — nada temporário no save

`poleRuntime` (Map id → { on, next }), `featCache`,
`propsWind`/`propsFC`, `driveKeys`, `carBadges`, `lastPuff`,
`puffs`, `driveRAF`/`driveLast`/`driveRender`/`driveEmit`/
`driveCell`/`driveDirty`, `smokeHad`, `faultyWarn`, `boxSel` e
o estado `fire` do `tickFire` são runtime e NUNCA entram no
save. Nenhuma propriedade temporária é anexada a objetos em
`state.drawings` — a regra do original continua valendo.

### 3. O stub do PR 1 agora é real

O PR 1 injetava `sanitizeObject`/`isVehicle`/`maxObjects`
como stub em `createStore({ deps })` e falhava com erro claro
quando o save tinha desenhos. O PR 3 entrega a implementação
real: o teste de integração em `tests/entities.test.mjs`
monta um `createStore()` com as deps do PR 3, salva um payload
com rect + carro + muro + um tipo inválido, recarrega em outro
`state` e confere que a "nave" some, que o carro volta com a
spec (`hx` 2.3) e que o passageiro sem carro volta para o mapa
— e fica no carro quando o carro existe. `MAX_OBJECTS = 800`
agora é aplicado de verdade no `applyPayload()`.

### 4. `shade()` NÃO foi duplicado

`shade()` vivia na seção 5a (linha 1038) e foi copiada para
`src/map/trees.js` no PR 2, porque `treeParts()` depende dela.
O PR 3 a importa de lá (`objects.js` usa `shade` de
`../map/trees.js`). Verificado por grep: nenhuma definição de
`shade` em `src/entities/`.

### 5. `MAX_OBJECTS` em dois lugares — resolvido com export explícito

`MAX_OBJECTS = 800` existe em `src/config/constants.js` (PR 1,
só referência) e em `src/entities/specs.js` (PR 3, o valor
real, onde o original o usava). Os dois têm o mesmo valor, mas
dois `export *` com o mesmo nome e bindings diferentes deixam
o nome ambíguo no barrel. `src/core/index.js` agora traz um
export explícito — `export { MAX_OBJECTS } from
"../entities/specs.js"` — que tem precedência sobre o `export *`
e fixa a fonte canônica a partir deste PR.

### 6. Hooks injetados e o PR que vai ligá-los

| Dependência original | Hook neste PR | Ligado em |
|---|---|---|
| `updateTokenVisibility()` (seção 7) | `poles.hooks.onTokensVisibility` | PR 4 |
| `refreshCars()` em `refreshDrawingsNow`/`tickPoleFlicker` | `drawings/poles.hooks.refreshCars` | PR 7 (wiring) |
| `cachedFeatures()` em `refreshCars` | `vehicles.hooks.cachedFeatures` (fallback: `objectFeatures()` sem cache) | PR 7 (wiring) |
| `moveTokenToCell`, `pushHistory`, `getSelectedToken`, `syncTokenMarkers`, `renderTokenList`, `updateStandRange`, `selectToken`, `isTokenVisibleToPlayers` | `vehicles.hooks.*` | PR 4 |
| `selectObject`, `setObjSelection`, `refreshSelectionOutline`, `positionWheel`, `updateObjPanel`, `setStatus`, `showToast` (→ `notify`), `drawMinimap`, `hitFootprint` | `vehicles/drawings.hooks.*` | PR 5 |
| `clearGizmo`, `closeWheel`, `syncBuildUI`, `refreshSelectionOutline`, `$("obj-panel")` em `afterPayloadBuild` | `drawings.hooks.*` / `objPanelEl` | PR 5 |
| `sendCars`, `drawVisionFogSoon`, `broadcastStateSoon`, `renderCamCars` | `vehicles.hooks.*` | PR 6/7 |
| `persistState` | `vehicles.hooks.persistState` | PR 1 (`createStore()`) |
| `updatePoleLighting` em veículos | `vehicles.hooks.updatePoleLighting` ou `poles` passado ao factory | PR 7 (wiring) |
| `map.getSource/getLayer/queryRenderedFeatures`, `maplibregl.Marker`, `document.createElement` | `runtime.map` / `hooks.map` / `hooks.createBadgeMarker` | PR 7 (mapa) |
| `requestAnimationFrame`, `performance.now`, `Math.random`, `setTimeout` | `hooks.requestAnimationFrame`, `hooks.now`, `hooks.random`, `hooks.setTimeout` | — (defaults globais; testes injetam relógio falso) |

O objeto `hooks` é guardado **por referência**: atribuir
`hooks.refreshCars = vehicles.refreshCars` depois de criar
os factories funciona — é assim que o `main.js` do PR 7 vai
ligar `drawings` ↔ `vehicles` ↔ `poles` sem import circular
(`drawings` chama `refreshCars`; `vehicles` chama
`cachedFeatures` de `drawings`).

### 7. `driveLoop()` virou `driveStep(now)` + agenda

O original era um único `driveLoop()` com
`requestAnimationFrame` embutido — impossível de testar sem
RAF real. Aqui o passo de um frame é `driveStep(now)`
(exportado, testável com relógio falso) e `driveLoop()` só
agenda o próximo frame. A matemática do passo (giro
`spec.turn * dt`, avanço `spec.speed * dt * cos(diff)`,
`dt` limitado a 0,05 s, emissão de fumaça a cada 150 ms,
render a cada 33 ms) é verbatim.

### 8. `syncCarBadges()` sem DOM não quebra

No original, `syncCarBadges()` criava marcadores MapLibre
com `document.createElement`. Aqui a criação passa por
`hooks.createBadgeMarker(car, el)` (default: usa o
`maplibregl` global quando existe). Em Node/testes, sem DOM
e sem mapa, o badge é ignorado — mas o `live` já foi marcado
e a limpeza de badges mortos continua funcionando. A
assinatura do badge (`sig`) é pura e está em `carBadgeSig()`.

## Divergências intencionais (documentadas)

1. **`updatePoleLighting()` atualiza `poleLit` IN PLACE.**
   No original, `poleLit = lit` reatribuía o `let` global.
   Aqui `runtime.poleLit` é o mesmo `Uint8Array` do
   `createRuntime()` (PR 1) e recebe `.set(lit)`. O efeito
   observável é idêntico para quem lê `runtime.poleLit`, e
   evita o problema do PR 2: `createFog()` capturou a
   referência do array na criação, e uma reatribuição
   deixaria a névoa lendo o array velho (vazio).
2. **`tickFire()` sem `let fireHad` global.** O estado
   "já tinha fogo" vive no objeto `fire` passado pelo
   chamador (o factory de `createVehicles()` guarda um;
   `createDrawings()` poderia guardar outro — no PR 7, um
   só). Sem mapa carregado, não faz nada, como o original.
3. **`objSig()` reimplementa o bit de `vehicleLit`.**
   Para não criar import circular (`drawings` → `objects`
   já existe; `vehicleLit` vive em `objects.js`), o `objSig`
   calcula o bit de farol com a mesma fórmula de
   `vehicleLit(d, poleRuntime)` — com defeito: `!rt || rt.on
   !== false`; senão: `!!d.lights`. O teste de cache cobre
   a mudança de cor e de `lights`.
4. **`updateGlowOpacity()` com guarda extra.** O original
   assumia `map` global; aqui, sem `runtime.map` ou sem
   `getLayer`, sai cedo em vez de lançar.
5. **`finishBoxSelect()` sem mapa retorna `true`.** No
   original, sem `map` o código lançaria; aqui, com a caixa
   já limpa e o `dragPan` já reabilitado, retorna `true`
   (foi só um clique / nada a selecionar).
6. **IDs gerados com `Date.now()`.** `sanitizeObject()` e
   `newObjId()` geram ids com `Date.now().toString(36)`,
   como o original — dois objetos criados no mesmo
   milissegundo e com o mesmo `idx` podem colidir. É o
   comportamento original, não foi "corrigido"; os testes
   usam ids explícitos onde a unicidade importa.

## Testes

```sh
node --test tests/entities.test.mjs tests/map.test.mjs tests/store.test.mjs
```

**60 pass, 0 fail** — 26 novos de entidades + 13 do PR 2 + 21
do PR 1, sem regressão. Cobertura dos novos testes:
`sanitizeObject` para cada tipo (rect/circle/triangle/pole/
rock/tree/building/car/bus/metro/bike/wall/hut/campfire/palm/
grass), defaults e clamps, formato antigo a/b, `isVehicle`,
`vehicleParts`/`vehicleBeams` por tipo, `objectFeatures` com
cache (`objSig`), `refreshDrawings` com fontes falsas,
`poleLightRadius`/`poleIsOn`, `updatePoleLighting`,
`tickPoleFlicker` com relógio falso, `boardCar`/`exitCar`/
`releasePassengers`, `driveStep` com relógio falso,
`emitSmoke`/`tickSmoke` com limite `SMOKE_MAX`, `pickCar`,
`groupMoveBy`, e integração com `createStore()` do PR 1.

## Como testar fora do repositório

O PR 3 é só o delta e importa módulos do PR 1 e do PR 2 (já
na `main`). Para rodar fora do repositório, sobreponha esta
pasta sobre uma cópia da `main` (ou dos diretórios do PR 1 e
do PR 2) e rode o comando acima.

## Riscos

- **Fiação circular `drawings` ↔ `vehicles` ↔ `poles`.**
  Resolvida por hooks mutáveis (seção 6), mas a ligação real
  só existe no PR 7 — até lá, os factories funcionam
  isolados, com os hooks em no-op.
- **Badge de passageiros sem DOM.** Em Node o badge não é
  criado; o comportamento com `maplibregl` real só será
  validado no navegador, no PR 7.
- **`driveStep` com `dt` limitado.** O `clamp(dt, 0, 0.05)`
  é o original; em abas lentas o carro anda mais devagar —
  comportamento original, preservado.

## Próximo passo sugerido

PR 4 — `tokens/` (seção 7: tokens, marcadores, alcance do
Stand, `moveTokenToCell`, `pushHistory`) + `pins/` (seção 8),
que destrava os hooks `moveTokenToCell`, `pushHistory`,
`syncTokenMarkers`, `updateTokenVisibility` e
`updatePinVisibility` injetados aqui e no PR 2. O PR 5 fica
com a UI de construção/edição (gizmo, roda, painéis).
