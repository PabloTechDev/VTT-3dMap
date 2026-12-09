/**
 * Xandre — src/map/vision-fog.js
 * PR 9 (Névoa de visão — seção 12d)
 *
 * Névoa de visão (seção 12d de `mapa3d.js`, linhas 7337–7475):
 * segunda névoa em grid, dentro da área já explorada, com
 * escuridão graduada — perto dos jogadores (e dos postes
 * acesos) fica nítido; quanto mais longe, mais escuro.
 * 6 faixas de escuridão = 6 camadas com opacidade fixa
 * (`VF_OPACITY`). No mestre fica a 55% (`VF_GM_STRENGTH`).
 * Lógica VERBATIM; só o que era global (`state`, `map`,
 * `mapLoaded`, `poleRuntime`, `vfTimer`/`vfLast`) virou
 * argumento/closure, no mesmo padrão de injeção do PR 1.
 *
 * Dependências já migradas — importadas, não duplicadas:
 * - `VISION_MULT` (PR 1, `config/constants.js`);
 * - `tokenPosition` (PR 1, `core/geo.js` — via `geo`);
 * - `poleIsOn` / `poleLightRadius` (PR 3, `entities/objects.js`);
 * - `EMPTY_FC` (PR 2, `map/geojson.js`);
 * - `clamp` / `$` (PR 1, `core/utils.js`).
 *
 * Dependências ainda não migradas — viram hooks injetados:
 * - `map` / `mapLoaded` vivem em `runtime` (PR 1); sem mapa,
 *   `addVisionFogLayers`/`refreshVisionFog` saem sem efeito
 *   (mesma divergência intencional do PR 1).
 * - `persistState` / `persistSoon` (PR 1) → `hooks.persistState`
 *   / `hooks.persistSoon`; sem eles, os eventos do painel só
 *   atualizam o estado em memória.
 * - `performance.now` / `setTimeout` → `hooks.now` /
 *   `hooks.setTimeout` (o throttle de `drawVisionFogSoon`).
 * - `document.getElementById` → `hooks.getEl` (ou `$`).
 *
 * Quem CHAMA estas funções (fora da seção 12d, no original):
 * - `drawVisionFogSoon`: seção 5b (dirigir), seção 7 (mover
 *   token), seção 10 (`initMap`, no `load`), seção 11
 *   (`applyViewModeUI`, `applyLayersUI`), seção 12 (trocar
 *   preset de luz), seção 12b (`applyRemoteCars`). Nos PRs
 *   3/6/7 esses chamadores já delegam para
 *   `hooks.drawVisionFogSoon` — agora ele é real.
 * - `applyVisionFogStrength` / `syncVisionFogUI`: seção 11
 *   (`applyViewModeUI`, `applyLayersUI`), via `hooks` do PR 6.
 * - `bindVisionFogEvents`: seção 12 (`bindEvents`), via
 *   `hooks` do PR 6. `addVisionFogLayers`: seção 10
 *   (`initMap`), via `hooks` do PR 7.
 *
 * PREPARAÇÃO PARA O FUTURO (diretriz macro do Pablo — ver
 * docs/PR9.md): a coleta de luzes é uma função nomeada e
 * testável, `collectVisionLights(state, geo, opts)`, que
 * recebe as fontes de luz de forma explícita. Hoje as fontes
 * são tokens jogador + postes acesos; um futuro tipo de
 * estrutura que emita luz entra como mais uma função em
 * `deps.lightSources`, sem tocar no núcleo da névoa.
 *
 * PR 19 (Campo de visão dinâmico + ciclo do dia — ver
 * docs/PR19.md):
 * - Na visão do jogador (`viewMode === "player"`), a névoa
 *   de visão passa a ser um campo de visão DINÂMICO: a
 *   visibilidade é função da posição ATUAL dos tokens, sem
 *   memória permanente de descoberta. `visionFogGeoJSON`
 *   deixa de filtrar por `state.explored` nessa vista — toda
 *   célula fora do alcance atual dos jogadores fica escura
 *   (faixa 5) e volta a fechar quando o token se afasta.
 * - O alcance por horário vem de `FOV_RANGE` (PR 19,
 *   `config/constants.js`): dia 300 m, entardecer 150 m,
 *   noite 60 m, escalados pelo slider `visionFog.radius`
 *   (100 = base exata). A troca de `lightPreset` já
 *   chamava `drawVisionFogSoon()` (seção 12, `ui/events.js`),
 *   então o FOV atualiza em tempo real, sem recarregar.
 * - Na vista do mestre NADA muda: mesmo raio
 *   (`radius × VISION_MULT`, VERBATIM do PR 9), mesmo filtro
 *   por `explored`, mesma força 0.55. O mestre continua
 *   vendo o mapa todo.
 * - A névoa de exploração (`map/fog.js`, camada `fog-layer`)
 *   continua existindo como camada separada: na vista do
 *   jogador ela é apagada (opacidade 0) enquanto a névoa de
 *   visão está ligada, porque o FOV dinâmico já cobre o mapa
 *   inteiro — se ficasse ligada, células dentro do FOV mas
 *   nunca exploradas continuariam escuras. Com a névoa de
 *   visão desligada, a exploração volta a valer (0.99) como
 *   antes. `explorationFogOpacity(state)` é a fonte única
 *   dessa decisão (`ui/status.js` e `map/map.js` a reusam).
 * - `isCellInFov(state, geo, col, row)` é o mesmo FOV como
 *   pergunta pura ("esta célula está visível agora?") para
 *   os marcadores (`entities/tokens.js`:
 *   `isTokenVisibleToPlayers` usa o FOV atual em vez da
 *   memória de `explored`).
 *
 * PR 22 (FOV em tempo real sem rastro permanente — ver
 * docs/PR22.md):
 * - `isCellVisibleToPlayers(state, geo, col, row, poleLit)` é a
 *   fonte única de "o jogador vê esta célula agora?": FOV atual
 *   ou poste aceso quando o FOV dinâmico está ligado; a regra
 *   antiga (`explored`) quando ele está desligado ou na vista do
 *   mestre. A névoa de exploração (`map/fog.js`) e os pins
 *   (`entities/pins.js`) passam a usá-la na visão do jogador —
 *   antes, as duas liam `explored` e o mapa ficava "descoberto"
 *   para sempre onde os tokens já tinham passado, porque a névoa
 *   de visão nasce desligada (`visionFog.on: false`) e era a
 *   única camada com o FOV dinâmico.
 */

