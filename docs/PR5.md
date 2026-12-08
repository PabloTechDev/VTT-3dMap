# PR 5 — UI de construção/edição + Seção 9

**Base:** `main` depois do merge do PR 4 (merge commit `c03c4f33`).
**Escopo:** extrair do `mapa3d.js` a interação de construção/edição
adiada no PR 3 (linhas 1828–2687) e a seção 9 inteira (linhas
4063–4509: iniciativa, luz do mapa, vento, minimapa, hover,
medição e clique no mapa). Nada além disso: seção 10 (init do
mapa 3D), seção 11 (interface geral, toasts, diálogos genéricos),
seção 12 (eventos/teclado globais), câmera/sync, celular e
Firebase ficam para os PRs 6 e 7.

> **Atenção ao ler este documento:** a descrição inicial da
> tarefa resumia a seção 9 de forma imprecisa em alguns pontos
> (iniciativa como lista de ids com `initOpen`, vento com campos
> `dx`/`yaw`, hover com throttle e tooltip de token/estrutura,
> minimapa com árvores). O que vale é o `mapa3d.js`: os módulos
> abaixo seguem o original **verbatim**, e os testes foram
> escritos contra os módulos e contra o original — não contra
> o resumo. As diferenças estão marcadas como “o original, de
> fato, …” onde importa.

## Arquivos

| Arquivo | Origem (`mapa3d.js`) | O que tem |
|---|---|---|
| `src/ui/build.js` | 1828–1930, 1931–1977, 2341–2575, 2576–2687 | `makeShape`, `makeWallObj`, `wallLenM` (puros), `placePointObject`, `deleteObject`, `deleteSelectedObjects`, `duplicateSelected`, `setDrawMode`, `cancelBuildDrag`, `beginDraw`, `updateDraw`, `finishDraw`, `updateBuildHover`, `handleBuildClick`, `handleBuildKey`, `syncBuildUI`, `bindBuildEvents`, `updateBoxSelect`/`finishBoxSelect` (caixa de estruturas) |
| `src/ui/gizmo.js` | 1824, 1978–2340 | `viewRot`, `groupCenter`, `hitFootprint` (puros), `pickObject`, `setObjHover`, `pointerLngLat`, `currentPPM`, `selectedObjects`, `setObjSelection`, `selectObject`, `refreshSelectionOutline`, `clearGizmo`, `buildGizmo`, `positionGizmo`, `afterObjectChange`, `afterObjectsChange`, `attachGizmoDrag`, `openWheel`, `closeWheel`, `toggleWheel`, `isWheelOpen`, `positionWheel`, `bindWheel`, `setIfIdle`, `updateObjPanel` |
| `src/ui/initiative.js` | 4066–4105 | `buildInitiativeList` (pura), `renderInitiative`, `selectInitiativeToken`, `toggleTracker` |
| `src/map/wind.js` | 4106–4229 | `GROUND_BG_DAY`, `MAP_LIGHT`, `buildWindModelData`, `applyWindToModel` (puros), `applyMapLight`, `buildWindModel`, `applyWind`, `swayTrees` |
| `src/ui/minimap.js` | 4230–4269 | `drawMinimap` |
| `src/ui/hover.js` | 4269–4509 | `squaresMeters`, `brushFeatures` (puros), `clearHoverHelpers`, `showTooltip`, `handleMouseMove`, `handleMapClick`, `beginMeasure`, `finishMeasure` |
| `src/ui/index.js` | — (novo) | Barrel da UI |
| `src/map/index.js` | PR 2, atualizado | Barrel do mapa + `wind.js` |
| `src/core/index.js` | PR 4, atualizado | Barrel geral + `src/ui/index.js` |
| `tests/fakes.mjs` | — (novo) | Fakes de DOM/MapLibre + `makeCtx()` (mesa real com os módulos dos PRs 1–5) |
| `tests/build.test.mjs` | — (novo) | 19 testes de construção |
| `tests/gizmo.test.mjs` | — (novo) | 14 testes de seleção/gizmo/roda/painel |
| `tests/section9.test.mjs` | — (novo) | 24 testes de iniciativa, luz, vento, minimapa, hover, medição e clique |

