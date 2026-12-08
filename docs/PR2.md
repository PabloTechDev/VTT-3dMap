# PR 2 — Mapa / GeoJSON / Névoa / Árvores

> **Escopo exato:** seção 4 de `mapa3d.js` (linhas 617–907, árvores),
> seção 5 (linhas 908–912, só `EMPTY_FC`), seção 6 (linhas 3324–3391,
> névoa de guerra) e o bloco GeoJSON do fim da seção 5b (linhas
> 3198–3323: `worldMaskGeoJSON`, `boardFrameGeoJSON`,
> `gridLinesGeoJSON`, `fogGeoJSON`, `cellPolygon`).
> Nada além disso. Não toca em estruturas, veículos, postes (5a/5b),
> tokens, pins como UI, iniciativa, minimapa, câmera, celular,
> Firebase, init do mapa 3D (seção 10), nem em redesign/branding.

## O que entra

| Arquivo novo | Origem | Conteúdo |
|---|---|---|
| `src/core/rng.js` | Seção 4 | `mulberry32` puro |
| `src/map/trees.js` | Seção 4 | `pointInPolygon`, `octagonRing`, `circlePolygon`, `shade`, `treeParts`, `generateTrees`, zonas/cores/seeds |
| `src/map/geojson.js` | Seção 5 + 3198–3323 | `EMPTY_FC`, `worldMaskGeoJSON`, `boardFrameGeoJSON`, `gridLinesGeoJSON`, `fogGeoJSON`, `cellPolygon` |
| `src/map/fog.js` | Seção 6 | `createFog()`: `isCellExplored`, `applyFogCircle`, `revealAroundPlayers`, `refreshFog`, `updateExploredBadge` |
| `src/map/index.js` | Novo | Barrel do mapa |
| `tests/map.test.mjs` | Novo | 13 testes Node, sem dependências |
| `docs/PR2.md` | Novo | Este documento |

| Arquivo modificado | Mudança |
|---|---|
| `src/core/index.js` | Idêntico ao PR 1, mais `export * from "./rng.js"` e `export * from "../map/index.js"` |
| `README.md` | Estado atual PR 2, estrutura e testes atualizados |

## Regra de ouro — RNG das árvores (INVIOLÁVEL)

A ordem das chamadas de `rand()` em `generateTrees()` e de `v()` em
`treeParts()` **não pode mudar** — nem uma chamada a mais, nem uma a
menos — ou todas as árvores mudam de lugar. Copiado VERBATIM:

- `generateTrees()`: seed `mulberry32(19870101)`; por tentativa:
  `lng`, `lat` (2 chamadas, em TODA tentativa, mesmo as descartadas);
  depois de `placed.push`: `trunkH`, `lowerH`, `upperH`, `trunkR`,
  `lowerR`, `upperR`, `angle`, `trunkColor`, `lowerColor`,
  `upperColor` (10 chamadas, NESTA ordem, mesmo que a árvore caia
  fora dos limites novos e seja descartada); só DEPOIS vem o 2º RNG
  `v = mulberry32(...)` semeado pelas coordenadas.
- `treeParts(p, v, sx, sy)`: `s = v()` → kind (conifer < 0.16, round
  < 0.88, senão tall); `lowerH`, `upperH`, `tone`, `rot`, `ox`, `oy`
  (1 `v()` cada); depois os 3 `ring()` (tronco, copa baixa, copa
  alta), 8 vértices cada, 2 `v()` por vértice.

A prova de que a regra foi respeitada está em "Prova de determinismo"
abaixo: o hash do `generateTrees()` novo é **idêntico** ao do original
rodado isolado.

## Decisões

### 1. Importar do PR 1, não duplicar
`trees.js`, `geojson.js` e `fog.js` importam `constants.js`,
`regions.js`, `core/geo.js`, `core/state.js` e `core/utils.js` do
PR 1 (já na `main`). Nenhuma constante, fórmula de grade ou campo
de `state` foi copiado de novo. `generateTrees({ geo, region })`
recebe `geo`/`region` por injeção; sem argumentos, usa Diadema
(atalho para testes e para o `adapter.js` futuro).

### 2. Hooks para o que ainda não foi migrado (mesmo padrão do PR 1)
| Dependência original | Solução no PR 2 |
|---|---|
| `updateTokenVisibility()` (seção 7, PR 4) | `hooks.onTokensVisibility`, default no-op |
| `updatePinVisibility()` (seção 8, PR 5) | `hooks.onPinsVisibility`, default no-op |
| `map.getSource("fog-source")` (seção 10) | `hooks.fogSource`, ou `runtime.map.getSource("fog-source")` quando o mapa existir |
| `$("fog-percent")` (DOM) | `hooks.badgeEl`; sem elemento, o percentual é calculado mas não escrito |
| `poleLit` | `runtime.poleLit` (PR 1, `createRuntime()`), nunca do `state` |

