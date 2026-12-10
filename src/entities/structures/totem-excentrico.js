/**
 * Xandre — src/entities/structures/totem-excentrico.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Totem excêntrico: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const totemExcentrico = {
  id: "totem-excentrico",
  label: "Totem excêntrico",
  category: "utilidade",
  color: "#7a5a6a",
  height: 4,
  geometry: "point",
  hint: "Totem excêntrico: clique no mapa para colocar.",
};

export default totemExcentrico;