`afterPayloadBuild` (linhas 2561–2575) **não** foi duplicada:
já está em `drawings.js` (PR 3) e é importada de lá.

## Decisões

### O que a seção 9 realmente faz (verificado no original)

- **Iniciativa é por pontos (score), não por ordem de ids.**
  `state.initiative` é um array de `{ id, name, color, score }`,
  reconstruído a partir dos tokens com `initiative !== false`,
  preservando o `score` anterior por id e ordenando do maior
  para o menor; `initiativeTurn` é limitado ao tamanho da
  lista. `selectInitiativeToken()` não recebe argumento:
  seleciona o token do turno atual, leva a câmera até ele
  (`easeTo`, 600 ms) e anuncia `Turno de <nome>.`.
  `toggleTracker(show)` recebe um booleano e mostra/esconde
  `#initiative-tracker`. Não existe `initOpen`, `init-panel`,
  `init-list` com linhas clicáveis nem `init-count` no original.
- **Vento trabalha sobre FeatureCollections de copas.**
  `buildWindModelData({ lower, upper })` devolve
  `{ lower: { fc, items }, upper: { fc, items } }`; cada item
  tem `base`/`work` (anéis), centro e `phase` derivada do
  centro. `applyWindToModel(model, t, still, sources)` move as
  copas com rajada (`0,55 + 0,45·sin`) e balanço
  (`0,6·sin + 0,4·sin`); `still = true` devolve tudo à base.
  Não existem campos `dx`/`yaw`/`trunkLean` no modelo.
  `applyWind(t, still)` recebe o tempo em segundos; `swayTrees()`
  usa `hooks.now()/1000` e só restaura as copas quando o vento
  para depois de ter ligado (`windWasOn`).
- **Luz do mapa é por preset, não por modo dia/noite/nada.**
  `applyMapLight()` lê `state.lightPreset` (`day`/`dusk`/`night`,
  tabela `MAP_LIGHT` com posição e intensidade), chama
  `map.setLight`, pinta o fundo (`#ece3cc` dia, `#241c31`
  entardecer, `#080714` noite), mostra/esconde os rótulos
  (`state.showMapLabels`) e alterna as classes `map-night` /
  `map-dusk` em `#map`. Sem sombras, a intensidade é fixa
  `0,16`. `GROUND_BG_DAY = "#ece3cc"` é repetida aqui com o
  mesmo valor; a casa canônica é a seção 10 (PR 7), que deve
  importá-la daqui, não duplicá-la de novo.
- **Minimapa não desenha árvores nem tokens com borda.**
  Fundo `#110b1c`, névoa explorada `#382b53` amostrada de 6 em
  6 células (quadrado de 7 células para fechar buracos),
  tokens como arco de raio 3 (de 0 a 7 radianos) preenchido com
  a cor do token, e a moldura da câmera como `strokeRect`
  `#d9ab3a` a partir de `map.getBounds()`.
- **Hover não tem throttle nem tooltip de token/estrutura.**
  `handleMouseMove` decide nesta ordem: caixa de seleção →
  desenho → hover de construção (só com `drawMode`) → régua
  (com `measureStart`: `N quad. · M m`) → pincel de névoa
  (`reveal`/`hide`: cor ciano/violeta e `Revelar/Cobrir · raio
  R quad. (M m)`) → token selecionado (livre: `M m` + `· dentro
  do alcance` se `≤ range`; na grade: célula dourada e
  `N quad. · M m`; na própria célula: tooltip some). O tooltip
  é `#measure-tooltip`, com offset `(+14, −14)`.
  `handleMapClick` decide nesta ordem: supressão de 250 ms →
  clique em marcador (< 140 ms) → `drawMode` (delega ao build)
  → `placing` (`endPlacing`) → pincel de névoa → carro
  (`pickCar`/`onCarClicked`) → tokens selecionados (mover) →
  sem token: `Selecione um token primeiro.`. Não há seleção de
  token/estrutura por clique aqui — isso vive no build (modo
  `select`) e nos marcadores (PR 4).
- **Medir é com Alt e guarda uma célula.** `beginMeasure`
  exige `Alt` (e tenta antes `beginBoxSelect`/`beginDraw`);
  `runtime.measureStart` é uma célula `{ col, row }`, não
  `[lng, lat]`. `finishMeasure` limpa, suprime o clique por
  250 ms, reabilita o `dragPan` e limpa os helpers.

