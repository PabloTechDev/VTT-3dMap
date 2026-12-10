/**
 * Xandre — src/entities/structures/caixa-de-correio.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Caixa de correio: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const caixaDeCorreio = {
  id: "caixa-de-correio",
  label: "Caixa de correio",
  category: "utilidade",
  color: "#2f5f8a",
  height: 1.2,
  geometry: "point",
  hint: "Caixa de correio: clique no mapa para colocar.",
};

export default caixaDeCorreio;