"use strict";

import { CELL_METERS, DLON, DLAT, VISION_MULT, FOV_RANGE } from "../config/constants.js";
import { clamp, $ } from "../core/utils.js";
import { EMPTY_FC } from "./geojson.js";
import { poleIsOn, poleLightRadius } from "../entities/objects.js";

/** Opacidades das 6 faixas de escuridão (VERBATIM). */
export const VF_OPACITY = [0.14, 0.3, 0.46, 0.62, 0.78, 0.92];
/** Força da névoa na vista do mestre (VERBATIM). */
export const VF_GM_STRENGTH = 0.55;
/** Até 30% do alcance a imagem fica 100% nítida (VERBATIM). */
export const VF_CLEAR = 0.3;
/** Altura da extrusão da névoa de visão (VERBATIM). */
export const VF_HEIGHT = 60;
/** Cor da névoa de visão (VERBATIM). */
export const VF_COLOR = "#0a0514";
/** Intervalo mínimo entre recálculos (~5x por segundo, VERBATIM). */
export const VF_THROTTLE_MS = 200;

/**
 * O campo de visão dinâmico (PR 19) vale na visão do jogador e
 * só quando está ligado (`visionFog.dynamicFov`, `true` por
 * padrão; saves antigos sem o campo contam como ligados — ver
 * `core/store.js`). Na vista do mestre, o comportamento do
 * PR 9 continua valendo.
 */
