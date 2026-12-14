/**
 * Xandre — src/entities/structures/estante-livros.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Estante de livros: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const estanteLivros = {
  id: "estante-livros",
  label: "Estante de livros",
  category: "utilidade",
  color: "#7a5230",
  height: 2.2,
  geometry: "point",
  hint: "Estante de livros: clique no mapa para colocar.",
};

export default estanteLivros;
