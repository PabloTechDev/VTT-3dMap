/**
 * Xandre — src/entities/structures/igreja.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Igreja: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const igreja = {
  id: "igreja",
  label: "Igreja",
  category: "construcao",
  color: "#d8d2c4",
  height: 12,
  geometry: "shape",
  hint: "Igreja: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.",
};

export default igreja;
