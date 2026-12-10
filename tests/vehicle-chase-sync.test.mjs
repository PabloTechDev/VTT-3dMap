/**
 * Xandre — tests/vehicle-chase-sync.test.mjs
 * PR 29 (Frente 3 — câmera dos jogadores acompanhando o veículo)
 *
 * Fail-before: na árvore PR 1–28, `hooks.sendCars` e
 * `hooks.broadcastStateSoon` não existem no `main.js` real —
 * o `driveStep` os chama atrás de `typeof` e nada sai da aba
 * do mestre durante a direção; a câmera dos jogadores só
 * atualiza no fim (stopDrive → persistState → onBroadcast).
 *
 * Padrão: tests/vehicle-sync-wiring.test.mjs (PR 28) — app
 * real via createApp, sem injetar os hooks sob teste.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

const CAR = { id: "car-1", type: "car", cx: -46.62, cy: -23.6575, hx: 2.3, hy: 1, rot: Math.PI / 2, height: 1.5, color: "#b0b0b0" };

function mountApp({ search = "", withCar = true, reset = true } = {}) {
  if (reset) FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const storage = createMemoryStorage();
  const app = createApp({
    document: doc,
    window: win,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    storage,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    // RAF não executa na hora: o driveLoop se reagendaria em
    // loop infinito (o teste chama driveStep direto, com relógio).
    requestAnimationFrame: () => 0,
    now: () => 1000,
    registerDomContentLoaded: false,
  });
  return { app, doc, win, storage };
}

function seedAndBootstrap(mount, { players = false } = {}) {
  const { app, storage } = mount;
  const payload = {
    version: 3,
    tokens: [token("tok-1", { name: "Jotaro", col: 10, row: 10 })],
    pins: [],
    drawings: [CAR],
    exploredRLE: [],
    settings: {},
  };
  storage.setItem("jojo_vtt_fontes_ipiranga_v2", JSON.stringify(payload));
  if (players) app.bootstrapPlayers();
  else app.bootstrap();
  if (app.runtime.map && !app.runtime.mapLoaded) app.runtime.map.fire("load");
  return app;
}

test("fiação: app.hooks tem sendCars e broadcastStateSoon (PR 29 — Frente 3)", () => {
  const mount = mountApp();
  const app = seedAndBootstrap(mount);
  assert.equal(typeof app.hooks.sendCars, "function", "hooks.sendCars não ligado no main.js");
  assert.equal(typeof app.hooks.broadcastStateSoon, "function", "hooks.broadcastStateSoon não ligado no main.js");
});

test("chase: durante a direção (sem soltar a tecla) o mestre emite {t:'cars'} pelo canal", () => {
  const mount = mountApp();
  const app = seedAndBootstrap(mount);
  const chan = app.runtime.syncChan;
  assert.ok(chan, "canal entre abas deve existir no app GM");
  chan.posted.length = 0;
  app.state.selectedObjectId = "car-1";
  app.state.selectedObjectIds = ["car-1"];
  const car = app.state.drawings.find((d) => d.id === "car-1");
  const cy0 = car.cy;
  assert.equal(app.vehicles.driveKey({ key: "w", preventDefault() {} }), true);
  // Vários frames SEM soltar a tecla (sem stopDrive, sem persistState).
  let now = 1016;
  for (let i = 0; i < 10; i++) {
    assert.equal(app.vehicles.driveStep(now), true);
    now += 16;
  }
  assert.ok(car.cy > cy0, "o carro andou na aba do mestre");
  assert.ok(app.vehicles._debug.driveKeys.has("w"), "a tecla continua pressionada");
  const carsMsgs = chan.posted.filter((m) => m && m.t === "cars");
  assert.ok(carsMsgs.length > 0, "nenhuma mensagem {t:'cars'} saiu durante a direção — a câmera dos jogadores fica parada até o fim");
  assert.equal(carsMsgs.at(-1).cars[0].id, "car-1");
  assert.ok(carsMsgs.at(-1).cars[0].cy > cy0, "a última amostra leva a posição nova do carro");
  app.vehicles._debug.driveKeys.clear();
  app.vehicles.driveStep(now + 16); // solta: stopDrive
});

test("chase: broadcastStateSoon do hook envia o state (fallback da troca de célula)", () => {
  const mount = mountApp();
  const app = seedAndBootstrap(mount);
  const chan = app.runtime.syncChan;
  chan.posted.length = 0;
  app.hooks.broadcastStateSoon();
  const states = chan.posted.filter((m) => m && m.t === "state");
  assert.ok(states.length > 0, "hooks.broadcastStateSoon não enviou o state");
  assert.ok(states[0].payload.drawings.some((d) => d.id === "car-1"));
});

test("chase: duas abas — o carro do jogador move-se DURANTE a direção, não só no fim", () => {
  const gmMount = mountApp();
  const gm = seedAndBootstrap(gmMount);
  // A aba dos jogadores monta DEPOIS, no mesmo barramento, e pede
  // o estado com {t:'hello'} (o mestre responde com o state).
  // Sem reset: o reset limparia o canal do mestre do barramento.
  const plMount = mountApp({ search: "?view=players&local=1", reset: false });
  // A aba dos jogadores não tem save próprio: recebe tudo do mestre.
  plMount.storage.setItem("jojo_vtt_fontes_ipiranga_v2", JSON.stringify({
    version: 3, tokens: [], pins: [], drawings: [], exploredRLE: [], settings: {},
  }));
  const players = plMount.app;
  players.bootstrapPlayers();
  if (players.runtime.map && !players.runtime.mapLoaded) players.runtime.map.fire("load");
  const pCar = () => players.state.drawings.find((d) => d.id === "car-1");
  assert.ok(pCar(), "o jogador recebeu o carro do mestre (hello/state)");
  const cy0 = pCar().cy;
  // O modo chase é do MESTRE (vai no `state` que ele transmite):
  // o `camMode` do jogador é sobrescrito a cada `state` que chega.
  gm.state.camMode = "car-1";
  players.state.camMode = "car-1"; // modo chase no jogador
  // O mestre dirige sem soltar a tecla.
  gm.state.selectedObjectId = "car-1";
  gm.state.selectedObjectIds = ["car-1"];
  assert.equal(gm.vehicles.driveKey({ key: "w", preventDefault() {} }), true);
  let now = 1016;
  for (let i = 0; i < 10; i++) {
    assert.equal(gm.vehicles.driveStep(now), true);
    now += 16;
  }
  assert.ok(gm.vehicles._debug.driveKeys.has("w"), "a tecla continua pressionada");
  assert.ok(pCar().cy > cy0, "o carro do jogador NÃO se moveu durante a direção (só moveria no fim)");
  // Sem loop de feedback: a aba dos jogadores não reemite.
  const plChan = players.runtime.syncChan;
  assert.ok(!plChan.posted.some((m) => m && (m.t === "cars" || m.t === "state" || m.t === "cam")),
    "a aba dos jogadores reemitiu sync — loop de feedback");
  // O modo chase do jogador sobreviveu às mensagens.
  assert.equal(players.state.camMode, "car-1");
  gm.vehicles._debug.driveKeys.clear();
  gm.vehicles.driveStep(now + 16);
});

test("chase: receber cars não tira o jogador do interior nem move a câmera livre", () => {
  const gmMount = mountApp();
  const gm = seedAndBootstrap(gmMount);
  const plMount = mountApp({ search: "?view=players&local=1", reset: false });
  plMount.storage.setItem("jojo_vtt_fontes_ipiranga_v2", JSON.stringify({
    version: 3, tokens: [], pins: [], drawings: [], exploredRLE: [], settings: {},
  }));
  const players = plMount.app;
  players.bootstrapPlayers();
  if (players.runtime.map && !players.runtime.mapLoaded) players.runtime.map.fire("load");
  players.state.camMode = "free";
  const camBefore = { ...players.state.playerCam };
  gm.hooks.sendCars({ id: "car-1", cx: -46.62, cy: -23.65, rot: 1 });
  assert.equal(players.state.camMode, "free", "cars não deve trocar o modo de câmera");
  assert.deepEqual(players.state.playerCam, camBefore, "cars não deve mover a câmera livre");
});
