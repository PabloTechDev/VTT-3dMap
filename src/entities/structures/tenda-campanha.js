/**
 * Xandre — src/entities/structures/tenda-campanha.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Tenda de campanha militar: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const tendaCampanha = {
  id: "tenda-campanha",
  label: "Tenda de campanha militar",
  category: "abrigo",
  color: "#5c6b42",
  height: 3.0,
  geometry: "point",
  hint: "Tenda de campanha militar: clique no mapa para montar.",
};

export default tendaCampanha;
