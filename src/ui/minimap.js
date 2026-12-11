/**
 * Xandre — src/ui/minimap.js
 * PR 5 (UI de construção/edição + Seção 9)
 *
 * Minimapa, extraído VERBATIM da seção 9 de `mapa3d.js`
 * (linhas 4230–4269): `drawMinimap`.
 *
 * O que era global virou argumento/closure de
 * `createMinimap({ state, geo, runtime, hooks })`:
 * - O canvas `#minimap` passa por `hooks.canvas` (ou
 *   `hooks.getEl`, default: `$`); sem canvas, não faz nada.
 * - Os limites da câmera passam por `hooks.map`/`runtime.map`
 *   (só se `map` existir e tiver `getBounds`, como no original).
 * - PR 34: a paleta acompanha o tema da interface (tokens de
 *   `styles/tokens.css` lidos em tempo de desenho: fundo
 *   `--panel`, área explorada `--line-strong`, moldura da
 *   vista `--accent`); sem DOM legível, cai nos valores
 *   escuros dos tokens. Tokens com a cor de cada um, raio 3,
 *   arco de 0 a 7 radianos — como no original.
 * - A amostragem é de 6 em 6 células, e cada célula explorada
 *   desenha um quadrado de 7 células de largura — igual ao
 *   original (não é um erro de conta: o quadrado sobrepõe as
 *   vizinhas para fechar os buracos).
 */

"use strict";

import { $ } from "../core/utils.js";

export function createMinimap({ state, geo, runtime = {}, hooks = {} } = {}) {
  if (!state || !geo) {
    throw new Error("createMinimap({ state, geo }): state e geo são obrigatórios.");
  }
  const getEl = hooks.getEl || $;
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;

  function drawMinimap() {
    const c = hooks.canvas !== undefined ? hooks.canvas : doc || hooks.getEl ? getEl("minimap") : null;
    if (!c || typeof c.getContext !== "function") return;
    const x = c.getContext("2d"),
      w = c.width,
      h = c.height;
    // Paleta do tema (PR 34): lê os tokens da interface; o
    // fallback são os valores escuros de styles/tokens.css.
    const gcs = hooks.getComputedStyle
      || (typeof getComputedStyle === "function" ? getComputedStyle : null);
    const root = doc && doc.body ? doc.body : null;
    const varOf = (name, fallback) => {
      try {
        const v = gcs && root ? gcs(root).getPropertyValue(name).trim() : "";
        return v || fallback;
      } catch {
        return fallback;
      }
    };
    x.fillStyle = varOf("--panel", "#1a1a1a");
    x.fillRect(0, 0, w, h);
    x.fillStyle = varOf("--line-strong", "#4b5563");
    for (let r = 0; r < geo.rows; r += 6)
      for (let q = 0; q < geo.cols; q += 6)
        if (state.explored[geo.cellIndex(q, r)])
          x.fillRect(
            (q / geo.cols) * w,
            (r / geo.rows) * h,
            (7 / geo.cols) * w,
            (7 / geo.rows) * h,
          );
    state.tokens.forEach((t) => {
      x.fillStyle = t.color;
      x.beginPath();
      x.arc((t.col / geo.cols) * w, (t.row / geo.rows) * h, 3, 0, 7);
      x.fill();
    });
    const map = hooks.map || runtime.map;
    if (map) {
      const b = map.getBounds(),
        a = geo.lngLatToCell(b.getWest(), b.getSouth()),
        z = geo.lngLatToCell(b.getEast(), b.getNorth());
      if (a && z) {
        x.strokeStyle = varOf("--accent", "#ffffff");
        x.strokeRect(
          (a.col / geo.cols) * w,
          (a.row / geo.rows) * h,
          ((z.col - a.col) / geo.cols) * w,
          ((z.row - a.row) / geo.rows) * h,
        );
      }
    }
  }

  return { drawMinimap };
}

export default createMinimap;
