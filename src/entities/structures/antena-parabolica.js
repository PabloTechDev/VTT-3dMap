/**
 * Xandre — src/entities/structures/antena-parabolica.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Antena parabólica: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const antenaParabolica = {
  id: "antena-parabolica",
  label: "Antena parabólica",
  category: "utilidade",
  color: "#d8dde2",
  height: 3.2,
  geometry: "point",
  hint: "Antena parabólica: clique no mapa para colocar.",
};

export default antenaParabolica;
