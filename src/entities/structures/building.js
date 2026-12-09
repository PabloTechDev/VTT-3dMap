/**
 * Xandre — src/entities/structures/building.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do prédio (valores do PR 3, antes em
 * `src/entities/specs.js`). É a única forma ("shape") com
 * altura padrão fixa (24 m); retângulo/círculo/triângulo
 * tiram a altura do arrasto.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const building = {
  id: "building",
  label: "Prédio",
  category: "construcao",
  color: "#9a93a8",
  height: 24,
  geometry: "shape",
  hint: "Prédio: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.",
};

export default building;
