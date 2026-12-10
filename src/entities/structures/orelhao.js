/**
 * Xandre — src/entities/structures/orelhao.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Orelhão: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const orelhao = {
  id: "orelhao",
  label: "Orelhão",
  category: "utilidade",
  color: "#7a4a8a",
  height: 2.4,
  geometry: "point",
  hint: "Orelhão: clique no mapa para colocar.",
};

export default orelhao;
