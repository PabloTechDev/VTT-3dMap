/**
 * Xandre — src/entities/structures/bus.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do ônibus (valores do PR 3, antes em
 * `src/entities/specs.js` / VEHICLE_SPEC). A lógica de
 * direção continua em `src/entities/vehicles.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const bus = {
  id: "bus",
  label: "Ônibus",
  category: "veiculo",
  color: "#d9a01e",
  height: 3.1,
  geometry: "point",
  hint: "Ônibus: clique no mapa para colocar. Cabem muitos tokens; selecione-os, clique no ônibus e dirija com WASD.",
  hx: 6,
  hy: 1.3,
  cap: 60,
  speed: 15,
  turn: 4,
  em: "dentro do ônibus",
  beam: 18,
};

export default bus;
