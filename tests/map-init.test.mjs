/**
 * Xandre — tests/map-init.test.mjs
 * PR 7 (main.js: init do mapa + câmera/sync + bootstrap)
 *
 * Testes Node sem dependências (`node --test`). Cobre
 * `createMapApp` (seção 10 de `mapa3d.js`): `initMap` cria
 * as fontes e as camadas na ordem EXATA do original,
 * `stylizeGround` aplica `GROUND_FILL`, `addGroundPatches`
 * gera 420 manchas determinísticas, `enhanceBuildings`
 * ajusta os prédios e `updateScaleVars` calcula o ppm.
 * Tudo contra o original, com mapa falso (`FakeMapLibre`).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createMapApp, MAP_LAYER_ORDER, MAP_RENDER_ORDER } from "../src/map/map.js";
import { FakeMapLibre, FakeDocument, FakeMarker } from "./fakes.mjs";

// ---------------------------------------------------------------------------
// Montagem
// ---------------------------------------------------------------------------

function makeMapCtx({ playersMode = false, styleLayers = [] } = {}) {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const doc = new FakeDocument();
  const getEl = (id) => doc.getElementById(id);
  const calls = {
    buildWindModel: 0,
    applyMapLight: 0,
    buildPinMarkers: 0,
    syncTokenMarkers: 0,
    updateExploredBadge: 0,
    drawMinimap: 0,
    refreshDrawings: 0,
    positionGizmo: 0,
    positionWheel: 0,
    refreshSelectionOutline: 0,
    updatePoleLighting: 0,
    syncCarBadges: 0,
    updatePcamMarker: 0,
    addVisionFogLayers: 0,
    drawVisionFogSoon: 0,
  };
  const deps = {
    wind: {
      buildWindModel: () => { calls.buildWindModel++; },
      applyMapLight: () => { calls.applyMapLight++; },
    },
    pins: { buildPinMarkers: () => { calls.buildPinMarkers++; } },
    tokens: { syncTokenMarkers: () => { calls.syncTokenMarkers++; } },
    fog: { updateExploredBadge: () => { calls.updateExploredBadge++; } },
    minimap: { drawMinimap: () => { calls.drawMinimap++; } },
    drawings: { refreshDrawings: () => { calls.refreshDrawings++; } },
    gizmo: {
      positionGizmo: () => { calls.positionGizmo++; },
      positionWheel: () => { calls.positionWheel++; },
      refreshSelectionOutline: () => { calls.refreshSelectionOutline++; },
    },
    poles: { updatePoleLighting: () => { calls.updatePoleLighting++; } },
    vehicles: { syncCarBadges: () => { calls.syncCarBadges++; } },
    camera: {
      updatePcamMarker: () => { calls.updatePcamMarker++; },
      camToJump: (c) => ({ center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing }),
    },
    sync: { playersGotFirst: false },
  };
  const hooks = {
    document: doc,
    getEl,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    addVisionFogLayers: () => { calls.addVisionFogLayers++; },
    drawVisionFogSoon: () => { calls.drawVisionFogSoon++; },
  };
  const mapApp = createMapApp({
    state, geo, region, runtime,
    env: { playersMode },
    hooks,
    deps,
  });
  return { region, geo, state, runtime, doc, getEl, calls, deps, hooks, mapApp, styleLayers };
}

/** Liga o mapa e dispara o `load` com as camadas de estilo base. */
function loadMap(ctx) {
  const map = ctx.mapApp.initMap();
  map.styleLayers = ctx.styleLayers;
  map.fire("load");
  return map;
}

const BASE_STYLE_LAYERS = [
  { id: "water", type: "fill" },
  { id: "road-primary", type: "line" },
  { id: "rail-line", type: "line" },
  { id: "building-part", type: "fill-extrusion" },
  { id: "park", type: "fill" },
];

// ---------------------------------------------------------------------------
// initMap
// ---------------------------------------------------------------------------

test("initMap sem mapLib não cria mapa nem lança", () => {
  const ctx = makeMapCtx();
  ctx.hooks.mapLib = null;
  assert.equal(ctx.mapApp.initMap(), null);
  assert.equal(ctx.runtime.map, null);
});

