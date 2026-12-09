/**
 * Xandre — src/entities/structures/ponto-de-onibus.js
 * PR 20 (Modelos 3D refeitos + estruturas novas)
 *
 * Ponto de ônibus: abrigo com cobertura, painel traseiro,
 * banco e postes — cenário urbano de Diadema. Geometria
 * própria em `src/entities/objects.js`
 * (`pontoDeOnibusParts`); a definição segue o padrão da
 * tenda (PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const pontoDeOnibus = {
  id: "ponto-de-onibus",
  label: "Ponto de ônibus",
  category: "utilidade",
  color: "#3f7fb5",
  height: 2.8,
  geometry: "point",
  hint: "Ponto de ônibus: clique no mapa para colocar.",
};

export default pontoDeOnibus;
