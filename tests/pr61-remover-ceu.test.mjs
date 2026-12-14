/**
 * Xandre — tests/pr61-remover-ceu.test.mjs
 * PR 61: céu removido a pedido do Pablo (2026-12-14), câmera de
 * volta ao normal (pitch máx. 70°). Estruturas do PR 59, chuva
 * do PR 56, ciclo/postes e o bugfix de marcador atrás da
 * câmera (PR 60) ficam.
 */
"use strict";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { list } from "../src/entities/structures/registry.js";
import "../src/entities/structures/index.js";
import { FakeDocument, FakeWindow, FakeMap, FakeMapLibre, FakeMarker, FakeEl } from "./fakes.mjs";

function makeApp({ players = false } = {}) {
  const doc = new FakeDocument();
  doc.weatherButtons = ["off", "rain", "storm"].map((mode) => {
    const b = new FakeEl("button"); b.dataset.weather = mode; return b;
  });
  const rafQueue = [];
  const app = createApp({
    document: doc, window: new FakeWindow(),
    location: { href: "http://localhost/mapa3d.html", search: players ? "?view=players" : "" },
    search: players ? "?view=players" : "", storage: createMemoryStorage(), mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null, setTimeout: () => 0, clearTimeout: () => {},
    setInterval: () => 1, clearInterval: () => {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {}, now: () => 300000,
    registerDomContentLoaded: false, hooks: {},
  });
  if (players) app.bootstrapPlayers(); else app.bootstrapMaster();
  app.runtime.mapLoaded = true;
  app.runtime.map = new FakeMap();
  return { app, doc, rafQueue };
}

test("sem céu: módulo, canvas, botão e hooks removidos", () => {
  assert.equal(existsSync(new URL("../src/map/sky.js", import.meta.url)), false,
    "src/map/sky.js apagado");
  for (const f of ["src/main.js", "src/map/map.js", "src/map/wind.js",
                   "src/ui/events.js", "src/phone/phone.js", "mapa3d.html", "mapa3d.css"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.ok(!/sky-canvas|applySky|btn-cam-sky|createSky/.test(src), `${f} sem resíduo do céu`);
  }
  const { app } = makeApp();
  assert.equal(app.sky, undefined, "app montado sem sky");
  assert.equal(app.hooks.applySky, undefined, "sem hook applySky");
});

test("câmera normal: pitch máx. 70 no mapa, slider e store", () => {
  const mapJs = readFileSync(new URL("../src/map/map.js", import.meta.url), "utf8");
  assert.match(mapJs, /maxPitch: 70/);
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  assert.match(html, /id="rng-pitch"[^>]*max="70"/);
  assert.ok(!html.includes("Olhar o céu"));
});

test("o que fica: 72 estruturas, chuva/ciclo/postes, fundo opaco", () => {
  assert.equal(list().length, 72, "lote do PR 59 intacto");
  const { app, doc } = makeApp();
  doc.weatherButtons[1].click(); // chuva
  assert.equal(app.state.weather, "rain");
  app.state.lightPreset = "night";
  app.runtime.map.styleLayers = [{ id: "background", type: "background" }];
  app.wind.applyMapLight();
  assert.equal(app.runtime.map.paint.background["background-opacity"], 1,
    "fundo normal, sem transparência do céu");
  // poste aceso continua no caminho comum
  app.build.placePointObject("pole", { lng: -46.62, lat: -23.6575 });
  assert.ok(app.state.drawings.some((d) => d.type === "pole"));
});

test("save antigo com campo/pitch do céu não quebra", () => {
  const gm = makeApp();
  const payload = JSON.parse(JSON.stringify(gm.app.store.buildSavePayload()));
  payload.settings.sky = { preset: "dusk" }; // resíduo hipotético
  payload.settings.playerCam = { center: [-46.62, -23.6575], zoom: 17, pitch: 85, bearing: 0 };
  const player = makeApp({ players: true });
  player.app.sync.applyRemoteState({ t: "state", payload, camMode: "free" });
  assert.equal(player.app.state.playerCam.pitch, 70);
});
