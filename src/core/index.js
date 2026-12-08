/**
 * Xandre — src/core/index.js
 * PR 1 (Config + Geo + Estado + Store) + PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 *
 * Barrel: re-exporta Config + Geo + Estado + Store + Mapa para o
 * `main.js` futuro (PR 7+). Importar daqui é o mesmo que importar
 * de cada módulo — não há lógica nova neste arquivo.
 *
 * Atualização do PR 2: acrescenta `rng.js` (mulberry32) e o barrel
 * de `src/map/` (árvores, GeoJSON, névoa). O restante é idêntico
 * ao arquivo do PR 1, que está na main.
 */

"use strict";

export * from "../config/constants.js";
export * from "../config/regions.js";
export { DIADEMA, PLAY_AREA, OLD_GRID, INITIAL_VIEW, DEFAULT_PINS } from "../config/regions/diadema.js";
export * from "./utils.js";
export * from "./rng.js";
export * from "./geo.js";
export * from "./state.js";
export * from "./store.js";
export * from "../map/index.js";
