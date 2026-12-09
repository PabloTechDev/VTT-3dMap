/**
 * Xandre — src/map/geojson.js
 * PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 *
 * GeoJSON do chão do mapa, extraído da seção 5 de `mapa3d.js`
 * (`EMPTY_FC`, linhas 908–912) e do bloco GeoJSON do fim da
 * seção 5b (linhas 3198–3323: `worldMaskGeoJSON`,
 * `boardFrameGeoJSON`, `gridLinesGeoJSON`, `fogGeoJSON`,
 * `cellPolygon`). Fórmulas e geometrias VERBATIM; só o que era
 * global (`BOUNDS`, `GRID_COLS`, `DLON`, `state`, `poleLit`)
 * virou argumento.
 *
 * `fogGeoJSON()` é o coração do desempenho da névoa: células não
 * exploradas viram FAIXAS HORIZONTAIS contínuas (poucos polígonos,
 * 60 fps), em vez de um polígono por célula.
 *
 * O que NÃO está aqui: `visionFogGeoJSON()` (seção 12d, linha 7353)
 * é a SEGUNDA névoa (névoa de visão) e fica para o PR de
 * câmera/visão. Ver docs/PR2.md.
 */

"use strict";

export const EMPTY_FC = { type: "FeatureCollection", features: [] };

/**
 * Máscara escura fora da área jogável: o mundo inteiro menos o
 * polígono de `PLAY_AREA` (que vira o buraco da máscara).
 * Original: só usava `PLAY_AREA`; `BOUNDS` era desestruturado
 * mas não usado — aqui recebe só a região.
 */
export function worldMaskGeoJSON(region) {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-180, -85],
              [180, -85],
              [180, 85],
              [-180, 85],
              [-180, -85],
            ],
            region.playArea,
          ],
        },
      },
    ],
  };
}

/** Moldura dourada — no mapa atual, o contorno de `PLAY_AREA`. */
export function boardFrameGeoJSON(region) {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: region.playArea },
      },
    ],
  };
}

/**
 * Grade de 15 m: (cols + 1) linhas verticais + (rows + 1)
 * horizontais. Para Diadema (285×335): 286 + 336 = 622 linhas,
 * num único `MultiLineString`.
 */
export function gridLinesGeoJSON(geo) {
  const { bounds, cols, rows, dlon, dlat } = geo;
  const lines = [];
  for (let c = 0; c <= cols; c++) {
    const x = bounds.west + c * dlon;
    lines.push([
      [x, bounds.south],
      [x, bounds.north],
    ]);
  }
  for (let r = 0; r <= rows; r++) {
    const y = bounds.south + r * dlat;
    lines.push([
      [bounds.west, y],
      [bounds.east, y],
    ]);
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: { type: "MultiLineString", coordinates: lines },
      },
    ],
  };
}

/**
 * Células não exploradas viram faixas horizontais contínuas (poucos polígonos, 60 fps).
 * Uma célula vira névoa quando não está visível E não está iluminada
 * por um poste (`poleLit`, runtime — ver `createRuntime()` no PR 1).
 *
 * PR 22: "visível" é um predicado injetável (`opts.visible`). Sem ele,
 * vale a regra original (célula explorada); com ele, vale o predicado
 * — a névoa de exploração (`map/fog.js`) passa, na visão do jogador,
 * um predicado de FOV atual (`isCellVisibleToPlayers`), para o mapa
 * fechar atrás dos tokens em vez de guardar rastro permanente. Na
 * vista do mestre o predicado não é passado e nada muda.
 *
 * @param {object} opts
 * @param {object} opts.state — `state` do PR 1 (`state.explored`).
 * @param {object} opts.geo — `createGeo(region)` do PR 1.
 * @param {Uint8Array} opts.poleLit — células iluminadas por postes.
 * @param {Function} [opts.visible] — `(col, row) => boolean`: a célula
 *   está visível agora? Sem ele, célula explorada.
 */
export function fogGeoJSON({ state, geo, poleLit, visible }) {
  const { bounds, cols, rows, dlon, dlat } = geo;
  const features = [];
  const isVisible =
    typeof visible === "function"
      ? visible
      : (c, r) => state.explored[geo.cellIndex(c, r)] === 1;
  for (let row = 0; row < rows; row++) {
    const south = bounds.south + row * dlat;
    const north = south + dlat;
    let col = 0;
    while (col < cols) {
      const isFog = (c) =>
        !isVisible(c, row) && poleLit[geo.cellIndex(c, row)] === 0;
      if (isFog(col)) {
        const start = col;
        while (col < cols && isFog(col)) col++;
        const w = bounds.west + start * dlon;
        const e = bounds.west + col * dlon;
        features.push({
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [w, south],
                [e, south],
                [e, north],
                [w, north],
                [w, south],
              ],
            ],
          },
        });
      } else col++;
    }
  }
  return { type: "FeatureCollection", features };
}

/** Polígono de uma única célula (col, row) — usado por hover/medição. */
export function cellPolygon(geo, col, row) {
  const { bounds, dlon, dlat } = geo;
  const w = bounds.west + col * dlon;
  const s = bounds.south + row * dlat;
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [w, s],
          [w + dlon, s],
          [w + dlon, s + dlat],
          [w, s + dlat],
          [w, s],
        ],
      ],
    },
  };
}
