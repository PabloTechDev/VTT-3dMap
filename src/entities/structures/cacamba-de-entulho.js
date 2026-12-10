/**
 * Xandre — src/entities/structures/cacamba-de-entulho.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Caçamba de entulho: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const cacambaDeEntulho = {
  id: "cacamba-de-entulho",
  label: "Caçamba de entulho",
  category: "utilidade",
  color: "#4a4a55",
  height: 1.5,
  geometry: "point",
  hint: "Caçamba de entulho: clique no mapa para colocar.",
};

export default cacambaDeEntulho;
