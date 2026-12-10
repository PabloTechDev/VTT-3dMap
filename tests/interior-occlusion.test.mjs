/**
 * Xandre — tests/interior-occlusion.test.mjs
 * PR 27 (Transparência/oclusão — item 5)
 *
 * Testes Node sem dependências (`node --test`). Cobrem as duas
 * correções do item 5, cuja causa raiz está em `docs/PR25.md`:
 *
 * 1. Teto opaco oclui os filhos (depth buffer compartilhado das
 *    fill-extrusions): dentro de um interior, o pai ATIVO vira
 *    fantasma (tier 80 → opacidade 0,2) — `drawings.js` roteia
 *    as peças dele para `ghost-source`, clonadas com o tier
 *    sobrescrito. Os filhos continuam opacos; ao sair, o pai
 *    volta opaco sozinho (o cache não é mutado).
 * 2. Piso do interior cobre pai + filhos (fill translúcido
 *    listado depois do 3D é desenhado por cima no passe
 *    translúcido): `interior-floor` passa a ser inserido ABAIXO
 *    de `drawings-3d` (`beforeId`), e o `MAP_RENDER_ORDER`
 *    registra a posição nova.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { sanitizeObject } from "../src/entities/objects.js";
import { GHOST_TIERS, INTERIOR_PARENT_GHOST_TIER } from "../src/entities/specs.js";
import { createDrawings } from "../src/entities/drawings.js";
import { MAP_RENDER_ORDER, createMapApp } from "../src/map/map.js";
import { FakeMap, FakeMapLibre, FakeDocument, FakeSource } from "./fakes.mjs";

const CX = -46.62, CY = -23.6575;
const house = {
  id: "obj-casa", type: "hut",
  cx: CX, cy: CY, hx: 7.5, hy: 7.5, rot: 0, fx: 1, fy: 1,
  height: 5, color: "#8a5a33",
};
const table = {
  id: "obj-mesa", type: "rect",
  cx: CX, cy: CY, hx: 1, hy: 0.6, rot: 0, fx: 1, fy: 1,
  height: 1, color: "#6b4a2f",
};
const room = {
  id: "obj-sala", type: "rect",
  cx: CX, cy: CY, hx: 6, hy: 5, rot: 0, fx: 1, fy: 1,
  height: 3, color: "#777777",
};
const hutChild = {
  id: "obj-cabaninha", type: "hut",
  cx: CX, cy: CY, hx: 2, hy: 2, rot: 0, fx: 1, fy: 1,
  height: 3, color: "#8a5a33",
};
const treeParent = {
  id: "obj-arvore-pai", type: "tree",
  cx: CX, cy: CY, hx: 5, hy: 5, rot: 0, fx: 1, fy: 1,
  height: 18, color: "#2f7a33", seed: 1,
};
const cityTree = {
  type: "tree", id: "obj-arvore",
  cx: CX + 0.01, cy: CY, hx: 5, hy: 5, height: 18, seed: 1,
};

/**
 * Mesa mínima para `refreshDrawingsNow`, com fontes falsas e os
 * hooks que o `main.js` liga (`visibleDrawings` +
 * `interiorParent`). `getInteriorParent` é uma função para o
 * teste de sair poder trocar o valor entre refreshes.
 */
function makeDrawingsCtx({ parent, children = [], extra = [], getInteriorParent } = {}) {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  runtime.mapLoaded = true;
  const sources = {
    "drawings-source": new FakeSource(),
    "props-source": new FakeSource(),
    "ghost-source": new FakeSource(),
    "sway-source": new FakeSource(),
  };
  runtime.map = { getSource: (n) => sources[n] || null };
  const dad = sanitizeObject({ ...parent, children }, 0);
  state.drawings.push(dad, ...extra.map((e, i) => sanitizeObject(e, i + 1)));
  const hooks = { visibleDrawings: () => [dad, ...dad.children] };
  if (getInteriorParent) hooks.interiorParent = getInteriorParent;
  const drawings = createDrawings({ state, geo, runtime, poleRuntime: new Map(), hooks });
  return { state, runtime, sources, drawings, parent: dad };
}

