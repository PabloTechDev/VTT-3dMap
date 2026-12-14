/**
 * Xandre — src/entities/structures/caixa-municao.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Caixa de munição/suprimentos: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const caixaMunicao = {
  id: "caixa-municao",
  label: "Caixa de munição/suprimentos",
  category: "utilidade",
  color: "#5c6b42",
  height: 0.9,
  geometry: "point",
  hint: "Caixa de munição/suprimentos: clique no mapa para colocar.",
};

export default caixaMunicao;
