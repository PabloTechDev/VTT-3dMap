/**
 * Xandre — src/entities/structures/container.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Container: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const container = {
  id: "container",
  label: "Container",
  category: "construcao",
  color: "#2e7fb5",
  height: 2.9,
  geometry: "point",
  hint: "Container: clique no mapa para colocar.",
};

export default container;
