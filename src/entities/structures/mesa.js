/**
 * Xandre — src/entities/structures/mesa.js
 * PR 29 (modo de edição de interiores — mobiliário)
 *
 * Mesa independente: tampo sobre 4 pés. Geometria própria em
 * `src/entities/objects.js` (`mesaParts`); a definição segue o
 * padrão da tenda (PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const mesa = {
  id: "mesa",
  label: "Mesa",
  category: "utilidade",
  color: "#9a7a52",
  height: 1,
  geometry: "point",
  hint: "Mesa: clique no mapa para colocar.",
};

export default mesa;
