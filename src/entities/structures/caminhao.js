/**
 * Xandre — src/entities/structures/caminhao.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Caminhão: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const caminhao = {
  id: "caminhao",
  label: "Caminhão",
  category: "veiculo",
  color: "#4a7a3f",
  height: 3.2,
  geometry: "point",
  hint: "Caminhão: clique no mapa para colocar. Cabem 3 tokens; dirija com WASD.",
  hx: 4.5,
  hy: 1.3,
  cap: 3,
  speed: 16,
  turn: 3.5,
  em: "no caminhão",
  beam: 16
};

export default caminhao;