### Caixas de seleção: duas, não uma

O original tinha UM global `boxSel` compartilhado entre a
caixa de tokens (PR 3, `vehicles.js`) e a de estruturas
(`build.js`). Cada factory guarda a sua própria caixa e expõe
`updateBoxSelect`/`finishBoxSelect`; o hover drena as duas
nesta ordem — veículos, depois construção. Só uma está ativa
por vez, como no original.

### Outras decisões (mesmo padrão dos PRs 1–4)

- Funções puras exportadas com argumentos explícitos
  (`makeShape`, `makeWallObj`, `wallLenM`, `viewRot`,
  `groupCenter`, `hitFootprint`, `buildInitiativeList`,
  `buildWindModelData`, `applyWindToModel`, `squaresMeters`,
  `brushFeatures`); o resto vive em factories
  (`createBuild`, `createGizmo`, `createInitiative`,
  `createHover`, `createMinimap`, `createWind`).
- Mapa/DOM/ainda-não-migrado viram hooks lidos a cada
  chamada, com defaults seguros (no-op / retorno vazio):
  ver a tabela abaixo.
- `persistSoon` **não** foi duplicado: vem do `store` do PR 1.
  `pushHistory`/undo/redo continuam no `createHistory` do PR 4.
- `clearGizmo()` também zera `gizmoId` (no original isso era
  feito separadamente em `afterPayloadBuild()`; `buildGizmo()`
  rederiva o id da seleção de qualquer forma — efeito
  observável idêntico).
- `measureStart`, `suppressMapClick` e `lastMarkerClickTime`
  vivem no `runtime` do PR 1, nunca em `let` solto.
- `updateObjPanel` tem guardas de `null` nos elementos do DOM
  (o original assumia que todos existiam).

## Correção encontrada pelos testes

`src/ui/hover.js` usava `METERS_PER_DEG_LON` e
`METERS_PER_DEG_LAT` no ramo de token livre de
`handleMouseMove` sem importá-las — `ReferenceError` em
tempo de execução. O import de `../config/constants.js` foi
completado (`CELL_METERS, METERS_PER_DEG_LAT,
METERS_PER_DEG_LON`). É a única mudança de código fora da
extração verbatim; está coberta pelo teste
“token livre mostra distância e alcance”.

## Hooks e PRs futuros

| Hook / dependência | Quem liga | Quando |
|---|---|---|
| `hooks.notify` (toasts), `hooks.setStatus` | PR 6 (interface) | `setStatus`/`showToast`/`notify` |
| `hooks.openConfirm` (confirmar exclusão) | PR 6 | diálogos genéricos |
| `hooks.map`, `map.queryRenderedFeatures`, `map.getSource`, `map.flyTo`/`easeTo`, `map.setLight`, `map.getBounds`, `map.project`/`unproject`, `map.dragPan` | PR 7 (`main.js`, seção 10) | init do mapa |
| `hooks.document`, `hooks.window`, `hooks.getEl`, `hooks.createMarker` | PR 7 | DOM real / MapLibre |
| `hooks.now`, `hooks.setTimeout` | PR 7 | relógio/timers reais |
| `treesData` → `buildWindModel(trees)` | PR 7 (init, seção 10, a partir de `generateTrees()` do PR 2) | o vento só existe depois do init alimentar o modelo |
| `hooks.renderTokenList`, `hooks.drawMinimap`, `hooks.syncCarBadges`, `hooks.updateStandRange` | PR 6 / PR 7 | lista de tokens, minimapa, selos de carro |
| `hooks.selectObject`, `hooks.setObjSelection`, `hooks.hitFootprint`, `hooks.selectToken`, `hooks.getSelectedToken`, `hooks.moveTokenToCell`, `hooks.pushHistory`, `hooks.updateTokenVisibility`, `hooks.updatePinVisibility`, `hooks.refreshSelectionOutline`, `hooks.clearGizmo`, `hooks.closeWheel`, `hooks.syncBuildUI`, `hooks.updateBoxSelect`, `hooks.handleBuildClick`, `hooks.clearHoverHelpers`, `hooks.refreshCars`, `hooks.updateGlowOpacity`, `hooks.swayProps` | PR 7 (`main.js`, caixas mutáveis) | wiring dos factories |
| `hooks.lowerSource` / `hooks.upperSource` (fontes `trees-lower-src` / `trees-upper-src`) | PR 7 | fontes criadas no init |
| `hooks.canvas` (minimapa) | PR 7 | `#minimap` real |

