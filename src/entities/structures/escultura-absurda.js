/**
 * Xandre — src/entities/structures/escultura-absurda.js
 * PR 30 (Biblioteca de estruturas — leva 1)
 *
 * Escultura absurda: definição do registro (padrão da tenda, PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const esculturaAbsurda = {
  id: "escultura-absurda",
  label: "Escultura absurda",
  category: "utilidade",
  color: "#c9a86a",
  height: 5,
  geometry: "point",
  hint: "Escultura absurda: clique no mapa para colocar.",
};

export default esculturaAbsurda;
