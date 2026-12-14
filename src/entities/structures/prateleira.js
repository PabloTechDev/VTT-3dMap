/**
 * Xandre — src/entities/structures/prateleira.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Prateleira: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const prateleira = {
  id: "prateleira",
  label: "Prateleira",
  category: "utilidade",
  color: "#8a6a4a",
  height: 2.2,
  geometry: "point",
  hint: "Prateleira: clique no mapa para colocar. Boa para mercadinho e depósito.",
};

export default prateleira;
