/**
 * Xandre — tests/pr41-ajustes.test.mjs
 * PR 41 (direção como automóvel real + ajustes)
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { sanitizeObject } from "../src/entities/objects.js";
import { driveCommand, normalizeAngle } from "../src/entities/player-move.js";
import {
  OPEN_METEO_URL,
  WEATHER_REFRESH_MS,
  parseOpenMeteoWeather,
  renderClima,
} from "../src/phone/extras.js";
import { FakeDocument, FakeWindow, FakeMapLibre, FakeMarker, FakeEl, token } from "./fakes.mjs";

const flush = async (n = 24) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
const angleNear = (a, b) => Math.abs(normalizeAngle(a - b)) < 1e-6;

function makePlayerApp({ fetch, intervals = [], timeouts = [] } = {}) {
  const doc = new FakeDocument();
  const joy = new FakeEl("div");
  joy.hidden = true;
  const joyBtns = ["up", "left", "right", "down"].map((dir) => {
    const b = new FakeEl("button");
    b.dataset.moveDir = dir;
    return b;
  });
  joy.querySelectorAll = (sel) => (sel === "[data-move-dir]" ? joyBtns : []);
  doc.els.set("move-joystick", joy);
  const win = new FakeWindow();
  let now = 100000;
  const app = createApp({
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html?view=players", search: "?view=players" },
    search: "?view=players",
    storage: createMemoryStorage(),
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null,
    fetch,
    setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
    clearTimeout: () => {},
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    now: () => now,
    registerDomContentLoaded: false,
    hooks: {},
  });
  app.bootstrapPlayers(); // entrypoint real: liga WASD/joystick/celular
  return { app, doc, win, joy, joyBtns, intervals, timeouts, advance: (ms) => { now += ms; } };
}

function setupVehicle(app, { type = "car", rot = 0, ownerUid = "uid-ana", moveSeq = 0 } = {}) {
  const center = app.geo.cellToCenter(142, 164);
  const car = sanitizeObject({ type, cx: center[0], cy: center[1], rot }, 0);
  app.state.drawings.push(car);
  const tok = {
    ...token("tok-ana", { name: "Ana" }),
    col: 140, row: 160, ownerUid, boardedAt: null, moveSeq,
  };
  app.state.tokens.push(tok);
  app.cloud.uid = ownerUid;
  const sent = [];
  app.cloud.sendMoveIntent = (intent) => { sent.push(intent); return Promise.resolve(); };
  app.runtime.mapLoaded = true;
  app.runtime.map = {
    getSource: () => null,
    getLayer: () => null,
    queryRenderedFeatures: () => [],
    getCanvas: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) }),
    unproject: ([x, y]) => ({ lng: car.cx + (x - 400) / 100000, lat: car.cy + (300 - y) / 100000 }),
  };
  return { car, tok, sent };
}

function driveFrames(app, start, frames, stepMs = 50) {
  let now = start;
  for (let i = 0; i < frames; i++) {
    now += stepMs;
    app.vehicles.driveStep(now);
  }
  return now;
}

test("comando de direção: A/D giram, W/S são longitudinais, combinações são estáveis", () => {
  assert.deepEqual(driveCommand(["w"]), { steer: 0, throttle: 1 });
  assert.deepEqual(driveCommand(["s"]), { steer: 0, throttle: -1 });
  assert.deepEqual(driveCommand(["a"]), { steer: 1, throttle: 1 });
  assert.deepEqual(driveCommand(["d"]), { steer: -1, throttle: 1 });
  assert.deepEqual(driveCommand(["w", "a"]), { steer: 1, throttle: 1 });
  assert.deepEqual(driveCommand(["s", "d"]), { steer: -1, throttle: -1 });
  assert.deepEqual(driveCommand(["a", "d"]), { steer: 0, throttle: 1 });
  assert.deepEqual(driveCommand(["w", "s"]), { steer: 0, throttle: 0 });
});

test("piloto: A gira gradualmente à esquerda e avança em arco, sem deslizar (PR 55)", async () => {
  const ctx = makePlayerApp();
  const { car, sent } = setupVehicle(ctx.app, { rot: 0 }); // frente leste
  assert.ok(ctx.app.movement.sendIntent("board", { carId: car.id }));
  assert.equal(ctx.app.movement.roleOf(ctx.app.movement.myToken()), "driver");
  const x0 = car.cx, y0 = car.cy;
  ctx.win.fire("keydown", { key: "a", preventDefault() {} });
  await flush();
  assert.deepEqual(sent.at(-1).keys, ["a"]);
  driveFrames(ctx.app, 100000, 17); // 850 ms segurando ≈ 89° (curva gradual PR 55)
  const deg = (car.rot * 180) / Math.PI;
  assert.ok(deg > 85 && deg < 93, `frente deveria estar ~norte depois de segurar, rot=${deg}°`);
  assert.ok(car.cy > y0, "avançou para a nova frente (norte)");
  assert.ok(car.cx > x0, "o arco começa seguindo a frente antiga (leste), não desliza de lado");
  // Segurar continua girando além dos 90° (não há alvo seco).
  driveFrames(ctx.app, 100850, 4);
  assert.ok((car.rot * 180) / Math.PI > 110, "segurando, continua a curva");
  ctx.win.fire("keyup", { key: "a" });
  const stopped = car.rot;
  driveFrames(ctx.app, 101050, 4);
  assert.ok(Math.abs(car.rot - stopped) < 1e-9, "soltar para de girar");
});

test("piloto: toque curto em D gira poucos graus e para (PR 55, não completa 90°)", async () => {
  const ctx = makePlayerApp();
  const { car } = setupVehicle(ctx.app, { type: "bike", rot: Math.PI / 2 }); // frente norte
  assert.ok(ctx.app.movement.sendIntent("board", { carId: car.id }));
  const x0 = car.cx, y0 = car.cy;
  ctx.win.fire("keydown", { key: "d", preventDefault() {} });
  driveFrames(ctx.app, 100000, 2); // ~100 ms de toque
  ctx.win.fire("keyup", { key: "d" });
  await flush();
  driveFrames(ctx.app, 100100, 6);
  const turned = ((Math.PI / 2 - car.rot) * 180) / Math.PI;
  assert.ok(turned > 1 && turned < 10, `toque deveria girar poucos graus, girou ${turned}°`);
  assert.ok(car.cx > x0 && car.cy > y0, "avançou em arco leve para a frente");
});

test("mestre: mesma direção gradual em orientações diferentes; S recua sem girar (PR 55)", () => {
  for (const [rot, key, sign] of [
    [0, "d", -1],
    [Math.PI / 2, "a", 1],
    [Math.PI, "a", 1],
    [(3 * Math.PI) / 2, "d", -1],
    [Math.PI / 4, "a", 1],
  ]) {
    const ctx = makePlayerApp();
    const { car } = setupVehicle(ctx.app, { rot });
    ctx.app.state.selectedObjectId = car.id;
    ctx.app.state.selectedObjectIds = [car.id];
    assert.ok(ctx.app.vehicles.driveKey({ key, preventDefault() {} }));
    driveFrames(ctx.app, 100000, 17); // 850 ms ≈ 89°
    const turned = (normalizeAngle(car.rot - rot) * 180) / Math.PI;
    assert.ok(Math.sign(turned) === sign && Math.abs(turned) > 85 && Math.abs(turned) < 93,
      `rot inicial ${rot}, tecla ${key}: girou ${turned}°`);
    ctx.app.vehicles._debug.driveKeys.clear();
  }

  const ctx = makePlayerApp();
  const { car } = setupVehicle(ctx.app, { rot: Math.PI / 2 });
  ctx.app.state.selectedObjectId = car.id;
  ctx.app.state.selectedObjectIds = [car.id];
  const y0 = car.cy;
  assert.ok(ctx.app.vehicles.driveKey({ key: "s", preventDefault() {} }));
  driveFrames(ctx.app, 100000, 2);
  assert.ok(car.cy < y0, "S recua em relação à frente norte");
  assert.ok(angleNear(car.rot, Math.PI / 2));
});

test("embarque do jogador: chip menor de ocupante, piloto imediato e seq não volta após reload", async () => {
  const ctx = makePlayerApp();
  const { car, tok, sent } = setupVehicle(ctx.app, { moveSeq: 41 });
  // Sem queryRenderedFeatures: o fallback geométrico precisa estar ligado no main.js.
  assert.equal(ctx.app.vehicles.pickCar({ x: 400, y: 300 }, { lng: car.cx, lat: car.cy })?.id, car.id);
  assert.ok(ctx.app.movement.sendIntent("board", { carId: car.id }));
  await flush();
  assert.equal(sent.at(-1).seq, 42, "intenção continua depois do moveSeq salvo, não reinicia em 1");
  assert.equal(tok.inCar, car.id);
  assert.ok(Number.isFinite(tok.boardedAt));
  assert.equal(ctx.app.movement.roleOf(tok), "driver", "piloto sem ação do mestre");
  const badge = ctx.app.vehicles._debug.carBadges.get(car.id);
  assert.ok(badge, "badge de ocupantes criado no app montado");
  assert.match(badge.el.innerHTML, /cb-chip mine/);
  assert.match(badge.el.innerHTML, /data-tk="tok-ana"/);
  const marker = ctx.app.runtime.tokenMarkers.get(tok.id);
  if (marker) assert.equal(marker.el.style.display, "none", "token grande some, fica o ícone menor");
});

test("joystick: sem dica de instruções; só recusa aparece temporariamente", async () => {
  const ctx = makePlayerApp();
  setupVehicle(ctx.app);
  ctx.app.movement.refreshUI();
  assert.equal(ctx.joy.hidden, false);
  assert.equal(ctx.doc.getElementById("move-status").textContent, "");
  const far = ctx.app.geo.cellToCenter(10, 10);
  assert.equal(ctx.app.movement.sendIntent("drag", { col: 10, row: 10, lng: far[0], lat: far[1] }), false);
  assert.match(ctx.doc.getElementById("move-status").textContent, /visão/);
  const clear = ctx.timeouts.find((t) => t.ms === 2500);
  assert.ok(clear, "recusa some sozinha");
  clear.fn();
  assert.equal(ctx.doc.getElementById("move-status").textContent, "");
});

const OPEN_METEO_FIXTURE = {
  current: {
    time: "2026-12-11T15:15",
    temperature_2m: 27.4,
    relative_humidity_2m: 58,
    apparent_temperature: 29.1,
    is_day: 1,
    weather_code: 2,
    wind_speed_10m: 12.6,
  },
  hourly: {
    time: ["2026-12-11T15:00", "2026-12-11T16:00", "2026-12-11T17:00", "2026-12-11T18:00", "2026-12-11T19:00", "2026-12-11T20:00"],
    temperature_2m: [27, 27, 26, 25, 24, 23],
    weather_code: [2, 2, 3, 61, 61, 3],
  },
  daily: {
    time: ["2026-12-11"],
    temperature_2m_max: [29.2],
    temperature_2m_min: [19.8],
  },
};

test("clima real: Open-Meteo sem chave, parse e render com fonte/horário", () => {
  assert.match(OPEN_METEO_URL, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?/);
  assert.match(OPEN_METEO_URL, /latitude=-23\.6575/);
  assert.match(OPEN_METEO_URL, /longitude=-46\.62/);
  assert.doesNotMatch(OPEN_METEO_URL, /api[_-]?key/i);
  const data = parseOpenMeteoWeather(OPEN_METEO_FIXTURE, 123456);
  assert.equal(data.temp, 27);
  assert.equal(data.feels, 29);
  assert.equal(data.humidity, 58);
  assert.equal(data.wind, 13);
  assert.equal(data.min, 20);
  assert.equal(data.max, 29);
  assert.match(data.condicao, /Parcialmente nublado/);
  assert.equal(data.horas.length, 6);
  const html = renderClima(new Date(2026, 11, 11, 15, 20), { status: "ready", data, fetchedAt: 123456 });
  assert.match(html, /27°/);
  assert.match(html, /Open-Meteo/);
  assert.match(html, /15:15/);
  assert.match(html, /Reviravolta do dia/);
});

test("clima real: busca ao abrir, atualiza a cada 15 min e degrada offline com reserva", async () => {
  let calls = 0;
  const intervals = [];
  const ctx = makePlayerApp({
    intervals,
    fetch: async (url) => {
      calls++;
      assert.equal(url, OPEN_METEO_URL);
      return { ok: true, status: 200, json: async () => OPEN_METEO_FIXTURE };
    },
  });
  ctx.app.phone.phoneGo("clima");
  await flush();
  assert.equal(calls, 1);
  assert.match(ctx.doc.getElementById("ph-view").innerHTML, /Open-Meteo/);
  const refresh = intervals.find((i) => i.ms === WEATHER_REFRESH_MS);
  assert.ok(refresh, "timer de atualização automática");
  assert.equal(WEATHER_REFRESH_MS, 15 * 60 * 1000);
  refresh.fn();
  await flush();
  assert.equal(calls, 2, "atualizou sem recarregar manualmente");

  const offline = makePlayerApp({
    fetch: async () => { throw new Error("sem rede"); },
  });
  offline.app.phone.phoneGo("clima");
  await flush();
  const html = offline.doc.getElementById("ph-view").innerHTML;
  assert.match(html, /sem conexão|não consegui atualizar/i);
  assert.match(html, /reserva|fictícia/i);
  assert.match(html, /Clima Bizarro/);
});

test("LilZap: ações têm respiro e hierarquia antes da lista de contatos", () => {
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  const phone = readFileSync(new URL("../src/phone/phone.js", import.meta.url), "utf8");
  assert.match(phone, /class="ph-zap-actions"/);
  assert.match(phone, /ph-add-contact-btn/);
  assert.match(css, /\.ph-zap-actions \{[^}]*display: grid;[^}]*gap: 0\.55em;[^}]*margin: 0 0 1em;[^}]*padding-bottom: 1em;/s);
  assert.match(css, /\.ph-zap-actions \.ph-btn \{[^}]*width: 100%;[^}]*min-height: 48px;/s);
  assert.match(css, /\.ph-contacts \{[^}]*margin-top: 0\.9em;/s);
});
