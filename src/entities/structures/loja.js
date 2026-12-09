/**
 * Xandre — src/entities/structures/loja.js
 * PR 20 (Modelos 3D refeitos + estruturas novas)
 *
 * Loja/comércio de rua: térrea, com vitrine, toldo e placa.
 * Geometria própria em `src/entities/objects.js`
 * (`lojaParts`); a definição segue o padrão da tenda (PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const loja = {
  id: "loja",
  label: "Loja",
  category: "construcao",
  color: "#c98f4e",
  height: 5,
  geometry: "shape",
  hint: "Loja: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.",
};

export default loja;
