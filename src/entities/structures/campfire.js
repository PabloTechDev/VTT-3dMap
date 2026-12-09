/**
 * Xandre — src/entities/structures/campfire.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição da fogueira (valores do PR 3, antes em
 * `src/entities/specs.js`). As chamas continuam em
 * `src/entities/objects.js` (`fireFeatures`/`tickFire`).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const campfire = {
  id: "campfire",
  label: "Fogueira",
  category: "utilidade",
  color: "#6b4226",
  height: 0.5,
  geometry: "point",
  hint: "Fogueira: clique no mapa para acender (solta fumaça).",
};

export default campfire;
