/**
 * Xandre — tests/vision-fog.test.mjs
 * PR 9 (Névoa de visão — seção 12d)
 *
 * Testes Node sem dependências (`node --test`). Cobre
 * `createVisionFog` (seção 12d de `mapa3d.js`, linhas
 * 7337–7475): coleta de luzes, faixas de escuridão, GeoJSON,
 * camadas, força no mestre/jogador, throttle, UI e eventos.
 * Tudo com documento, mapa e relógio falsos (`makeCtx`).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { DLON, DLAT } from "../src/config/constants.js";
import {
  VF_OPACITY,
  VF_GM_STRENGTH,
  VF_CLEAR,
  VF_HEIGHT,
  VF_COLOR,
  collectVisionLights,
  visionBandOf,
  visionFogGeoJSON,
  createVisionFog,
} from "../src/map/vision-fog.js";
import { makeCtx, token, FakeDocument, FakeMap } from "./fakes.mjs";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";

// ---------------------------------------------------------------------------
// Constantes (VERBATIM)
// ---------------------------------------------------------------------------

test("constantes da névoa de visão são as do original", () => {
  assert.deepEqual(VF_OPACITY, [0.14, 0.3, 0.46, 0.62, 0.78, 0.92]);
  assert.equal(VF_GM_STRENGTH, 0.55);
  assert.equal(VF_CLEAR, 0.3);
  assert.equal(VF_HEIGHT, 60);
  assert.equal(VF_COLOR, "#0a0514");
});

// ---------------------------------------------------------------------------
// visionBandOf — matemática pura
// ---------------------------------------------------------------------------

test("visionBandOf: sem luzes, tudo é faixa máxima (5)", () => {
  assert.equal(visionBandOf([], 10, 10), 5);
});

test("visionBandOf: no centro da luz é nítido (-1); longe, escuro (5)", () => {
  const lights = [[10.5, 10.5, 10]]; // luz no centro da célula (10,10), alcance 10
  assert.equal(visionBandOf(lights, 10, 10), -1); // u = 0
  assert.equal(visionBandOf(lights, 11, 10), -1); // u = 0.1
  assert.equal(visionBandOf(lights, 13, 10), -1); // u = 0.35 → e < 0.07
  assert.equal(visionBandOf(lights, 14, 10), -1); // u = 0.4 → e ≈ 0.055 < 0.07
  assert.equal(visionBandOf([[10.5, 10.5, 20]], 19, 10), 0); // u = 0.45 → faixa 0
  assert.equal(visionBandOf(lights, 15, 10), 1); // u = 0.5 → faixa 1
  assert.equal(visionBandOf(lights, 20, 10), 5); // u = 1 → faixa 5
  assert.equal(visionBandOf(lights, 30, 10), 5); // u = 2 → faixa 5
});

test("visionBandOf: a luz mais próxima vence", () => {
  const lights = [
    [10.5, 10.5, 10],
    [30.5, 10.5, 10],
  ];
  assert.equal(visionBandOf(lights, 20, 10), 5); // u = 1 nas duas
  assert.equal(visionBandOf(lights, 25, 10), 1); // perto da segunda luz
});

// ---------------------------------------------------------------------------
// collectVisionLights
// ---------------------------------------------------------------------------

test("collectVisionLights: só tokens jogador e postes acesos", () => {
  const { state, geo } = makeCtx();
  state.lightPreset = "day"; // VISION_MULT 1.5 → Rc = 100 * 1.5 / 15 = 10
  state.tokens.push(token("t1", { type: "player", col: 10, row: 10 }));
  state.tokens.push(token("t2", { type: "enemy", col: 20, row: 20 }));
  const [cx, cy] = geo.cellToCenter(30, 30);
  state.drawings.push({ id: "pole-1", type: "pole", cx, cy, height: 9, faulty: false });
  const lights = collectVisionLights(state, geo, {});
  assert.equal(lights.length, 2);
  // Token: centro da célula (10,10), alcance 10 células.
  // (A ida-e-volta centro→lng/lat→célula tem erro de ponto
  // flutuante ~1e-11, como no original — por isso a tolerância.)
  assert.ok(Math.abs(lights[0][0] - 10.5) < 1e-9);
  assert.ok(Math.abs(lights[0][1] - 10.5) < 1e-9);
  assert.equal(lights[0][2], 10);
  // Poste: centro da célula (30,30), alcance 9 * 3.3 / 15 = 1.98.
  assert.ok(Math.abs(lights[1][0] - 30.5) < 1e-9);
  assert.ok(Math.abs(lights[1][1] - 30.5) < 1e-9);
  assert.ok(Math.abs(lights[1][2] - 1.98) < 1e-9);
});

test("collectVisionLights: poste com defeito apagado não ilumina", () => {
  const { state, geo, poleRuntime } = makeCtx();
  const [cx, cy] = geo.cellToCenter(30, 30);
  state.drawings.push({ id: "pole-1", type: "pole", cx, cy, height: 9, faulty: true });
  poleRuntime.set("pole-1", { on: false });
  assert.deepEqual(collectVisionLights(state, geo, { poleRuntime }), []);
  poleRuntime.set("pole-1", { on: true });
  assert.equal(collectVisionLights(state, geo, { poleRuntime }).length, 1);
});

test("collectVisionLights: raio segue o preset de luz (noite = metade)", () => {
  const { state, geo } = makeCtx();
  state.tokens.push(token("t1", { type: "player", col: 10, row: 10 }));
  state.lightPreset = "night"; // VISION_MULT 0.5 → Rc = 100 * 0.5 / 15
  const lights = collectVisionLights(state, geo, {});
  assert.ok(Math.abs(lights[0][2] - 100 * 0.5 / 15) < 1e-9);
});

test("collectVisionLights: lightSources extras entram sem tocar no núcleo", () => {
  const { state, geo } = makeCtx();
  const tocha = () => [[50.5, 50.5, 2]];
  const lights = collectVisionLights(state, geo, { lightSources: [tocha] });
  assert.deepEqual(lights, [[50.5, 50.5, 2]]);
});

// ---------------------------------------------------------------------------
// visionFogGeoJSON
// ---------------------------------------------------------------------------

/** Expande as features em { "row,col": banda } para asserções. */
function coveredCells(fc) {
  const out = new Map();
  for (const f of fc.features) {
    const [[w, south], [e]] = f.geometry.coordinates[0];
    const col0 = Math.round((w + 46.6345) / DLON);
    const col1 = Math.round((e + 46.6345) / DLON);
    const row = Math.round((south + 23.6785) / DLAT);
    for (let col = col0; col < col1; col++) out.set(`${row},${col}`, f.properties.b);
  }
  return out;
}

