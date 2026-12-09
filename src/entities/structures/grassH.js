/**
 * Xandre — src/entities/structures/grassH.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do mato alto (valores do PR 3, antes em
 * `src/entities/specs.js`). O id "grassH" é histórico,
 * anterior à regra do kebab-case — ver LEGACY_IDS em
 * `registry.js`; não renomeie, há saves com este id.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const grassH = {
  id: "grassH",
  label: "Mato alto",
  category: "natureza",
  color: "#2f8a3a",
  height: 2.6,
  geometry: "point",
  hint: "Mato alto: clique no mapa para colocar.",
};

export default grassH;
