/**
 * Xandre — src/map/wind.js
 * PR 5 (UI de construção/edição + Seção 9)
 *
 * Luz do mapa e ventania, extraídos VERBATIM da seção 9 de
 * `mapa3d.js` (linhas 4089–4229): `applyMapLight`,
 * `buildWindModel`, `applyWind` e `swayTrees`.
 *
 * O que era global virou argumento/closure de
 * `createWind({ state, geo, runtime, drawings, poles, hooks })`:
 * - `windModel` e `windWasOn` vivem dentro do factory (runtime,
 *   nunca salvos). `buildWindModel(trees)` é pura sobre os dados
 *   das árvores e exportada como `buildWindModelData(trees)`:
 *   o factory só guarda o resultado. As copas ondulam a partir
 *   do centro de cada anel, com fase derivada do centro —
 *   matemática verbatim, incluindo os 0,55 + 0,45 de rajada e
 *   os 0,6/0,4 de balanço.
 * - `treesData` NÃO é lido aqui: `swayTrees()` só precisa de
 *   `windModel`, que o init do mapa (seção 10, PR 7) alimenta
 *   chamando `buildWindModel(trees)` com os dados de
 *   `generateTrees()` (PR 2). `runtime.treesData` continua
 *   sendo o campo do PR 1 onde o init guarda esses dados.
 * - `swayProps()` vem de `drawings` (PR 3) ou de
 *   `hooks.swayProps`; `updateGlowOpacity()` de `poles` (PR 3)
 *   ou de `hooks.updateGlowOpacity`.
 * - O mapa passa por `hooks.map`/`runtime.map`; as fontes
 *   `trees-lower-src`/`trees-upper-src` por
 *   `hooks.lowerSource`/`hooks.upperSource` ou pelo mapa.
 * - O relógio passa por `hooks.now` (default
 *   `performance.now()`), para os testes dirigirem o vento.
 * - `GROUND_BG_DAY = "#ece3cc"`: a constante canônica vive na
 *   seção 10 (estilo do chão, PR 7); aqui ela é repetida com o
 *   mesmo valor porque `applyMapLight()` já a usa — o PR 7 deve
 *   importá-la daqui, não duplicá-la de novo.
 */

"use strict";