`refreshFog()` chama os hooks de visibilidade MESMO com o mapa
ainda não carregado — igual ao original, que os chamava antes do
`if (!mapLoaded) return`.

### 3. `shade()` veio da seção 5a — divergência documentada
`treeParts()` usa `shade(hex, f)`, que no original vive na seção 5a
(linha 1038), fora do escopo do PR 2. Sem ela `treeParts()` não roda
sozinha. Foi copiada VERBATIM para `src/map/trees.js` (exportada).
O PR 3 (`entities/structures.js`) deve importar `shade` daqui, e
NÃO duplicá-la.

### 4. Constantes com nome, valores idênticos
`TREE_SEED = 19870101`, `TREE_TARGET = 590`,
`TREE_MAX_ATTEMPTS = 8500`, `TREE_MIN_DIST_M = 36`,
`LANDMARK_SEED_BASE = 777`, `LANDMARK_SEED_STEP = 31`,
`FOREST_ZONES`, `LOWER_GREENS`, `UPPER_GREENS`, `TRUNK_BROWNS` e
`LANDMARK_TREES` foram içados de dentro de `generateTrees()` para o
topo do módulo (eram locais no original), para os testes conferirem
zonas e exclusões sem duplicar os números. Os VALORES são idênticos;
a sequência de `rand()` não é afetada (a prova de determinismo
confirma). `isExcluded()` foi içada do mesmo jeito, como função
exportada.

### 5. `updateExploredBadge` sem DOM — divergência intencional
No original, `$("fog-percent")` nulo lançava `TypeError` dentro de
`refreshFog()`. Aqui, sem elemento, o percentual é calculado e
devolvido, mas nada é escrito — mesmo padrão do PR 1 com
`saveInfoEl`. O cálculo (`Math.round(n / total * 100)`) é idêntico.

## Prova de determinismo das árvores

Gerado o `generateTrees()` do original **isolado** (seção 4 + `shade`
extraídos de `mapa3d.js` por script em `/tmp`, com os mesmos globais
`OLD_GRID`/`BOUNDS`/`METERS_PER_DEG_*`) e comparado com o módulo novo:

| | Original isolado | Módulo novo (`src/map/trees.js`) |
|---|---|---|
| troncos / copas baixas / altas | 588 / 588 / 588 | 588 / 588 / 588 |
| sha256 do JSON | `d32dfc860f61ea75fb60800ee4e4f1553adf1de7022387736b0b3b145f095f68` | `d32dfc860f61ea75fb60800ee4e4f1553adf1de7022387736b0b3b145f095f68` |
| 1º tronco (altura / cor) | 5.862687626527622 / `#5c3a21` | idêntico |
| último tronco (altura / cor) | 6.732965461657838 / `#4e311c` | idêntico |

O hash é **byte-idêntico**: primeira e última árvore conferidas
campo a campo, e o teste `generateTrees: hash de determinismo`
trava esse hash em `tests/map.test.mjs` (`TREES_SHA256`).

### Correção de contagem: 588, não 594
A especificação inicial do PR 2 dizia "TARGET + 4 marcos = 594".
O original produz **588**: `TARGET = 590` árvores são *colocadas*,
mas as que caem fora de `inNewBounds` são descartadas DEPOIS do
`placed.push` — 2 caem fora. Então são 584 geradas + 4 marcos = 588
features por camada. O teste registra 588 (e 584 geradas), com o
motivo documentado aqui. Nada foi "corrigido" no código: o original
também dá 588, como mostra a tabela acima.

## Mapa seção original → arquivo novo

| Seção 4 — `mulberry32` | `core/rng.js` |
|---|---|
| Seção 4 — `pointInPolygon`, `octagonRing`, `circlePolygon` | `map/trees.js` |
| Seção 4 — `treeParts`, `generateTrees` | `map/trees.js` |
| Seção 5a:1038 — `shade` (usada por `treeParts`) | `map/trees.js` (ver Decisão 3) |
| Seção 5 — `EMPTY_FC` | `map/geojson.js` |
| Linhas 3198–3323 — máscara, moldura, grade, névoa, `cellPolygon` | `map/geojson.js` |
| Seção 6 — névoa de guerra | `map/fog.js` |

