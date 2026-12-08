/**
 * Xandre — src/map/index.js
 * PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 *
 * Barrel do mapa: re-exporta árvores, GeoJSON e névoa para o
 * `main.js` futuro (PR 7+). Não há lógica nova neste arquivo.
 */

"use strict";

export * from "./trees.js";
export * from "./geojson.js";
export * from "./fog.js";
