/**
 * Xandre — src/entities/structures/barraca-de-rua.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Barraca de rua: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const barracaDeRua = {
  id: "barraca-de-rua",
  label: "Barraca de rua",
  category: "construcao",
  color: "#2e8b6b",
  height: 3,
  geometry: "point",
  hint: "Barraca de rua: clique no mapa para colocar.",
};

export default barracaDeRua;
