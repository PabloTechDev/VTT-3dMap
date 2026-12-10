/**
 * Xandre — src/core/geo.js
 * PR 1 (Config + Geo + Estado + Store)
 *
 * Geografia e grid, extraídos VERBATIM da seção 1 de `mapa3d.js`.
 * A única mudança estrutural: o que era constante global virou argumento.
 * `createGeo(region)` fecha sobre UMA região (ver `src/config/regions.js`)
 * e devolve as mesmas funções do original, com as mesmas fórmulas.
 *
 * Dependências circulares resolvidas por injeção (ver docs/PR1.md):
 * - `effVision()` usava `state.lightPreset` (seção 2). Virou função pura
 *   `effVision(token, lightPreset)`; `createState()` oferece o wrapper
 *   `effVisionForState(state, token)`.
 * - `tokenPosition()` usava `getObject()` (seção 5a, fora do PR) e
 *   `state.snapToGrid`. Assinatura nova:
 *   `tokenPosition(geo, token, { getObject, snapToGrid })`.
 *   Sem `getObject`, um token com `inCar` cai no centro da célula —
 *   o mesmo que aconteceria no original se o carro não existisse
 *   (`getObject` devolve `null` nesse caso).
 */

"use strict";

import { DLON, DLAT, VISION_MULT } from "../config/constants.js";
import { clamp } from "./utils.js";

/** Limites do retângulo da região, em graus. */
export function computeBounds(region) {
  return {
    west: region.west,
    south: region.south,
    east: region.west + region.cols * DLON,
    north: region.south + region.rows * DLAT,
  };
}

/**
 * Visão efetiva de um token, pura.
 * Original (seção 1): `effVision(t)` lia `state.lightPreset`.
 * Aqui o preset vem como argumento — mesma fórmula, sem estado global.
 */
export function effVision(t, lightPreset) {
  const v = Number(t.vision) || 0;
  if (v <= 0) return 0;
  return Math.max(1, Math.round(v * (VISION_MULT[lightPreset] || 1)));
}

/**
 * Posição real de um token, pura.
 * Original (seção 1): `tokenPosition(token)` lia `state.snapToGrid` e
 * `getObject(token.inCar)` (seção 5a).
 * Fonte da verdade, na ordem original: carro → freeCoords (se o grid
 * estiver livre) → centro da célula.
 */
export function tokenPosition(geo, token, opts = {}) {
  const getObject = opts.getObject || (() => null);
  const snapToGrid = opts.snapToGrid !== undefined ? opts.snapToGrid : true;
  if (token.inCar) {
    const car = getObject(token.inCar);
    if (car) return [car.cx, car.cy];
  }
  // PR 31 — token dentro do portal: fica no centro do portal
  // (mesmo padrão do carro: a posição deriva do desenho).
  if (token.inPortal) {
    const portal = getObject(token.inPortal);
    if (portal) return [portal.cx, portal.cy];
  }
  return !snapToGrid && token.freeCoords
    ? token.freeCoords
    : geo.cellToCenter(token.col, token.row);
}

/**
 * Fecha as funções de grade sobre uma região.
 * Todas as fórmulas abaixo são as originais, caractere por caractere
 * na parte aritmética; só `BOUNDS`/`GRID_COLS`/`GRID_ROWS` viraram
 * `geo.bounds` / `region.cols` / `region.rows`.
 */
export function createGeo(region) {
  if (!region || typeof region !== "object") {
    throw new Error("createGeo(region): é preciso passar uma região (ver src/config/regions.js).");
  }
  const bounds = computeBounds(region);
  const cols = region.cols;
  const rows = region.rows;

  function cellToCenter(col, row) {
    return [
      bounds.west + (col + 0.5) * DLON,
      bounds.south + (row + 0.5) * DLAT,
    ];
  }

  function lngLatToCell(lng, lat) {
    const col = Math.floor((lng - bounds.west) / DLON);
    const row = Math.floor((lat - bounds.south) / DLAT);
    if (col < 0 || col >= cols || row < 0 || row >= rows) return null;
    return { col, row };
  }

  function clampCell(col, row) {
    return {
      col: clamp(col, 0, cols - 1),
      row: clamp(row, 0, rows - 1),
    };
  }

  const cellIndex = (col, row) => row * cols + col;

  function clampLngLat(lng, lat) {
    return [
      clamp(lng, bounds.west + 1e-5, bounds.east - 1e-5),
      clamp(lat, bounds.south + 1e-5, bounds.north - 1e-5),
    ];
  }

  const geo = {
    region,
    bounds,
    cols,
    rows,
    dlon: DLON,
    dlat: DLAT,
    cellToCenter,
    lngLatToCell,
    clampCell,
    cellIndex,
    clampLngLat,
    // Injetáveis, com defaults fiéis ao original (ver cabeçalho).
    tokenPosition: (token, opts) => tokenPosition(geo, token, opts),
    effVision: (token, lightPreset) => effVision(token, lightPreset),
  };
  return geo;
}

export default createGeo;
