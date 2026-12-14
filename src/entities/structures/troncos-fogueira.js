/**
 * Xandre — src/entities/structures/troncos-fogueira.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Troncos deitados: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const troncosFogueira = {
  id: "troncos-fogueira",
  label: "Troncos deitados",
  category: "natureza",
  color: "#7a5230",
  height: 0.7,
  geometry: "point",
  hint: "Troncos deitados: clique no mapa para colocar. Bancos ao redor da fogueira.",
};

export default troncosFogueira;
