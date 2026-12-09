/**
 * Xandre — src/entities/structures/caixa-dagua.js
 * PR 20 (Modelos 3D refeitos + estruturas novas)
 *
 * Caixa-d'água sobre 4 pés: elemento clássico do telhado
 * brasileiro, útil para marcar casas e comércios no mapa.
 * Geometria própria em `src/entities/objects.js`
 * (`caixaDaguaParts`); a definição segue o padrão da tenda
 * (PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const caixaDagua = {
  id: "caixa-dagua",
  label: "Caixa-d'água",
  category: "utilidade",
  color: "#33507a",
  height: 6,
  geometry: "point",
  hint: "Caixa-d'água: clique no mapa para colocar.",
};

export default caixaDagua;
