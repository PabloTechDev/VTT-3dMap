/**
 * Xandre — src/entities/structures/sobrado.js
 * PR 20 (Modelos 3D refeitos + estruturas novas)
 *
 * Sobrado: casa de dois andares, variação da cabana para os
 * bairros de Diadema. Geometria própria em
 * `src/entities/objects.js` (`sobradoParts`); a definição segue
 * o padrão da tenda (PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const sobrado = {
  id: "sobrado",
  label: "Sobrado",
  category: "construcao",
  color: "#a89a7e",
  height: 7,
  geometry: "shape",
  hint: "Sobrado: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.",
};

export default sobrado;
