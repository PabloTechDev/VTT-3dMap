/**
 * Xandre — src/entities/structures/portal-interdimensional.js
 * PR 31 (Frente 3 — Portal interdimensional)
 *
 * Portal interdimensional: definição do registro (padrão da tenda, PR 14).
 * Anel vertical de ~9 m de diâmetro/altura; a geometria física e os
 * efeitos animados vivem em `src/entities/objects.js` (`portalParts`)
 * e `src/entities/portal.js` (VFX + ocupação por tokens).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const portalInterdimensional = {
  id: "portal-interdimensional",
  label: "Portal interdimensional",
  category: "utilidade",
  color: "#7b5cff",
  height: 9,
  geometry: "point",
  hint: "Portal interdimensional: clique no mapa para colocar. Tokens selecionados entram nele ao clicar no portal.",
};

export default portalInterdimensional;
