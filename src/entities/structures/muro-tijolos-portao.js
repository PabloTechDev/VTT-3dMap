/**
 * Xandre — src/entities/structures/muro-tijolos-portao.js
 * PR 59 (lote de estruturas + céu/câmera)
 *
 * Muro de tijolos com portão: definição do registro (padrão da tenda, PR 14).
 * Geometria própria em `src/entities/objects.js`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const muroTijolosPortao = {
  id: "muro-tijolos-portao",
  label: "Muro de tijolos com portão",
  category: "construcao",
  color: "#a8503c",
  height: 2.4,
  geometry: "point",
  hint: "Muro de tijolos com portão: clique no mapa para colocar um trecho (repita para fechar o lote).",
};

export default muroTijolosPortao;
