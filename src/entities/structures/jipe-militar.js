/**
 * Xandre — src/entities/structures/jipe-militar.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Jipe militar: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const jipeMilitar = {
  id: "jipe-militar",
  label: "Jipe militar",
  category: "veiculo",
  color: "#4c5e36",
  height: 2.0,
  geometry: "point",
  hint: "Jipe militar: clique no mapa para colocar. Cabem 5 tokens; dirija com WASD.",
  hx: 2.2,
  hy: 1.05,
  cap: 5,
  speed: 20,
  turn: 6.5,
  em: "no jipe militar",
  beam: 15,
};

export default jipeMilitar;
