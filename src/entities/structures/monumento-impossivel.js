/**
 * Xandre — src/entities/structures/monumento-impossivel.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Monumento impossível: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const monumentoImpossivel = {
  id: "monumento-impossivel",
  label: "Monumento impossível",
  category: "construcao",
  color: "#6f6a7a",
  height: 10,
  geometry: "point",
  hint: "Monumento impossível: clique no mapa para colocar.",
};

export default monumentoImpossivel;
