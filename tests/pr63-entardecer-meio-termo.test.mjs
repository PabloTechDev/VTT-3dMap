/**
 * Xandre — tests/pr63-entardecer-meio-termo.test.mjs
 * PR 63: entardecer como meio-termo entre dia e noite na cor
 * do fundo/chão (pedido do Pablo, 2026-12-14). Antes o fundo
 * do entardecer era o fixo escuro pré-céu (#241c31) AINDA por
 * cima do filtro brightness(0.72) do canvas — escurecia
 * dobrado e a tarde ficava preta igual à noite. Agora o fundo
 * deriva da paleta vigente: mistura 50% do ground do dia com
 * o fundo da noite, compensando o brightness para o resultado
 * visível ficar no meio do caminho.
 */
"use strict";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import {
  DEFAULT_MAP_COLORS, MAP_PALETTES, groundBackgroundColor,
  DUSK_GROUND_MIX, DUSK_CANVAS_BRIGHTNESS,
} from "../src/map/palette.js";
import { FakeDocument, FakeWindow, FakeMap, FakeMapLibre, FakeMarker, FakeEl } from "./fakes.mjs";

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
// Luminância relativa (sRGB) do que se VÊ: fundo × brightness
// do filtro do período (dia 1, tarde 0.72, noite 0.38; saturate/
// sepia/contrast são ajuste fino e não mudam a ordem).
function visibleLuminance(hex, brightness) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = Math.min(1, (v / 255) * brightness);
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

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

test("tarde visível fica entre dia e noite, perto do meio, em toda paleta clara", () => {
  assert.equal(DUSK_GROUND_MIX, 0.5);
  assert.equal(DUSK_CANVAS_BRIGHTNESS, 0.72);
  for (const palette of MAP_PALETTES) {
    const day = visibleLuminance(groundBackgroundColor("day", palette.colors), 1);
    const dusk = visibleLuminance(
      groundBackgroundColor("dusk", palette.colors), DUSK_CANVAS_BRIGHTNESS);
    const night = visibleLuminance(groundBackgroundColor("night", palette.colors), 0.38);
    assert.ok(dusk > night, `${palette.id}: tarde mais clara que a noite`);
    assert.ok(dusk < day, `${palette.id}: tarde mais escura que o dia`);
    if (palette.id !== "neon") {
      // Meio-termo de verdade: nem colado na noite (o bug do
      // fundo preto) nem colado no dia.
      const frac = (dusk - night) / (day - night);
      assert.ok(frac > 0.2 && frac < 0.8,
        `${palette.id}: tarde a ${(frac * 100).toFixed(0)}% do caminho noite→dia`);
    }
  }
});

test("fundo da tarde deriva da paleta vigente (não é cor fixa)", () => {
  assert.equal(groundBackgroundColor("dusk", DEFAULT_MAP_COLORS), "#ae9973");
  const morioh = MAP_PALETTES.find((p) => p.id === "morioh").colors;
  assert.equal(groundBackgroundColor("dusk", morioh), "#b7a3b6");
  const custom = { ...DEFAULT_MAP_COLORS, ground: "#ffffff" };
  assert.equal(groundBackgroundColor("dusk", custom), "#b7b6c0");
  // Dia e noite não mudaram.
  assert.equal(groundBackgroundColor("day", DEFAULT_MAP_COLORS), "#f2d492");
  assert.equal(groundBackgroundColor("night", morioh), "#080714");
});

test("app montado: dia → tarde → noite com fundo opaco meio-termo, sem céu", () => {
  const { app } = makeApp();
  const seen = {};
  for (const preset of ["day", "dusk", "night"]) {
    app.state.lightPreset = preset;
    app.wind.applyMapLight();
    seen[preset] = app.runtime.map.paint.background["background-color"];
    assert.equal(app.runtime.map.paint.background["background-opacity"], 1, `${preset} opaco`);
  }
  assert.deepEqual(seen, { day: "#f2d492", dusk: "#ae9973", night: "#080714" });
  assert.equal(app.sky, undefined, "céu não voltou");
  // Trocar de paleta já no entardecer mantém o meio-termo da
  // paleta nova (stylizeGround lê a mesma fonte única).
  const morioh = MAP_PALETTES.find((p) => p.id === "morioh").colors;
  app.state.mapColors = { ...morioh };
  app.state.lightPreset = "dusk";
  app.mapApp.applyMapPalette();
  assert.equal(app.runtime.map.paint.background["background-color"], "#b7a3b6");
});

test("filtro do canvas inalterado (compensação é no fundo, não no filtro)", () => {
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(css, /\.map-dusk \.maplibregl-canvas \{\s*filter: brightness\(0\.72\) saturate\(1\.08\) sepia\(0\.12\);/);
  assert.match(css, /\.map-night \.maplibregl-canvas \{\s*filter: brightness\(0\.38\) saturate\(0\.72\) contrast\(1\.15\);/);
});
