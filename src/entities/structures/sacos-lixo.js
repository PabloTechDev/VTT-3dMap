/**
 * Xandre — src/entities/structures/sacos-lixo.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Sacos de lixo: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const sacosLixo = {
  id: "sacos-lixo",
  label: "Sacos de lixo",
  category: "utilidade",
  color: "#23232a",
  height: 1.0,
  geometry: "point",
  hint: "Sacos de lixo: clique no mapa para colocar o montinho (beco, coleta).",
};

export default sacosLixo;
