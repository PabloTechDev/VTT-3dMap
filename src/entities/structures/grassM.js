/**
 * Xandre — src/entities/structures/grassM.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do mato médio (valores do PR 3, antes em
 * `src/entities/specs.js`). O id "grassM" é histórico,
 * anterior à regra do kebab-case — ver LEGACY_IDS em
 * `registry.js`; não renomeie, há saves com este id.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const grassM = {
  id: "grassM",
  label: "Mato médio",
  category: "natureza",
  color: "#4fa63f",
  height: 1.2,
  geometry: "point",
  hint: "Mato médio: clique no mapa para colocar.",
};

export default grassM;
