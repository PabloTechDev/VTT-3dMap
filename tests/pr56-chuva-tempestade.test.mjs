/**
 * Xandre — tests/pr56-chuva-tempestade.test.mjs
 * PR 56: chuva/tempestade locais à câmera (custo fixo, gotas
 * recicladas, densidade por zoom), controle do mestre em
 * settings sincronizando para jogadores, interior sem chuva,
 * raio contido, fiação real via createApp.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import {
  sanitizeWeather,
  rainDensityForZoom,
  rainCountFor,
  MAX_DROPS,
  LIGHTNING_MIN_GAP_MS,
  LIGHTNING_MAX_ALPHA,
} from "../src/map/weather.js";
import { FakeDocument, FakeWindow, FakeMap, FakeMapLibre, FakeMarker, FakeEl } from "./fakes.mjs";

function makeApp({ players = false } = {}) {
  const doc = new FakeDocument();
  doc.weatherButtons = ["off", "rain", "storm"].map((mode) => {
    const b = new FakeEl("button");
    b.dataset.weather = mode;
    return b;
  });
  const win = new FakeWindow();
  let now = 100000;
  const rafQueue = [];
  const search = players ? "?view=players" : "";
  const app = createApp({
    document: doc,
    window: win,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    search,
    storage: createMemoryStorage(),
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    now: () => now,
    registerDomContentLoaded: false,
    hooks: {},
  });
  if (players) app.bootstrapPlayers();
  else app.bootstrapMaster();
  app.runtime.mapLoaded = true;
  app.runtime.map = new FakeMap();
  app.runtime.map.zoom = 17;
  return { app, doc, rafQueue, advance: (ms) => { now += ms; }, get now() { return now; } };
}

test("densidade por zoom: jogo cheio, mapa todo ~90% menos", () => {
  assert.equal(rainDensityForZoom(17), 1);
  assert.equal(rainDensityForZoom(19), 1);
  assert.ok(rainDensityForZoom(14.08) <= 0.1, "piso do mapa quase sem chuva");
  const jogo = rainCountFor("rain", 17, 1440, 900);
  const todo = rainCountFor("rain", 14.08, 1440, 900);
  assert.ok(todo <= jogo * 0.12, `${todo} vs ${jogo}`);
  assert.equal(rainCountFor("off", 17, 1440, 900), 0);
  // celular pequeno tem teto menor que desktop; tempestade tem teto absoluto
  assert.ok(rainCountFor("rain", 17, 390, 780) < jogo);
  assert.ok(rainCountFor("storm", 19, 3840, 2160) <= MAX_DROPS);
  assert.ok(rainCountFor("storm", 17, 1440, 900) > jogo);
});

test("sanitize: save antigo/inválido nasce desligado", () => {
  assert.equal(sanitizeWeather(undefined), "off");
  assert.equal(sanitizeWeather("granizo"), "off");
  assert.equal(sanitizeWeather("rain"), "rain");
  assert.equal(sanitizeWeather("storm"), "storm");
});

test("fiação real: botão do mestre liga chuva, persiste em settings e desenha", () => {
  const { app, doc } = makeApp();
  assert.equal(app.state.weather, "off");
  doc.weatherButtons[1].click(); // Chuva
  assert.equal(app.state.weather, "rain");
  assert.equal(doc.weatherButtons[1].getAttribute("aria-pressed"), "true");
  assert.equal(app.store.buildSavePayload().settings.weather, "rain");
  app.weather.tickWeather(100016);
  assert.ok(app.weather._debug.activeDrops > 50, "gotas ativas no zoom de jogo");
  const ctx = app.weather._debug.canvas.getContext("2d");
  assert.ok(ctx.ops.some((o) => o.op === "stroke"), "desenhou as gotas");
  // afastar até o mapa todo derruba a contagem drasticamente
  app.runtime.map.zoom = 14.08;
  app.weather.tickWeather(100032);
  assert.ok(app.weather._debug.activeDrops <= 20);
  // desligar para tudo
  doc.weatherButtons[0].click();
  app.weather.tickWeather(100048);
  assert.equal(app.weather._debug.activeDrops, 0);
});

test("jogador recebe o tempo pelo payload e não controla", () => {
  const gm = makeApp();
  gm.doc.weatherButtons[2].click(); // Tempestade
  const payload = JSON.parse(JSON.stringify(gm.app.store.buildSavePayload()));
  const player = makeApp({ players: true });
  player.app.sync.applyRemoteState({ t: "state", payload, camMode: "free" });
  assert.equal(player.app.state.weather, "storm");
  player.app.runtime.map.zoom = 17; // sync pula para a câmera do mestre (14,6); jogador aproxima
  player.app.weather.tickWeather(100016);
  assert.ok(player.app.weather._debug.activeDrops > 50);
});

test("interior sem chuva e aba oculta sem desenho", async () => {
  const { app, doc } = makeApp();
  doc.weatherButtons[1].click();
  app.weather.tickWeather(100016);
  assert.ok(app.weather._debug.activeDrops > 0);
  const { sanitizeObject } = await import("../src/entities/objects.js");
  const parent = sanitizeObject({ id: "galpao", type: "galpao-industrial", cx: -46.62, cy: -23.6575, hx: 15, hy: 12, rot: 0, height: 8, color: "#666666", children: [] });
  app.state.drawings.push(parent);
  app.interiors.enterInterior(parent.id);
  app.weather.tickWeather(100032);
  assert.equal(app.weather._debug.activeDrops, 0, "dentro do galpão não chove");
  app.interiors.exitInterior();
  app.weather.tickWeather(100048);
  assert.ok(app.weather._debug.activeDrops > 0, "saiu, a chuva volta");
  doc.hidden = true;
  app.weather.tickWeather(100064);
  assert.equal(app.weather._debug.activeDrops, 0, "aba oculta não desenha");
});

test("tempestade: raio ocasional, clarão com teto, intervalo mínimo", () => {
  const { app, doc } = makeApp();
  doc.weatherButtons[2].click();
  let t = 100000;
  for (let i = 0; i < 400; i++) { t += 100; app.weather.tickWeather(t); }
  const strikes = app.weather._debug.strikes;
  assert.ok(strikes >= 2, `raios em 40s: ${strikes}`);
  assert.ok(strikes <= Math.ceil(40000 / LIGHTNING_MIN_GAP_MS) + 1, "sem metralhadora");
  assert.ok(LIGHTNING_MAX_ALPHA <= 0.3, "clarão moderado");
  const ctx = app.weather._debug.canvas.getContext("2d");
  assert.ok(ctx.ops.some((o) => o.op === "fillRect"), "véu/clarão desenhados");
});

test("save antigo sem weather abre desligado; payload novo faz round-trip", () => {
  const { app } = makeApp();
  const payload = app.store.buildSavePayload();
  delete payload.settings.weather;
  app.store.applyPayload(JSON.parse(JSON.stringify(payload)));
  assert.equal(app.state.weather, "off");
  payload.settings.weather = "storm";
  app.store.applyPayload(JSON.parse(JSON.stringify(payload)));
  assert.equal(app.state.weather, "storm");
});

test("HTML/CSS: botões do tempo e canvas sem interceptar clique", () => {
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  for (const mode of ["off", "rain", "storm"])
    assert.ok(html.includes(`data-weather="${mode}"`), mode);
  assert.ok(html.includes("Sem chuva") && html.includes("Tempestade"));
  assert.ok(/\.weather-canvas\s*\{[^}]*pointer-events:\s*none/.test(css));
});
