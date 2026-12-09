/**
 * Xandre — src/entities/structures/palm.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição da palmeira (valores do PR 3, antes em
 * `src/entities/specs.js`).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const palm = {
  id: "palm",
  label: "Palmeira",
  category: "natureza",
  color: "#3f9b4a",
  height: 9,
  geometry: "point",
  hint: "Palmeira: clique no mapa para plantar.",
};

export default palm;
