/**
 * Xandre — src/entities/structures/rock.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição da rocha (valores do PR 3, antes em
 * `src/entities/specs.js`).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const rock = {
  id: "rock",
  label: "Rocha",
  category: "natureza",
  color: "#7b7884",
  height: 5,
  geometry: "point",
  hint: "Rocha: clique no mapa para colocar.",
};

export default rock;
