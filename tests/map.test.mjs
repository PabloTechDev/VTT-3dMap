/**
 * Xandre — tests/map.test.mjs
 * PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 *
 * Testes Node, sem dependências. Rode com:
 *   node --test tests/map.test.mjs
 *
 * O teste 2 é a prova de determinismo: `generateTrees()` rodado
 * 2× produz exatamente o mesmo JSON (mesmo sha256). O hash
 * esperado está em `TREES_SHA256` — se qualquer número, cor,
 * zona ou ordem de `rand()` mudar, ele muda e o teste quebra.
 * Hash registrado também em docs/PR2.md.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { mulberry32 } from "../src/core/rng.js";
import {
  FOREST_ZONES,
  LANDMARK_TREES,
  pointInPolygon,
  octagonRing,
  circlePolygon,
  shade,
  isExcluded,
  treeParts,
  generateTrees,
} from "../src/map/trees.js";
import {
  EMPTY_FC,
  worldMaskGeoJSON,
  boardFrameGeoJSON,
  gridLinesGeoJSON,
  fogGeoJSON,
  cellPolygon,
} from "../src/map/geojson.js";
import {
  isCellExplored,
  applyFogCircle,
  revealAroundPlayers,
  exploredPercent,
  updateExploredBadge,
  createFog,
} from "../src/map/fog.js";
import { DIADEMA, PLAY_AREA } from "../src/config/regions/diadema.js";

/** sha256 do JSON de `generateTrees()` (Diadema) — ver docs/PR2.md. */
const TREES_SHA256 = "20a3607fb343a9a79a07d07f54a63af67ebc2fa36067a93f37217c51832f391e";
/**
 * PR 54/57: hash dos CENTROS dos troncos principais
 * (coordenadas a 7 casas) — idêntico ao calculado sobre o
 * código pré-PR54 (hash completo antigo d32dfc86...): nem a
 * geometria do PR 54 nem a do PR 57 moveram nenhuma das 588
 * árvores do cenário base. No PR 57 a fonte de troncos também
 * carrega os segmentos inclinados (base > 0); o tronco
 * principal é o que nasce no chão (base === 0).
 */
const TRUNK_CENTERS_SHA256 = "33fc0c9e20bf8e0733b8220b24a21f02235d0b23970da5b29b88a4e8db351bbf";

function makeEnv() {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  return { region, geo, state, runtime };
}

const sha256 = (obj) =>
  createHash("sha256").update(JSON.stringify(obj)).digest("hex");

/** Centro aproximado de um polígono de tronco (anél octogonal em volta da árvore). */
function treeCenter(feature) {
  const ring = feature.geometry.coordinates[0];
  const pts = ring.slice(0, -1);
  let x = 0,
    y = 0;
  for (const [lng, lat] of pts) {
    x += lng;
    y += lat;
  }
  return [x / pts.length, y / pts.length];
}

function distM([lng1, lat1], [lng2, lat2]) {
  const dx = (lng1 - lng2) * 111320 * Math.cos((-23.6575 * Math.PI) / 180);
  const dy = (lat1 - lat2) * 111132;
  return Math.hypot(dx, dy);
}

// ---------------------------------------------------------------------------
// (1) mulberry32 determinístico
// ---------------------------------------------------------------------------
test("mulberry32: mesma semente, mesma sequência; semente diferente, sequência diferente", () => {
  const a = mulberry32(19870101);
  const b = mulberry32(19870101);
  const c = mulberry32(42);
  const seqA = Array.from({ length: 100 }, () => a());
  const seqB = Array.from({ length: 100 }, () => b());
  assert.deepEqual(seqA, seqB);
  assert.notEqual(c(), seqA[0]);
  for (const v of seqA) {
    assert.ok(v >= 0 && v < 1, `valor fora de [0,1): ${v}`);
  }
});

// ---------------------------------------------------------------------------
// (2) generateTrees() é determinístico (hash) e (3) contagem / posição
// ---------------------------------------------------------------------------
test("generateTrees: 2 chamadas produzem exatamente o mesmo resultado (hash igual)", () => {
  const t1 = generateTrees();
  const t2 = generateTrees();
  assert.equal(sha256(t1), sha256(t2));
  assert.equal(JSON.stringify(t1), JSON.stringify(t2));
});

test("generateTrees: hash de determinismo confere com o registrado", () => {
  if (TREES_SHA256 === "TREES_SHA256_PLACEHOLDER") {
    // Hash ainda não registrado — rode, copie o hash impresso e preencha TREES_SHA256.
    return;
  }
  assert.equal(sha256(generateTrees()), TREES_SHA256);
});

