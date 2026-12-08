/**
 * Xandre — src/core/utils.js
 * PR 1 (Config + Geo + Estado + Store)
 *
 * Utilitários puros da seção 2 de `mapa3d.js`, copiados VERBATIM
 * (só a exportação mudou). Nenhum deles depende do mapa.
 *
 * Nota sobre `$`: no original era `(id) => document.getElementById(id)`.
 * Aqui ela devolve `null` quando não há `document` (Node/testes),
 * em vez de lançar ReferenceError na importação. No navegador o
 * comportamento é idêntico ao original.
 */

"use strict";

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const $ = (id) =>
  typeof document !== "undefined" ? document.getElementById(id) : null;

export const ic = (name, cls = "") =>
  `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

export const escapeHTML = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const initials = (name) =>
  (String(name)
    .trim()
    .match(/\p{L}|\p{N}/u) || ["?"])[0].toUpperCase();

export function validImage(src) {
  return (
    typeof src === "string" &&
    src.length < 1500000 &&
    (/^data:image\//.test(src) || /^https?:\/\//i.test(src))
  );
}
