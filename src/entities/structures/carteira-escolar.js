/**
 * Xandre — src/entities/structures/carteira-escolar.js
 * PR 29 (modo de edição de interiores — mobiliário)
 *
 * Carteira escolar (mesa + cadeira num só desenho): móvel de
 * interior. Geometria própria em `src/entities/objects.js`
 * (`carteiraEscolarParts`); a definição segue o padrão da
 * tenda (PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const carteiraEscolar = {
  id: "carteira-escolar",
  label: "Carteira escolar",
  category: "utilidade",
  color: "#8a6a4a",
  height: 1.1,
  geometry: "point",
  hint: "Carteira escolar: clique no mapa para colocar.",
};

export default carteiraEscolar;
