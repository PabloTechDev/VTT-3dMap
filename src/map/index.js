/**
 * Xandre — src/map/index.js
 * PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 * + PR 5 (UI de construção/edição + Seção 9)
 * + PR 7 (main.js: init do mapa + câmera/sync + bootstrap)
 *
 * Barrel do mapa: re-exporta árvores, GeoJSON, névoa e vento
 * para o `main.js` futuro (PR 7+). Não há lógica nova neste
 * arquivo.
 *
 * Atualização do PR 5: acrescenta `wind.js` (luz do mapa e
 * ventania, seção 9). O restante é idêntico ao arquivo do
 * PR 2, que está na main.
 *
 * Atualização do PR 7: acrescenta `map.js` (init do mapa,
 * seção 10). O restante é idêntico ao arquivo do PR 5.
 *
 * Atualização do PR 9: acrescenta `vision-fog.js` (névoa de
 * visão, seção 12d). O restante é idêntico ao arquivo do PR 7.
 */

"use strict";

export * from "./trees.js";
export * from "./geojson.js";
export * from "./fog.js";
export * from "./wind.js";
export * from "./map.js";
export * from "./vision-fog.js";
