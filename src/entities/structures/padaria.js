/**
 * Xandre — src/entities/structures/padaria.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Padaria: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const padaria = {
  id: "padaria",
  label: "Padaria",
  category: "construcao",
  color: "#b08954",
  height: 4,
  geometry: "point",
  hint: "Padaria: clique no mapa para colocar.",
};

export default padaria;
