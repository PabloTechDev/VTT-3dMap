/**
 * Xandre — src/entities/structures/hidrante.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Hidrante: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const hidrante = {
  id: "hidrante",
  label: "Hidrante",
  category: "utilidade",
  color: "#c23b2e",
  height: 1,
  geometry: "point",
  hint: "Hidrante: clique no mapa para colocar.",
};

export default hidrante;
