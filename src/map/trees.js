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
 *   1. `s = v()` → variante PR 54 (redonda < 0.5, alta < 0.75,
 *      senão larga; `p.variant` válido sobrescreve o sorteio,
 *      mas o `v()` é consumido do mesmo jeito).
 *   2. `lowerH` e `upperH` — 1 `v()` cada.
 *   3. `tone` — 1 `v()`.
 *   4. `rot` — 1 `v()`; `ox`, `oy` — 1 `v()` cada.
 *   5. Os três `ring()` (trunk, lower, upper): 8 vértices cada, e
 *      cada vértice consome 2 `v()` (jitter de ângulo e de raio).
 *   6. PR 54: só DEPOIS dos anéis principais vêm os `v()` dos
 *      galhos e dos volumes extras da copa — o tronco (anel,
 *      posição) sai idêntico ao de antes; nenhuma árvore do
 *      cenário base se move (prova: hash dos centros dos
 *      troncos em tests/map.test.mjs).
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
 * PR 54 — as 3 variantes da árvore comum (o tipo `tree` do
 * registro; palmeira/mato continuam tipos próprios). A variante
 * é só silhueta: cor continua vindo de `lowerColor`/`upperColor`
 * (cenário base) ou da cor editável do objeto (colocada).
 * - "redonda": clássica — tronco médio, galhos em leque, copa
 *   redonda em camadas com volumes laterais e topo.
 * - "alta": esguia tipo ipê — tronco mais alto, copa estreita
 *   e alta, galhos longos subindo.
 * - "larga": tipo figueira — tronco curto, galhos espalhados,
 *   copa larga e achatada.
 */
export const TREE_VARIANTS = ["redonda", "alta", "larga"];

/** Sorteio da variante: redonda 50%, alta 25%, larga 25% (ambiente natural). */
export function pickTreeVariant(roll) {
  const r = Number(roll);
  if (!Number.isFinite(r)) return "redonda";
  return r < 0.5 ? "redonda" : r < 0.75 ? "alta" : "larga";
}

export const isTreeVariant = (v) => TREE_VARIANTS.includes(v);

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
 * balança; galhos/copa compartilham a fase do centro da árvore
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
 * Árvore low-poly com tronco, galhos saindo do tronco e copa
 * com volume em camadas (PR 54). Retorna peças em metros:
 * `{ role, pts, base, height, color, sway }` — role é
 * "trunk" | "branch" | "lower" | "upper" e `sway` é o código
 * de balanço do vento (0 tronco parado, 5 galho, 1 copa baixa,
 * 2 copa alta; ver `src/entities/drawings.js`).
 *
 * As 3 variantes (ver TREE_VARIANTS) têm silhuetas distintas
 * com teto de 9 peças/árvore (performance mobile — centenas de
 * árvores no cenário base): redonda 9, alta 8, larga 8.
 *
 * ATENÇÃO — a ordem dos `v()` é a regra de ouro (ver cabeçalho):
 * variante → lowerH → upperH → tone → rot → ox → oy → 3× ring()
 * principais → galhos/volumes extras. O anel do tronco sai
 * idêntico ao pré-PR54 (mesma posição no cenário base).
 */