## O que NÃO entra (e por quê)

- `swayTrees` / `applyWind` / `swayProps` / `windModel` (seções 9/10)
  — dependem do mapa MapLibre inicializado e das fontes `sway-*`;
  ficam para o PR de init do mapa.
- `visionFogGeoJSON()` (seção 12d, linha 7353) — é a SEGUNDA névoa
  (névoa de visão, dentro da área já explorada); fica para o PR de
  câmera/visão.
- Nenhuma mudança em `mapa3d.html`, `mapa3d.css`, `portal.*`,
  `firebase-config.js` ou `mapa3d.js`.

## Testes

```sh
node --test tests/map.test.mjs tests/store.test.mjs
```

Resultado (rodado numa árvore de teste = PR 1 + delta do PR 2,
que é exatamente o que a branch do PR 2 será sobre a `main`):

- `tests/map.test.mjs`: **13 pass, 0 fail**
  - `mulberry32` determinístico
  - `generateTrees()` 2× idêntico (hash) + hash registrado
  - contagem 588, limites, exclusões, florestas, marcos, distância mínima
  - `generateTrees({ geo, region })` = default
  - `treeParts` determinístico e sem consumir o `rand` principal
  - `shade` e anéis
  - máscara / moldura / grade (622 linhas: 286 + 336)
  - `fogGeoJSON`: 1 faixa por linha, buracos de explorada e de poste
  - `applyFogCircle`: raios 0/1/3 (1, 5 e 37 células), borda do grid, raio negativo
  - `revealAroundPlayers`: só jogador com visão; inimigo e visão 0 não
  - `createFog`/`refreshFog` com hooks; sem mapa não chama `setData`
  - `updateExploredBadge` sem elemento não quebra
- `tests/store.test.mjs` (PR 1): **21 pass, 0 fail** — sem regressão
- **Total: 34 pass, 0 fail**

Os testes do PR 2 importam módulos do PR 1, que já estão na `main`.
Para rodar fora do repositório, sobreponha esta pasta sobre uma
cópia da `main` (ex.: `cp -r <pr1>/. /tmp/merged/ && cp -r <pr2>/. /tmp/merged/`)
e rode os testes lá. No GitHub, a branch do PR 2 já nasce assim.

Um bug foi pego pelos testes durante o desenvolvimento e corrigido
antes da entrega: a primeira versão de `revealAroundPlayers()` em
`fog.js` chamava `applyFogCircle()` com a assinatura antiga de 4
argumentos do original (sem `state, geo`), e o teste
`revealAroundPlayers` falhou. Corrigido para
`applyFogCircle(state, geo, t.col, t.row, effVision(...), 1)`.

## Invariantes preservados (conferidos por grep + testes)

- Seed `19870101`, `TARGET = 590`, `MAX_ATTEMPTS = 8500`,
  `MIN_DIST` 36 m, marcos `mulberry32(777 + i * 31)`.
- Cores: 5 verdes baixos, 5 verdes altos, 3 marrons de tronco —
  conferidas uma a uma contra o original.
- `FOREST_ZONES` (5 polígonos) e `isExcluded` (2 retângulos,
  diagonal da Av. Estéfano, círculo do lago de 110 m) — valores
  idênticos.
- `fogGeoJSON`: faixas horizontais contínuas; célula com `poleLit`
  não vira névoa; `applyFogCircle` com `(r + 0.35)²`.
- `gridLinesGeoJSON`: 622 linhas para Diadema (286 + 336).
- `worldMaskGeoJSON`: mundo inteiro menos `PLAY_AREA` como buraco;
  `boardFrameGeoJSON`: `LineString` de `PLAY_AREA`.

## Riscos

- A comparação com o original foi feita com o código original
  isolado em Node (`/tmp`, script descartável), não no navegador:
  o hash cobre `generateTrees()` inteiro (geometria + cores +
  alturas), mas não a renderização MapLibre das fontes `trees-*`
  (seção 10, fora do escopo). A integração visual fica para o PR
  de init do mapa.
- `src/core/index.js` e `README.md` são os únicos arquivos
  modificados do PR 1; o restante do PR 1 não foi tocado
  (conferido por `ls -l` — mtimes de `xandre-pr1/` intactos).

## Próximo passo sugerido

PR 3: `entities/` — estruturas de cenário (`sanitizeObject`,
`objectParts`, `getObject`, `isVehicle`, `MAX_OBJECTS` como regra
viva) e veículos, que destravam as dependências injetadas de
`createStore()` (PR 1) e o `shade()` compartilhado daqui.