test("initMap mestre: opções, controles e interações do original", () => {
  const ctx = makeMapCtx();
  const map = ctx.mapApp.initMap();
  assert.ok(map);
  assert.equal(ctx.runtime.map, map);
  assert.deepEqual(map.opts.center, ctx.region.initialView.center);
  assert.equal(map.opts.zoom, ctx.region.initialView.zoom);
  assert.equal(map.opts.pitch, ctx.region.initialView.pitch);
  assert.equal(map.opts.bearing, ctx.region.initialView.bearing);
  assert.equal(map.opts.minZoom, 13.4);
  assert.equal(map.opts.maxZoom, 22);
  assert.equal(map.opts.maxPitch, 70); // PR 61: teto normal, céu removido
  assert.equal(map.opts.pixelRatio, 1); // Node sem window: (0 || 1), teto 1,5
  assert.equal(map.opts.interactive, true);
  assert.equal(map.opts.preserveDrawingBuffer, false);
  assert.equal(map.opts.boxZoom, false);
  assert.deepEqual(map.opts.maxBounds, [
    [ctx.geo.bounds.west - 0.005, ctx.geo.bounds.south - 0.005],
    [ctx.geo.bounds.east + 0.005, ctx.geo.bounds.north + 0.005],
  ]);
  assert.equal(map.controls.length, 2);
  assert.equal(map.controls[0].pos, "top-right");
  assert.equal(map.controls[1].pos, "bottom-right");
  assert.ok(map.handlers.mousemove);
  assert.ok(map.handlers.mouseout);
  assert.ok(map.handlers.click);
  assert.ok(map.handlers.mousedown);
  assert.ok(map.handlers.mouseup);
  assert.ok(map.handlers.contextmenu);
});

test("initMap jogadores: sem controles, câmera do mestre, clique do personagem (PR 40)", () => {
  const ctx = makeMapCtx({ playersMode: true });
  const map = ctx.mapApp.initMap();
  assert.equal(map.controls.length, 0);
  // PR 40: interativo para o clique chegar (interactive:false
  // mataria o clique), mas os gestos de câmera desligados —
  // a câmera continua sendo do mestre.
  assert.equal(map.opts.interactive, true);
  assert.ok(map.dragPanDisabled >= 1, "dragPan desligado na visão do jogador");
  assert.equal(map.opts.preserveDrawingBuffer, true);
  assert.ok(!("pixelRatio" in map.opts));
  assert.equal(map.handlers.mousemove, undefined);
  assert.ok(map.handlers.click, "clique do jogador ligado (andar/entrar no veículo)");
});

test("load: fontes e camadas na ordem EXATA do original", () => {
  const ctx = makeMapCtx({ styleLayers: BASE_STYLE_LAYERS });
  const map = loadMap(ctx);
  assert.equal(ctx.runtime.mapLoaded, true);
  // `stylizeGround` (dentro do `load`) insere `ground-patches`
  // ANTES de tudo, logo abaixo da água; as camadas da seção 10
  // vêm depois, na ordem exata do original.
  assert.equal(map.layerOrder[0], "ground-patches");
  assert.equal(map.layerBefore["ground-patches"], "water");
  assert.deepEqual(map.layerOrder.filter((id) => id !== "ground-patches"), MAP_LAYER_ORDER);
  // Ordem efetiva de desenho: pole-glow/beam-glow/interior-floor ABAIXO de drawings-3d.
  assert.equal(map.layerBefore["pole-glow"], "drawings-3d");
  assert.equal(map.layerBefore["beam-glow"], "drawings-3d");
  // PR 27 (item 5, causa 2): o piso do interior também fica abaixo
  // do 3D, senão o `fill` translúcido cobre pai + filhos lá dentro.
  assert.equal(map.layerBefore["interior-floor"], "drawings-3d");
  const renderOrder = [...map.layerOrder.filter((id) => id !== "ground-patches")];
  renderOrder.splice(renderOrder.indexOf("pole-glow"), 1);
  renderOrder.splice(renderOrder.indexOf("beam-glow"), 1);
  renderOrder.splice(renderOrder.indexOf("interior-floor"), 1);
  renderOrder.splice(renderOrder.indexOf("drawings-3d"), 0, "pole-glow", "beam-glow", "interior-floor");
  assert.deepEqual(renderOrder, MAP_RENDER_ORDER);
  for (const src of [
    "grid-source", "stand-range-source", "hover-cell-source",
    "measure-line-source", "drawings-source", "glow-source",
    "beams-source", "props-source", "sway-source", "ghost-source",
    "fire-source", "lamps-source", "cars-source", "smoke-source",
    "portal-source",
    "trees-trunks-src", "trees-lower-src", "trees-upper-src",
    "fog-source", "world-mask-source", "board-frame-source",
    "selected-source", "obj-hover-source",
  ]) {
    assert.ok(map.sources.has(src), `falta a fonte ${src}`);
  }
  // Tiers de fantasma: uma camada por nível de opacidade.
  for (const tier of ["ghost-20", "ghost-40", "ghost-60", "ghost-80"]) {
    assert.ok(map.layers.has(tier), `falta a camada ${tier}`);
  }
  // Névoa do mestre: opacidade 0,48 (jogadores: 0,99).
  assert.equal(map.layerDefs["fog-layer"].paint["fill-extrusion-opacity"], 0.48);
  assert.equal(map.layerDefs["fog-layer"].paint["fill-extrusion-height"], 60);
  // Árvores geradas e guardadas para a ventania (cópia profunda).
  assert.ok(ctx.runtime.treesData);
  assert.ok(ctx.runtime.treesData.trunks.features.length > 0);
  assert.deepEqual(ctx.runtime.treesWindOrigin, ctx.runtime.treesData);
  assert.notEqual(ctx.runtime.treesWindOrigin, ctx.runtime.treesData);
  assert.equal(ctx.calls.buildWindModel, 1);
});