import { $, } from "../core/utils.js";
import { METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../config/constants.js";
import { DEFAULT_MAP_COLORS, resolveMapColors } from "./palette.js";
import { MAP_LAYER_ORDER } from "./map.js";

/**
 * PR 42 — zoom mínimo para o vento animar. Abaixo dele a copa
 * balança menos de 1 px na tela (amplitude de 0,9–1,8 m;
 * ~3,1 m/px no zoom 14,5), então reescrever o GeoJSON das
 * 588 árvores ~8×/s é custo puro. O limiar fica logo abaixo
 * do zoom inicial/de jogo (14,6) e acima do piso efetivo do
 * mapa (~14,08 com maxBounds/pitch, medido no Chromium — um
 * portão em 14, como o do portal, nunca fecharia na prática):
 * afastado até o fim congela, zoom de jogo não muda nada.
 */
export const WIND_MIN_ZOOM = 14.5;

/** Cor de fundo do chão de dia no padrão (PR 46: é o "ground" da paleta viva). */
export const GROUND_BG_DAY = DEFAULT_MAP_COLORS.ground;

/** Luz do mapa por horário (posição [x, y, z], intensidade). */
export const MAP_LIGHT = {
  day: { position: [1.5, 90, 80], intensity: 0.55 },
  dusk: { position: [1.15, 210, 30], intensity: 0.3 },
  night: { position: [1.5, 40, 15], intensity: 0.09 },
};

/**
 * Constrói o modelo de vento a partir das copas das árvores
 * (`generateTrees()`, PR 2). Puro: devolve `{ lower, upper }`,
 * cada um com `fc` (FeatureCollection mutável) e `items` (anéis
 * com `base`/`work`, centro e fase).
 */
export function buildWindModelData(trees) {
  const make = (fc) => {
    const items = [];
    const features = fc.features.map((f) => {
      const ring = f.geometry.coordinates[0];
      const n = ring.length - 1;
      let cx = 0,
        cy = 0;
      for (let k = 0; k < n; k++) {
        cx += ring[k][0];
        cy += ring[k][1];
      }
      cx /= n;
      cy /= n;
      const work = ring.map((p) => [p[0], p[1]]);
      items.push({
        base: ring.map((p) => [p[0], p[1]]),
        work,
        cx,
        cy,
        n,
        // PR 54: fase/amplitude por peça quando a árvore as
        // declara (galhos balançam menos que a copa, na mesma
        // fase da árvore); sem elas, o comportamento histórico
        // (fase do centro do anel, amplitude da camada).
        phase: Number.isFinite(f.properties && f.properties.phase)
          ? f.properties.phase
          : Math.abs(cx * 1e5 * 0.37 + cy * 1e5 * 0.71) % (Math.PI * 2),
        amp: Number.isFinite(f.properties && f.properties.amp) ? f.properties.amp : null,
      });
      return {
        type: "Feature",
        properties: f.properties,
        geometry: { type: "Polygon", coordinates: [work] },
      };
    });
    return { fc: { type: "FeatureCollection", features }, items };
  };
  return { lower: make(trees.lower), upper: make(trees.upper) };
}

/**
 * Aplica o vento a um modelo por um instante `t` (segundos).
 * `still = true` devolve as copas à posição original. Escreve
 * nas fontes quando `sources` for passado; sem fontes, só muta
 * o modelo (útil para os testes).
 */
export function applyWindToModel(model, t, still, sources = {}) {
  const amp = { lower: 0.9, upper: 1.8 }; // metros de deslocamento
  const wx = Math.cos(0.5),
    wy = Math.sin(0.5); // direção do vento
  for (const key of ["lower", "upper"]) {
    const layer = model[key];
    for (const it of layer.items) {
      const gust = 0.55 + 0.45 * Math.sin(t * 0.6 + it.cx * 4000 + it.cy * 3000);
      const sway = 0.6 * Math.sin(t * 1.9 + it.phase) + 0.4 * Math.sin(t * 3.1 + it.phase * 1.7);
      const a = it.amp == null ? amp[key] : it.amp;
      const lean = still ? 0 : a * gust * (0.5 + 0.5 * sway);
      const side = still ? 0 : a * gust * 0.18 * Math.sin(t * 1.3 + it.phase);
      for (let k = 0; k <= it.n; k++) {
        const kk = k === it.n ? 0 : k; // o último ponto repete o primeiro
        const bx = it.base[kk][0],
          by = it.base[kk][1];
        // ondulação de cada aresta, saindo do centro da copa
        const rx = (bx - it.cx) * METERS_PER_DEG_LON,
          ry = (by - it.cy) * METERS_PER_DEG_LAT;
        const rl = Math.hypot(rx, ry) || 1;
        const fl = still ? 0 : 0.3 * gust * Math.sin(t * 4.2 + it.phase + kk * 1.3);
        const mx = lean * wx - side * wy + (fl * rx) / rl;
        const my = lean * wy + side * wx + (fl * ry) / rl;
        it.work[k][0] = bx + mx / METERS_PER_DEG_LON;
        it.work[k][1] = by + my / METERS_PER_DEG_LAT;
      }
    }
  }
  if (sources.lower) sources.lower.setData(model.lower.fc);
  if (sources.upper) sources.upper.setData(model.upper.fc);
  return model;
}

export function createWind({ state, geo, runtime = {}, drawings = null, poles = null, hooks = {} } = {}) {
  if (!state) {
    throw new Error("createWind({ state }): state é obrigatório.");
  }
  const nowFn =
    hooks.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const getEl = hooks.getEl || $;
  const map = () => hooks.map || runtime.map || null;
  const mapLoaded = () => !!runtime.mapLoaded;
  const swayProps = (forceStill) => {
    if (drawings && typeof drawings.swayProps === "function") return drawings.swayProps(forceStill);
    if (typeof hooks.swayProps === "function") return hooks.swayProps(forceStill);
  };
  const updateGlowOpacity = () => {
    if (poles && typeof poles.updateGlowOpacity === "function") return poles.updateGlowOpacity();
    if (typeof hooks.updateGlowOpacity === "function") return hooks.updateGlowOpacity();
  };

  let windModel = null,
    windWasOn = false,
    // PR 42: copas já congeladas pelo portão de zoom (congelar
    // é uma escrita única; sem esta flag, cada tick afastado
    // reescreveria as fontes para "congelar de novo").
    windFrozenByGate = false;

  function applyMapLight() {
    if (!mapLoaded()) return;
    const p = MAP_LIGHT[state.lightPreset];
    const m = map();
    // PR 23: dentro de um interior, as camadas do estilo base
    // (ruas, rótulos) estão escondidas pelo `applyInteriorView` —
    // trocar o preset de luz não pode reexibi-las por baixo dele
    // (era o mesmo vazamento de `applyLayersUI`, pelo outro
    // escritor de visibilidade). Luz e fundo continuam valendo
    // lá dentro (o interior herda a luz do mapa, PR 21).
    const insideInterior =
      typeof hooks.isInsideInterior === "function" && hooks.isInsideInterior();
    try {
      m.setLight({
        anchor: "viewport",
        position: p.position,
        intensity: state.shadows ? p.intensity : 0.16,
      });
      for (const layer of m.getStyle().layers || []) {
        // PR 51 — o toggle de rótulos vale SÓ para as camadas
        // symbol do estilo base (nomes de ruas/lugares). As
        // camadas do app ficam fora: desde o PR 48 a `pole-glow`
        // é uma camada symbol (poça de gradiente dos postes) e
        // este laço a escondia junto com os rótulos — campanha
        // existente com "Mostrar nomes" desligado (salvo nas
        // settings) ficava sem luz nenhuma à noite, mesmo com
        // postes novos; campanha nova nasce com rótulos ligados
        // e acendia. Mesmo padrão de isenção do
        // `applyInteriorView` (map.js).
        if (
          layer.type === "symbol" &&
          !insideInterior &&
          !MAP_LAYER_ORDER.includes(layer.id)
        )
          m.setLayoutProperty(
            layer.id,
            "visibility",
            state.showMapLabels ? "visible" : "none",
          );
        if (layer.type === "background") {
          // PR 60: fundo transparente — o céu atrás do canvas
          // (sky.js) é o fundo, em qualquer período.
          m.setPaintProperty(
            layer.id,
            "background-color",
            state.lightPreset === "night"
              ? "#080714"
              : state.lightPreset === "dusk"
                ? "#241c31"
                : resolveMapColors(state).ground,
          );
          m.setPaintProperty(layer.id, "background-opacity", 0);
        }
      }
    } catch (_) {}
    const mapEl = doc || hooks.getEl ? getEl("map") : null;
    if (mapEl) {
      mapEl.classList.toggle("map-night", state.lightPreset === "night");
      mapEl.classList.toggle("map-dusk", state.lightPreset === "dusk");
    }
    updateGlowOpacity();
    // PR 59: o céu acompanha o período/paleta — este é o ponto
    // único por onde passam troca de período (events), sync do
    // jogador, restauração da nuvem e load do mapa.
    if (typeof hooks.applySky === "function") hooks.applySky();
  }

  function buildWindModel(trees) {
    windModel = buildWindModelData(trees);
    return windModel;
  }

  function applyWind(t, still) {
    if (!windModel) return;
    const m = map();
    const sources = {
      lower:
        hooks.lowerSource ||
        (m && typeof m.getSource === "function" ? m.getSource("trees-lower-src") : null),
      upper:
        hooks.upperSource ||
        (m && typeof m.getSource === "function" ? m.getSource("trees-upper-src") : null),
    };
    applyWindToModel(windModel, t, still, sources);
  }

  function swayTrees() {
    if (!mapLoaded()) return;
    // PR 42: aba oculta não anima nada (celular no bolso na
    // sessão). Sem escrita de congelamento aqui — ninguém está
    // vendo; ao voltar, o próximo tick retoma do relógio atual.
    if (doc && doc.hidden) return;
    // PR 42: portão de zoom (ver WIND_MIN_ZOOM). Afastado,
    // congela copas e props na posição original UMA vez — o
    // mesmo padrão de limpeza única do tickPortal — e retorna;
    // aproximar retoma a animação no tick seguinte.
    const m = map();
    const zoom =
      typeof hooks.getZoom === "function"
        ? hooks.getZoom()
        : m && typeof m.getZoom === "function"
          ? m.getZoom()
          : 99; // sem mapa/zoom conhecido: comportamento de sempre
    if (zoom < WIND_MIN_ZOOM) {
      if (!windFrozenByGate) {
        windFrozenByGate = true;
        swayProps(true);
        if (windWasOn) {
          windWasOn = false;
          applyWind(0, true);
        }
      }
      return;
    }
    windFrozenByGate = false;
    swayProps();
    if (!windModel) return;
    if (!state.wind || !state.showTrees) {
      if (windWasOn) {
        windWasOn = false;
        applyWind(0, true); // devolve as copas à posição original
      }
      return;
    }
    windWasOn = true;
    applyWind(nowFn() / 1000, false);
  }

  return {
    applyMapLight,
    buildWindModel,
    applyWind,
    swayTrees,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get windModel() { return windModel; },
      get windWasOn() { return windWasOn; },
    },
  };
}

export default createWind;
