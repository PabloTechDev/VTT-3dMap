/**
 * Xandre — src/entities/structures/moto.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Moto: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const moto = {
  id: "moto",
  label: "Moto",
  category: "veiculo",
  color: "#22242c",
  height: 1.3,
  geometry: "point",
  hint: "Moto: clique no mapa para colocar. Piloto + garupa (2 tokens); dirija com WASD.",
  hx: 1.15,
  hy: 0.35,
  cap: 2,
  speed: 24,
  turn: 9,
  em: "na moto",
  beam: 16,
  photo: true,
};

export default moto;