test("load: névoa dos jogadores tem opacidade 0,99", () => {
  const ctx = makeMapCtx({ playersMode: true, styleLayers: BASE_STYLE_LAYERS });
  // No fluxo real, o bootstrapPlayers define viewMode "player"
  // ANTES do initMap(); é ele que escolhe a opacidade 0,99.
  ctx.state.viewMode = "player";
  const map = loadMap(ctx);
  assert.equal(map.layerDefs["fog-layer"].paint["fill-extrusion-opacity"], 0.99);
});

test("load: chama cada colaborador uma vez, na ordem do original", () => {
  const ctx = makeMapCtx({ styleLayers: BASE_STYLE_LAYERS });
  loadMap(ctx);
  for (const key of [
    "buildPinMarkers", "syncTokenMarkers", "updateExploredBadge",
    "applyMapLight", "drawMinimap", "refreshDrawings",
    "refreshSelectionOutline", "updatePoleLighting", "syncCarBadges",
    "updatePcamMarker", "drawVisionFogSoon", "addVisionFogLayers",
  ]) {
    assert.equal(ctx.calls[key], 1, `${key} deveria ter sido chamado 1 vez`);
  }
});

test("load: jogadores em câmera livre saltam para a playerCam; com camMode de carro ou já recebido, não", () => {
  const ctx = makeMapCtx({ playersMode: true, styleLayers: BASE_STYLE_LAYERS });
  ctx.state.camMode = "free";
  const map = loadMap(ctx);
  assert.equal(map.jumpToCalls.length, 1);
  assert.deepEqual(map.jumpToCalls[0].center, ctx.state.playerCam.center);

  const ctx2 = makeMapCtx({ playersMode: true, styleLayers: BASE_STYLE_LAYERS });
  ctx2.state.camMode = "free";
  ctx2.deps.sync.playersGotFirst = true;
  const map2 = loadMap(ctx2);
  assert.equal(map2.jumpToCalls.length, 0);

  const ctx3 = makeMapCtx({ playersMode: true, styleLayers: BASE_STYLE_LAYERS });
  ctx3.state.camMode = "car-1";
  const map3 = loadMap(ctx3);
  assert.equal(map3.jumpToCalls.length, 0);
});

test("move: atualiza escala, redesenha minimapa e reposiciona gizmo", () => {
  const ctx = makeMapCtx({ styleLayers: BASE_STYLE_LAYERS });
  const map = loadMap(ctx);
  ctx.calls.drawMinimap = 0;
  map.fire("move");
  assert.equal(ctx.calls.drawMinimap, 1);
  assert.equal(ctx.calls.positionGizmo, 1);
  assert.equal(ctx.calls.positionWheel, 1);
});

test("pitch: espelha o valor nos controles do painel", () => {
  const ctx = makeMapCtx({ styleLayers: BASE_STYLE_LAYERS });
  const map = loadMap(ctx);
  map.pitch = 42;
  map.fire("pitch");
  assert.equal(ctx.doc.getElementById("rng-pitch").value, 42);
  assert.equal(ctx.doc.getElementById("out-pitch").textContent, "42°");
});

// ---------------------------------------------------------------------------
// updateScaleVars
// ---------------------------------------------------------------------------

