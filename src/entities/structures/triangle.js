/**
 * Xandre — src/entities/structures/triangle.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do triângulo (valores do PR 3, antes em
 * `src/entities/specs.js`). Forma livre: a altura nasce do
 * arrasto; 12 m é só o padrão de `makeShape`/`sanitizeObject`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const triangle = {
  id: "triangle",
  label: "Triângulo",
  category: "forma",
  color: "#6f5a8d",
  height: 12,
  geometry: "shape",
  hint: "Triângulo: segure o botão esquerdo e arraste · Espaço + arrastar move a câmera.",
};

export default triangle;
