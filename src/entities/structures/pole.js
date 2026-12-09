/**
 * Xandre — src/entities/structures/pole.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do poste (valores do PR 3, antes em
 * `src/entities/specs.js`). A iluminação continua em
 * `src/entities/poles.js`; aqui vive só a definição.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const pole = {
  id: "pole",
  label: "Poste",
  category: "utilidade",
  color: "#2b2b35",
  height: 9,
  geometry: "point",
  hint: "Poste: clique no mapa para colocar.",
};

export default pole;
