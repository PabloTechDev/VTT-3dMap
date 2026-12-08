/**
 * Xandre — src/core/rng.js
 * PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 *
 * Gerador pseudoaleatório determinístico, extraído VERBATIM da
 * seção 4 de `mapa3d.js` (`mulberry32`). Mesma semente → mesma
 * sequência, sempre. É ele que mantém as ~590 árvores nos mesmos
 * lugares entre sessões e entre o original e este módulo.
 *
 * Usado pelas árvores agora (PR 2) e pelas estruturas no PR 3
 * (geometria determinística de rochas/prédios, mesma ideia).
 */

"use strict";

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export default mulberry32;
