/**
 * Xandre — tests/pr60-ceu-fundo.test.mjs
 * PR 60/61: marcador DOM atrás da câmera some (bugfix mantido
 * no PR 61, que removeu o céu e restaurou o fundo normal).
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
  const cam = { center: [-46.62, -23.6575], bearing: 0, pitch: 70, zoom: 19, heightPx: 900 };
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
  const near = [-46.62, -23.6575 - (off + 17) / 110540]; // profundidade ~5 m (pitch 70, PR 61)
  assert.equal(isBehindCamera(near, cam, false), false);
  assert.equal(isBehindCamera(near, cam, true), true, "sem folga continua escondido");
  assert.equal(cameraFromMap(null), null);
});

test("fundo do estilo normal/opaco em qualquer período (PR 61: sem céu)", () => {
  const { app } = makeApp();
  app.runtime.map.styleLayers = [{ id: "background", type: "background" }];
  for (const preset of ["day", "dusk", "night"]) {
    app.state.lightPreset = preset;
    app.wind.applyMapLight();
    assert.equal(app.runtime.map.paint.background["background-opacity"], 1, preset);
  }
});

test("token/pin atrás da câmera somem no app montado; girar traz de volta", () => {
  const { app } = makeApp();
  const m = app.runtime.map;
  m.center = { lng: -46.62, lat: -23.6575 };
  m.zoom = 19; m.pitch = 70; m.bearing = 0;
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
