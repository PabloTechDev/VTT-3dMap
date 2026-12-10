/**
 * Xandre — src/entities/structures/janela.js
 * PR 29 (modo de edição de interiores — mobiliário)
 *
 * Janela como prop de parede (opção (a) do relatório inv1):
 * moldura + vidro azul, pegada 1,5 × 1,5 m, colocada encostada
 * na parede do interior. Vista de cima, uma janela fina seria
 * quase invisível — virou prop de chão; ver `docs/PR29.md`.
 * Geometria própria em `src/entities/objects.js`
 * (`janelaParts`); a definição segue o padrão da tenda (PR 14).
 */
"use strict";

/** @type {import("./registry.js").StructureDef} */
export const janela = {
  id: "janela",
  label: "Janela",
  category: "utilidade",
  color: "#cfe9ff",
  height: 1.6,
  geometry: "point",
  hint: "Janela: clique no mapa para colocar.",
};

export default janela;
