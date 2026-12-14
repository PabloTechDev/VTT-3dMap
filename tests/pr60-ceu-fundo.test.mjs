/**
 * Xandre — tests/pr60-ceu-fundo.test.mjs
 * PR 60: céu como fundo de verdade (atrás do canvas do mapa,
 * background do estilo transparente — nada cortado no
 * horizonte) + marcador DOM atrás da câmera some.
 */
"use strict";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import {
  cameraGroundOffsetMeters, cameraDepthMeters, isBehindCamera, cameraFromMap,
} from "../src/map/camera-visibility.js";
import { FakeDocument, FakeWindow, FakeMap, FakeMapLibre, FakeMarker, FakeEl } from "./fakes.mjs";

function makeApp() {
  const doc = new FakeDocument();
  doc.weatherButtons = ["off", "rain", "storm"].map((mode) => {
    const b = new FakeEl("button"); b.dataset.weather = mode; return b;
  });
  const rafQueue = [];
  const app = createApp({
    document: doc, window: new FakeWindow(),
    location: { href: "http://localhost/mapa3d.html", search: "" },
    search: "", storage: createMemoryStorage(), mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null, setTimeout: () => 0, clearTimeout: () => {},
    setInterval: () => 1, clearInterval: () => {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {}, now: () => 300000,
    registerDomContentLoaded: false, hooks: {},
  });
  app.bootstrapMaster();
  app.runtime.mapLoaded = true;
  app.runtime.map = new FakeMap();
  return { app, doc, rafQueue };
}

test("câmera pura: atrás some, frente fica, histerese na borda", () => {
  const cam = { center: [-46.62, -23.6575], bearing: 0, pitch: 85, zoom: 19, heightPx: 900 };
  const off = cameraGroundOffsetMeters({ ...cam, lat: -23.6575 });
  assert.ok(off > 100 && off < 300, `câmera ~${Math.round(off)} m atrás do centro`);
  assert.ok(cameraDepthMeters(cam.center, cam) > 0, "centro na frente");
  const sul500 = [-46.62, -23.6575 - 500 / 110540];
  assert.equal(isBehindCamera(sul500, cam), true, "500 m atrás (sul, olhando norte) some");
  assert.equal(isBehindCamera([-46.62, -23.65], cam), false, "norte na frente fica");
  // girar 180 inverte
  assert.equal(isBehindCamera(sul500, { ...cam, bearing: 180 }), false);
  // pitch baixo: câmera longe atrás, ninguém some no mapa
  assert.equal(isBehindCamera(sul500, { ...cam, pitch: 0 }), false);
  // histerese: escondido só volta com folga
  const near = [-46.62, -23.6575 - (off - 3) / 110540]; // profundidade ~3 m
  assert.equal(isBehindCamera(near, cam, false), false);
  assert.equal(isBehindCamera(near, cam, true), true, "sem folga continua escondido");
  assert.equal(cameraFromMap(null), null);
});

test("ordem de camadas: céu z0 atrás do canvas do mapa, chuva/tokens acima", () => {
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(css, /\.sky-canvas \{[^}]*z-index: 0/s);
  assert.match(css, /#map \.maplibregl-canvas \{[^}]*z-index: 1/s);
  assert.match(css, /\.weather-canvas \{[^}]*z-index: 3/s);
  assert.match(css, /\.behind-camera \{[^}]*display: none !important/s);
  assert.match(css, /\.behind-camera \{[^}]*pointer-events: none/s);
  const skyJs = readFileSync(new URL("../src/map/sky.js", import.meta.url), "utf8");
  assert.match(skyJs, /insertBefore\(canvas, host\.firstChild\)/, "céu é o primeiro filho do #map");
  const phoneJs = readFileSync(new URL("../src/phone/phone.js", import.meta.url), "utf8");
  assert.ok(phoneJs.indexOf('querySelector(".sky-canvas")') < phoneJs.indexOf("g.drawImage(cv"),
    "foto: céu antes do mapa");
});

test("fundo do estilo transparente em qualquer período (céu é o fundo)", () => {
  const { app } = makeApp();
  app.runtime.map.styleLayers = [{ id: "background", type: "background" }];
  for (const preset of ["day", "dusk", "night"]) {
    app.state.lightPreset = preset;
    app.wind.applyMapLight();
    assert.equal(app.runtime.map.paint.background["background-opacity"], 0, preset);
  }
});

test("céu pinta a tela inteira atrás; astros só na faixa do horizonte", () => {
  const { app, rafQueue } = makeApp();
  app.state.lightPreset = "dusk";
  app.runtime.map.pitch = 82;
  assert.equal(app.sky.applySky(), true);
  rafQueue.shift()(300016);
  const canvas = app.sky._debug.canvas;
  const ctx = canvas.getContext("2d");
  const fills = ctx.ops.filter((o) => o.op === "fillRect");
  assert.ok(fills.length >= 2, "gradiente + fundo abaixo do horizonte");
  const host = app.doc?.getElementById?.("map");
  // sem horizonte: continua fundo, loop para (custo zero)
  app.runtime.map.pitch = 55;
  assert.equal(app.sky.applySky(), true);
  assert.equal(app.sky._debug.running, true); // um frame agendado
  rafQueue.shift()(300200);
  assert.equal(app.sky._debug.running, false, "loop parado sem horizonte");
});

test("token/pin atrás da câmera somem no app montado; girar traz de volta", () => {
  const { app } = makeApp();
  const m = app.runtime.map;
  m.center = { lng: -46.62, lat: -23.6575 };
  m.zoom = 19; m.pitch = 85; m.bearing = 0;
  app.state.snapToGrid = false;
  app.state.tokens.push(
    { id: "d", name: "D", color: "#c00", size: "M", type: "npc", col: 10, row: 10,
      freeCoords: [-46.62, -23.6575 - 500 / 110540], vision: 0 },
    { id: "joao", name: "João", color: "#06c", size: "M", type: "player", col: 11, row: 11,
      freeCoords: [-46.62, -23.65], vision: 5 },
  );
  app.state.pins.push({ id: "p1", name: "Zoo", icon: "pin", color: "#fff",
    coords: [-46.62, -23.6575 - 600 / 110540] });
  app.tokens.syncTokenMarkers();
  app.pins.buildPinMarkers();
  app.tokens.updateTokenDepthOrder(); // caminho do move do mapa
  const dEl = app.runtime.tokenMarkers.get("d").el;
  const jEl = app.runtime.tokenMarkers.get("joao").el;
  assert.ok(dEl.classList.contains("behind-camera"), "D atrás some (não gigante na frente)");
  assert.ok(!jEl.classList.contains("behind-camera"), "João na frente fica");
  assert.ok(app.runtime.pinMarkers.get("p1").el.classList.contains("behind-camera"), "pin atrás some");
  // profundidade PR 49 intacta
  assert.ok(Number(jEl.style.zIndex) >= 100);
  // girar 180: D volta, João some
  m.bearing = 180;
  app.tokens.updateTokenDepthOrder();
  assert.ok(!dEl.classList.contains("behind-camera"));
  assert.ok(jEl.classList.contains("behind-camera"));
});
