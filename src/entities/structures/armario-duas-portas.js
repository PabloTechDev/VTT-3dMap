/**
 * Xandre — src/entities/structures/armario-duas-portas.js
 * PR 29 (modo de edição de interiores — mobiliário)
 *
 * Armário grande de duas portas: móvel de interior. Geometria
 * própria em `src/entities/objects.js` (`armarioDuasPortasParts`);
 * a definição segue o padrão da tenda (PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const armarioDuasPortas = {
  id: "armario-duas-portas",
  label: "Armário (2 portas)",
  category: "utilidade",
  color: "#7a5a3a",
  height: 2.2,
  geometry: "point",
  hint: "Armário: clique no mapa para colocar.",
};

export default armarioDuasPortas;
