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
 *   1. `s = v()` → kind (conifer < 0.16, round < 0.88, senão tall).
 *   2. `lowerH` e `upperH` — 1 `v()` cada.
 *   3. `tone` — 1 `v()`.
 *   4. `rot` — 1 `v()`; `ox`, `oy` — 1 `v()` cada.
 *   5. Os três `ring()` (trunk, lower, upper): 8 vértices cada, e
 *      cada vértice consome 2 `v()` (jitter de ângulo e de raio).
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
 * Árvore low-poly com 3 polígonos (tronco + copa baixa + copa alta), como antes,
 * mas agora cada uma sorteia uma "espécie" (conifer, redonda, alta, larga) e tem
 * vértices irregulares, copa deslocada e variação de tom. Retorna peças em metros.
 *
 * ATENÇÃO — a ordem dos `v()` abaixo é a regra de ouro (ver cabeçalho):
 * kind → lowerH → upperH → tone → rot → ox → oy → 3× ring() de 8 vértices.
 */
export function treeParts(p, v, sx = 1, sy = 1) {
  // Variedade SUAVE: quase todas as árvores seguem o mesmo padrão (copa redonda),
  // com poucas variações discretas de espécie, tamanho, tom e forma.
  const s = v();
  const kind = s < 0.16 ? "conifer" : s < 0.88 ? "round" : "tall";
  let { trunkH, lowerH, upperH, trunkR, lowerR, upperR } = p;
  let lowC = p.lowerColor,
    upC = p.upperColor;
  if (kind === "conifer") {
    lowerR *= 0.9;
    upperR = lowerR * 0.5;
    upperH *= 1.08;
    lowC = shade(lowC, 0.9);
    upC = shade(upC, 0.92);
  } else if (kind === "tall") {
    lowerR *= 0.92;
    upperR = lowerR * 0.7;
    lowerH *= 1.06;
    upperH *= 1.1;
    trunkH *= 1.08;
  }
  lowerH = Math.max(lowerH * (0.97 + v() * 0.06), trunkH + 3);
  upperH = Math.max(upperH * (0.97 + v() * 0.06), lowerH + 2.5);
  const tone = 0.95 + v() * 0.1;
  lowC = shade(lowC, tone);
  upC = shade(upC, tone);
  const rot = v() * Math.PI;
  const ox = (v() - 0.5) * lowerR * 0.2,
    oy = (v() - 0.5) * lowerR * 0.2;
  const ring = (r, off, cx, cy, jit) => {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = off + (i * Math.PI) / 4 + (v() - 0.5) * 0.12;
      const rr = r * (1 - jit + v() * 2 * jit);
      pts.push([(cx + Math.cos(a) * rr) * sx, (cy + Math.sin(a) * rr) * sy]);
    }
    return pts;
  };
  const parts = [
    { role: "trunk", pts: ring(trunkR, rot, 0, 0, 0.05), base: 0, height: trunkH, color: p.trunkColor },
    { role: "lower", pts: ring(lowerR, rot + 0.2, 0, 0, 0.09), base: trunkH, height: lowerH, color: lowC },
    { role: "upper", pts: ring(upperR, rot + 0.45, ox, oy, 0.09), base: lowerH - 1.2, height: upperH, color: upC },
  ];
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
    for (const part of treeParts(p, v)) {
      const ring = part.pts.map(([u, w]) => [
        lng + u / METERS_PER_DEG_LON,
        lat + w / METERS_PER_DEG_LAT,
      ]);
      ring.push(ring[0]);
      (part.role === "trunk" ? trunks : part.role === "lower" ? lower : upper).push({
        type: "Feature",
        properties: { base: part.base, height: part.height, color: part.color },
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
        fitH: 33, // mantém a altura original dos marcos
      },
      mulberry32(LANDMARK_SEED_BASE + i * LANDMARK_SEED_STEP),
    );
  });
  const fc = (features) => ({ type: "FeatureCollection", features });
  return { trunks: fc(trunks), lower: fc(lower), upper: fc(upper) };
}

export default generateTrees;
