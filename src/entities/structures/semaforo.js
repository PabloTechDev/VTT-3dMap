/**
 * Xandre — src/entities/structures/semaforo.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Semáforo: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const semaforo = {
  id: "semaforo",
  label: "Semáforo",
  category: "utilidade",
  color: "#1f2937",
  height: 4.5,
  geometry: "point",
  hint: "Semáforo: clique no mapa para colocar.",
};

export default semaforo;
