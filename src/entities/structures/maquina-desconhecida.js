/**
 * Xandre — src/entities/structures/maquina-desconhecida.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Máquina desconhecida: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const maquinaDesconhecida = {
  id: "maquina-desconhecida",
  label: "Máquina desconhecida",
  category: "utilidade",
  color: "#6b5a4a",
  height: 4,
  geometry: "point",
  hint: "Máquina desconhecida: clique no mapa para colocar.",
};

export default maquinaDesconhecida;