function explore(state, geo, row, col0, col1) {
  for (let col = col0; col < col1; col++) state.explored[geo.cellIndex(col, row)] = 1;
}

test("visionFogGeoJSON: desligado devolve FeatureCollection vazia", () => {
  const { state, geo } = makeCtx();
  state.visionFog.on = false;
  explore(state, geo, 5, 0, 10);
  assert.deepEqual(visionFogGeoJSON(state, geo, {}), { type: "FeatureCollection", features: [] });
});

test("visionFogGeoJSON: sem luzes, células exploradas são faixa 5 fundidas", () => {
  const { state, geo } = makeCtx();
  state.visionFog.on = true;
  explore(state, geo, 5, 0, 10);
  const fc = visionFogGeoJSON(state, geo, {});
  assert.equal(fc.features.length, 1);
  assert.equal(fc.features[0].properties.b, 5);
  const [[w, south], , [e, north]] = fc.features[0].geometry.coordinates[0];
  assert.ok(Math.abs(w - (-46.6345)) < 1e-9);
  assert.ok(Math.abs(e - (-46.6345 + 10 * DLON)) < 1e-9);
  assert.ok(Math.abs(south - (-23.6785 + 5 * DLAT)) < 1e-9);
  assert.ok(Math.abs(north - (-23.6785 + 6 * DLAT)) < 1e-9);
});

test("visionFogGeoJSON: só células exploradas entram", () => {
  const { state, geo } = makeCtx();
  state.visionFog.on = true;
  explore(state, geo, 5, 0, 5); // só metade da linha
  const covered = coveredCells(visionFogGeoJSON(state, geo, {}));
  assert.equal(covered.size, 5);
  assert.equal(covered.get("5,4"), 5);
  assert.equal(covered.has("5,5"), false);
});

test("visionFogGeoJSON: perto do jogador fica nítido (buraco na névoa)", () => {
  const { state, geo } = makeCtx();
  state.visionFog.on = true;
  state.lightPreset = "day";
  explore(state, geo, 5, 0, 30);
  state.tokens.push(token("t1", { type: "player", col: 15, row: 5 }));
  const covered = coveredCells(visionFogGeoJSON(state, geo, {}));
  // Centro da luz (15,5) e vizinhos próximos são nítidos.
  assert.equal(covered.has("5,15"), false);
  assert.equal(covered.has("5,14"), false);
  assert.equal(covered.has("5,16"), false);
  // Longe, continua escuro.
  assert.equal(covered.get("5,0"), 5);
  assert.equal(covered.get("5,29"), 5);
});

