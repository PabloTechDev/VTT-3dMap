/**
 * Xandre — src/entities/structures/torre-de-vigia.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Torre de vigia: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const torreDeVigia = {
  id: "torre-de-vigia",
  label: "Torre de vigia",
  category: "construcao",
  color: "#9a938a",
  height: 10,
  geometry: "point",
  hint: "Torre de vigia: clique no mapa para colocar.",
};

export default torreDeVigia;
