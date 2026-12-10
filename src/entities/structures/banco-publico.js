/**
 * Xandre — src/entities/structures/banco-publico.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Banco público: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const bancoPublico = {
  id: "banco-publico",
  label: "Banco público",
  category: "utilidade",
  color: "#6b4a2f",
  height: 1,
  geometry: "point",
  hint: "Banco público: clique no mapa para colocar.",
};

export default bancoPublico;
