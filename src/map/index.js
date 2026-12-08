/**
 * Xandre — src/map/index.js
 * PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 * + PR 5 (UI de construção/edição + Seção 9)
 *
 * Barrel do mapa: re-exporta árvores, GeoJSON, névoa e vento
 * para o `main.js` futuro (PR 7+). Não há lógica nova neste
 * arquivo.
 *
 * Atualização do PR 5: acrescenta `wind.js` (luz do mapa e
 * ventania, seção 9). O restante é idêntico ao arquivo do
 * PR 2, que está na main.
 */

"use strict";

export * from "./trees.js";
export * from "./geojson.js";
export * from "./fog.js";
export * from "./wind.js";
