/**
 * Xandre — src/entities/structures/quiosque.js
 * PR 20 (Modelos 3D refeitos + estruturas novas)
 *
 * Quiosque de praça: 4 postes, balcão e telhado. Geometria
 * própria em `src/entities/objects.js` (`quiosqueParts`); a
 * definição segue o padrão da tenda (PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const quiosque = {
  id: "quiosque",
  label: "Quiosque",
  category: "construcao",
  color: "#6a8a7a",
  height: 3.2,
  geometry: "point",
  hint: "Quiosque: clique no mapa para colocar.",
};

export default quiosque;
