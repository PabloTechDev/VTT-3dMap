/**
 * Xandre — src/entities/structures/galpao-industrial.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Galpão industrial: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const galpaoIndustrial = {
  id: "galpao-industrial",
  label: "Galpão industrial",
  category: "construcao",
  color: "#5a6a7a",
  height: 9,
  geometry: "shape",
  hint: "Galpão industrial: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.",
};

export default galpaoIndustrial;
