/**
 * Xandre — src/entities/structures/lixeira.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Lixeira: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const lixeira = {
  id: "lixeira",
  label: "Lixeira",
  category: "utilidade",
  color: "#3f6b4a",
  height: 1.2,
  geometry: "point",
  hint: "Lixeira: clique no mapa para colocar.",
};

export default lixeira;
