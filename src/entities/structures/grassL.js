/**
 * Xandre — src/entities/structures/grassL.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do mato baixo (valores do PR 3, antes em
 * `src/entities/specs.js`). O id "grassL" é histórico,
 * anterior à regra do kebab-case — ver LEGACY_IDS em
 * `registry.js`; não renomeie, há saves com este id.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const grassL = {
  id: "grassL",
  label: "Mato baixo",
  category: "natureza",
  color: "#7cc455",
  height: 0.5,
  geometry: "point",
  hint: "Mato baixo: clique no mapa para colocar.",
};

export default grassL;
