/**
 * Xandre — src/entities/structures/caixas-empilhadas.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Caixas empilhadas: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const caixasEmpilhadas = {
  id: "caixas-empilhadas",
  label: "Caixas empilhadas",
  category: "utilidade",
  color: "#b08954",
  height: 1.6,
  geometry: "point",
  hint: "Caixas empilhadas: clique no mapa para colocar.",
};

export default caixasEmpilhadas;
