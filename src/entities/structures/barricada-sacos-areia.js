/**
 * Xandre — src/entities/structures/barricada-sacos-areia.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Barricada de sacos de areia: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const barricadaSacosAreia = {
  id: "barricada-sacos-areia",
  label: "Barricada de sacos de areia",
  category: "utilidade",
  color: "#b5a06a",
  height: 1.3,
  geometry: "point",
  hint: "Barricada de sacos de areia: clique no mapa para colocar.",
};

export default barricadaSacosAreia;
