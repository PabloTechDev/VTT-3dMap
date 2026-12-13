/**
 * Xandre — tests/pr52-poste-aceso.test.mjs
 * PR 52: checkbox "Poste aceso" por poste (padrão ligado, save
 * antigo nasce aceso), independência total de "Mostrar nomes"
 * (reafirmação de visibilidade — o PR 51 isentava mas não
 * reexibia camada já escondida, e nem mergeado estava quando o
 * Pablo retestou), defeito só pisca aceso, massa acender/apagar.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeCtx, rectObj } from "./fakes.mjs";
import { sanitizeObject, poleIsOn } from "../src/entities/objects.js";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createPoleRuntime, createPoles } from "../src/entities/poles.js";
import { createWind } from "../src/map/wind.js";
import { MAP_LAYER_ORDER } from "../src/map/map.js";

const pole = (id, over = {}) =>
  rectObj(id, { type: "pole", hx: 0.36, hy: 0.36, height: 9, color: "#333333", faulty: false, ...over });

test("PR52: poleIsOn — padrão aceso, lit:false apaga, defeito só pisca aceso", () => {
  const rt = new Map([["p1", { on: false, next: 0 }]]);
  assert.equal(poleIsOn({ id: "p1" }), true, "sem campo = aceso (save antigo)");
  assert.equal(poleIsOn({ id: "p1", lit: true }), true);
  assert.equal(poleIsOn({ id: "p1", lit: false }), false);
  assert.equal(poleIsOn({ id: "p1", lit: false, faulty: true }, rt), false);
  assert.equal(poleIsOn({ id: "p1", lit: true, faulty: true }, rt), false, "pisca apagado");
  rt.set("p1", { on: true, next: 0 });
  assert.equal(poleIsOn({ id: "p1", lit: true, faulty: true }, rt), true);
});

test("PR52: sanitize — poste antigo sem lit nasce aceso; lit:false preserva", () => {
  const old = sanitizeObject({ id: "a", type: "pole", cx: -46.62, cy: -23.6575, height: 9 }, 0);
  assert.equal(old.lit, true);
  const off = sanitizeObject({ id: "b", type: "pole", cx: -46.62, cy: -23.6575, height: 9, lit: false }, 1);
  assert.equal(off.lit, false);
  const junk = sanitizeObject({ id: "c", type: "pole", cx: -46.62, cy: -23.6575, height: 9, lit: null }, 2);
  assert.equal(junk.lit, true, "null não apaga poste");
});

test("PR52: refreshPoleVisuals — desligado sem poça e cabeça apagada; religar volta", () => {
  const ctx = makeCtx();
  ctx.state.drawings = [pole("p1", { lit: true }), pole("p2", { lit: false, cx: -46.619 })];
  ctx.poles.refreshPoleVisuals();
  const glow = ctx.runtime.map.sources.get("glow-source").data.features;
  assert.equal(glow.length, 1, "só o poste aceso ilumina");
  const lamps = ctx.runtime.map.sources.get("lamps-source").data.features;
  assert.notEqual(lamps[0].properties.color, lamps[1].properties.color);
  ctx.state.drawings[1].lit = true;
  ctx.poles.refreshPoleVisuals();
  assert.equal(ctx.runtime.map.sources.get("glow-source").data.features.length, 2);
});

test("PR52: nomes desligados + pole-glow presa escondida → applyMapLight reexibe", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  state.showMapLabels = false;
  state.lightPreset = "night";
  const runtime = createRuntime(region);
  runtime.mapLoaded = true;
  const hooks = {};
  const poles = createPoles({ state, geo, runtime, poleRuntime: createPoleRuntime(), hooks });
  const wind = createWind({ state, geo, runtime, poles, hooks });
  // Mapa falso com estilo como o MapLibre monta (app dentro) e a
  // pole-glow JÁ escondida (estado preso pré-PR51/interior).
  const layout = { "pole-glow": { visibility: "none" } };
  const layers = new Set(["poi-label", ...MAP_LAYER_ORDER]);
  runtime.map = {
    getStyle: () => ({ layers: [
      { id: "poi-label", type: "symbol" },
      ...MAP_LAYER_ORDER.map((id) => ({ id, type: id === "pole-glow" ? "symbol" : "fill" })),
    ] }),
    getLayer: (id) => (layers.has(id) ? { id } : undefined),
    setLayoutProperty: (id, k, v) => { (layout[id] ||= {})[k] = v; },
    setPaintProperty: () => {},
    setLight: () => {},
    hasImage: () => true,
    addImage: () => {},
  };
  wind.applyMapLight();
  assert.equal(layout["poi-label"].visibility, "none", "nomes continuam desligados");
  assert.equal(layout["pole-glow"].visibility, "visible", "luz independente dos nomes");
  // Dentro de interior, applyMapLight NÃO reexibe a cidade.
  hooks.isInsideInterior = () => true;
  layout["pole-glow"].visibility = "none";
  wind.applyMapLight();
  assert.equal(layout["pole-glow"].visibility, "none", "interior continua isolado");
});

test("PR52: massa acender/apagar só postes, um undo, substituir mantém lit", () => {
  const ctx = makeCtx();
  ctx.state.drawings = [pole("p1"), pole("p2", { lit: false }), rectObj("r1")];
  ctx.state.history = []; ctx.state.future = [];
  ctx.state.selectedObjectIds = ["p1", "p2", "r1"];
  assert.equal(ctx.build.bulkPoleLit(false).changed, 2);
  assert.ok(ctx.state.drawings.filter((d) => d.type === "pole").every((d) => d.lit === false));
  assert.equal(ctx.state.history.length, 1);
  ctx.tokens.undoMove();
  assert.equal(ctx.state.drawings.find((d) => d.id === "p1").lit, undefined);
  assert.equal(ctx.build.bulkPoleLit(true).changed, 2);
  assert.ok(ctx.state.drawings.filter((d) => d.type === "pole").every((d) => d.lit === true));
  // substituir bloco por poste nasce aceso; poste por bloco perde lit
  ctx.state.selectedObjectIds = ["r1"];
  ctx.hooks.confirm = () => true;
  ctx.build.replaceSelected("pole");
  assert.equal(ctx.state.drawings.find((d) => d.id === "r1").lit, true);
  ctx.build.replaceSelected("loja");
  assert.equal(ctx.state.drawings.find((d) => d.id === "r1").lit, undefined);
});

test("PR52: HTML tem checkbox Poste aceso e botões em massa; fiação no build/gizmo", () => {
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  assert.match(html, /id="obj-pole-lit" type="checkbox" checked \/> Poste aceso/);
  assert.match(html, /id="btn-existing-pole-on"/);
  assert.match(html, /id="btn-existing-pole-off"/);
  const build = readFileSync(new URL("../src/ui/build.js", import.meta.url), "utf8");
  assert.match(build, /on\("obj-pole-lit", "change"/);
  assert.match(build, /o\.lit = true; \/\/ PR 52/);
  const gizmo = readFileSync(new URL("../src/ui/gizmo.js", import.meta.url), "utf8");
  assert.match(gizmo, /obj-pole-lit-wrap/);
});