export function isDynamicFov(state) {
  return (
    state.viewMode === "player" &&
    (!state.visionFog || state.visionFog.dynamicFov !== false)
  );
}

/**
 * Alcance do campo de visão dinâmico em metros (PR 19), puro.
 * Base por horário (`FOV_RANGE`: dia 300, entardecer 150, noite
 * 60), escalada pelo slider `visionFog.radius` (100 = base
 * exata). Preset desconhecido cai no entardecer.
 */
export function fovRangeMeters(state) {
  const base = FOV_RANGE[state.lightPreset] || FOV_RANGE.dusk;
  const scale = (Number(state.visionFog && state.visionFog.radius) || 100) / 100;
  return base * scale;
}

/**
 * Raio efetivo da luz de cada token jogador, em metros (PR 19),
 * puro — a única fonte do raio, usada por `collectVisionLights`
 * e por `createVisionFog().visionRadiusMeters()`:
 * - jogador: o FOV dinâmico (`fovRangeMeters`);
 * - mestre: a fórmula VERBATIM do PR 9
 *   (`radius × VISION_MULT`), para não mudar nada na vista dele.
 */
export function visionRadiusMeters(state) {
  if (state.viewMode === "player") return fovRangeMeters(state);
  return state.visionFog.radius * (VISION_MULT[state.lightPreset] || 1);
}

/**
 * Opacidade da camada de névoa de EXPLORAÇÃO (`fog-layer`, PR 2)
 * por vista (PR 19), pura — fonte única da decisão, usada por
 * `ui/status.js` (`applyViewModeUI`), `map/map.js` (criação da
 * camada) e `createVisionFog().applyExplorationFogLayer()`:
 * - mestre: 0.48 (VERBATIM);
 * - jogador com a névoa de visão ligada: 0 — o FOV dinâmico já
 *   cobre o mapa inteiro e é ele quem manda na visibilidade;
 * - jogador com a névoa de visão desligada: 0.99 (VERBATIM) —
 *   a exploração volta a ser a única névoa.
 */
export function explorationFogOpacity(state) {
  if (state.viewMode !== "player") return 0.48;
  return state.visionFog && state.visionFog.on ? 0 : 0.99;
}

/**
 * Posição real de um token, com o mesmo default de
 * `collectVisionLights`: `getObject` procura o desenho no
 * `state` (token dentro de veículo usa a posição do veículo).
 * Interna — `collectVisionLights` e `playerFovLights` a reusam.
 */
function resolveTokenPosition(state, geo, opts = {}) {
  return (
    opts.tokenPosition ||
    ((t) =>
      geo.tokenPosition(t, {
        getObject:
          opts.getObject || ((id) => state.drawings.find((d) => d.id === id) || null),
        snapToGrid: state.snapToGrid,
      }))
  );
}

/**
 * Luzes do campo de visão dinâmico (PR 19), puras: só os tokens
 * jogador, cada um com o alcance do FOV (`fovRangeMeters`), em
 * trios `[col, row, alcance em células]` como
 * `collectVisionLights`. Postes NÃO entram aqui: a luz deles
 * continua sendo a de `collectVisionLights` (névoa) e a de
 * `poleLit` (marcadores).
 */
export function playerFovLights(state, geo, opts = {}) {
  const tokenPosition = resolveTokenPosition(state, geo, opts);
  const rangeCells = fovRangeMeters(state) / CELL_METERS;
  const lights = [];
  for (const t of state.tokens) {
    if (t.type !== "player") continue;
    const [lng, lat] = tokenPosition(t);
    lights.push([(lng - geo.bounds.west) / DLON, (lat - geo.bounds.south) / DLAT, rangeCells]);
  }
  return lights;
}

