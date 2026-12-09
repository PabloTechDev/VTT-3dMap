/**
 * Xandre — src/entities/structures/metro.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do metrô (valores do PR 3, antes em
 * `src/entities/specs.js` / VEHICLE_SPEC). A lógica de
 * direção continua em `src/entities/vehicles.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const metro = {
  id: "metro",
  label: "Metrô",
  category: "veiculo",
  color: "#b9c0cf",
  height: 3.4,
  geometry: "point",
  hint: "Metrô (3 vagões): clique no mapa para colocar. Mesma mecânica do carro; a fumaça sai do último vagão.",
  hx: 19.4,
  hy: 1.5,
  cap: 99,
  speed: 22,
  turn: 2.2,
  em: "dentro do metrô",
  beam: 26,
};

export default metro;
