/**
 * Xandre — src/core/index.js
 * PR 1 (Config + Geo + Estado + Store)
 *
 * Barrel: re-exporta Config + Geo + Estado + Store para o `main.js`
 * futuro (PR 7+). Importar daqui é o mesmo que importar de cada
 * módulo — não há lógica nova neste arquivo.
 */

"use strict";

export * from "../config/constants.js";
export * from "../config/regions.js";
export { DIADEMA, PLAY_AREA, OLD_GRID, INITIAL_VIEW, DEFAULT_PINS } from "../config/regions/diadema.js";
export * from "./utils.js";
export * from "./geo.js";
export * from "./state.js";
export * from "./store.js";