/**
 * Uma célula está dentro do campo de visão ATUAL de algum
 * jogador? (PR 19, pura.) "Dentro" = `k <= 1` na mesma conta
 * de `visionBandOf`: até o limite do alcance a célula ainda
 * recebe alguma luz (faixa < 5); além dele, é faixa 5
 * (escura). `opts.lights` pode trazer as luzes já coletadas;
 * sem ele, coleta com `playerFovLights` (mesmas `opts`).
 */
export function isCellInFov(state, geo, col, row, opts = {}) {
  const lights = opts.lights || playerFovLights(state, geo, opts);
  for (const [lc, lr, rad] of lights) {
    const dx = col + 0.5 - lc,
      dy = row + 0.5 - lr;
    if (Math.sqrt(dx * dx + dy * dy) <= rad) return true;
  }
  return false;
}

/**
 * Uma célula está visível para os jogadores AGORA? (PR 22, pura.)
 * Fonte única da pergunta "o jogador vê esta célula neste instante?",
 * usada pela névoa de exploração (`map/fog.js`) e pelos pins
 * (`entities/pins.js`) — as duas superfícies que, antes do PR 22,
 * liam `state.explored` e deixavam um rastro permanente:
 * - FOV dinâmico ligado (visão do jogador + `dynamicFov`, PR 19):
 *   dentro do campo de visão atual (`isCellInFov`) ou iluminada
 *   por poste aceso (`poleLit`, runtime). Nada de memória: ao
 *   andar para longe, a célula fecha de novo;
 * - fora dele (vista do mestre, ou `dynamicFov: false` — o opt-out
 *   documentado no PR 19): a regra antiga, célula explorada ou
 *   iluminada por poste. O mestre continua vendo o mapa como
 *   antes, e quem desligou o FOV dinâmico mantém o comportamento
 *   antigo.
 * `poleLit` pode ser `null` (sem runtime: só o FOV/explored vale).
 * A leitura de `explored` é feita aqui, inline, em vez de importar
 * `isCellExplored` de `map/fog.js` — `fog.js` importa este módulo
 * e o ciclo entre os dois quebraria a camada (ver `map/fog.js`).
 * Célula fora do grid lê `undefined` no `Uint8Array` e conta como
 * não explorada, igual a `isCellExplored`.
 */
export function isCellVisibleToPlayers(state, geo, col, row, poleLit, opts = {}) {
  if (poleLit && poleLit[geo.cellIndex(col, row)] === 1) return true;
  if (isDynamicFov(state)) return isCellInFov(state, geo, col, row, opts);
  return state.explored[geo.cellIndex(col, row)] === 1;
}

/**
 * Coleta as fontes de luz da névoa de visão, como trios
 * `[col, row, alcance em células]` (coordenadas fracionárias).
 *
 * Fontes padrão (VERBATIM, seção 12d):
 * - cada token JOGADOR, com alcance = raio de visão em células
 *   (PR 19: na vista do jogador é o FOV dinâmico por horário;
 *   na do mestre, `radius × VISION_MULT` como antes);
 * - cada poste ACESO, com alcance = `poleLightRadius / CELL_METERS`.
 *
 * `opts.lightSources` é a porta de extensão: um array de funções
 * `({ state, geo }) => lights` — cada uma devolve trios no mesmo
 * formato. Uma futura estrutura que emita luz (tocha, fogueira
 * acesa, poste novo) entra aqui como mais uma fonte, sem tocar
 * no núcleo da névoa. `opts` também aceita `tokenPosition`,
 * `poleIsOn`, `poleLightRadius` e `poleRuntime` (para testes).
 */