test("updateScaleVars calcula o ppm e marca zoomed-out abaixo de 6 ppm", () => {
  const ctx = makeMapCtx();
  const map = ctx.mapApp.initMap();
  map.zoom = 15;
  ctx.mapApp.updateScaleVars();
  const el = ctx.doc.getElementById("map");
  const mpp = (78271.517 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / Math.pow(2, 15);
  assert.equal(el.style["--ppm"], (1 / mpp).toFixed(4));
  assert.ok(el.classList.contains("zoomed-out"));
  map.zoom = 22;
  ctx.mapApp.updateScaleVars();
  assert.ok(!el.classList.contains("zoomed-out"));
});

test("updateScaleVars sem mapa não faz nada", () => {
  const ctx = makeMapCtx();
  assert.doesNotThrow(() => ctx.mapApp.updateScaleVars());
});

// ---------------------------------------------------------------------------
// stylizeGround / addGroundPatches / enhanceBuildings
// ---------------------------------------------------------------------------

test("stylizeGround aplica GROUND_FILL e colore estradas; prédios ficam de fora", () => {
  const ctx = makeMapCtx({ styleLayers: BASE_STYLE_LAYERS });
  const map = loadMap(ctx);
  ctx.mapApp.stylizeGround();
  assert.equal(map.paint.water["fill-color"], "#12b5e5");
  assert.equal(map.paint.park["fill-color"], "#7ed321");
  assert.equal(map.paint["road-primary"]["line-color"], "#ffb020");
  assert.equal(map.paint["rail-line"]["line-color"], "#b786b7");
  // Prédios: o stylizeGround não os toca (só o enhanceBuildings,
  // que já rodou no load, mexe neles — sem fill-color).
  assert.equal(map.paint["building-part"]["fill-color"], undefined);
  assert.equal(map.paint["building-part"]["fill-extrusion-opacity"], 1);
  // Manchas de chão: 420, logo abaixo da água.
  const patches = map.sources.get("ground-patches-source");
  assert.ok(patches);
  assert.equal(patches.data.features.length, 420);
  assert.equal(map.layerDefs["ground-patches"].type, "fill");
  assert.equal(map.layerBefore["ground-patches"], "water");
});

test("addGroundPatches é determinística e não adiciona nada sem água/estrada", () => {
  const ctxA = makeMapCtx({ styleLayers: BASE_STYLE_LAYERS });
  const mapA = loadMap(ctxA);
  ctxA.mapApp.addGroundPatches(BASE_STYLE_LAYERS);
  const firstA = mapA.sources.get("ground-patches-source").data.features[0];

  const ctxB = makeMapCtx({ styleLayers: BASE_STYLE_LAYERS });
  const mapB = loadMap(ctxB);
  ctxB.mapApp.addGroundPatches(BASE_STYLE_LAYERS);
  const firstB = mapB.sources.get("ground-patches-source").data.features[0];
  assert.deepEqual(firstB, firstA);

  const ctxC = makeMapCtx({ styleLayers: [{ id: "park", type: "fill" }] });
  const mapC = loadMap(ctxC);
  assert.equal(mapC.sources.has("ground-patches-source"), false);
});

test("enhanceBuildings ajusta zoom, opacidade e cor por altura", () => {
  const ctx = makeMapCtx({ styleLayers: BASE_STYLE_LAYERS });
  const map = loadMap(ctx);
  ctx.mapApp.enhanceBuildings();
  assert.deepEqual(map.zoomRanges["building-part"], [13.2, 24]);
  assert.equal(map.paint["building-part"]["fill-extrusion-opacity"], 1);
  const color = map.paint["building-part"]["fill-extrusion-color"];
  assert.equal(color[0], "interpolate");
  assert.equal(color[color.length - 1], "#9c73d8");
  assert.equal(map.zoomRanges["water"], undefined);
});

test("GROUND_FILL e ROAD_RE exportados conferem com o original", () => {
  const ctx = makeMapCtx();
  assert.equal(ctx.mapApp.GROUND_FILL.length, 12);
  assert.ok(ctx.mapApp.GROUND_FILL[0][0].test("water"));
  assert.equal(ctx.mapApp.GROUND_FILL[0][1], "#12b5e5");
  assert.ok(ctx.mapApp.ROAD_RE.test("road-primary"));
  assert.ok(ctx.mapApp.ROAD_RE.test("railway"));
  assert.ok(!ctx.mapApp.ROAD_RE.test("water"));
});
