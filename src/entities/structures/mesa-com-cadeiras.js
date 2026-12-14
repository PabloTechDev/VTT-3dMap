/**
 * Xandre — src/entities/structures/mesa-com-cadeiras.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Mesa com cadeiras: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const mesaComCadeiras = {
  id: "mesa-com-cadeiras",
  label: "Mesa com cadeiras",
  category: "utilidade",
  color: "#9a7a52",
  height: 1.0,
  geometry: "point",
  hint: "Mesa com cadeiras: clique no mapa para colocar.",
};

export default mesaComCadeiras;