test("generateTrees: contagem = 588 (590 colocadas, 2 fora dos limites novos) + 4 marcos já incluídos; todas dentro dos limites e fora das exclusões", () => {
  const { geo } = makeEnv();
  const trees = generateTrees({ geo });
  // TARGET = 590 árvores colocadas, mas as que caem fora de inNewBounds
  // são descartadas DEPOIS do placed.push — no original também: 588.
  // Os 4 marcos entram depois e já estão nesses 588 (584 geradas + 4).
  const expected = 588;
  // PR 57: 1 tronco principal por árvore (base === 0) + os
  // segmentos dos troncos inclinados na mesma fonte estática.
  const mainTrunks = trees.trunks.features.filter((f) => f.properties.base === 0);
  assert.equal(mainTrunks.length, expected);
  assert.ok(trees.trunks.features.length > expected, "segmentos inclinados na fonte de troncos");
  assert.ok(trees.lower.features.length > expected);
  assert.ok(trees.upper.features.length > expected);
  const total =
    trees.trunks.features.length + trees.lower.features.length + trees.upper.features.length;
  assert.ok(total <= expected * 9, `peças demais: ${total}`);
  assert.equal(
    createHash("sha256")
      .update(JSON.stringify(mainTrunks.map(treeCenter)))
      .digest("hex"),
    TRUNK_CENTERS_SHA256,
    "centros dos troncos mudaram — árvore do cenário base se moveu",
  );

  const centers = mainTrunks.map(treeCenter);
  const generated = centers.slice(0, centers.length - LANDMARK_TREES.length);
  const landmarks = centers.slice(centers.length - LANDMARK_TREES.length);
  assert.equal(generated.length, 584);

  for (const [lng, lat] of centers) {
    assert.ok(lng > geo.bounds.west + 0.0003 && lng < geo.bounds.east - 0.0003, `fora dos limites: ${lng}`);
    assert.ok(lat > geo.bounds.south + 0.0003 && lat < geo.bounds.north - 0.0003, `fora dos limites: ${lat}`);
    assert.equal(isExcluded(lng, lat), false, `árvore em área excluída: ${lng},${lat}`);
  }
  // Geradas: dentro de uma zona de floresta. Marcos: perto do ponto marcado.
  for (const [lng, lat] of generated) {
    assert.ok(
      FOREST_ZONES.some((z) => pointInPolygon(lng, lat, z)),
      `árvore gerada fora da floresta: ${lng},${lat}`,
    );
  }
  LANDMARK_TREES.forEach(([lng, lat], i) => {
    assert.ok(distM(landmarks[i], [lng, lat]) < 25, `marco ${i} longe do ponto: ${landmarks[i]}`);
  });
  // Distância mínima entre as geradas (36 m, na métrica original em graus).
  for (let i = 0; i < generated.length; i++) {
    for (let j = i + 1; j < generated.length; j++) {
      const dx = generated[i][0] - generated[j][0];
      const dy = generated[i][1] - generated[j][1];
      assert.ok(
        Math.hypot(dx, dy) >= (36 / 111132) * 0.999,
        `árvores ${i} e ${j} perto demais`,
      );
    }
  }
});

test("generateTrees: com { geo, region } explícitos dá o mesmo que o default (Diadema)", () => {
  const { region, geo } = makeEnv();
  assert.equal(
    JSON.stringify(generateTrees({ geo, region })),
    JSON.stringify(generateTrees()),
  );
});

// ---------------------------------------------------------------------------
// (4) treeParts não toca no rand principal
// ---------------------------------------------------------------------------
test("treeParts: determinístico com a mesma seed; não consome o rand principal", () => {
  const p = {
    trunkH: 5, lowerH: 13, upperH: 19, trunkR: 2, lowerR: 9, upperR: 5.5,
    trunkColor: "#5c3a21", lowerColor: "#14532d", upperColor: "#16a34a",
  };
  const parts1 = treeParts(p, mulberry32(777));
  const parts2 = treeParts(p, mulberry32(777));
  assert.deepEqual(parts1, parts2);
  // PR 57: troncos cilíndricos + copa em camadas (variante
  // sorteada pela seed — qualquer uma das 5, teto de 9 peças,
  // nenhuma peça de 4 vértices/face quadrada).
  assert.ok(parts1.length >= 4 && parts1.length <= 9);
  assert.equal(parts1[0].role, "trunk");
  assert.ok(!parts1.some((q) => q.role === "branch"), "sem galho quadrado do PR 54");
  assert.ok(parts1.every((q) => q.pts.length >= 6), "só anéis arredondados");
  assert.ok(parts1.filter((q) => q.role === "lower").length >= 1);
  assert.equal(parts1[0].pts.length, 8);
  assert.notDeepEqual(treeParts(p, mulberry32(778)), parts1);

  // O rand principal continua de onde parou depois de treeParts().
  const rand = mulberry32(19870101);
  const first = rand();
  treeParts(p, mulberry32(999));
  const second = rand();
  const fresh = mulberry32(19870101);
  assert.equal(first, fresh());
  assert.equal(second, fresh());
});

