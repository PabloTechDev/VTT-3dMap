/**
 * Xandre — src/entities/structures/cama.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Cama: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const cama = {
  id: "cama",
  label: "Cama",
  category: "utilidade",
  color: "#7a8fb5",
  height: 0.9,
  geometry: "point",
  hint: "Cama: clique no mapa para colocar.",
};

export default cama;
