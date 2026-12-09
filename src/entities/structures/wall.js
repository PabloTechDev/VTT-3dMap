/**
 * Xandre — src/entities/structures/wall.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do muro/cerca (valores do PR 3, antes em
 * `src/entities/specs.js`). É a única geometria "path":
 * desenhado à mão livre, vira UM objeto.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const wall = {
  id: "wall",
  label: "Muro/Cerca",
  category: "construcao",
  color: "#8a7f72",
  height: 2.5,
  geometry: "path",
  hint: "Muro/Cerca: segure o botão esquerdo e arraste desenhando o caminho (vira um objeto só) · Espaço + arrastar move a câmera.",
};

export default wall;
