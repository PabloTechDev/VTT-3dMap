/**
 * Xandre — tests/pr46-espaco-veiculos-paletas.test.mjs
 * PR 46 (Espaço+arrastar move a câmera construindo, tamanho
 * editável dos veículos, cores do mapa mais vivas + editor +
 * paletas bizarras, correção do banco sem jogadores).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { makeCtx, mapEvent } from "./fakes.mjs";
import { sanitizeObject, vehicleParts } from "../src/entities/objects.js";
import { VEHICLE_SPEC, setVehicleScale, vehicleScale } from "../src/entities/specs.js";
import {
  DEFAULT_MAP_COLORS, MAP_PALETTES, MAP_COLOR_KEYS,
  paletteById, sanitizeMapColors, sanitizeMapPalette, resolveMapColors,
} from "../src/map/palette.js";
import { createCloud } from "../src/online/cloud.js";
import { createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { FakeDocument, FakeWindow } from "./fakes.mjs";

const keyEvent = (key, over = {}) => ({
  key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
  prevented: false, preventDefault() { this.prevented = true; }, ...over,
});

// ---------- 1. Espaço + arrastar ----------

test("espaço: segurar com construção selecionada arma o pan, preventDefault e cursor grab", () => {
  const ctx = makeCtx();
  const { state, build, doc } = ctx;
  build.setDrawMode("loja");
  const e = keyEvent(" ");
  assert.equal(build.handleBuildKey(e), true);
  assert.equal(e.prevented, true); // não rola a página nem clica em botão focado
  assert.equal(state.spaceHeld, true);
  assert.ok(doc.getElementById("map")._classes.has("cursor-space-pan"));
  // mousedown com espaço NÃO começa desenho (dragPan do MapLibre assume)
  assert.equal(build.beginDraw(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } })), false);
  assert.equal(state.drawStart, null);
});

test("espaço: clique com espaço segurado não posiciona; sem espaço posiciona", () => {
  const ctx = makeCtx();
  const { state, build, hover } = ctx;
  build.setDrawMode("rock");
  state.spaceHeld = true;
  build.handleBuildClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
  hover.handleMapClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
  assert.equal(state.drawings.length, 0);
  state.spaceHeld = false;
  build.handleBuildClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
  assert.equal(state.drawings.length, 1);
  assert.equal(state.drawings[0].type, "rock");
});

test("espaço: keyup e blur soltam o pan e o cursor", () => {
  const ctx = makeCtx();
  const { state, build, doc, fakeWindow: win } = ctx;
  build.setDrawMode("select");
  build.bindBuildEvents();
  build.handleBuildKey(keyEvent(" "));
  assert.equal(state.spaceHeld, true);
  win.fire("keyup", { key: " " });
  assert.equal(state.spaceHeld, false);
  assert.ok(!doc.getElementById("map")._classes.has("cursor-space-pan"));
  build.handleBuildKey(keyEvent(" "));
  win.fire("blur", {});
  assert.equal(state.spaceHeld, false);
});

test("espaço: em campo de texto/contentEditable o teclado é do texto", () => {
  const ctx = makeCtx();
  const { state, events, doc } = ctx;
  state.drawMode = "loja";
  doc.activeElement = { tagName: "INPUT" };
  events.handleKeyDown(keyEvent(" "));
  assert.equal(state.spaceHeld, false);
  doc.activeElement = { tagName: "DIV", isContentEditable: true };
  events.handleKeyDown(keyEvent(" "));
  assert.equal(state.spaceHeld, false);
  doc.activeElement = { tagName: "BODY" };
  events.handleKeyDown(keyEvent(" "));
  assert.equal(state.spaceHeld, true);
});

// ---------- 2. Tamanho dos veículos ----------

test("veículo: sanitize deriva hx/hy/height da escala e limita 0,4×–3×", () => {
  const base = { id: "c1", type: "car", cx: -46.62, cy: -23.6575, rot: 0, color: "#ff0000" };
  const old = sanitizeObject({ ...base }, 0);
  assert.equal(old.scale, 1);
  assert.equal(old.hx, VEHICLE_SPEC.car.hx);
  const big = sanitizeObject({ ...base, scale: 2 }, 0);
  assert.equal(big.hx, VEHICLE_SPEC.car.hx * 2);
  assert.equal(big.hy, VEHICLE_SPEC.car.hy * 2);
  assert.equal(big.height, VEHICLE_SPEC.car.h * 2);
  assert.equal(sanitizeObject({ ...base, scale: 99 }, 0).scale, 3);
  assert.equal(sanitizeObject({ ...base, scale: 0.01 }, 0).scale, 0.4);
  assert.equal(sanitizeObject({ ...base, scale: "x" }, 0).scale, 1);
});

test("veículo: geometria escala proporcional (planta e altura)", () => {
  const car = { id: "c1", type: "car", cx: 0, cy: 0, rot: 0, color: "#ff0000", scale: 2 };
  setVehicleScale(car, 2);
  const parts = vehicleParts(car);
  const maxX = Math.max(...parts.flatMap((p) => p.pts.map(([u]) => u)));
  const maxH = Math.max(...parts.map((p) => p.height));
  assert.ok(Math.abs(maxX - VEHICLE_SPEC.car.hx * 2) < 0.3);
  assert.ok(Math.abs(maxH - 1.95 * 2) < 1e-9);
  const normal = vehicleParts({ ...car, scale: 1 });
  assert.ok(Math.abs(Math.max(...normal.map((p) => p.height)) - 1.95) < 1e-9);
});

test("veículo: escala persiste no save/export e volta no import", () => {
  const ctx = makeCtx();
  const { state, build, store } = ctx;
  build.placePointObject("caminhao", { lng: -46.62, lat: -23.6575 });
  const truck = state.drawings[0];
  setVehicleScale(truck, 1.8);
  const payload = store.buildSavePayload();
  assert.equal(payload.drawings[0].scale, 1.8);
  state.drawings = [];
  store.applyPayload(JSON.parse(JSON.stringify(payload)));
  assert.equal(state.drawings[0].scale, 1.8);
  assert.equal(state.drawings[0].hx, VEHICLE_SPEC.caminhao.hx * 1.8);
});

test("veículo: slider do painel muda ao vivo e Ctrl+Z volta o tamanho", () => {
  const ctx = makeCtx();
  const { state, build, gizmo, doc, tokens } = ctx;
  build.placePointObject("car", { lng: -46.62, lat: -23.6575 });
  const car = state.drawings[0];
  gizmo.setObjSelection([car.id]);
  build.bindBuildEvents();
  const slider = doc.getElementById("obj-scale");
  slider.value = "2";
  slider.fire("input", { target: slider });
  assert.equal(car.scale, 2);
  assert.equal(car.hx, VEHICLE_SPEC.car.hx * 2);
  slider.fire("change", { target: slider });
  tokens.undoMove();
  assert.equal(state.drawings[0].scale === undefined || state.drawings[0].scale === 1, true);
  assert.equal(state.drawings[0].hx, VEHICLE_SPEC.car.hx);
});

test("veículo: painel mostra o slider só para veículos", () => {
  const ctx = makeCtx();
  const { state, build, gizmo, doc } = ctx;
  build.placePointObject("car", { lng: -46.62, lat: -23.6575 });
  gizmo.updateObjPanel();
  assert.equal(doc.getElementById("obj-scale-wrap").hidden, false);
  build.placePointObject("loja", { lng: -46.621, lat: -23.6575 });
  gizmo.updateObjPanel();
  assert.equal(doc.getElementById("obj-scale-wrap").hidden, true);
  assert.equal(vehicleScale(state.drawings[0]), 1);
});

// ---------- 3. Cores e paletas ----------

test("paleta padrão é a viva nova e todos os presets têm as 8 chaves", () => {
  assert.equal(DEFAULT_MAP_COLORS.water, "#12b5e5");
  assert.equal(DEFAULT_MAP_COLORS.grass, "#7ed321");
  assert.ok(MAP_PALETTES.length >= 5);
  for (const p of MAP_PALETTES) {
    for (const [key] of MAP_COLOR_KEYS) assert.match(p.colors[key], /^#[0-9a-f]{6}$/i, `${p.id}.${key}`);
  }
  assert.ok(paletteById("morioh"));
  assert.equal(sanitizeMapPalette("lixo"), "normal");
  assert.equal(sanitizeMapPalette("custom"), "custom");
  const sane = sanitizeMapColors({ water: "#ABCDEF", grass: "vermelho", hack: "#000000" });
  assert.equal(sane.water, "#abcdef");
  assert.equal(sane.grass, DEFAULT_MAP_COLORS.grass);
  assert.equal(sane.hack, undefined);
});

test("cores persistem em settings e save antigo nasce no padrão vivo", () => {
  const ctx = makeCtx();
  const { state, store } = ctx;
  state.mapPalette = "morioh";
  state.mapColors = { ...paletteById("morioh").colors };
  const payload = store.buildSavePayload();
  assert.equal(payload.settings.mapPalette, "morioh");
  assert.equal(payload.settings.mapColors.water, "#ff5ca8");
  const antigo = JSON.parse(JSON.stringify(payload));
  delete antigo.settings.mapPalette;
  delete antigo.settings.mapColors;
  store.applyPayload(antigo);
  assert.equal(state.mapPalette, "normal");
  assert.deepEqual(resolveMapColors(state), DEFAULT_MAP_COLORS);
});

test("editor e presets estão no HTML abaixo da iluminação, paletas destacadas", () => {
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  const iLight = html.indexOf("Mapa e iluminação");
  const iColors = html.indexOf('id="map-color-fields"');
  const iPalettes = html.indexOf('id="map-palettes"');
  assert.ok(iLight > 0 && iColors > iLight && iPalettes > iColors);
  assert.match(html, /Paletas bizarras/);
  assert.match(html, /id="btn-map-colors-reset"/);
  assert.match(html, /id="obj-scale"/);
});

test("fiação: main liga applyMapPalette e sync reaplica para jogadores", () => {
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  assert.match(main, /hooks\.applyMapPalette = \(\) => mapApp\.applyMapPalette\(\)/);
  const sync = readFileSync(new URL("../src/camera/sync.js", import.meta.url), "utf8");
  assert.match(sync, /deps\.mapApp\.applyMapPalette\(\)/);
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(css, /cursor-space-pan/);
  assert.match(css, /palette-bizarre/);
});

// ---------- 4. Banco sem jogadores ----------

test("banco: mestre em sala sem jogadores vê contas de NPC", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const doc = new FakeDocument();
  const hooks = {
    document: doc, window: new FakeWindow(), getEl: (id) => doc.getElementById(id),
    notify: () => {}, setStatus: () => {},
  };
  const cloud = createCloud({
    state, geo, region, runtime,
    env: resolveEnv({ search: "" }), hooks, deps: {}, storage: createMemoryStorage(),
  });
  cloud.room = "ABC123";
  cloud.players = {};
  cloud.renderGmPhones();
  const html = doc.getElementById("gm-phones").innerHTML;
  assert.match(html, /Nenhum jogador entrou ainda/);
  assert.match(html, /NPC|banco/i);
});