// ---------------------------------------------------------------------------
// createVisionFog — camadas, força, refresh, throttle
// ---------------------------------------------------------------------------

test("addVisionFogLayers: 6 camadas vfog-0..5 com opacidade do mestre (0.55)", () => {
  const { visionFog, map, state } = makeCtx();
  assert.equal(state.viewMode, "gm");
  visionFog.addVisionFogLayers();
  const src = map.sources.get("vfog-source");
  assert.ok(src);
  assert.deepEqual(src.data, { type: "FeatureCollection", features: [] });
  for (let i = 0; i < 6; i++) {
    const def = map.layerDefs[`vfog-${i}`];
    assert.ok(def, `vfog-${i} existe`);
    assert.equal(def.type, "fill-extrusion");
    assert.equal(def.source, "vfog-source");
    assert.deepEqual(def.filter, ["==", ["get", "b"], i]);
    assert.equal(def.paint["fill-extrusion-color"], "#0a0514");
    assert.equal(def.paint["fill-extrusion-base"], 0);
    assert.equal(def.paint["fill-extrusion-height"], 60);
    assert.equal(def.paint["fill-extrusion-vertical-gradient"], false);
    assert.ok(Math.abs(def.paint["fill-extrusion-opacity"] - VF_OPACITY[i] * 0.55) < 1e-9);
  }
});

test("addVisionFogLayers: na vista do jogador a força é 1", () => {
  const { visionFog, map, state } = makeCtx();
  state.viewMode = "player";
  visionFog.addVisionFogLayers();
  assert.ok(
    Math.abs(map.layerDefs["vfog-3"].paint["fill-extrusion-opacity"] - VF_OPACITY[3]) < 1e-9,
  );
});

test("addVisionFogLayers: sem mapa, sai sem efeito", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const vf = createVisionFog({ state, geo, runtime: {} });
  assert.doesNotThrow(() => vf.addVisionFogLayers());
});

test("applyVisionFogStrength: troca a opacidade quando muda a vista", () => {
  const { visionFog, map, state } = makeCtx();
  visionFog.addVisionFogLayers();
  state.viewMode = "player";
  visionFog.applyVisionFogStrength();
  assert.ok(
    Math.abs(map.paint["vfog-2"]["fill-extrusion-opacity"] - VF_OPACITY[2]) < 1e-9,
  );
  state.viewMode = "gm";
  visionFog.applyVisionFogStrength();
  assert.ok(
    Math.abs(map.paint["vfog-2"]["fill-extrusion-opacity"] - VF_OPACITY[2] * 0.55) < 1e-9,
  );
});

test("applyVisionFogStrength e refreshVisionFog: sem mapLoaded, não tocam no mapa", () => {
  const { visionFog, runtime, map } = makeCtx();
  runtime.mapLoaded = false;
  visionFog.addVisionFogLayers();
  const src = map.getSource("vfog-source");
  visionFog.applyVisionFogStrength();
  visionFog.refreshVisionFog();
  assert.equal(map.paint["vfog-0"], undefined);
  assert.equal(src.sets, 0);
});

test("refreshVisionFog: escreve o GeoJSON na fonte vfog-source", () => {
  const { visionFog, map, state, geo } = makeCtx();
  visionFog.addVisionFogLayers();
  state.visionFog.on = true;
  explore(state, geo, 5, 0, 10);
  const src = map.getSource("vfog-source");
  visionFog.refreshVisionFog();
  assert.equal(src.sets, 1);
  assert.equal(src.data.features.length, 1);
  assert.equal(src.data.features[0].properties.b, 5);
});

test("drawVisionFogSoon: throttle de 200 ms — segunda chamada na janela é ignorada", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const map = new FakeMap();
  const runtime = createRuntime(region);
  runtime.map = map;
  runtime.mapLoaded = true;
  const clock = { now: 1000 };
  const pending = [];
  const vf = createVisionFog({
    state,
    geo,
    runtime,
    hooks: {
      now: () => clock.now,
      setTimeout: (fn, ms) => {
        pending.push({ fn, ms });
        return pending.length;
      },
    },
  });
  state.visionFog.on = true;
  vf.drawVisionFogSoon();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].ms, 0); // 200 - (1000 - 0) < 0 → 0
  vf.drawVisionFogSoon(); // timer ativo: ignorada
  assert.equal(pending.length, 1);
  pending[0].fn(); // dispara: recalcula e libera o timer
  assert.equal(map.getSource("vfog-source").sets, 1);
  clock.now = 1100; // 100 ms depois do último cálculo
  vf.drawVisionFogSoon();
  assert.equal(pending.length, 2);
  assert.equal(pending[1].ms, 100); // 200 - (1100 - 1000)
});

