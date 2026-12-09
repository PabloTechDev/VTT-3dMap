/**
 * Xandre — src/entities/structures/tree.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição da árvore (valores do PR 3, antes em
 * `src/entities/specs.js`). A geração determinística continua
 * em `src/map/trees.js`; aqui vive só a definição.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const tree = {
  id: "tree",
  label: "Árvore",
  category: "natureza",
  color: "#1e6b3a",
  height: 18,
  geometry: "point",
  hint: "Árvore: clique no mapa para plantar.",
};

export default tree;
