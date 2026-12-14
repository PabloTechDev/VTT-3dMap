/**
 * Xandre — src/entities/structures/geladeira.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Geladeira: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const geladeira = {
  id: "geladeira",
  label: "Geladeira",
  category: "utilidade",
  color: "#cfd8dc",
  height: 1.9,
  geometry: "point",
  hint: "Geladeira: clique no mapa para colocar.",
};

export default geladeira;
