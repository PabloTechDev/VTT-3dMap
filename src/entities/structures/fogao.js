/**
 * Xandre — src/entities/structures/fogao.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Fogão: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const fogao = {
  id: "fogao",
  label: "Fogão",
  category: "utilidade",
  color: "#e8e8e8",
  height: 1.0,
  geometry: "point",
  hint: "Fogão: clique no mapa para colocar.",
};

export default fogao;