export function treeParts(p, v, sx = 1, sy = 1) {
  const s = v();
  const variant = isTreeVariant(p.variant) ? p.variant : pickTreeVariant(s);
  let { trunkH, lowerH, upperH, trunkR, lowerR, upperR } = p;
  let lowC = p.lowerColor,
    upC = p.upperColor;
  if (variant === "alta") {
    // Esguia tipo ipê: tronco alto, copa estreita e alta.
    trunkH *= 1.35;
    lowerR *= 0.74;
    upperR = lowerR * 0.62;
    lowerH *= 1.08;
    upperH *= 1.14;
    lowC = shade(lowC, 0.95);
    upC = shade(upC, 1.05);
  } else if (variant === "larga") {
    // Tipo figueira: tronco curto, copa larga e achatada.
    trunkH *= 0.82;
    lowerR *= 1.18;
    upperR = lowerR * 0.82;
    lowerH *= 0.96;
    upperH = lowerH + (upperH - lowerH) * 0.55;
    lowC = shade(lowC, 0.92);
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
  const trunkPts = ring(trunkR, rot, 0, 0, 0.05);
  const lowerPts = ring(lowerR, rot + 0.2, 0, 0, 0.09, 7);
  const upperPts = ring(upperR, rot + 0.45, ox, oy, 0.09, 7);

  // --- PR 54: galhos + volumes extras (v() só daqui em diante) ---
  const branchColor = shade(p.trunkColor, 0.9);
  const branchCount = 3;
  const branchLen = variant === "alta" ? 0.95 : variant === "larga" ? 0.92 : 0.78;
  const branchTop =
    variant === "alta" ? upperH * 0.82 : variant === "larga" ? lowerH * 0.98 : lowerH * 0.92;
  const branches = [];
  for (let i = 0; i < branchCount; i++) {
    const ang = rot + (i * Math.PI * 2) / branchCount + (v() - 0.5) * 0.5;
    const r1 = lowerR * branchLen * (0.85 + v() * 0.3);
    const r0 = trunkR * 0.3;
    const w = Math.max(0.35, trunkR * 0.42) / 2;
    const ca = Math.cos(ang),
      sa = Math.sin(ang);
    const px = -sa * w,
      py = ca * w;
    const base = trunkH * (0.72 + v() * 0.15);
    branches.push({
      role: "branch",
      pts: [
        [(ca * r0 + px) * sx, (sa * r0 + py) * sy],
        [(ca * r1 + px * 0.6) * sx, (sa * r1 + py * 0.6) * sy],
        [(ca * r1 - px * 0.6) * sx, (sa * r1 - py * 0.6) * sy],
        [(ca * r0 - px) * sx, (sa * r0 - py) * sy],
      ],
      base,
      height: Math.max(branchTop, base + 0.5),
      color: branchColor,
      sway: 5,
    });
  }
  // Volumes laterais da copa baixa: quebram o cone único e dão
  // a leitura de copa "em nuvens" de cada variante.
  const sideCount = variant === "alta" ? 1 : 2;
  const sides = [];
  for (let i = 0; i < sideCount; i++) {
    const ang = rot + 0.9 + i * 2.4 + (v() - 0.5) * 0.6;
    const dist = lowerR * 0.58;
    const r = lowerR * (0.42 + v() * 0.1);
    sides.push({
      role: "lower",
      pts: ring(r, rot + i, Math.cos(ang) * dist, Math.sin(ang) * dist, 0.1, 6),
      base: trunkH + (lowerH - trunkH) * 0.25,
      height: lowerH * (0.96 + v() * 0.08),
      color: shade(lowC, i % 2 ? 1.06 : 0.9),
      sway: 1,
    });
  }
  const parts = [
    { role: "trunk", pts: trunkPts, base: 0, height: trunkH, color: p.trunkColor, sway: 0 },
    ...branches,
    { role: "lower", pts: lowerPts, base: trunkH, height: lowerH, color: lowC, sway: 1 },
    ...sides,
    { role: "upper", pts: upperPts, base: lowerH - 1.2, height: upperH, color: upC, sway: 2 },
  ];
  if (variant !== "larga") {
    // Topo deslocado: a copa redonda/alta termina em volume,
    // não em tampa plana. A larga fica achatada de propósito.
    parts.push({
      role: "upper",
      pts: ring(upperR * 0.55, rot + 0.8, ox * 1.6, oy * 1.6, 0.1, 6),
      base: upperH - (upperH - lowerH) * 0.45,
      height: upperH,
      color: shade(upC, 1.1),
      sway: 2,
    });
  }
  if (p.fitH) {
    const k = p.fitH / upperH;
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
    // PR 54: fase única por árvore (galhos/copa coerentes) e
    // galhos na fonte da copa baixa com amplitude menor — sem
    // fonte/camada nova, o tick de vento escreve as mesmas 2
    // fontes de sempre (portão de zoom do PR 42 intacto).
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
      if (part.role === "branch") properties.amp = 0.45;
      (part.role === "trunk" ? trunks : part.role === "upper" ? upper : lower).push({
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
        variant: "redonda", // marco clássico, copa cheia (PR 54)
        fitH: 33, // mantém a altura original dos marcos
      },
      mulberry32(LANDMARK_SEED_BASE + i * LANDMARK_SEED_STEP),
    );
  });
  const fc = (features) => ({ type: "FeatureCollection", features });
  return { trunks: fc(trunks), lower: fc(lower), upper: fc(upper) };
}

export default generateTrees;