export function collectVisionLights(state, geo, opts = {}) {
  const tokenPosition = resolveTokenPosition(state, geo, opts);
  const isOn = opts.poleIsOn || poleIsOn;
  const lightRadius = opts.poleLightRadius || poleLightRadius;
  const poleRuntime = opts.poleRuntime || new Map();
  // PR 19: na vista do jogador o raio é o FOV dinâmico
  // (`fovRangeMeters`); na do mestre, a fórmula VERBATIM do PR 9.
  const radiusMeters = visionRadiusMeters(state);
  const Rc = radiusMeters / CELL_METERS; // alcance em células
  const lights = [];
  for (const t of state.tokens) {
    if (t.type !== "player") continue;
    const [lng, lat] = tokenPosition(t);
    lights.push([(lng - geo.bounds.west) / DLON, (lat - geo.bounds.south) / DLAT, Rc]);
  }
  for (const d of state.drawings)
    if (d.type === "pole" && isOn(d, poleRuntime))
      lights.push([
        (d.cx - geo.bounds.west) / DLON,
        (d.cy - geo.bounds.south) / DLAT,
        lightRadius(d) / CELL_METERS,
      ]);
  for (const source of opts.lightSources || []) {
    for (const light of source({ state, geo }) || []) lights.push(light);
  }
  return lights;
}

/**
 * Faixa de escuridão de uma célula, pura e testável (o `bandOf`
 * interno do original, VERBATIM na matemática):
 * - `-1` = nítido (perto demais de uma luz, ou transição suave
 *   demais para pintar);
 * - `0..5` = índice em `VF_OPACITY` (0 = mais claro, 5 = mais escuro).
 */
export function visionBandOf(lights, col, row) {
  let u = Infinity;
  for (const [lc, lr, rad] of lights) {
    const dx = col + 0.5 - lc,
      dy = row + 0.5 - lr;
    const k = Math.sqrt(dx * dx + dy * dy) / rad;
    if (k < u) u = k;
  }
  if (u <= VF_CLEAR) return -1;
  const a = u >= 1 ? 1 : (u - VF_CLEAR) / (1 - VF_CLEAR);
  const e = a * a * (3 - 2 * a); // suaviza a transição
  if (e < 0.07) return -1;
  return Math.min(VF_OPACITY.length - 1, Math.floor(e * VF_OPACITY.length));
}

/**
 * GeoJSON da névoa de visão, puro (o `visionFogGeoJSON` do
 * original, VERBATIM): só células JÁ EXPLORADAS, com runs
 * horizontais fundidas por faixa. Desligado (`visionFog.on`
 * falso) devolve uma FeatureCollection vazia. `opts.lights`
 * pode trazer as luzes já coletadas; sem ele, coleta com
 * `collectVisionLights` (mesmas `opts`).
 *
 * PR 19: na visão do jogador com o FOV dinâmico ligado, o
 * filtro por `explored` some — TODAS as células entram, e a
 * visibilidade passa a ser só função da posição atual dos
 * tokens (fora do alcance = faixa 5, escura; ao se afastar,
 * a célula fecha de novo). Na vista do mestre, o filtro por
 * `explored` continua VERBATIM.
 */
export function visionFogGeoJSON(state, geo, opts = {}) {
  const features = [];
  if (!state.visionFog.on) return { type: "FeatureCollection", features };
  const lights = opts.lights || collectVisionLights(state, geo, opts);
  const dynamic = isDynamicFov(state);
  for (let row = 0; row < geo.rows; row++) {
    const south = geo.bounds.south + row * DLAT,
      north = south + DLAT;
    let start = -1,
      cur = -1;
    const flush = (end) => {
      if (cur < 0) return;
      const w = geo.bounds.west + start * DLON,
        e = geo.bounds.west + end * DLON;
      features.push({
        type: "Feature",
        properties: { b: cur },
        geometry: { type: "Polygon", coordinates: [[[w, south], [e, south], [e, north], [w, north], [w, south]]] },
      });
    };
    for (let col = 0; col <= geo.cols; col++) {
      const b =
        col < geo.cols && (dynamic || state.explored[geo.cellIndex(col, row)])
          ? visionBandOf(lights, col, row)
          : -1;
      if (b !== cur) {
        flush(col);
        cur = b;
        start = col;
      }
    }
  }
  return { type: "FeatureCollection", features };
}

