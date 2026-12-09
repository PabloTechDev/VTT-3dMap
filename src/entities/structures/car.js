/**
 * Xandre — src/entities/structures/car.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição do carro (valores do PR 3, antes em
 * `src/entities/specs.js` / VEHICLE_SPEC). A lógica de
 * direção continua em `src/entities/vehicles.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const car = {
  id: "car",
  label: "Carro",
  category: "veiculo",
  color: "#b83a4b",
  height: 1.8,
  geometry: "point",
  hint: "Carro: clique no mapa para colocar. Depois selecione tokens, clique no carro e dirija com WASD.",
  hx: 2.3,
  hy: 1,
  cap: 8,
  speed: 18,
  turn: 7,
  em: "dentro do carro",
  beam: 14,
};

export default car;
