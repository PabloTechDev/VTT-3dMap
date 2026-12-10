/**
 * Xandre — src/entities/structures/rolo-compressor.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Rolo compressor: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const roloCompressor = {
  id: "rolo-compressor",
  label: "Rolo compressor",
  category: "veiculo",
  color: "#8a8f98",
  height: 2.4,
  geometry: "point",
  hint: "Rolo compressor: clique no mapa para colocar. Leva no máximo 1 token; dirija com WASD.",
  hx: 2.8,
  hy: 1.2,
  cap: 1,
  speed: 6,
  turn: 3.5,
  em: "no rolo compressor",
  beam: 10
};

export default roloCompressor;
