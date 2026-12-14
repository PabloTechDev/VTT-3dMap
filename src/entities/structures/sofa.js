/**
 * Xandre — src/entities/structures/sofa.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Sofá: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const sofa = {
  id: "sofa",
  label: "Sofá",
  category: "utilidade",
  color: "#6f5a8d",
  height: 1.0,
  geometry: "point",
  hint: "Sofá: clique no mapa para colocar.",
};

export default sofa;
