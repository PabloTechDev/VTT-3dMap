/**
 * Xandre — src/entities/structures/casa-terrea.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Casa térrea: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const casaTerrea = {
  id: "casa-terrea",
  label: "Casa térrea",
  category: "construcao",
  color: "#b5654a",
  height: 4,
  geometry: "shape",
  hint: "Casa térrea: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.",
};

export default casaTerrea;