/**
 * Fecha a névoa de visão sobre um `state`/`geo`/`runtime`
 * (mesma assinatura de `createFog()` no PR 2).
 *
 * @param {object} args
 * @param {object} args.state — `createState()` (PR 1).
 * @param {object} args.geo — `createGeo()` (PR 1).
 * @param {object} [args.runtime] — `createRuntime()` (PR 1):
 *   `map`, `mapLoaded`. Sem mapa, as funções de camada saem
 *   sem efeito.
 * @param {object} [args.poleRuntime] — relógio de flicker dos
 *   postes (PR 3). Sem ele, postes com defeito contam como
 *   acesos (mesmo default de `poleIsOn`).
 * @param {object} [args.hooks]
 * @param {Function} [args.hooks.getEl] — `getElementById`.
 * @param {Function} [args.hooks.now] — relógio do throttle.
 * @param {Function} [args.hooks.setTimeout] — agendador do throttle.
 * @param {Function} [args.hooks.persistState] — save imediato.
 * @param {Function} [args.hooks.persistSoon] — save com debounce.
 * @param {object} [args.deps]
 * @param {Function} [args.deps.getObject] — busca de estrutura
 *   por id (para tokens dentro de veículos).
 * @param {Function} [args.deps.tokenPosition] — posição real
 *   do token (default: `geo.tokenPosition`).
 * @param {Function[]} [args.deps.lightSources] — fontes de luz
 *   extras (ver `collectVisionLights`).
 */
