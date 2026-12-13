/**
 * Xandre — src/ui/hover.js
 * PR 5 (UI de construção/edição + Seção 9)
 *
 * Hover, medição e clique no mapa, extraídos VERBATIM da
 * seção 9 de `mapa3d.js` (linhas 4270–4509):
 * `clearHoverHelpers`, `showTooltip`, `handleMouseMove`,
 * `handleMapClick`, `beginMeasure` e `finishMeasure`.
 *
 * O que era global virou argumento/closure de
 * `createHover({ state, geo, runtime, fog, tokens, vehicles,
 * build, gizmo, pins, store, hooks })`:
 * - `measureStart`, `suppressMapClick` e
 *   `lastMarkerClickTime` vivem no `runtime` do PR 1 (e são
 *   lidos/escritos ali — nunca em `let` solto), para o
 *   `main.js` (PR 7) e os testes verem o mesmo estado.
 * - `updateBoxSelect`/`beginBoxSelect`/`finishBoxSelect` vêm
 *   de `vehicles` (PR 3, caixa de tokens) E de `build` (PR 5,
 *   caixa de estruturas): o hover drena as duas, nesta ordem
 *   — veículos, depois construção. Só uma está ativa por vez,
 *   como no original, que tinha UM global compartilhado.
 * - `updateDraw`/`beginDraw`/`finishDraw`/`updateBuildHover`/
 *   `handleBuildClick` vêm de `build` (PR 5);
 *   `pickCar`/`onCarClicked`/`getSelectedTokens`/
 *   `selectedCar`/`moveSelectedTokensTo` de `vehicles` (PR 3);
 *   `getSelectedToken`/`tokenPosition` de `tokens` (PR 4);
 *   `endPlacing` de `pins` (PR 4); `applyFogCircle`/
 *   `refreshFog` de `fog` (PR 2) ou das funções puras;
 *   `persistState` de `store` (PR 1); `selectObject` de
 *   `gizmo` (PR 5); `setObjHover` de `gizmo` (PR 5).
 *   Tudo lido a cada chamada (caixas mutáveis ou hooks), nunca
 *   fotografado na criação.
 * - O mapa passa por `hooks.map`/`runtime.map`; o tooltip
 *   `#measure-tooltip` por `hooks.getEl` (default: `$`).
 * - O relógio passa por `hooks.now` (default
 *   `performance.now()`), para os testes dirigirem o
 *   `suppressMapClick` de 250 ms e o intervalo de 140 ms do
 *   clique em marcador.
 *
 * A ordem de decisão de `handleMouseMove` e de
 * `handleMapClick` é a do original, sem reordenar nenhum
 * passo: box-select → desenho → hover de construção → régua →
 * pincel de névoa → token selecionado (livre ou em grade);
 * clique: supressão → marcador → construção → pin →
 * névoa → carro → token.
 */

"use strict";

