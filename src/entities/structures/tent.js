/**
 * Xandre — src/entities/structures/tent.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * A tenda é a prova da arquitetura: ela existe SÓ neste
 * arquivo. Nada em `src/entities/specs.js`,
 * `src/entities/objects.js` ou `src/ui/build.js` precisou
 * mudar para ela aparecer na UI de construção — o registro a
 * entrega a todos eles (ver `tests/structures.test.mjs`).
 *
 * Para criar uma estrutura, copie este arquivo, mude os
 * valores e importe-o em `src/entities/structures/index.js`
 * (1 linha). O passo a passo está em
 * `docs/COMO-CRIAR-UMA-ESTRUTURA.md`.
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const tent = {
  id: "tent",
  label: "Tenda",
  category: "abrigo",
  color: "#b59a6a",
  height: 2.6,
  geometry: "point",
  hint: "Tenda: clique no mapa para colocar.",
};

export default tent;