// ---------------------------------------------------------------------------
// syncVisionFogUI e bindVisionFogEvents
// ---------------------------------------------------------------------------

test("syncVisionFogUI: espelha on/radius no painel", () => {
  const { visionFog, doc, state } = makeCtx();
  state.visionFog = { on: true, radius: 150 };
  visionFog.syncVisionFogUI();
  assert.equal(doc.getElementById("chk-vision-fog").checked, true);
  assert.equal(doc.getElementById("rng-vision-fog").value, 150);
  assert.equal(doc.getElementById("out-vision-fog").textContent, "150 m");
  assert.equal(doc.getElementById("vision-fog-opts").hidden, false);
  state.visionFog.on = false;
  visionFog.syncVisionFogUI();
  assert.equal(doc.getElementById("chk-vision-fog").checked, false);
  assert.equal(doc.getElementById("vision-fog-opts").hidden, true);
});

test("bindVisionFogEvents: checkbox liga/desliga, persiste e redesenha", () => {
  const { visionFog, doc, state, calls } = makeCtx();
  visionFog.bindVisionFogEvents();
  doc.getElementById("chk-vision-fog").fire("change", { target: { checked: true } });
  assert.equal(state.visionFog.on, true);
  assert.equal(doc.getElementById("chk-vision-fog").checked, true);
  assert.equal(doc.getElementById("vision-fog-opts").hidden, false);
  assert.equal(calls.persist, 1);
  doc.getElementById("chk-vision-fog").fire("change", { target: { checked: false } });
  assert.equal(state.visionFog.on, false);
  assert.equal(calls.persist, 2);
});

test("bindVisionFogEvents: slider prende o raio em 30..400 e persiste com debounce", () => {
  const { visionFog, doc, state, calls } = makeCtx();
  visionFog.bindVisionFogEvents();
  const rng = doc.getElementById("rng-vision-fog");
  rng.fire("input", { target: { value: "500" } });
  assert.equal(state.visionFog.radius, 400);
  assert.equal(doc.getElementById("out-vision-fog").textContent, "400 m");
  rng.fire("input", { target: { value: "10" } });
  assert.equal(state.visionFog.radius, 30);
  rng.fire("input", { target: { value: "abc" } });
  assert.equal(state.visionFog.radius, 100); // inválido → 100
  rng.fire("input", { target: { value: "250" } });
  assert.equal(state.visionFog.radius, 250);
  assert.equal(calls.persistSoon, 4);
  assert.equal(calls.persist, 0); // slider nunca grava na hora
});

test("bindVisionFogEvents: sem DOM, sai sem efeito", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const vf = createVisionFog({ state, geo, runtime: {}, hooks: { getEl: () => null } });
  assert.doesNotThrow(() => vf.bindVisionFogEvents());
  assert.doesNotThrow(() => vf.syncVisionFogUI());
});

test("createVisionFog exige state e geo", () => {
  assert.throws(() => createVisionFog({}), /state e geo/);
  const region = getRegion("diadema");
  assert.throws(() => createVisionFog({ state: createState(region) }), /state e geo/);
});

// ---------------------------------------------------------------------------
// Integração: os hooks dos PRs 3/6/7 agora chamam a névoa de verdade
// ---------------------------------------------------------------------------

test("integração: chrome.applyLayersUI sincroniza a névoa de visão", () => {
  const { chrome, doc, state } = makeCtx();
  state.visionFog = { on: true, radius: 200 };
  chrome.applyLayersUI();
  assert.equal(doc.getElementById("chk-vision-fog").checked, true);
  assert.equal(doc.getElementById("out-vision-fog").textContent, "200 m");
});

test("integração: events.bindEvents liga os eventos da névoa", () => {
  const { events, doc, state, calls } = makeCtx();
  events.bindEvents();
  assert.ok(doc.getElementById("chk-vision-fog").listeners.change);
  doc.getElementById("chk-vision-fog").fire("change", { target: { checked: true } });
  assert.equal(state.visionFog.on, true);
  assert.equal(calls.persist, 1);
});
