/**
 * Xandre — src/entities/structures/caminhao-comboio.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Caminhão de comboio: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const caminhaoComboio = {
  id: "caminhao-comboio",
  label: "Caminhão de comboio",
  category: "veiculo",
  color: "#556b3a",
  height: 3.4,
  geometry: "point",
  hint: "Caminhão de comboio: clique no mapa para colocar. Transporte de tropa/carga; cabem 12 tokens.",
  hx: 5.0,
  hy: 1.4,
  cap: 12,
  speed: 15,
  turn: 3.2,
  em: "no caminhão de comboio",
  beam: 18,
};

export default caminhaoComboio;
