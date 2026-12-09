/**
 * Xandre — src/entities/structures/hut.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição da cabana (valores do PR 3, antes em
 * `src/entities/specs.js`).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const hut = {
  id: "hut",
  label: "Cabana",
  category: "abrigo",
  color: "#8a5a33",
  height: 4.5,
  geometry: "point",
  hint: "Cabana: clique no mapa para colocar.",
};

export default hut;
