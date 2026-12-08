/**
 * Xandre — src/core/index.js
 * PR 1 (Config + Geo + Estado + Store) + PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 * + PR 3 (Entidades: estruturas, postes e veículos)
 * + PR 4 (Tokens + Pins)
 *
 * Barrel: re-exporta Config + Geo + Estado + Store + Mapa + Entidades
 * para o `main.js` futuro (PR 7+). Importar daqui é o mesmo que importar
 * de cada módulo — não há lógica nova neste arquivo.
 *
 * Atualização do PR 4: acrescenta `history.js` (undo/redo dos
 * movimentos, seção 7). O restante é idêntico ao arquivo do
 * PR 3, que está na main.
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
export * from "./history.js";
export * from "../map/index.js";
export * from "../entities/index.js";
// `MAX_OBJECTS` existe nos dois lugares com o MESMO valor (800):
// em `config/constants.js` (PR 1, só referência) e em
// `entities/specs.js` (PR 3, o valor real, onde o original o usava).
// O export explícito abaixo resolve a ambiguidade do `export *`
// e fixa a fonte canônica a partir deste PR: `entities/specs.js`.
export { MAX_OBJECTS } from "../entities/specs.js";
