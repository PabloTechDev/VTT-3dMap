/**
 * Xandre — src/entities/structures/circle.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do círculo (valores do PR 3, antes em
 * `src/entities/specs.js`). Forma livre: a altura nasce do
 * arrasto; 12 m é só o padrão de `makeShape`/`sanitizeObject`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const circle = {
  id: "circle",
  label: "Círculo",
  category: "forma",
  color: "#6f5a8d",
  height: 12,
  geometry: "shape",
  hint: "Círculo: segure o botão esquerdo e arraste · Espaço + arrastar move a câmera.",
};

export default circle;