export function createVisionFog({
  state,
  geo,
  runtime = {},
  poleRuntime = new Map(),
  hooks = {},
  deps = {},
} = {}) {
  if (!state || !geo) {
    throw new Error("createVisionFog({ state, geo }): state e geo são obrigatórios.");
  }
  const getEl = hooks.getEl || $;
  const nowFn =
    hooks.now ||
    (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const setTimeoutFn = hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const persistState = hooks.persistState || (() => {});
  const persistSoon = hooks.persistSoon || (() => {});
  const getObject =
    deps.getObject || ((id) => state.drawings.find((d) => d.id === id) || null);
  const tokenPositionFn =
    deps.tokenPosition ||
    ((t) => geo.tokenPosition(t, { getObject, snapToGrid: state.snapToGrid }));
  const extraSources = deps.lightSources || [];

  let vfTimer = 0,
    vfLast = 0;

  const vfStrength = () => (state.viewMode === "player" ? 1 : VF_GM_STRENGTH);
  const visionRadiusMetersBound = () => visionRadiusMeters(state);
  const collectLights = () =>
    collectVisionLights(state, geo, {
      tokenPosition: tokenPositionFn,
      poleIsOn,
      poleLightRadius,
      poleRuntime,
      lightSources: extraSources,
    });

  function visionFogGeoJSONBound() {
    return visionFogGeoJSON(state, geo, { lights: collectLights() });
  }

  function addVisionFogLayers() {
    const map = runtime.map;
    if (!map) return;
    map.addSource("vfog-source", { type: "geojson", data: EMPTY_FC });
    VF_OPACITY.forEach((o, i) =>
      map.addLayer({
        id: `vfog-${i}`,
        type: "fill-extrusion",
        source: "vfog-source",
        filter: ["==", ["get", "b"], i],
        paint: {
          "fill-extrusion-color": VF_COLOR,
          "fill-extrusion-base": 0,
          "fill-extrusion-height": VF_HEIGHT,
          "fill-extrusion-opacity": o * vfStrength(),
          "fill-extrusion-vertical-gradient": false,
        },
      }),
    );
  }

  function applyVisionFogStrength() {
    if (!runtime.mapLoaded) return;
    const map = runtime.map;
    if (!map) return;
    VF_OPACITY.forEach((o, i) => {
      if (map.getLayer(`vfog-${i}`))
        map.setPaintProperty(`vfog-${i}`, "fill-extrusion-opacity", o * vfStrength());
    });
  }

  /**
   * Sincroniza a camada de névoa de EXPLORAÇÃO (`fog-layer`, PR 2)
   * com a decisão de `explorationFogOpacity(state)` (PR 19): na
   * visão do jogador ela some enquanto a névoa de visão está
   * ligada (o FOV dinâmico já cobre o mapa) e volta quando a
   * névoa desliga. Sem mapa ou sem a camada, sai sem efeito.
   * Chamado ao ligar/desligar a névoa de visão; a troca de
   * vista (`applyViewModeUI`, seção 11) e a criação da camada
   * (`map/map.js`) usam a mesma função pura.
   */
  function applyExplorationFogLayer() {
    if (!runtime.mapLoaded) return;
    const map = runtime.map;
    if (!map || !map.getLayer("fog-layer")) return;
    map.setPaintProperty(
      "fog-layer",
      "fill-extrusion-opacity",
      explorationFogOpacity(state),
    );
  }

  function refreshVisionFog() {
    if (!runtime.mapLoaded) return;
    const map = runtime.map;
    if (!map) return;
    const src = map.getSource("vfog-source");
    if (!src) return;
    // PR 21: dentro de um interior a névoa de visão está
    // desligada (visão total lá dentro — o interior é pequeno e
    // escuro; ver `src/entities/interiors.js`). O `main.js` liga
    // `hooks.suppressVisionFog` ao interior ativo; sem o hook,
    // nada muda.
    if (typeof hooks.suppressVisionFog === "function" && hooks.suppressVisionFog()) {
      src.setData(EMPTY_FC);
      return;
    }
    src.setData(visionFogGeoJSONBound());
  }

  /** Recalcula a névoa de visão (no máximo ~5x por segundo, pois mexe em milhares de células). */
  function drawVisionFogSoon() {
    if (vfTimer) return;
    const wait = Math.max(0, VF_THROTTLE_MS - (nowFn() - vfLast));
    vfTimer = setTimeoutFn(() => {
      vfTimer = 0;
      vfLast = nowFn();
      refreshVisionFog();
    }, wait);
  }

  function syncVisionFogUI() {
    const chk = getEl("chk-vision-fog");
    if (!chk) return;
    chk.checked = state.visionFog.on;
    getEl("rng-vision-fog").value = state.visionFog.radius;
    getEl("out-vision-fog").textContent = `${state.visionFog.radius} m`;
    getEl("vision-fog-opts").hidden = !state.visionFog.on;
  }

  function bindVisionFogEvents() {
    const chk = getEl("chk-vision-fog");
    const rng = getEl("rng-vision-fog");
    if (!chk || !rng) return; // sem DOM, não há o que ligar (ver cabeçalho)
    chk.addEventListener("change", (e) => {
      state.visionFog.on = e.target.checked;
      syncVisionFogUI();
      applyExplorationFogLayer(); // PR 19: a névoa de exploração some/volta junto
      drawVisionFogSoon();
      persistState();
    });
    rng.addEventListener("input", (e) => {
      state.visionFog.radius = clamp(Number(e.target.value) || 100, 30, 400);
      getEl("out-vision-fog").textContent = `${state.visionFog.radius} m`;
      drawVisionFogSoon();
      persistSoon();
    });
  }

  return {
    VF_OPACITY,
    VF_GM_STRENGTH,
    VF_CLEAR,
    VF_HEIGHT,
    VF_COLOR,
    vfStrength,
    visionRadiusMeters: visionRadiusMetersBound,
    isDynamicFov: () => isDynamicFov(state),
    fovRangeMeters: () => fovRangeMeters(state),
    explorationFogOpacity: () => explorationFogOpacity(state),
    collectVisionLights: collectLights,
    visionFogGeoJSON: visionFogGeoJSONBound,
    addVisionFogLayers,
    applyVisionFogStrength,
    applyExplorationFogLayer,
    refreshVisionFog,
    drawVisionFogSoon,
    syncVisionFogUI,
    bindVisionFogEvents,
  };
}

export default createVisionFog;