const idsOf = (src) => (src.data ? src.data.features.map((f) => f.properties.id) : []);
const tiersOf = (src, id) =>
  (src.data ? src.data.features.filter((f) => f.properties.id === id).map((f) => f.properties.tier) : []);

// ---------------------------------------------------------------------------
// 1. Pai fantasma dentro do interior
// ---------------------------------------------------------------------------

test("dentro: pai cabana opaco vira fantasma tier 80; mesa fica opaca", () => {
  let active = null;
  const ctx = makeDrawingsCtx({
    parent: house, children: [table], extra: [cityTree],
    getInteriorParent: () => active,
  });
  active = ctx.parent;
  ctx.drawings.refreshDrawingsNow();
  // O pai (cabana = prop) vai INTEIRO para o fantasma, com tier 80.
  const ghostIds = idsOf(ctx.sources["ghost-source"]);
  assert.ok(ghostIds.includes("obj-casa"), "pai vai para ghost-source");
  assert.ok(tiersOf(ctx.sources["ghost-source"], "obj-casa").length > 0, "pai tem peças no fantasma");
  assert.ok(
    tiersOf(ctx.sources["ghost-source"], "obj-casa").every((t) => t === INTERIOR_PARENT_GHOST_TIER),
    "todas as peças do pai com tier 80",
  );
  assert.ok(!idsOf(ctx.sources["props-source"]).includes("obj-casa"), "pai NÃO fica em props-source");
  assert.ok(!idsOf(ctx.sources["drawings-source"]).includes("obj-casa"), "pai NÃO fica em drawings-source");
  // A mesa (forma) continua opaca, em drawings-source.
  assert.ok(idsOf(ctx.sources["drawings-source"]).includes("obj-mesa"), "filho (forma) continua opaco");
  assert.ok(!ghostIds.includes("obj-mesa"), "filho NÃO é fantasmado");
  // A árvore da cidade não aparece em lugar nenhum.
  for (const name of ["drawings-source", "props-source", "ghost-source", "sway-source"])
    assert.ok(!idsOf(ctx.sources[name]).includes("obj-arvore"), `árvore da cidade NÃO em ${name}`);
});

test("dentro: pai retângulo (forma) vira fantasma; filho cabana (prop) não é fantasmado", () => {
  let active = null;
  const ctx = makeDrawingsCtx({
    parent: room, children: [hutChild],
    getInteriorParent: () => active,
  });
  active = ctx.parent;
  ctx.drawings.refreshDrawingsNow();
  assert.ok(idsOf(ctx.sources["ghost-source"]).includes("obj-sala"), "pai (forma) vai para o fantasma");
  assert.ok(
    tiersOf(ctx.sources["ghost-source"], "obj-sala").every((t) => t === INTERIOR_PARENT_GHOST_TIER),
    "peças do pai com tier 80",
  );
  assert.ok(!idsOf(ctx.sources["drawings-source"]).includes("obj-sala"), "pai NÃO fica em drawings-source");
  // O filho cabana é prop e continua opaco — só o PAI é fantasmado.
  assert.ok(idsOf(ctx.sources["props-source"]).includes("obj-cabaninha"), "filho (prop) continua opaco");
  assert.ok(!idsOf(ctx.sources["ghost-source"]).includes("obj-cabaninha"), "filho NÃO é fantasmado");
});