test("shade e anéis: valores conferidos", () => {
  assert.equal(shade("#ffffff", 0.5), "#808080");
  assert.equal(shade("#14532d", 1), "#14532d");
  assert.equal(shade("não-cor", 0.5), "não-cor");
  assert.equal(octagonRing(-46.62, -23.6575, 10).length, 9); // 8 + fechamento
  assert.equal(circlePolygon(-46.62, -23.6575, 10).length, 1);
  assert.equal(circlePolygon(-46.62, -23.6575, 10)[0].length, 65); // 64 passos + fechamento
});

// ---------------------------------------------------------------------------
// (5) GeoJSON: máscara, moldura, grade
// ---------------------------------------------------------------------------
test("worldMask/boardFrame/gridLines: geometria de Diadema (285x335)", () => {
  const { region, geo } = makeEnv();
  const mask = worldMaskGeoJSON(region);
  assert.equal(mask.features[0].geometry.type, "Polygon");
  assert.equal(mask.features[0].geometry.coordinates.length, 2); // mundo + buraco
  assert.deepEqual(mask.features[0].geometry.coordinates[0][0], [-180, -85]);
  assert.deepEqual(mask.features[0].geometry.coordinates[1], PLAY_AREA);

  const frame = boardFrameGeoJSON(region);
  assert.equal(frame.features[0].geometry.type, "LineString");
  assert.deepEqual(frame.features[0].geometry.coordinates, PLAY_AREA);

  const grid = gridLinesGeoJSON(geo);
  const lines = grid.features[0].geometry.coordinates;
  assert.equal(lines.length, 286 + 336); // (285+1) verticais + (335+1) horizontais
  assert.deepEqual(lines[0], [[geo.bounds.west, geo.bounds.south], [geo.bounds.west, geo.bounds.north]]);
  assert.deepEqual(lines[285], [[geo.bounds.east, geo.bounds.south], [geo.bounds.east, geo.bounds.north]]);
  assert.deepEqual(lines[286], [[geo.bounds.west, geo.bounds.south], [geo.bounds.east, geo.bounds.south]]);
  assert.deepEqual(lines[621], [[geo.bounds.west, geo.bounds.north], [geo.bounds.east, geo.bounds.north]]);

  assert.deepEqual(EMPTY_FC, { type: "FeatureCollection", features: [] });
  const cell = cellPolygon(geo, 0, 0);
  assert.equal(cell.geometry.coordinates[0].length, 5);
  assert.deepEqual(cell.geometry.coordinates[0][0], [geo.bounds.west, geo.bounds.south]);
});

// ---------------------------------------------------------------------------
// (6) fogGeoJSON: faixas horizontais, explorada e poste furam a névoa
// ---------------------------------------------------------------------------
test("fogGeoJSON: tudo inexplorado vira 1 faixa por linha; explorada e poste abrem buraco", () => {
  const { geo, state, runtime } = makeEnv();
  const all = fogGeoJSON({ state, geo, poleLit: runtime.poleLit });
  assert.equal(all.features.length, 335); // 1 faixa por linha

  // Linha 10 toda explorada some.
  for (let c = 0; c < geo.cols; c++) state.explored[geo.cellIndex(c, 10)] = 1;
  assert.equal(fogGeoJSON({ state, geo, poleLit: runtime.poleLit }).features.length, 334);

  // Um poste na linha 0, coluna 5, parte a faixa em duas.
  state.explored.fill(0);
  const poleLit = new Uint8Array(geo.cols * geo.rows);
  poleLit[geo.cellIndex(5, 0)] = 1;
  const split = fogGeoJSON({ state, geo, poleLit });
  assert.equal(split.features.length, 336);
  const row0 = split.features.filter(
    (f) => f.geometry.coordinates[0][0][1] === geo.bounds.south,
  );
  assert.equal(row0.length, 2);
  // Faixa 1: colunas 0–4; faixa 2: colunas 6–284.
  assert.equal(row0[0].geometry.coordinates[0][1][0] - row0[0].geometry.coordinates[0][0][0] > 0, true);
});

