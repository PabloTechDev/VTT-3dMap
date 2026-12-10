/**
 * Xandre — src/entities/structures/vaso-de-planta.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Vaso de planta: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const vasoDePlanta = {
  id: "vaso-de-planta",
  label: "Vaso de planta",
  category: "utilidade",
  color: "#a85a3a",
  height: 1,
  geometry: "point",
  hint: "Vaso de planta: clique no mapa para colocar.",
};

export default vasoDePlanta;