test("dentro: pai que já é fantasma mantém o tier que o mestre escolheu", () => {
  let active = null;
  const ghostHouse = { ...house, alpha: 40 };
  const ctx = makeDrawingsCtx({
    parent: ghostHouse, children: [table],
    getInteriorParent: () => active,
  });
  active = ctx.parent;
  ctx.drawings.refreshDrawingsNow();
  assert.ok(idsOf(ctx.sources["ghost-source"]).includes("obj-casa"), "pai fantasma continua no fantasma");
  assert.ok(
    tiersOf(ctx.sources["ghost-source"], "obj-casa").every((t) => t === 40),
    "tier 40 do mestre, NÃO sobrescrito para 80",
  );
  assert.ok(idsOf(ctx.sources["drawings-source"]).includes("obj-mesa"), "filho continua opaco");
});

test("fora: sem hook interiorParent, o pai continua opaco (sem regressão)", () => {
  const ctx = makeDrawingsCtx({ parent: house, children: [table], extra: [cityTree] });
  ctx.drawings.refreshDrawingsNow();
  assert.ok(idsOf(ctx.sources["props-source"]).includes("obj-casa"), "pai opaco em props-source");
  assert.ok(idsOf(ctx.sources["drawings-source"]).includes("obj-mesa"), "filho opaco em drawings-source");
  assert.deepEqual(idsOf(ctx.sources["ghost-source"]), [], "nada no fantasma fora do interior");
});

test("sair restaura: pai volta opaco e o cache NÃO foi mutado", () => {
  let active = null;
  const ctx = makeDrawingsCtx({
    parent: house, children: [table],
    getInteriorParent: () => active,
  });
  active = ctx.parent;
  ctx.drawings.refreshDrawingsNow();
  assert.ok(idsOf(ctx.sources["ghost-source"]).includes("obj-casa"), "dentro: pai fantasma");
  // O cache guarda as peças originais — o tier NÃO foi reescrito.
  const cached = ctx.drawings.cachedFeatures(ctx.parent);
  assert.ok(cached.length > 0, "pai tem peças em cache");
  assert.ok(cached.every((f) => f.properties.tier === 0), "cache intacto: tier 0, não 80");
  // Sair: o hook passa a devolver null e o próximo refresh
  // roteia o pai para o balde opaco sozinho, sem invalidar nada.
  active = null;
  ctx.drawings.refreshDrawingsNow();
  assert.ok(idsOf(ctx.sources["props-source"]).includes("obj-casa"), "fora: pai volta opaco");
  assert.deepEqual(idsOf(ctx.sources["ghost-source"]), [], "fora: fantasma vazio de novo");
  assert.ok(idsOf(ctx.sources["drawings-source"]).includes("obj-mesa"), "filho continua opaco");
});

test("dentro: pai árvore (com sway) vira fantasma inteiro, sem ir para sway-source", () => {
  let active = null;
  const ctx = makeDrawingsCtx({
    parent: treeParent, children: [table],
    getInteriorParent: () => active,
  });
  active = ctx.parent;
  ctx.drawings.refreshDrawingsNow();
  // `canEnter` só exclui veículos — um pai pode ser árvore, e as
  // copas dela têm `sway`. Tudo vai para o fantasma do mesmo jeito.
  const ghostIds = idsOf(ctx.sources["ghost-source"]);
  assert.ok(ghostIds.includes("obj-arvore-pai"), "pai árvore vai para o fantasma");
  assert.ok(
    tiersOf(ctx.sources["ghost-source"], "obj-arvore-pai").every((t) => t === INTERIOR_PARENT_GHOST_TIER),
    "todas as peças (tronco e copas) com tier 80",
  );
  assert.ok(!idsOf(ctx.sources["sway-source"]).includes("obj-arvore-pai"), "nada do pai em sway-source");
  assert.ok(idsOf(ctx.sources["drawings-source"]).includes("obj-mesa"), "filho continua opaco");
});

