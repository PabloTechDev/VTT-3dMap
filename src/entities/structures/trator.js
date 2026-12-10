/**
 * Xandre — src/entities/structures/trator.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Trator: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const trator = {
  id: "trator",
  label: "Trator",
  category: "veiculo",
  color: "#c96a1f",
  height: 2.6,
  geometry: "point",
  hint: "Trator: clique no mapa para colocar. Leva no máximo 2 tokens; dirija com WASD.",
  hx: 2.2,
  hy: 1.1,
  cap: 2,
  speed: 8,
  turn: 5,
  em: "no trator",
  beam: 12
};

export default trator;