## Invariantes

- Sem dados: nada do PR 5 reintroduz dados (o Pablo usa dados físicos).
- `MAX_OBJECTS = 800`, `MIN_HALF`, passos de 15° da roda com Shift, throttle de 45 ms do hover de construção, 250 ms de supressão de clique, 140 ms de clique em marcador, caminho de muro com no máximo 150 pontos e passo mínimo de 2,5 m, altura de estrutura entre 0,5 e 300 — todos idênticos ao original (verificados por grep e por testes).
- Atalhos idênticos: `V` selecionar, `R` roda de giro, `Delete`/`Backspace` apagar, `Esc` sair (roda → seleção → modo), `Ctrl+D` duplicar, `Espaço` move a câmera.
- Textos de tooltip/status/notify idênticos ao original (verificados por grep: `Selecione um token primeiro.`, `Limite de 800 estruturas atingido.`, `Turno de …`, `Revelar/Cobrir · raio …`, `dentro do alcance`, `Construção desligada.`, etc.).
- Undo/redo continua no `createHistory` do PR 4; o save v3, a migração v1 e o RNG das árvores não foram tocados.
- A aba dos jogadores nunca grava o save (regra do PR 1, intacta).

## Como testar

```sh
# árvore combinada PR 1 + PR 2 + PR 3 + PR 4 + delta PR 5
# (o que a branch será sobre a main):
node --test tests/build.test.mjs tests/gizmo.test.mjs tests/section9.test.mjs \
  tests/tokens.test.mjs tests/pins.test.mjs tests/entities.test.mjs \
  tests/map.test.mjs tests/store.test.mjs
```

Sem dependências, sem build. Requer Node 18+.

**Resultado: 159 testes, 0 falhas** — 57 novos do PR 5
(19 build + 14 gizmo + 24 seção 9) e os 102 anteriores sem
regressão (29 tokens + 13 pins + 26 entities + 13 map +
21 store).

Verificação extra: `node --check` em todos os arquivos do
delta; `grep` de textos/atalhos/limites contra o original
(todos idênticos, incluindo os dois montados por template:
`${OBJ_LABEL[…]} removido.` e `${VEHICLE_SPEC[…].label}
selecionado: use WASD…`); barrels `src/ui/index.js`,
`src/map/index.js` e `src/core/index.js` importados sem
ambiguidade (`MAX_OBJECTS = 800` resolvido para
`entities/specs.js`); originais em `workspace/user/files/` e
pastas `xandre-pr1/`–`xandre-pr4/` sem nenhuma modificação.

## Riscos

- A correção do import em `hover.js` (acima) mostra que a
  extração pode esconder um símbolo usado sem importar; o
  `node --check` não pega isso — só o teste de execução pegou.
  Os testes do PR 5 exercem todos os ramos de `handleMouseMove`
  e `handleMapClick`, mas o PR 7 deve rodar o mapa de verdade
  antes de considerar a integração fechada.
- `FakeMap.project`/`unproject` usam escala linear de
  100.000 px/grau com Y crescendo para o sul; distâncias
  absolutas de tela nos testes (gizmo/roda) dependem dessa
  escala, não da projeção real do MapLibre.
- `swayTrees()` depende de `buildWindModel()` ter sido chamado
  antes pelo init (PR 7); sem modelo, é no-op silencioso.

## Próximo passo

**PR 6 — interface geral** (seção 11: toasts, diálogos
genéricos, lista de tokens, `setStatus`, `openConfirm`).

**PR 7 — `main.js`** (bootstrap, seção 10: init do mapa,
câmera/sync, phone, Firebase; wiring de todos os factories
com as caixas mutáveis documentadas acima, incluindo
alimentar `treesData`/`buildWindModel`).

O redesign preto-e-branco e a marca Xandre continuam sendo um
PR de UI separado, depois da modularização.
