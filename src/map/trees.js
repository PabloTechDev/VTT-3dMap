/**
 * Xandre — src/map/trees.js
 * PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 *
 * Árvores low-poly, extraídas da seção 4 de `mapa3d.js`
 * (linhas 617–907). Nenhuma fórmula, cor, zona ou semente mudou.
 *
 * ========================================================================
 * REGRA DE OURO — ORDEM DAS CHAMADAS DE rand() (INVIOLÁVEL)
 * ========================================================================
 * A ordem das chamadas de `rand()` em `generateTrees()` e de `v()` em
 * `treeParts()` NÃO pode mudar — nem uma chamada a mais, nem uma a
 * menos — ou todas as ~590 árvores mudam de lugar.
 *
 * `generateTrees()`, por tentativa aceita (depois de `placed.push`):
 *   1. lng, lat — 2 chamadas, no início de CADA tentativa, mesmo as
 *      descartadas por exclusão/floresta/distância.
 *   2. trunkH, lowerH, upperH, trunkR, lowerR, upperR, angle,
 *      trunkColor, lowerColor, upperColor — 10 chamadas, NESTA ordem,
 *      mesmo que a árvore caia fora dos limites novos (`inNewBounds`)
 *      e seja descartada depois.
 *   3. Só DEPOIS disso vem o 2º RNG, `v = mulberry32(...)` semeado
 *      pelas coordenadas. A variedade (espécie, tom, rotação,
 *      irregularidade) consome SÓ o `v`, nunca o `rand` principal.
 *
 * `treeParts(p, v, sx, sy)`, por árvore, NESTA ordem:
 *   1. `s = v()` → variante PR 57 (5 silhuetas, ver
 *      `pickTreeVariant`; `p.variant` válido — inclusive os
 *      nomes antigos do PR 54, remapeados — sobrescreve o
 *      sorteio, mas o `v()` é consumido do mesmo jeito).
 *   2. `lowerH` e `upperH` — 1 `v()` cada.
 *   3. `tone` — 1 `v()`.
 *   4. `rot` — 1 `v()`; `ox`, `oy` — 1 `v()` cada.
 *   5. Os três `ring()` (trunk, lower, upper): 8/7/7 vértices, e
 *      cada vértice consome 2 `v()` (jitter de ângulo e de raio).
 *      O anel do tronco principal NÃO muda de raio nem de centro
 *      em nenhuma variante (só a altura do tronco muda).
 *   6. PR 57: só DEPOIS dos anéis principais vêm os `v()` dos
 *      troncos inclinados e das copinhas — o tronco principal
 *      (anel, posição) sai idêntico ao de antes; nenhuma árvore
 *      do cenário base se move (prova: hash dos centros dos
 *      troncos principais em tests/map.test.mjs).
 *
 * Por isso as constantes de zona/cores vivem no topo deste módulo
 * (eram locais de `generateTrees()` no original) e `isExcluded()`
 * foi içada para função exportada: os VALORES são idênticos, só a
 * visibilidade mudou, para os testes poderem conferir as exclusões
 * sem duplicar os números. A sequência de `rand()` não é afetada.
 *
 * `shade()` NÃO é da seção 4: ela vive na seção 5a do original
 * (linha 1038) e `treeParts()` a usa para escurecer as copas. Foi
 * copiada VERBATIM para cá porque sem ela `treeParts()` não roda
 * sozinha; o PR 3 (`entities/structures.js`) deve importar `shade`
 * daqui, e NÃO duplicá-la.
 *
 * O que NÃO está aqui (e por quê): `swayTrees` / `applyWind` /
 * `swayProps` / `windModel` dependem do mapa MapLibre inicializado
 * (seções 9/10) — ficam para o PR de init do mapa. Ver docs/PR2.md.
 */

"use strict";

import { METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../config/constants.js";
import { createGeo } from "../core/geo.js";
import { getRegion } from "../config/regions.js";
import { clamp } from "../core/utils.js";
import { mulberry32 } from "../core/rng.js";

/** Semente do sorteio principal — as árvores continuam nos mesmos lugares. */
export const TREE_SEED = 19870101;
/** Quantidade-alvo de árvores geradas (fora os 4 marcos). */
export const TREE_TARGET = 590;
export const TREE_MAX_ATTEMPTS = 8500;
/** Distância mínima entre árvores: 36 m. */
export const TREE_MIN_DIST_M = 36;

export const FOREST_ZONES = [
  [
    [-46.628, -23.6362],
    [-46.614, -23.636],
    [-46.6115, -23.6425],
    [-46.613, -23.6485],
    [-46.6215, -23.6485],
    [-46.6262, -23.6445],
  ],
  [
    [-46.63, -23.6502],
    [-46.6212, -23.6508],
    [-46.6162, -23.6545],
    [-46.6165, -23.6612],
    [-46.6228, -23.6635],
    [-46.6238, -23.671],
    [-46.6278, -23.6768],
    [-46.6312, -23.674],
    [-46.631, -23.6575],
  ],
  [
    [-46.6195, -23.6485],
    [-46.6115, -23.6488],
    [-46.6112, -23.6562],
    [-46.6152, -23.6598],
    [-46.6195, -23.6552],
  ],
  [
    [-46.6345, -23.6685],
    [-46.6318, -23.6685],
    [-46.6315, -23.676],
    [-46.6348, -23.6755],
  ],
  [
    [-46.6112, -23.638],
    [-46.6065, -23.6385],
    [-46.6068, -23.6445],
    [-46.611, -23.644],
  ],
];

export const LOWER_GREENS = ["#14532d", "#166534", "#15803d", "#1b5e36", "#1e6b3a"];
export const UPPER_GREENS = ["#16a34a", "#22c55e", "#2e8b57", "#26a65b", "#34d399"];
export const TRUNK_BROWNS = ["#5c3a21", "#6b4226", "#4e311c"];

/**
 * PR 57 — as 5 variantes da árvore comum (o tipo `tree` do
 * registro; palmeira/mato continuam tipos próprios). Refaz o
 * PR 54: os galhos de face quadrada (retângulo extrudado em pé)
 * saíram; no lugar, 1–3 troncos cilíndricos — o principal e
 * tronquinhos inclinados saindo dele, cada um terminando numa
 * copinha arredondada. A variante é só silhueta: cor continua
 * vindo de `lowerColor`/`upperColor` (cenário base) ou da cor
 * editável do objeto (colocada).
 * - "ramificada": o desenho do Pablo — tronco central estica
 *   com a copa principal em camadas, um tronquinho inclinado
 *   para um lado com copinha, outro para a frente/outro lado
 *   com outra copinha (alturas assimétricas). 9 peças.
 * - "frondosa": a grande que ficou legal, refinada — 2
 *   troncos inclinados opostos, copa larga e achatada
 *   com 2 copinhas laterais. 8 peças.
 * - "esguia": tipo ipê — tronco alto, 1 tronquinho inclinado,
 *   copa estreita e alta com topo e copinha. 7 peças.
 * - "torta": inclinada forte para um lado — 1
 *   tronquinho bem inclinado, copa principal deslocada para o
 *   mesmo lado, com topo e copinha. 7 peças.
 * - "jovem": árvore jovem — 1 tronco só, copa redonda pequena
 *   em camadas com topo. 4 peças.
 */
export const TREE_VARIANTS = ["ramificada", "frondosa", "esguia", "torta", "jovem"];

/**
 * Sorteio da variante ao plantar (pode repetir): ramificada
 * 30%, frondosa 26%, esguia 16%, torta 14%, jovem 14% —
 * ambiente natural, sem tipo raro demais nem dominante.
 */
export function pickTreeVariant(roll) {
  const r = Number(roll);
  if (!Number.isFinite(r)) return "ramificada";
  return r < 0.3
    ? "ramificada"
    : r < 0.56
      ? "frondosa"
      : r < 0.72
        ? "esguia"
        : r < 0.86
          ? "torta"
          : "jovem";
}

export const isTreeVariant = (v) => TREE_VARIANTS.includes(v);

/**
 * PR 57 — remapeamento das variantes do PR 54 (o campo gravado
 * é string): árvore já plantada/salva com nome antigo vira a
 * silhueta nova mais próxima, deterministicamente, sem mudar
 * de lugar/tamanho/cor. `redonda` (clássica equilibrada) →
 * `ramificada`; `alta` (ipê) → `esguia`; `larga` (figueira) →
 * `frondosa`. O `sanitizeObject` materializa o nome novo, então
 * o próximo save já carrega a variante do PR 57.
 */
export const LEGACY_TREE_VARIANTS = {
  redonda: "ramificada",
  alta: "esguia",
  larga: "frondosa",
};

/** Variante nova válida, ou o remapeamento da antiga, ou null. */
export function normalizeTreeVariant(v) {
  if (isTreeVariant(v)) return v;
  return LEGACY_TREE_VARIANTS[v] || null;
}

/**
 * Variante determinística de uma árvore antiga (save sem o
 * campo `variant`): hash FNV-1a de id + posição. Estável em
 * reload/sync e sem mover/redimensionar a árvore — o
 * `sanitizeObject` materializa o resultado no objeto, então o
 * próximo save já carrega a variante gravada.
 */
export function deriveTreeVariant({ id = "", cx = 0, cy = 0 } = {}) {
  const key = `${id}|${Number(cx).toFixed(6)}|${Number(cy).toFixed(6)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return pickTreeVariant((h % 10000) / 10000);
}

/**
 * Fase do balanço do vento de uma árvore inteira (tronco não
 * balança; as copas compartilham a fase do centro da árvore
 * para balançarem coerentes — PR 54). Mesma fórmula histórica
 * do centro do anel, agora aplicada ao centro da árvore.
 */
export const treeSwayPhase = (lng, lat) =>
  Math.abs(lng * 1e5 * 0.37 + lat * 1e5 * 0.71) % (Math.PI * 2);

/** Marcos arbóreos altos (4), para dar leitura de escala sem lotar a cena. */
export const LANDMARK_TREES = [
  [-46.624, -23.658],
  [-46.617, -23.654],
  [-46.6285, -23.668],
  [-46.6155, -23.6445],
];
export const LANDMARK_SEED_BASE = 777;
export const LANDMARK_SEED_STEP = 31;

export function pointInPolygon(lng, lat, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0],
      yi = polygon[i][1],
      xj = polygon[j][0],
      yj = polygon[j][1];
    if (
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi
    )
      inside = !inside;
  }
  return inside;
}

export function octagonRing(lng, lat, radiusM, angleOffset = 0) {
  const ring = [];
  const dLon = radiusM / METERS_PER_DEG_LON;
  const dLat = radiusM / METERS_PER_DEG_LAT;
  for (let i = 0; i < 8; i++) {
    const a = angleOffset + (i * Math.PI) / 4;
    ring.push([lng + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]);
  }
  ring.push(ring[0]);
  return ring;
}

export function circlePolygon(lng, lat, radiusM, steps = 64) {
  const ring = [];
  const dLon = radiusM / METERS_PER_DEG_LON;
  const dLat = radiusM / METERS_PER_DEG_LAT;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    ring.push([lng + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]);
  }
  return [ring];
}

/**
 * Clareia/escurece uma cor hex por um fator.
 * Original: seção 5a, linha 1038 de `mapa3d.js` — copiada VERBATIM
 * para cá porque `treeParts()` depende dela (ver cabeçalho).
 */
export function shade(hex, f) {
  const n = parseInt(String(hex).slice(1), 16);
  if (!Number.isFinite(n)) return hex;
  const ch = (v) => clamp(Math.round(v * f), 0, 255);
  const r = ch((n >> 16) & 255),
    g = ch((n >> 8) & 255),
    b = ch(n & 255);
  return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

/** Áreas sem árvore: 2 retângulos, a diagonal da Av. Estéfano e o círculo do lago. */
export function isExcluded(lng, lat) {
  if (
    lng >= -46.6326 &&
    lng <= -46.6258 &&
    lat >= -23.6503 &&
    lat <= -23.6416
  )
    return true;
  if (
    lng >= -46.6218 &&
    lng <= -46.6188 &&
    lat >= -23.6516 &&
    lat <= -23.6494
  )
    return true;
  const estefano = Math.abs(lat + 23.648 + 0.35 * (lng + 46.625));
  if (estefano < 0.00055 && lng > -46.627 && lng < -46.613) return true;
  const dx = (lng + 46.6202) * METERS_PER_DEG_LON;
  const dy = (lat + 23.6525) * METERS_PER_DEG_LAT;
  return Math.hypot(dx, dy) < 110;
}

/**
 * Árvore low-poly de troncos cilíndricos e copa em camadas
 * (PR 57, refazendo o PR 54). Retorna peças em metros:
 * `{ role, pts, base, height, color, sway }` — role é
 * "trunk" (principal) | "lean" (tronquinho inclinado) |
 * "lower" | "upper" (copas) e `sway` é o código de balanço
 * do vento (0 tronco firme, 1 copa baixa, 2 copa alta; ver
 * `src/entities/drawings.js`).
 *
 * SEM galho de face quadrada: o motor extruda o polígono na
 * vertical, então um "galho" retangular vira parede em pé
 * (o defeito do PR 54). O tronquinho inclinado é um cilindro
 * de verdade aproximado em 2 segmentos: anéis redondos (7
 * vértices) cujos centros se deslocam progressivamente com a
 * altura e cujo raio afina — a silhueta inclina, nenhuma face
 * reta larga aparece. Cada tronquinho termina numa copinha
 * arredondada (anel de 6 vértices) que cobre a ponta.
 *
 * As 5 variantes (ver TREE_VARIANTS) têm teto de 9 peças/
 * árvore (o teto do PR 54; média bem menor — performance
 * mobile com centenas de árvores no cenário base):
 * ramificada 9, frondosa 8, esguia 7, torta 7, jovem 4.
 * Os troncos inclinados são firmes (sway 0): no cenário base
 * vão para a fonte estática dos troncos e nas árvores
 * colocadas para a fonte estática de props — o vento só
 * reescreve as copas, menos payload que no PR 54.
 *
 * ATENÇÃO — a ordem dos `v()` é a regra de ouro (ver cabeçalho):
 * variante → lowerH → upperH → tone → rot → ox → oy → 3× ring()
 * principais → troncos inclinados/copinhas. O raio e o centro
 * do anel do tronco principal não mudam em nenhuma variante.
 */
export function treeParts(p, v, sx = 1, sy = 1) {
  const s = v();
  const variant = normalizeTreeVariant(p.variant) || pickTreeVariant(s);
  let { trunkH, lowerH, upperH, trunkR, lowerR, upperR } = p;
  let lowC = p.lowerColor,
    upC = p.upperColor;
  // Deslocamento da copa principal (só a "torta" inclina a copa
  // inteira para o lado do tronquinho). Direção derivada de
  // `rot` mais abaixo, sem consumir `v()` a mais.
  let canopyShift = 0;
  if (variant === "frondosa") {
    // Grande e larga, copa achatada (a legal do PR 54, refinada).
    trunkH *= 1.1;
    lowerR *= 1.16;
    upperR = lowerR * 0.8;
    lowerH *= 0.97;
    upperH = lowerH + (upperH - lowerH) * 0.6;
    lowC = shade(lowC, 0.94);
  } else if (variant === "esguia") {
    // Esguia tipo ipê: tronco alto, copa estreita e alta.
    trunkH *= 1.5;
    lowerR *= 0.74;
    upperR = lowerR * 0.62;
    lowerH *= 1.08;
    upperH *= 1.14;
    lowC = shade(lowC, 0.95);
    upC = shade(upC, 1.05);
  } else if (variant === "torta") {
    // Inclinada forte: copa puxada para um lado.
    trunkH *= 1.05;
    lowerR *= 0.95;
    upperR = lowerR * 0.68;
    canopyShift = 0.18;
  } else if (variant === "jovem") {
    // Jovem: copa pequena e redonda sobre tronco proporcional-
    // mente mais alto; sem tronquinho inclinado.
    trunkH *= 1.3;
    lowerR *= 0.68;
    upperR = lowerR * 0.66;
    lowerH *= 0.92;
    upC = shade(upC, 1.06);
  }
  if (variant === "ramificada") {
    // O desenho do Pablo: o central estica (tronco mais alto,
    // forquilha visível sob a copa), um inclinado para cada lado.
    trunkH *= 1.2;
  }
  lowerH = Math.max(lowerH * (0.97 + v() * 0.06), trunkH + 3);
  upperH = Math.max(upperH * (0.97 + v() * 0.06), lowerH + 2.5);
  const tone = 0.95 + v() * 0.1;
  lowC = shade(lowC, tone);
  upC = shade(upC, tone);
  const rot = v() * Math.PI;
  const ox = (v() - 0.5) * lowerR * 0.2,
    oy = (v() - 0.5) * lowerR * 0.2;
  const ring = (r, off, cx, cy, jit, n = 8) => {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = off + (i * Math.PI * 2) / n + (v() - 0.5) * 0.12;
      const rr = r * (1 - jit + v() * 2 * jit);
      pts.push([(cx + Math.cos(a) * rr) * sx, (cy + Math.sin(a) * rr) * sy]);
    }
    return pts;
  };
  const shiftX = Math.cos(rot + 0.4) * lowerR * canopyShift,
    shiftY = Math.sin(rot + 0.4) * lowerR * canopyShift;
  const trunkPts = ring(trunkR, rot, 0, 0, 0.05);
  const lowerPts = ring(lowerR, rot + 0.2, shiftX, shiftY, 0.09, 7);
  const upperPts = ring(upperR, rot + 0.45, ox + shiftX * 1.3, oy + shiftY * 1.3, 0.09, 7);

  // --- PR 57: troncos inclinados + copinhas (v() só daqui) ---
  const leanColor = shade(p.trunkColor, 0.92);
  const leanTipColor = shade(p.trunkColor, 0.98);
  /**
   * Um tronquinho inclinado com copinha na ponta.
   * `ang`: direção da inclinação; `dist`: distância do centro
   * da copinha ao eixo (fração de lowerR); `copR`: raio da
   * copinha (fração de lowerR); `copBase`/`copTop`: alturas da
   * copinha; `rScale`: grossura do tronquinho.
   * Os 2 segmentos têm centros a 32% e 64% do caminho até a
   * copinha e raios que afinam — cada segmento intersecta o
   * anterior (passo horizontal menor que a soma dos raios nas
   * proporções do jogo), então a silhueta é um cilindro
   * inclinado contínuo, sem parede reta.
   */
  const leanTrunk = (ang, dist, copR, copBase, copTop, rScale = 1, toneF = 1) => {
    const ca = Math.cos(ang),
      sa = Math.sin(ang);
    const d = lowerR * dist;
    const forkH = trunkH * 0.45;
    const seg = (frac, r, base, height, color) => ({
      role: "lean",
      pts: ring(r, rot + ang, ca * d * frac, sa * d * frac, 0.05, 7),
      base,
      height,
      color,
      sway: 0,
    });
    // Raio com piso proporcional ao alcance: mesmo numa copa
    // enorme sobre tronco fino, o passo horizontal entre
    // segmentos continua menor que a soma dos raios — os
    // segmentos sempre se intersectam, nunca flutuam.
    const r1 = Math.max(trunkR * 0.52 * rScale, d * 0.21);
    const r2 = Math.max(trunkR * 0.4 * rScale, d * 0.17);
    return [
      // Alturas com sobreposição vertical garantida entre os
      // segmentos (e o de cima sempre termina mais alto).
      seg(0.32, r1, forkH, trunkH + (copTop - trunkH) * 0.45, leanColor),
      seg(0.64, r2, forkH + (copBase - forkH) * 0.5, copBase + (copTop - copBase) * 0.55, leanTipColor),
      {
        role: "lower",
        pts: ring(lowerR * copR, rot + ang + 0.5, ca * d, sa * d, 0.1, 6),
        base: copBase,
        height: copTop,
        color: shade(lowC, toneF),
        sway: copTop > lowerH ? 2 : 1,
      },
    ];
  };
  const jitAng = () => (v() - 0.5) * 0.45;
  // Alcance das copinhas: centro + raio passa da borda da copa
  // principal (dist + copR > 1) e a base fica na altura da base
  // da copa ou um pouco abaixo — a copinha aparece como nuvem
  // lateral pendurada, nunca enterrada dentro da copa principal.
  let leans = [];
  if (variant === "ramificada") {
    // Um para um lado (copinha mais alta), outro para a
    // frente/outro lado (copinha mais baixa): assimétrico.
    leans = [
      ...leanTrunk(rot + 0.7 + jitAng(), 0.66, 0.42, trunkH + (lowerH - trunkH) * 0.02, lowerH * 0.96, 1, 0.92),
      ...leanTrunk(rot + 0.7 + 2.2 + jitAng(), 0.62, 0.4, trunkH - (lowerH - trunkH) * 0.06, lowerH * 0.86, 0.92, 1.06),
    ];
  } else if (variant === "frondosa") {
    // Dois opostos, copinhas grandes e baixas: copa em nuvens.
    leans = [
      ...leanTrunk(rot + 0.6 + jitAng(), 0.62, 0.44, trunkH - (lowerH - trunkH) * 0.04, lowerH, 1.05, 0.9),
      ...leanTrunk(rot + 0.6 + Math.PI + jitAng(), 0.62, 0.44, trunkH + (lowerH - trunkH) * 0.02, lowerH * 0.94, 1.05, 1.06),
    ];
  } else if (variant === "esguia") {
    leans = leanTrunk(rot + 0.9 + jitAng(), 0.7, 0.45, trunkH + (lowerH - trunkH) * 0.25, lowerH * 1.05, 0.9, 0.94);
  } else if (variant === "torta") {
    // Inclinação forte na mesma direção do deslocamento da copa.
    leans = leanTrunk(rot + 0.4 + jitAng() * 0.5, 0.72, 0.44, trunkH, lowerH * 0.95, 1.15, 0.92);
  }
  // "jovem": nenhum tronquinho — 1 tronco só.

  const parts = [
    { role: "trunk", pts: trunkPts, base: 0, height: trunkH, color: p.trunkColor, sway: 0 },
    ...leans.filter((q) => q.role === "lean"),
    { role: "lower", pts: lowerPts, base: trunkH, height: lowerH, color: lowC, sway: 1 },
    ...leans.filter((q) => q.role === "lower"),
  ];
  if (variant !== "frondosa") {
    // Copa alta em camada; a frondosa fica achatada de propósito
    // (o volume vem das copinhas laterais).
    parts.push({ role: "upper", pts: upperPts, base: lowerH - 1.2, height: upperH, color: upC, sway: 2 });
  }
  if (variant === "esguia" || variant === "torta" || variant === "jovem") {
    // Topo deslocado: termina em volume, não em tampa plana.
    parts.push({
      role: "upper",
      pts: ring(upperR * 0.55, rot + 0.8, ox * 1.6 + shiftX * 1.5, oy * 1.6 + shiftY * 1.5, 0.1, 6),
      base: upperH - (upperH - lowerH) * 0.45,
      height: upperH,
      color: shade(upC, 1.1),
      sway: 2,
    });
  }
  if (p.fitH) {
    // Escala para a altura editável pelo topo REAL da variante
    // (a frondosa achatada termina na copa baixa/copinhas).
    const topH = Math.max(...parts.map((q) => q.height));
    const k = p.fitH / topH;
    parts.forEach((q) => {
      q.base *= k;
      q.height *= k;
    });
  }
  return parts;
}

/**
 * Gera as árvores da região. Retorna `{ trunks, lower, upper }` como
 * FeatureCollections — o mesmo formato que a seção 10 (`map.js`)
 * entrega às fontes `trees-*` do MapLibre.
 *
 * @param {object} [opts]
 * @param {object} [opts.geo] — `createGeo(region)` (PR 1). Default: Diadema.
 * @param {object} [opts.region] — região (PR 1). Default: a região do `geo`.
 *
 * A geração usa a área ANTIGA para manter exatamente as mesmas árvores;
 * as que caem fora da área nova são descartadas no final.
 */
export function generateTrees(opts = {}) {
  const geo = opts.geo || createGeo(getRegion("diadema"));
  const region = opts.region || geo.region;
  const bounds = geo.bounds;
  const rand = mulberry32(TREE_SEED);
  // A geração usa a área ANTIGA para manter exatamente as mesmas árvores;
  // as que caem fora da área nova são descartadas no final.
  const old = region.oldGrid;

  const trunks = [],
    lower = [],
    upper = [],
    placed = [];
  const TARGET = TREE_TARGET,
    MAX_ATTEMPTS = TREE_MAX_ATTEMPTS;
  const MIN_DIST_SQ = Math.pow(TREE_MIN_DIST_M / METERS_PER_DEG_LAT, 2);
  const inNewBounds = (lng, lat) =>
    lng > bounds.west + 0.0003 &&
    lng < bounds.east - 0.0003 &&
    lat > bounds.south + 0.0003 &&
    lat < bounds.north - 0.0003;

  const pushTree = (lng, lat, p, v) => {
    // PR 54/57: fase única por árvore (copas coerentes). PR 57:
    // troncos inclinados são firmes e vão para a fonte estática
    // dos troncos (base > 0 distingue do tronco principal, que
    // nasce no chão) — sem fonte/camada nova, o tick de vento
    // escreve as mesmas 2 fontes de copa, com menos payload
    // que no PR 54 (portão de zoom do PR 42 intacto).
    const phase = Math.round(treeSwayPhase(lng, lat) * 1e3) / 1e3;
    // PR 54 (performance): coordenadas a 7 casas (~1 cm) e
    // alturas a 1 casa — o GeoJSON reescrito pelo vento a cada
    // tick fica bem menor que com doubles cheios, sem mover
    // nenhuma árvore de forma visível/mensurável no jogo.
    const r7 = (x) => Math.round(x * 1e7) / 1e7;
    const r2 = (x) => Math.round(x * 10) / 10;
    for (const part of treeParts(p, v)) {
      const ring = part.pts.map(([u, w]) => [
        r7(lng + u / METERS_PER_DEG_LON),
        r7(lat + w / METERS_PER_DEG_LAT),
      ]);
      ring.push(ring[0]);
      const properties = { base: r2(part.base), height: r2(part.height), color: part.color, phase };
      (part.role === "trunk" || part.role === "lean" ? trunks : part.role === "upper" ? upper : lower).push({
        type: "Feature",
        properties,
        geometry: { type: "Polygon", coordinates: [ring] },
      });
    }
  };

  for (
    let attempt = 0;
    attempt < MAX_ATTEMPTS && placed.length < TARGET;
    attempt++
  ) {
    const lng = old.west + 0.002 + rand() * (old.east - old.west - 0.004);
    const lat = old.south + 0.005 + rand() * (old.north - old.south - 0.006);

    if (isExcluded(lng, lat)) continue;
    let inForest = false;
    for (const z of FOREST_ZONES) {
      if (pointInPolygon(lng, lat, z)) {
        inForest = true;
        break;
      }
    }
    if (!inForest) continue;

    let tooClose = false;
    for (const p of placed) {
      const dx = lng - p[0],
        dy = lat - p[1];
      if (dx * dx + dy * dy < MIN_DIST_SQ) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    placed.push([lng, lat]);

    const trunkH = 4 + rand() * 2.2;
    const lowerH = 11 + rand() * 5.2;
    const upperBase = lowerH - 1.2;
    const upperH = Math.max(lowerH + 3.5, 15 + rand() * 7.0);
    const trunkR = 1.7 + rand() * 0.7;
    const lowerR = 7.5 + rand() * 4.5;
    const upperR = lowerR * (0.56 + rand() * 0.14);
    const angle = rand() * Math.PI;
    const trunkColor = TRUNK_BROWNS[Math.floor(rand() * TRUNK_BROWNS.length)];
    const lowerColor = LOWER_GREENS[Math.floor(rand() * LOWER_GREENS.length)];
    const upperColor = UPPER_GREENS[Math.floor(rand() * UPPER_GREENS.length)];

    if (!inNewBounds(lng, lat)) continue;

    // As posições e as medidas-base continuam saindo da mesma sequência de números
    // (assim nenhuma árvore muda de lugar); a variedade vem de um 2º sorteio.
    const v = mulberry32(
      (Math.floor((lng + 180) * 1e6) ^ Math.floor((lat + 90) * 7e6)) >>> 0,
    );
    pushTree(
      lng,
      lat,
      { trunkH, lowerH, upperH, trunkR, lowerR, upperR, trunkColor, lowerColor, upperColor },
      v,
    );
  }

  // Poucos marcos arbóreos altos, para dar leitura de escala sem lotar a cena.
  LANDMARK_TREES.forEach(([lng, lat], i) => {
    pushTree(
      lng,
      lat,
      {
        trunkH: 7, lowerH: 22, upperH: 33, trunkR: 3.2, lowerR: 15, upperR: 8.5,
        trunkColor: "#4e311c", lowerColor: "#14532d", upperColor: "#22c55e",
        variant: "frondosa", // marco grande, copa cheia (PR 57)
        fitH: 33, // mantém a altura original dos marcos
      },
      mulberry32(LANDMARK_SEED_BASE + i * LANDMARK_SEED_STEP),
    );
  });
  const fc = (features) => ({ type: "FeatureCollection", features });
  return { trunks: fc(trunks), lower: fc(lower), upper: fc(upper) };
}

export default generateTrees;
