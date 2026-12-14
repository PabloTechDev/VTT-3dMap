/**
 * Xandre — tests/pr62-cores-chao-periodo.test.mjs
 * PR 62: cores do chão por período de volta ao pré-céu (PR 58).
 * Causa: PR 60 pôs background-opacity 0 e o céu pintava a tela
 * inteira atrás do mapa — onde não havia chão desenhado, o
 * horizonte do céu vazava (dia #cfeaf7 água/vidro, entardecer
 * #ff9a4a areia). PR 61 removeu o céu e voltou a opacidade,
 * mas o stylizeGround pintava o fundo claro do dia em qualquer
 * período ao trocar de paleta. Agora fonte única em palette.js.
 */
"use strict";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import {
  DEFAULT_MAP_COLORS, MAP_PALETTES, groundBackgroundColor, PERIOD_GROUND_BG,
} from "../src/map/palette.js";
import { FakeDocument, FakeWindow, FakeMap, FakeMapLibre, FakeMarker, FakeEl } from "./fakes.mjs";

function makeApp() {
  const doc = new FakeDocument();
  doc.weatherButtons = ["off", "rain", "storm"].map((mode) => {
    const b = new FakeEl("button"); b.dataset.weather = mode; return b;
  });
  const app = createApp({
    document: doc, window: new FakeWindow(),
    location: { href: "http://localhost/mapa3d.html", search: "" },
    search: "", storage: createMemoryStorage(), mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null, setTimeout: () => 0, clearTimeout: () => {},
    setInterval: () => 1, clearInterval: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    now: () => 300000, registerDomContentLoaded: false, hooks: {},
  });
  app.bootstrapMaster();
  app.runtime.mapLoaded = true;
  app.runtime.map = new FakeMap();
  app.runtime.map.styleLayers = [{ id: "background", type: "background" }];
  return { app, doc };
}

test("valores pré-céu: dia = ground da paleta, noite fundo fixo (tarde = meio-termo, PR 63)", () => {
  assert.equal(groundBackgroundColor("day", DEFAULT_MAP_COLORS), "#f2d492");
  assert.equal(groundBackgroundColor("dusk", DEFAULT_MAP_COLORS), "#ae9973");
  assert.equal(groundBackgroundColor("night", DEFAULT_MAP_COLORS), "#080714");
  assert.deepEqual(PERIOD_GROUND_BG, { night: "#080714" });
  const morioh = MAP_PALETTES.find((p) => p.id === "morioh").colors;
  assert.equal(groundBackgroundColor("day", morioh), morioh.ground, "Morioh de dia intacta");
  assert.equal(groundBackgroundColor("dusk", morioh), "#b7a3b6", "tarde deriva da paleta vigente");
});

test("app montado: alternar período pinta fundo opaco pré-céu, sem céu", () => {
  const { app } = makeApp();
  for (const [preset, cor] of [["day", "#f2d492"], ["dusk", "#ae9973"], ["night", "#080714"]]) {
    app.state.lightPreset = preset;
    app.wind.applyMapLight();
    assert.equal(app.runtime.map.paint.background["background-color"], cor, preset);
    assert.equal(app.runtime.map.paint.background["background-opacity"], 1, `${preset} opaco`);
  }
  assert.equal(app.sky, undefined, "céu não voltou");
});

test("trocar de paleta no entardecer/noite não pinta o fundo claro do dia", () => {
  const { app } = makeApp();
  const morioh = MAP_PALETTES.find((p) => p.id === "morioh").colors;
  app.state.mapColors = { ...morioh };
  for (const [preset, cor] of [["dusk", "#b7a3b6"], ["night", "#080714"], ["day", morioh.ground]]) {
    app.state.lightPreset = preset;
    app.mapApp.applyMapPalette();
    assert.equal(app.runtime.map.paint.background["background-color"], cor, preset);
    assert.equal(app.runtime.map.paint.background["background-opacity"], 1, preset);
  }
});

test("filtro básico do canvas continua o de antes; chuva intacta", () => {
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(css, /\.map-night \.maplibregl-canvas \{\s*filter: brightness\(0\.38\) saturate\(0\.72\) contrast\(1\.15\);/);
  assert.match(css, /\.map-dusk \.maplibregl-canvas \{\s*filter: brightness\(0\.72\) saturate\(1\.08\) sepia\(0\.12\);/);
  const { app, doc } = makeApp();
  doc.weatherButtons[2].click(); // tempestade (véu do PR 56, aprovado)
  assert.equal(app.state.weather, "storm");
  app.state.lightPreset = "night";
  app.wind.applyMapLight();
  app.build.placePointObject("pole", { lng: -46.62, lat: -23.6575 });
  assert.ok(app.state.drawings.some((d) => d.type === "pole"), "poste à noite no caminho comum");
});
