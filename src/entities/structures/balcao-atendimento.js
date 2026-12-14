/**
 * Xandre — src/entities/structures/balcao-atendimento.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Balcão de atendimento: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const balcaoAtendimento = {
  id: "balcao-atendimento",
  label: "Balcão de atendimento",
  category: "utilidade",
  color: "#a9744f",
  height: 1.2,
  geometry: "point",
  hint: "Balcão de atendimento: clique no mapa para colocar.",
};

export default balcaoAtendimento;
