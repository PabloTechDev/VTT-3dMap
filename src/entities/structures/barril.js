/**
 * Xandre — src/entities/structures/barril.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Barril: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const barril = {
  id: "barril",
  label: "Barril",
  category: "utilidade",
  color: "#3f6b8a",
  height: 1.1,
  geometry: "point",
  hint: "Barril: clique no mapa para colocar.",
};

export default barril;