// ---------------------------------------------------------------------------
// (7) applyFogCircle
// ---------------------------------------------------------------------------
test("applyFogCircle: raio 0/1/3, fora do grid e raio negativo", () => {
  const { geo, state } = makeEnv();
  assert.equal(applyFogCircle(state, geo, 100, 100, 0, 1), true);
  assert.equal(state.explored[geo.cellIndex(100, 100)], 1);
  assert.equal(state.explored[geo.cellIndex(101, 100)], 0);
  assert.equal(applyFogCircle(state, geo, 100, 100, 0, 1), false); // nada mudou

  state.explored.fill(0);
  applyFogCircle(state, geo, 100, 100, 1, 1);
  let n = 0;
  for (const v of state.explored) n += v;
  assert.equal(n, 5); // centro + 4 ortogonais

  state.explored.fill(0);
  applyFogCircle(state, geo, 100, 100, 3, 1);
  n = 0;
  for (const v of state.explored) n += v;
  assert.equal(n, 37); // dx²+dy² <= 3.35²

  state.explored.fill(0);
  assert.equal(applyFogCircle(state, geo, 0, 0, 1, 1), true);
  n = 0;
  for (const v of state.explored) n += v;
  assert.equal(n, 3); // (0,0), (1,0), (0,1) — o resto cai fora do grid

  assert.equal(applyFogCircle(state, geo, 100, 100, -1, 1), false);
  // Apagar com value 0.
  assert.equal(applyFogCircle(state, geo, 0, 0, 0, 0), true);
  assert.equal(state.explored[geo.cellIndex(0, 0)], 0);
  assert.equal(isCellExplored(state, geo, 0, 0), false);
  assert.equal(isCellExplored(state, geo, -1, 0), false);
  assert.equal(isCellExplored(state, geo, 0, geo.rows), false);
});

// ---------------------------------------------------------------------------
// (8) revealAroundPlayers
// ---------------------------------------------------------------------------
test("revealAroundPlayers: só jogador com visão revela; inimigo e visão 0 não", () => {
  const { geo, state } = makeEnv();
  state.lightPreset = "day"; // visão 3 → effVision = round(3 * 1.5) = 5
  state.tokens = [
    { id: "t1", type: "player", vision: 3, col: 100, row: 100 },
    { id: "t2", type: "enemy", vision: 3, col: 50, row: 50 },
    { id: "t3", type: "player", vision: 0, col: 200, row: 200 },
  ];
  assert.equal(revealAroundPlayers(state, geo), true);
  assert.equal(state.explored[geo.cellIndex(105, 100)], 1); // dx=5 dentro de 5.35
  assert.equal(state.explored[geo.cellIndex(106, 100)], 0); // dx=6 fora
  assert.equal(state.explored[geo.cellIndex(55, 50)], 0); // inimigo não revela
  assert.equal(state.explored[geo.cellIndex(200, 200)], 0); // visão 0 não revela
  assert.equal(revealAroundPlayers(state, geo), false); // 2ª vez: nada muda
});

// ---------------------------------------------------------------------------
// (9) refreshFog com hooks injetados
// ---------------------------------------------------------------------------
test("createFog/refreshFog: hooks de visibilidade e fogSource; sem mapa não chama setData", () => {
  const { geo, state, runtime } = makeEnv();
  let tokensCalls = 0;
  let pinsCalls = 0;
  const badgeEl = { textContent: "" };
  const fog = createFog({
    state,
    geo,
    runtime,
    hooks: {
      onTokensVisibility: () => tokensCalls++,
      onPinsVisibility: () => pinsCalls++,
      badgeEl,
    },
  });
  assert.equal(fog.exploredPercent(), 0);
  fog.refreshFog();
  assert.equal(tokensCalls, 1);
  assert.equal(pinsCalls, 1);
  assert.equal(badgeEl.textContent, "0%");
  assert.equal(fog.isCellExplored(0, 0), false);
  assert.equal(fog.applyFogCircle(10, 10, 1, 1), true);
  assert.equal(fog.isCellExplored(10, 10), true);
  assert.equal(fog.exploredPercent(), 0); // 5 de 95475 células → 0%
  assert.equal(fog.updateExploredBadge(), 0);

  // Com o mapa carregado e fogSource injetada, setData é chamado.
  const calls = [];
  const fakeSource = { setData: (fc) => calls.push(fc) };
  runtime.mapLoaded = true;
  const fog2 = createFog({
    state,
    geo,
    runtime,
    hooks: { fogSource: fakeSource, badgeEl },
  });
  fog2.refreshFog();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, "FeatureCollection");
  // Sem fogSource injetada, usa runtime.map.getSource("fog-source").
  const calls2 = [];
  runtime.map = { getSource: (name) => (name === "fog-source" ? { setData: (fc) => calls2.push(fc) } : null) };
  const fog3 = createFog({ state, geo, runtime, hooks: { badgeEl } });
  fog3.refreshFog();
  assert.equal(calls2.length, 1);
});

test("updateExploredBadge: sem elemento não quebra (Node)", () => {
  const { state } = makeEnv();
  assert.equal(updateExploredBadge(state, { badgeEl: null }), 0);
  assert.equal(updateExploredBadge(state), 0);
});