test("dentro: preview durante o arrasto não desfaz o fantasma do pai", () => {
  let active = null;
  const ctx = makeDrawingsCtx({
    parent: house, children: [table],
    getInteriorParent: () => active,
  });
  active = ctx.parent;
  ctx.drawings.refreshDrawingsNow();
  assert.ok(idsOf(ctx.sources["ghost-source"]).includes("obj-casa"), "antes do preview: pai fantasma");
  const preview = { id: "preview", type: "rect", cx: CX, cy: CY, hx: 1, hy: 1, rot: 0, height: 1, color: "#ffffff" };
  ctx.drawings.refreshDrawingsNow(preview);
  // O refresh com preview só reenvia drawings-source e retorna
  // cedo — o fantasma mantém os dados do refresh completo.
  assert.ok(idsOf(ctx.sources["ghost-source"]).includes("obj-casa"), "depois do preview: pai ainda fantasma");
  assert.ok(
    tiersOf(ctx.sources["ghost-source"], "obj-casa").every((t) => t === INTERIOR_PARENT_GHOST_TIER),
    "tier 80 preservado",
  );
});

test("dentro: pai poste também vira fantasma (o `sanitize` zera o alpha dele; não há exceção)", () => {
  let active = null;
  const poleParent = {
    id: "obj-poste-pai", type: "pole",
    cx: CX, cy: CY, hx: 0.5, hy: 0.5, rot: 0, fx: 1, fy: 1,
    height: 6, color: "#333333",
  };
  const ctx = makeDrawingsCtx({
    parent: poleParent, children: [table],
    getInteriorParent: () => active,
  });
  active = ctx.parent;
  assert.equal(ctx.parent.alpha, 0, "sanitize zera o alpha do poste");
  ctx.drawings.refreshDrawingsNow();
  assert.ok(idsOf(ctx.sources["ghost-source"]).includes("obj-poste-pai"), "pai poste vai para o fantasma");
});

// ---------------------------------------------------------------------------
// 2. Piso do interior abaixo do 3D
// ---------------------------------------------------------------------------

test("ordem: interior-floor fica ABAIXO de drawings-3d no MAP_RENDER_ORDER", () => {
  const floorIdx = MAP_RENDER_ORDER.indexOf("interior-floor");
  const d3Idx = MAP_RENDER_ORDER.indexOf("drawings-3d");
  assert.ok(floorIdx >= 0 && d3Idx >= 0, "as duas camadas existem na ordem");
  assert.ok(floorIdx < d3Idx, "piso abaixo do 3D (era depois, e cobria pai + filhos)");
  assert.equal(MAP_RENDER_ORDER[floorIdx + 1], "drawings-3d", "piso imediatamente antes do 3D");
  assert.equal(INTERIOR_PARENT_GHOST_TIER, 80, "tier do pai é o mais transparente");
  assert.ok(GHOST_TIERS.includes(INTERIOR_PARENT_GHOST_TIER), "tier do pai existe como camada fantasma");
});

test("mapa: ghost-80 tem opacidade 0,2 e filtro por tier 80; interior-floor nasce com beforeId drawings-3d", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const doc = new FakeDocument();
  const mapApp = createMapApp({
    state, geo, region, runtime,
    env: { playersMode: false },
    hooks: { document: doc, getEl: (id) => doc.getElementById(id), mapLib: FakeMapLibre },
    deps: {},
  });
  const map = mapApp.initMap();
  map.fire("load");
  // Opacidades calculadas (`1 - a/100`) têm erro de ponto
  // flutuante — comparar com tolerância, como o PR 23 faz.
  assert.ok(Math.abs(map.layerDefs["ghost-80"].paint["fill-extrusion-opacity"] - 0.2) < 1e-9, "tier 80 = 80% transparente");
  assert.deepEqual(map.layerDefs["ghost-80"].filter, ["==", ["get", "tier"], 80]);
  assert.ok(Math.abs(map.layerDefs["ghost-20"].paint["fill-extrusion-opacity"] - 0.8) < 1e-9);
  assert.equal(map.layerBefore["interior-floor"], "drawings-3d", "piso inserido abaixo do 3D");
  assert.equal(map.layerDefs["interior-floor"].paint["fill-opacity"], 0.95, "opacidade do piso não mudou");
});
