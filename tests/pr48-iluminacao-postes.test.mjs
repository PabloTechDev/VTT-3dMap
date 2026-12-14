/**
 * Xandre — tests/pr48-iluminacao-postes.test.mjs
 * PR 48: luz dos postes sem as 3 faixas.
 *
 * Antes: 3 discos concêntricos de fill por poste/fogueira, bordas
 * duras cruzando entre postes vizinhos. Agora: 1 ponto por fonte
 * com textura radial de gradiente suave (alpha → 0 na borda),
 * camada symbol deitada no chão, tamanho ancorado no mundo.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  GLOW_TEXTURE_SIZE,
  GLOW_IMAGE_POLE,
  GLOW_IMAGE_CAMPFIRE,
  GLOW_OPACITY_BY_PRESET,
  glowAlphaAt,
  makeGlowImage,
  ensureGlowImages,
  glowIconSizeExpression,
  glowOpacityExpression,
  glowFeature,
} from "../src/map/light-glow.js";
import { MAP_RENDER_ORDER, createMapApp } from "../src/map/map.js";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { sanitizeObject } from "../src/entities/objects.js";
import { makeCtx, FakeMap, FakeMapLibre, FakeDocument, FakeMarker } from "./fakes.mjs";

test("gradiente: alpha máximo no centro, zero na borda, queda suave sem degraus", () => {
  assert.equal(glowAlphaAt(0), 1);
  assert.equal(glowAlphaAt(1), 0);
  assert.equal(glowAlphaAt(1.5), 0);
  let prev = 1;
  for (let t = 0.05; t < 1; t += 0.05) {
    const a = glowAlphaAt(t);
    assert.ok(a < prev, `queda monotônica em t=${t}`);
    assert.ok(prev - a < 0.2, `sem degrau (faixa) em t=${t}: ${prev} -> ${a}`);
    prev = a;
  }
});

test("textura: RGBA 256², centro opaco quente, borda transparente, determinística", () => {
  const img = makeGlowImage({});
  assert.equal(img.width, GLOW_TEXTURE_SIZE);
  assert.equal(img.data.length, GLOW_TEXTURE_SIZE * GLOW_TEXTURE_SIZE * 4);
  const center = ((128 * 256) + 128) * 4;
  assert.ok(img.data[center + 3] > 250, "centro quase opaco");
  assert.equal(img.data[3], 0, "canto transparente");
  assert.deepEqual(makeGlowImage({}).data, img.data);
});

test("texturas registradas uma vez só, mesmo chamando de novo (performance)", () => {
  const map = new FakeMap();
  assert.equal(ensureGlowImages(map), true);
  assert.equal(map.images.size, 3); // PR 64: + textura do feixe de farol
  assert.ok(map.hasImage(GLOW_IMAGE_POLE));
  assert.ok(map.hasImage(GLOW_IMAGE_CAMPFIRE));
  const before = map.images.get(GLOW_IMAGE_POLE);
  ensureGlowImages(map);
  assert.equal(map.images.size, 3);
  assert.equal(map.images.get(GLOW_IMAGE_POLE), before, "não regenera textura");
  assert.equal(ensureGlowImages(null), false);
  assert.equal(ensureGlowImages({}), false);
});

test("icon-size ancorado no mundo: dobra a cada zoom, proporcional ao raio", () => {
  const expr = glowIconSizeExpression(-23.6575);
  // PR 49: interpolate EXTERNO (a spec só aceita ["zoom"] assim);
  // as saídas é que são data-driven (raio da feição × constante).
  assert.equal(expr[0], "interpolate");
  assert.deepEqual(expr[1], ["exponential", 2]);
  assert.deepEqual(expr[2], ["zoom"]);
  // PR 51: coalesce protege contra feição sem `r` (null derrubaria a camada).
  assert.deepEqual(expr[4].slice(0, 2), ["*", ["coalesce", ["get", "r"], 0]]);
  assert.deepEqual(expr[6].slice(0, 2), ["*", ["coalesce", ["get", "r"], 0]]);
  const k13 = expr[4][2];
  const k22 = expr[6][2];
  assert.ok(Math.abs(k22 / k13 - 512) < 1e-9, "2^9 entre z13 e z22");
  // Diâmetro em px de um poste de raio 29,7 m (9 m × 3,3) no z19:
  const ppm19 = Math.pow(2, 19) / (78271.517 * Math.cos((-23.6575 * Math.PI) / 180));
  const diameterPx = 29.7 * (k13 * Math.pow(2, 19 - 13)) * GLOW_TEXTURE_SIZE;
  assert.ok(Math.abs(diameterPx - 2 * 29.7 * ppm19) < 0.01);
});

test("intensidade por período: dia quase nada, noite forte", () => {
  assert.ok(GLOW_OPACITY_BY_PRESET.day < GLOW_OPACITY_BY_PRESET.dusk);
  assert.ok(GLOW_OPACITY_BY_PRESET.dusk < GLOW_OPACITY_BY_PRESET.night);
  assert.deepEqual(glowOpacityExpression("night"), ["*", ["coalesce", ["get", "o"], 0.5], GLOW_OPACITY_BY_PRESET.night]);
  assert.deepEqual(glowOpacityExpression("desconhecido"), ["*", ["coalesce", ["get", "o"], 0.5], 1]);
});

test("refreshPoleVisuals: 1 feição de luz por poste/fogueira, sem discos", () => {
  const { state, runtime, poles, map } = makeCtx();
  runtime.mapLoaded = true;
  // 3 postes perto (o caso que o Pablo relatou) + 1 fogueira.
  for (let i = 0; i < 3; i++)
    state.drawings.push(sanitizeObject({ type: "pole", cx: -46.62 + i * 0.0002, cy: -23.65, height: 9 }, i));
  state.drawings.push(sanitizeObject({ type: "campfire", cx: -46.619, cy: -23.65, hx: 1.3, hy: 1.3, seed: 1 }, 3));
  poles.refreshPoleVisuals();
  const glow = map.getSource("glow-source").data;
  assert.equal(glow.features.length, 4, "antes seriam 12 discos (3 por fonte)");
  for (const f of glow.features) {
    assert.equal(f.geometry.type, "Point");
    assert.ok(f.properties.r > 0);
    assert.ok(f.properties.o > 0);
  }
  const pole = glow.features.find((f) => f.properties.icon === GLOW_IMAGE_POLE);
  assert.ok(Math.abs(pole.properties.r - 9 * 3.3) < 1e-9, "raio = altura × 3,3");
  assert.ok(glow.features.some((f) => f.properties.icon === GLOW_IMAGE_CAMPFIRE));
});

test("updateGlowOpacity escreve icon-opacity (não fill-opacity) por preset", () => {
  const { state, runtime, poles, map } = makeCtx();
  runtime.mapLoaded = true;
  map.addLayer({ id: "pole-glow" });
  map.addLayer({ id: "beam-glow" });
  for (const preset of ["day", "dusk", "night"]) {
    state.lightPreset = preset;
    poles.updateGlowOpacity();
    assert.deepEqual(
      map.paint["pole-glow"]["icon-opacity"],
      ["*", ["coalesce", ["get", "o"], 0.5], GLOW_OPACITY_BY_PRESET[preset]] // PR 51: coalesce anti-null,
    );
    assert.equal(map.paint["pole-glow"]["fill-opacity"], undefined);
  }
});

test("camada pole-glow: symbol deitado no chão, abaixo do 3D e da névoa (sem vazar FOV)", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const doc = new FakeDocument();
  const mapApp = createMapApp({
    state, geo, region, runtime,
    env: { playersMode: false },
    hooks: {
      document: doc,
      getEl: (id) => doc.getElementById(id),
      mapLib: FakeMapLibre,
      createMarker: (el, opts) => new FakeMarker(el, opts),
    },
    deps: {},
  });
  const map = mapApp.initMap();
  map.styleLayers = [];
  map.fire("load");
  const def = map.layerDefs["pole-glow"];
  assert.equal(def.type, "symbol");
  assert.equal(def.layout["icon-pitch-alignment"], "map");
  assert.equal(def.layout["icon-rotation-alignment"], "map");
  assert.equal(def.layout["icon-allow-overlap"], true);
  assert.deepEqual(def.layout["icon-image"], ["coalesce", ["get", "icon"], GLOW_IMAGE_POLE]); // PR 51
  assert.equal(map.layerBefore["pole-glow"], "drawings-3d");
  assert.ok(map.hasImage(GLOW_IMAGE_POLE), "textura registrada no load real");
  assert.ok(map.hasImage(GLOW_IMAGE_CAMPFIRE));
  // Névoa desenha POR CIMA do brilho: luz não revela área oculta.
  assert.ok(MAP_RENDER_ORDER.indexOf("pole-glow") < MAP_RENDER_ORDER.indexOf("fog-layer"));
  assert.ok(MAP_RENDER_ORDER.indexOf("pole-glow") < MAP_RENDER_ORDER.indexOf("drawings-3d"));
});

test("sem os 3 discos no código: poles.js não gera mais polígonos de glow", () => {
  const src = readFileSync(new URL("../src/entities/poles.js", import.meta.url), "utf8");
  assert.ok(!src.includes("circlePolygon"), "discos concêntricos removidos");
  assert.ok(!/\[\[1, 0\.16\], \[0\.62/.test(src), "faixas antigas removidas");
  assert.ok(src.includes("glowFeature"), "usa a feição de gradiente");
});

test("glowFeature: poste e fogueira com textura e opacidade próprias", () => {
  const pole = glowFeature(-46.62, -23.65, 29.7);
  const fire = glowFeature(-46.62, -23.65, 9, { campfire: true });
  assert.equal(pole.properties.icon, GLOW_IMAGE_POLE);
  assert.equal(fire.properties.icon, GLOW_IMAGE_CAMPFIRE);
  assert.deepEqual(pole.geometry.coordinates, [-46.62, -23.65]);
});
