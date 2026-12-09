/**
 * Xandre — src/entities/structures/rect.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do retângulo (valores do PR 3, antes em
 * `src/entities/specs.js`). Forma livre: a altura nasce do
 * arrasto; 12 m é só o padrão de `makeShape`/`sanitizeObject`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const rect = {
  id: "rect",
  label: "Retângulo",
  category: "forma",
  color: "#6f5a8d",
  height: 12,
  geometry: "shape",
  hint: "Retângulo: segure o botão esquerdo e arraste (fica alinhado com a sua tela) · Espaço + arrastar move a câmera.",
};

export default rect;
