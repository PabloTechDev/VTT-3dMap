/**
 * Xandre — src/entities/structures/posto-de-gasolina.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Posto de gasolina: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const postoDeGasolina = {
  id: "posto-de-gasolina",
  label: "Posto de gasolina",
  category: "construcao",
  color: "#e8e4da",
  height: 5.5,
  geometry: "shape",
  hint: "Posto de gasolina: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.",
};

export default postoDeGasolina;
