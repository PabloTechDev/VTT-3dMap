/**
 * Xandre — src/entities/structures/bike.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Definição da bicicleta (valores do PR 3, antes em
 * `src/entities/specs.js` / VEHICLE_SPEC). `smoke: false`
 * desliga a fumaça e `photo: true` mostra a foto dos
 * passageiros — ver `src/entities/vehicles.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const bike = {
  id: "bike",
  label: "Bicicleta",
  category: "veiculo",
  color: "#2f7fd0",
  height: 1.1,
  geometry: "point",
  hint: "Bicicleta: clique no mapa para colocar. Leva no máximo 2 tokens (mostra a foto de cada um).",
  hx: 1,
  hy: 0.35,
  cap: 2,
  speed: 10,
  turn: 8,
  em: "na bicicleta",
  beam: 7,
  smoke: false,
  photo: true,
};

export default bike;