import { $ } from "../core/utils.js";
import { CELL_METERS, METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../config/constants.js";
import { cellPolygon, EMPTY_FC } from "../map/geojson.js";
import { applyFogCircle as applyFogCirclePure } from "../map/fog.js";
import { tokenPosition as tokenPositionPure } from "../core/geo.js";
import { getObject as getObjectDeep } from "../entities/objects.js";

/** Distância em quadrados (Chebyshev) e em metros entre duas células. Pura. */
export function squaresMeters(dx, dy) {
  const squares = Math.max(Math.abs(dx), Math.abs(dy));
  const meters = Math.round(Math.hypot(dx, dy) * CELL_METERS);
  return { squares, meters };
}

/**
 * Células do pincel de névoa (revelar/cobrir) em volta de uma
 * célula, com raio `r` (mesma regra `(r + 0.35)²` do original).
 * Pura — devolve as features de `cellPolygon`.
 */
export function brushFeatures(geo, cell, r) {
  const rSq = (r + 0.35) * (r + 0.35);
  const features = [];
  for (
    let row = Math.max(0, cell.row - r);
    row <= Math.min(geo.rows - 1, cell.row + r);
    row++
  ) {
    for (
      let col = Math.max(0, cell.col - r);
      col <= Math.min(geo.cols - 1, cell.col + r);
      col++
    ) {
      const dx = col - cell.col,
        dy = row - cell.row;
      if (dx * dx + dy * dy <= rSq) features.push(cellPolygon(geo, col, row));
    }
  }
  return features;
}

export function createHover({
  state,
  geo,
  runtime = {},
  fog = null,
  tokens = null,
  vehicles = null,
  portal = null,
  build = null,
  gizmo = null,
  pins = null,
  store = null,
  hooks = {},
} = {}) {
  if (!state || !geo) {
    throw new Error("createHover({ state, geo }): state e geo são obrigatórios.");
  }

  // --- resolvers (lidos a cada chamada; ver cabeçalho) -------------------
  const nowFn =
    hooks.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const notify =
    hooks.notify || ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const getEl = hooks.getEl || $;
  const map = () => hooks.map || runtime.map || null;
  const mapLoaded = () => !!runtime.mapLoaded;
  const getObject = (id) => getObjectDeep(state, id); // PR 55: acha veículo filho também
  const tokenPos = (t) =>
    tokenPositionPure(geo, t, { getObject, snapToGrid: state.snapToGrid });
  const getSelectedToken = () => {
    if (tokens && typeof tokens.getSelectedToken === "function") return tokens.getSelectedToken();
    if (typeof hooks.getSelectedToken === "function") return hooks.getSelectedToken();
    return state.tokens.find((t) => t.id === state.selectedTokenId) || null;
  };
  const setObjHover = (d, mode) => {
    if (gizmo && typeof gizmo.setObjHover === "function") return gizmo.setObjHover(d, mode);
    if (typeof hooks.setObjHover === "function") return hooks.setObjHover(d, mode);
  };
  const applyFog = (cc, cr, radius, value) => {
    if (fog && typeof fog.applyFogCircle === "function") return fog.applyFogCircle(cc, cr, radius, value);
    if (typeof hooks.applyFogCircle === "function") return hooks.applyFogCircle(cc, cr, radius, value);
    return applyFogCirclePure(state, geo, cc, cr, radius, value);
  };
  const refreshFog = () => {
    if (fog && typeof fog.refreshFog === "function") return fog.refreshFog();
    if (typeof hooks.refreshFog === "function") return hooks.refreshFog();
  };
  const persistState = () => {
    if (store && typeof store.persistState === "function") return store.persistState();
    if (typeof hooks.persistState === "function") return hooks.persistState();
  };
  const selectObject = (id) => {
    if (gizmo && typeof gizmo.selectObject === "function") return gizmo.selectObject(id);
    if (typeof hooks.selectObject === "function") return hooks.selectObject(id);
  };
  const pickCar = (point, lngLat) => {
    if (vehicles && typeof vehicles.pickCar === "function") return vehicles.pickCar(point, lngLat);
    if (typeof hooks.pickCar === "function") return hooks.pickCar(point, lngLat);
    return null;
  };
  const onCarClicked = (car) => {
    if (vehicles && typeof vehicles.onCarClicked === "function") return vehicles.onCarClicked(car);
    if (typeof hooks.onCarClicked === "function") return hooks.onCarClicked(car);
  };
  // PR 31 — portal: mesmo gesto do carro (clicar embarca os
  // tokens selecionados). O `portal` chega por parâmetro (o
  // `main.js` passa), como `vehicles`; sem ele, o hook cobre.
  const pickPortal = (point, lngLat) => {
    if (portal && typeof portal.pickPortal === "function") return portal.pickPortal(point, lngLat);
    if (typeof hooks.pickPortal === "function") return hooks.pickPortal(point, lngLat);
    return null;
  };
  const onPortalClicked = (p) => {
    if (portal && typeof portal.onPortalClicked === "function") return portal.onPortalClicked(p);
    if (typeof hooks.onPortalClicked === "function") return hooks.onPortalClicked(p);
  };
  const getSelectedTokens = () => {
    if (vehicles && typeof vehicles.getSelectedTokens === "function") return vehicles.getSelectedTokens();
    if (typeof hooks.getSelectedTokens === "function") return hooks.getSelectedTokens();
    return state.selectedTokenIds
      .map((id) => state.tokens.find((t) => t.id === id))
      .filter(Boolean);
  };
  const selectedCar = () => {
    if (vehicles && typeof vehicles.selectedCar === "function") return vehicles.selectedCar();
    if (typeof hooks.selectedCar === "function") return hooks.selectedCar();
    return null;
  };
  const moveSelectedTokensTo = (sel, cell, lngLat) => {
    if (vehicles && typeof vehicles.moveSelectedTokensTo === "function") return vehicles.moveSelectedTokensTo(sel, cell, lngLat);
    if (typeof hooks.moveSelectedTokensTo === "function") return hooks.moveSelectedTokensTo(sel, cell, lngLat);
  };
  const endPlacing = (lngLat) => {
    if (pins && typeof pins.endPlacing === "function") return pins.endPlacing(lngLat);
    if (typeof hooks.endPlacing === "function") return hooks.endPlacing(lngLat);
  };
  const updateBoxSelect = (e) => {
    if (vehicles && typeof vehicles.updateBoxSelect === "function" && vehicles.updateBoxSelect(e)) return true;
    if (build && typeof build.updateBoxSelect === "function" && build.updateBoxSelect(e)) return true;
    if (typeof hooks.updateBoxSelect === "function" && hooks.updateBoxSelect(e)) return true;
    return false;
  };
  const updateDraw = (e) => {
    if (build && typeof build.updateDraw === "function") return build.updateDraw(e);
    if (typeof hooks.updateDraw === "function") return hooks.updateDraw(e);
    return false;
  };
  const updateBuildHover = (e) => {
    if (build && typeof build.updateBuildHover === "function") return build.updateBuildHover(e);
    if (typeof hooks.updateBuildHover === "function") return hooks.updateBuildHover(e);
  };
  const handleBuildClick = (e) => {
    if (build && typeof build.handleBuildClick === "function") return build.handleBuildClick(e);
    if (typeof hooks.handleBuildClick === "function") return hooks.handleBuildClick(e);
  };
  const beginDraw = (e) => {
    if (build && typeof build.beginDraw === "function") return build.beginDraw(e);
    if (typeof hooks.beginDraw === "function") return hooks.beginDraw(e);
    return false;
  };
  const finishDraw = (e) => {
    if (build && typeof build.finishDraw === "function") return build.finishDraw(e);
    if (typeof hooks.finishDraw === "function") return hooks.finishDraw(e);
    return false;
  };
  const beginBoxSelect = (e) => {
    if (vehicles && typeof vehicles.beginBoxSelect === "function") return vehicles.beginBoxSelect(e);
    if (typeof hooks.beginBoxSelect === "function") return hooks.beginBoxSelect(e);
    return false;
  };
  const finishBoxSelect = () => {
    let done = false;
    if (vehicles && typeof vehicles.finishBoxSelect === "function") done = vehicles.finishBoxSelect() || done;
    if (build && typeof build.finishBoxSelect === "function") done = build.finishBoxSelect() || done;
    if (typeof hooks.finishBoxSelect === "function") done = hooks.finishBoxSelect() || done;
    return done;
  };

  function mapSource(name) {
    const m = map();
    if (hooks[`${name}Source`]) return hooks[`${name}Source`];
    return m && typeof m.getSource === "function" ? m.getSource(name) : null;
  }

  function clearHoverHelpers() {
    const tip = doc || hooks.getEl ? getEl("measure-tooltip") : null;
    if (tip) tip.hidden = true;
    setObjHover(null);
    if (!mapLoaded()) return;
    const h = mapSource("hover-cell-source");
    const m = mapSource("measure-line-source");
    if (h) h.setData(EMPTY_FC);
    if (m) m.setData(EMPTY_FC);
  }

  function showTooltip(text, x, y) {
    const tip = doc || hooks.getEl ? getEl("measure-tooltip") : null;
    if (!tip) return;
    tip.textContent = text;
    tip.style.left = `${x + 14}px`;
    tip.style.top = `${y - 14}px`;
    tip.hidden = false;
  }

  function handleMouseMove(e) {
    if (!mapLoaded() || state.placing) return;
    if (updateBoxSelect(e)) return;
    if (updateDraw(e)) return;
    if (state.drawMode && !runtime.measureStart) {
      updateBuildHover(e);
      return;
    }
    const cell = geo.lngLatToCell(e.lngLat.lng, e.lngLat.lat);
    if (!cell) {
      clearHoverHelpers();
      return;
    }

    const hoverSrc = mapSource("hover-cell-source");
    const measureSrc = mapSource("measure-line-source");
    const { clientX, clientY } = e.originalEvent;

    if (runtime.measureStart) {
      const dx = cell.col - runtime.measureStart.col,
        dy = cell.row - runtime.measureStart.row,
        { squares, meters } = squaresMeters(dx, dy);
      if (measureSrc) measureSrc.setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: [
                geo.cellToCenter(runtime.measureStart.col, runtime.measureStart.row),
                geo.cellToCenter(cell.col, cell.row),
              ],
            },
          },
        ],
      });
      showTooltip(`${squares} quad. · ${meters} m`, clientX, clientY);
      return;
    }

    if (state.activeTool === "reveal" || state.activeTool === "hide") {
      const r = state.brushRadius;
      const features = brushFeatures(geo, cell, r);
      // PR 34: revelar clareia (branco), cobrir escurece (preto).
      const color = state.activeTool === "reveal" ? "#ffffff" : "#000000";
      const m = map();
      if (m && typeof m.setPaintProperty === "function") {
        m.setPaintProperty("hover-cell-fill", "fill-color", color);
        m.setPaintProperty("hover-cell-outline", "line-color", color);
      }
      if (hoverSrc) hoverSrc.setData({ type: "FeatureCollection", features });
      if (measureSrc) measureSrc.setData(EMPTY_FC);
      showTooltip(
        `${state.activeTool === "reveal" ? "Revelar" : "Cobrir"} · raio ${r} quad. (${r * CELL_METERS} m)`,
        clientX,
        clientY,
      );
      return;
    }

    const token = getSelectedToken();
    if (!token) {
      clearHoverHelpers();
      return;
    }

    if (!state.snapToGrid) {
      const from = tokenPos(token),
        dx = (e.lngLat.lng - from[0]) * METERS_PER_DEG_LON,
        dy = (e.lngLat.lat - from[1]) * METERS_PER_DEG_LAT,
        meters = Math.round(Math.hypot(dx, dy));
      if (hoverSrc) hoverSrc.setData(EMPTY_FC);
      if (measureSrc) measureSrc.setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: [from, [e.lngLat.lng, e.lngLat.lat]],
            },
          },
        ],
      });
      showTooltip(
        `${meters} m${meters <= token.range ? " · dentro do alcance" : ""}`,
        clientX,
        clientY,
      );
      return;
    }

    const m = map();
    if (m && typeof m.setPaintProperty === "function") {
      m.setPaintProperty("hover-cell-fill", "fill-color", "#000000");
      m.setPaintProperty("hover-cell-outline", "line-color", "#000000");
    }
    if (hoverSrc) hoverSrc.setData({
      type: "FeatureCollection",
      features: [cellPolygon(geo, cell.col, cell.row)],
    });

    const dx = cell.col - token.col;
    const dy = cell.row - token.row;
    const { squares, meters } = squaresMeters(dx, dy);

    if (squares > 0) {
      if (measureSrc) measureSrc.setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: [
                geo.cellToCenter(token.col, token.row),
                geo.cellToCenter(cell.col, cell.row),
              ],
            },
          },
        ],
      });
      showTooltip(
        `${squares} quad. · ${meters} m${meters <= token.range ? " · dentro do alcance" : ""}`,
        clientX,
        clientY,
      );
    } else {
      if (measureSrc) measureSrc.setData(EMPTY_FC);
      const tip = doc || hooks.getEl ? getEl("measure-tooltip") : null;
      if (tip) tip.hidden = true;
    }
  }

  function handleMapClick(e) {
    // PR 46: Espaço segurado = pan da câmera; o clique que
    // sobra do arrasto não posiciona, não pinta névoa e não
    // move token.
    if (state.spaceHeld) return;
    const now = nowFn();
    if (now < runtime.suppressMapClick) return;
    if (now - runtime.lastMarkerClickTime < 140) return;
    if (state.drawMode && !state.placing) {
      handleBuildClick(e);
      return;
    }

    if (state.placing) {
      endPlacing(e.lngLat);
      return;
    }

    const cell = geo.lngLatToCell(e.lngLat.lng, e.lngLat.lat);
    if (!cell) return;

    if (state.activeTool === "reveal" || state.activeTool === "hide") {
      if (
        applyFog(
          cell.col,
          cell.row,
          state.brushRadius,
          state.activeTool === "reveal" ? 1 : 0,
        )
      ) {
        refreshFog();
        persistState();
      }
      return;
    }

    // clicou num carro: embarca os tokens selecionados (ou seleciona o carro para dirigir)
    const car = pickCar(e.point, e.lngLat);
    if (car) {
      onCarClicked(car);
      return;
    }
    // PR 31 — clicou num portal: embarca os tokens selecionados (ou seleciona o portal)
    const p = pickPortal(e.point, e.lngLat);
    if (p) {
      onPortalClicked(p);
      return;
    }
    const sel = getSelectedTokens();
    if (!sel.length) {
      if (selectedCar()) {
        selectObject(null);
        return;
      }
      notify("Selecione um token primeiro.", "warn");
      return;
    }
    moveSelectedTokensTo(sel, cell, e.lngLat);
  }

  function beginMeasure(e) {
    if (beginBoxSelect(e)) return;
    if (beginDraw(e)) return;
    if (!e.originalEvent.altKey || state.placing) return;
    const c = geo.lngLatToCell(e.lngLat.lng, e.lngLat.lat);
    if (c) {
      runtime.measureStart = c;
      const m = map();
      if (m && m.dragPan) m.dragPan.disable();
    }
  }
  function finishMeasure(e) {
    if (finishBoxSelect()) {
      runtime.suppressMapClick = nowFn() + 250;
      return;
    }
    if (finishDraw(e)) {
      runtime.suppressMapClick = nowFn() + 250;
      return;
    }
    if (!runtime.measureStart) return;
    runtime.measureStart = null;
    runtime.suppressMapClick = nowFn() + 250;
    const m = map();
    if (m && m.dragPan) m.dragPan.enable();
    clearHoverHelpers();
  }

  return {
    clearHoverHelpers,
    showTooltip,
    handleMouseMove,
    handleMapClick,
    beginMeasure,
    finishMeasure,
  };
}

export default createHover;
