/**
 * Xandre — tests/camera.test.mjs
 * PR 7 (main.js: init do mapa + câmera/sync + bootstrap)
 *
 * Testes Node sem dependências (`node --test`). Cobre
 * `createSync` e `createCamera` (seção 12b de `mapa3d.js`):
 * `sendSync` / `broadcastStateSoon` (debounce de 120 ms),
 * `applyRemoteState` / `applyRemoteCam` / `applyRemoteCars`,
 * `setCamMode`, `chaseTick` com relógio falso, `playersKeys`,
 * `openPlayersTab` e o canal sem `BroadcastChannel` (no-op).
 * Usa os módulos reais dos PRs 1–6 (`makeCtx`) e um
 * `FakeBroadcastChannel` com barramento entre abas.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { makeCtx, token, FakeBroadcastChannel, FakeDocument, FakeWindow, FakeMarker } from "./fakes.mjs";
import { createSync, SYNC_CHANNEL, SYNC_DEBOUNCE_MS } from "../src/camera/sync.js";
import { createCamera, CHASE, CHASE_TYPE } from "../src/camera/camera.js";

// ---------------------------------------------------------------------------
// Montagem
// ---------------------------------------------------------------------------

/** Relógio falso: agenda sem rodar; `runAll` dispara o que não foi limpo. */
function makeTimer() {
  const timers = [];
  let nextId = 1;
  return {
    timers,
    setTimeout: (fn, ms) => {
      const t = { fn, ms, id: nextId++, cleared: false };
      timers.push(t);
      return t.id;
    },
    clearTimeout: (id) => {
      const t = timers.find((t) => t.id === id);
      if (t) t.cleared = true;
    },
    runAll() {
      for (const t of timers.filter((t) => !t.cleared)) t.fn();
    },
  };
}

function makeCamRuntime() {
  return {
    gmCamBackup: null,
    camSendRAF: 0,
    pcamMarker: null,
    chaseOn: false,
    chaseCur: null,
    chaseStart: 0,
    chaseLast: 0,
    lastRemoteSmoke: 0,
    playersGotFirst: false,
  };
}

/**
 * Monta sync + câmera sobre um `makeCtx()` real. `playersMode`
 * falso por padrão (mestre). `deps` usa os módulos reais.
 */
function makeCamCtx({ playersMode = false, roomParam = "" } = {}) {
  FakeBroadcastChannel.reset();
  const base = makeCtx();
  const timer = makeTimer();
  const rafCalls = [];
  // Reusa o `calls` do makeCtx (contadores `persist`/`persistSoon`
  // ao vivo) e zera só os arrays de notificação deste teste.
  const calls = base.calls;
  calls.notify = [];
  calls.status = [];
  calls.phoneToggle = 0;
  calls.phoneEscape = 0;
  calls.drawVisionFogSoon = 0;
  calls.warn = [];
  const doc = base.doc;
  const win = new FakeWindow();
  const hooks = {
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html", search: "" },
    getEl: base.getEl,
    mapLib: { Marker: FakeMarker },
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setTimeout: timer.setTimeout,
    clearTimeout: timer.clearTimeout,
    now: () => base.clock.now,
    requestAnimationFrame: (fn) => { rafCalls.push(fn); return rafCalls.length; },
    notify: (m, v) => calls.notify.push([m, v || ""]),
    setStatus: (t) => calls.status.push(t),
    phoneToggle: () => { calls.phoneToggle++; },
    phoneEscape: () => { calls.phoneEscape++; },
    drawVisionFogSoon: () => { calls.drawVisionFogSoon++; },
    warn: (...args) => calls.warn.push(args),
  };
  const camRuntime = makeCamRuntime();
  const deps = {
    chrome: base.chrome,
    wind: base.wind,
    fog: base.fog,
    tokens: base.tokens,
    pins: base.pins,
    drawings: base.drawings,
    vehicles: base.vehicles,
    minimap: base.minimap,
  };
  const sync = createSync({
    state: base.state, geo: base.geo, region: base.region,
    runtime: base.runtime, env: { playersMode, roomParam },
    hooks, deps, getStore: () => base.store, camRuntime,
  });
  deps.sync = sync;
  deps.store = base.store;
  const camera = createCamera({
    state: base.state, geo: base.geo, region: base.region,
    runtime: base.runtime, env: { playersMode, roomParam },
    hooks, deps, camRuntime,
  });
  deps.camera = camera;
  return { ...base, timer, rafCalls, calls, doc, win, hooks, deps, sync, camera, camRuntime };
}

function carObj(id, over = {}) {
  return {
    id, type: "car", cx: -46.62, cy: -23.6575, hx: 2.2, hy: 1.1,
    rot: 0, fx: 1, fy: 1, height: 1.5, color: "#b03a3a", alpha: 0,
    passengers: [], speed: 0, angle: 0, headlights: false, broken: false,
    ...over,
  };
}

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

test("CHASE e CHASE_TYPE conferem com o original", () => {
  assert.deepEqual(CHASE, { zoom: 20.7, pitch: 66, ahead: 16, posRate: 6, angRate: 3.2 });
  assert.deepEqual(CHASE_TYPE, {
    car: {},
    bus: { zoom: 20.1, ahead: 24 },
    metro: { zoom: 19.3, ahead: 40 },
    bike: { zoom: 21.4, ahead: 8 },
  });
  assert.equal(SYNC_CHANNEL, "jojo_vtt_sync_v1");
  assert.equal(SYNC_DEBOUNCE_MS, 120);
});

// ---------------------------------------------------------------------------
// sendSync / broadcastStateSoon
// ---------------------------------------------------------------------------

test("broadcastStateNow envia { t: 'state', payload, camMode } pelo canal", () => {
  const ctx = makeCamCtx();
  ctx.state.tokens.push(token("tok-1", { name: "Jotaro" }));
  ctx.sync.broadcastStateNow();
  const chan = ctx.runtime.syncChan;
  assert.equal(chan.posted.length, 1);
  const msg = chan.posted[0];
  assert.equal(msg.t, "state");
  assert.equal(msg.camMode, ctx.state.camMode);
  assert.ok(msg.payload.tokens.some((t) => t.id === "tok-1"));
});

test("broadcastStateSoon usa debounce de 120 ms: duas chamadas, um envio", () => {
  const ctx = makeCamCtx();
  ctx.sync.broadcastStateSoon();
  ctx.sync.broadcastStateSoon();
  assert.equal(ctx.timer.timers.filter((t) => !t.cleared).length, 1);
  assert.equal(ctx.timer.timers[0].ms, 120);
  ctx.timer.runAll();
  assert.equal(ctx.runtime.syncChan.posted.length, 1);
});

test("broadcastStateSoon não agenda na aba dos jogadores", () => {
  const ctx = makeCamCtx({ playersMode: true });
  ctx.sync.broadcastStateSoon();
  assert.equal(ctx.timer.timers.length, 0);
});

test("sendCam envia { t: 'cam', cam, mode, live } com a playerCam atual", () => {
  const ctx = makeCamCtx();
  ctx.state.playerCam = { center: [-46.62, -23.6575], zoom: 18, pitch: 60, bearing: 30 };
  ctx.sync.sendCam(true);
  const msg = ctx.runtime.syncChan.posted[0];
  assert.equal(msg.t, "cam");
  assert.deepEqual(msg.cam, ctx.state.playerCam);
  assert.equal(msg.mode, ctx.state.camMode);
  assert.equal(msg.live, true);
});

test("sendCars envia um único carro com id/cx/cy/rot", () => {
  const ctx = makeCamCtx();
  const car = carObj("car-9", { cx: -46.61, cy: -23.66, rot: 1.2 });
  ctx.sync.sendCars(car);
  const msg = ctx.runtime.syncChan.posted[0];
  assert.equal(msg.t, "cars");
  assert.deepEqual(msg.cars, [{ id: "car-9", cx: -46.61, cy: -23.66, rot: 1.2 }]);
});

test("sem BroadcastChannel, o sync vira no-op sem lançar", () => {
  const base = makeCtx();
  const hooks = {
    document: base.doc, getEl: base.getEl,
    BroadcastChannel: null, // nem global, nem injetado
    setTimeout: (fn) => { fn(); return 0; },
  };
  const sync = createSync({
    state: base.state, geo: base.geo, region: base.region,
    runtime: base.runtime, env: {}, hooks,
    deps: {}, getStore: () => base.store,
  });
  assert.equal(base.runtime.syncChan, null);
  assert.equal(sync._debug.channelAvailable, false);
  assert.doesNotThrow(() => sync.broadcastStateNow());
  assert.doesNotThrow(() => sync.broadcastStateSoon());
});

// ---------------------------------------------------------------------------
// openPlayersTab
// ---------------------------------------------------------------------------

test("openPlayersTab abre ?view=players&local=1&room= e agenda o primeiro envio em 1200 ms", () => {
  const ctx = makeCamCtx({ roomParam: "ABC123" });
  ctx.sync.openPlayersTab();
  assert.equal(ctx.win.opened.length, 1);
  assert.equal(ctx.win.opened[0].url, "http://localhost/mapa3d.html?view=players&local=1&room=ABC123");
  assert.equal(ctx.win.opened[0].target, "jojo_vtt_players");
  assert.equal(ctx.timer.timers.length, 1);
  assert.equal(ctx.timer.timers[0].ms, 1200);
  ctx.timer.runAll();
  assert.equal(ctx.runtime.syncChan.posted.length, 1);
  assert.equal(ctx.runtime.syncChan.posted[0].t, "state");
});

test("openPlayersTab sem room não inclui &room=; pop-up bloqueado avisa por toast", () => {
  const ctx = makeCamCtx();
  ctx.win.openReturns = null;
  ctx.sync.openPlayersTab();
  assert.equal(ctx.win.opened[0].url, "http://localhost/mapa3d.html?view=players&local=1");
  assert.equal(ctx.calls.notify.length, 1);
  assert.match(ctx.calls.notify[0][0], /bloqueou a nova aba/);
  assert.equal(ctx.calls.notify[0][1], "warn");
});

// ---------------------------------------------------------------------------
// Recebimento entre abas (mestre → jogadores, canal real)
// ---------------------------------------------------------------------------

test("mestre → jogadores: broadcastStateNow aplica o estado na aba dos jogadores", () => {
  FakeBroadcastChannel.reset();
  const master = makeCamCtx();
  const players = makeCamCtx({ playersMode: true });
  // O `makeCamCtx` de cada lado abriu seu próprio canal no mesmo barramento.
  master.state.tokens.push(token("tok-1", { name: "Jotaro" }));
  master.sync.broadcastStateNow();
  assert.ok(players.state.tokens.some((t) => t.id === "tok-1" && t.name === "Jotaro"));
  assert.equal(players.state.viewMode, "player");
  assert.equal(players.camRuntime.playersGotFirst, true);
  assert.equal(players.sync.playersGotFirst, true);
  // A aba dos jogadores NUNCA grava o save.
  assert.equal(players.calls.persist, 0);
  assert.equal(players.storage.getItem(players.store.storageKey), null);
});

test("applyRemoteCam: câmera livre usa easeTo de 900 ms; live usa jumpTo; carro não move o mapa", () => {
  const ctx = makeCamCtx({ playersMode: true });
  ctx.state.camMode = "free";
  const cam = { center: [-46.61, -23.66], zoom: 19, pitch: 55, bearing: 10 };
  ctx.sync.applyRemoteCam({ t: "cam", cam, mode: "free", live: false });
  assert.deepEqual(ctx.state.playerCam.center, [-46.61, -23.66]);
  assert.equal(ctx.map.easeToCalls.length, 1);
  assert.equal(ctx.map.easeToCalls[0].duration, 900);

  ctx.sync.applyRemoteCam({ t: "cam", cam, mode: "free", live: true });
  assert.equal(ctx.map.jumpToCalls.length, 1);

  ctx.sync.applyRemoteCam({ t: "cam", cam, mode: "free", live: true, smooth: true });
  assert.equal(ctx.map.easeToCalls.length, 2);
  assert.equal(ctx.map.easeToCalls[1].duration, 160);

  // Modo carro: a câmera é do loop do chase, não do mapa.
  const before = ctx.map.easeToCalls.length + ctx.map.jumpToCalls.length;
  ctx.sync.applyRemoteCam({ t: "cam", cam, mode: "car-1", live: false });
  assert.equal(ctx.state.camMode, "car-1");
  assert.equal(ctx.map.easeToCalls.length + ctx.map.jumpToCalls.length, before);
});

test("applyRemoteCars move o carro, solta fumaça com throttle de 150 ms e redesenha", () => {
  const ctx = makeCamCtx({ playersMode: true });
  const car = carObj("car-1", { cx: -46.62, cy: -23.6575, rot: 0 });
  ctx.state.drawings.push(car);
  ctx.clock.now = 1000;
  ctx.sync.applyRemoteCars({ t: "cars", cars: [{ id: "car-1", cx: -46.61, cy: -23.66, rot: 0.5 }] });
  assert.equal(car.cx, -46.61);
  assert.equal(car.cy, -23.66);
  assert.equal(car.rot, 0.5);
  // Fumaça: o primeiro movimento solta (lastRemoteSmoke era 0).
  assert.equal(ctx.camRuntime.lastRemoteSmoke, 1000);
  // Segundo movimento 100 ms depois: dentro do throttle, sem fumaça nova.
  ctx.clock.now = 1100;
  ctx.sync.applyRemoteCars({ t: "cars", cars: [{ id: "car-1", cx: -46.6, cy: -23.66, rot: 0.5 }] });
  assert.equal(ctx.camRuntime.lastRemoteSmoke, 1000);
  // 200 ms depois: fumaça de novo.
  ctx.clock.now = 1200;
  ctx.sync.applyRemoteCars({ t: "cars", cars: [{ id: "car-1", cx: -46.59, cy: -23.66, rot: 0.5 }] });
  assert.equal(ctx.camRuntime.lastRemoteSmoke, 1200);
});

test("applyRemoteCars ignora mensagem sem array e carro inexistente", () => {
  const ctx = makeCamCtx({ playersMode: true });
  assert.doesNotThrow(() => ctx.sync.applyRemoteCars({ t: "cars" }));
  assert.doesNotThrow(() => ctx.sync.applyRemoteCars({ t: "cars", cars: [{ id: "fantasma", cx: 0, cy: 0, rot: 0 }] }));
});

test("applyRemoteState com payload inválido avisa e não muda nada", () => {
  const ctx = makeCamCtx({ playersMode: true });
  const before = ctx.state.tokens.length;
  ctx.sync.applyRemoteState({ t: "state", payload: null, camMode: "free" });
  assert.equal(ctx.state.tokens.length, before);
  assert.equal(ctx.camRuntime.playersGotFirst, false);
});

// ---------------------------------------------------------------------------
// Câmera do mestre
// ---------------------------------------------------------------------------

test("setCamMode: carro válido ativa, inválido volta para free, e envia a câmera", () => {
  const ctx = makeCamCtx();
  const car = carObj("car-1");
  ctx.state.drawings.push(car);
  ctx.state.tokens.push(token("tok-1", { name: "Jotaro", inCar: "car-1" }));
  ctx.camera.setCamMode("car-1");
  assert.equal(ctx.state.camMode, "car-1");
  assert.equal(ctx.runtime.syncChan.posted.at(-1).t, "cam");
  ctx.camera.setCamMode("não-existe");
  assert.equal(ctx.state.camMode, "free");
  // Objeto que não é veículo também volta para free.
  ctx.state.drawings.push({ id: "rect-1", type: "rect", cx: -46.62, cy: -23.6575, hx: 5, hy: 5, rot: 0, fx: 1, fy: 1, height: 5, color: "#888", alpha: 0 });
  ctx.camera.setCamMode("rect-1");
  assert.equal(ctx.state.camMode, "free");
});

test("setCamControl assume e solta o controle, restaurando a câmera do mestre", () => {
  const ctx = makeCamCtx();
  ctx.state.playerCam = { center: [-46.61, -23.66], zoom: 19, pitch: 55, bearing: 10 };
  ctx.camera.setCamControl(true);
  assert.equal(ctx.state.camControl, true);
  assert.ok(ctx.camRuntime.gmCamBackup);
  assert.equal(ctx.map.jumpToCalls.length, 1);
  assert.deepEqual(ctx.map.jumpToCalls[0].center, [-46.61, -23.66]);
  assert.equal(ctx.calls.status.at(-1), "Controlando a câmera dos jogadores: o que você enquadrar aparece para eles ao vivo.");
  ctx.camera.setCamControl(false);
  assert.equal(ctx.state.camControl, false);
  assert.equal(ctx.map.easeToCalls.length, 1);
  assert.equal(ctx.map.easeToCalls[0].duration, 700);
  assert.equal(ctx.calls.status.at(-1), "Você voltou para a sua câmera de mestre.");
  // Chamar de novo com o mesmo valor não faz nada.
  const easeBefore = ctx.map.easeToCalls.length;
  ctx.camera.setCamControl(false);
  assert.equal(ctx.map.easeToCalls.length, easeBefore);
});

test("setPlayerCamHere define a playerCam na vista atual e avisa por toast", () => {
  const ctx = makeCamCtx();
  ctx.camera.setPlayerCamHere();
  assert.deepEqual(ctx.state.playerCam.center, [ctx.map.getCenter().lng, ctx.map.getCenter().lat]);
  assert.equal(ctx.calls.notify.at(-1)[0], "Câmera dos jogadores definida na sua vista atual.");
  assert.equal(ctx.calls.notify.at(-1)[1], "ok");
});

test("onControlledMove envia a câmera uma vez por frame (RAF)", () => {
  const ctx = makeCamCtx();
  ctx.camera.setCamControl(true);
  const postedBefore = ctx.runtime.syncChan.posted.length;
  ctx.camera.onControlledMove();
  ctx.camera.onControlledMove(); // segundo movimento no mesmo frame: ignorado
  assert.equal(ctx.rafCalls.length, 1);
  assert.equal(ctx.runtime.syncChan.posted.length, postedBefore);
  ctx.rafCalls[0](1000); // o frame roda: sendCam(true)
  assert.equal(ctx.runtime.syncChan.posted.length, postedBefore + 1);
  assert.equal(ctx.runtime.syncChan.posted.at(-1).live, true);
});

test("renderCamCars lista só veículos com passageiros e reseta o modo quando o carro some", () => {
  const ctx = makeCamCtx();
  const car = carObj("car-1");
  ctx.state.drawings.push(car);
  ctx.state.tokens.push(token("tok-1", { name: "Jotaro", inCar: "car-1" }));
  ctx.camera.renderCamCars();
  const box = ctx.doc.getElementById("pcam-cars");
  assert.match(box.innerHTML, /Carro 1/);
  assert.match(box.innerHTML, /Jotaro/);
  // Carro sem passageiros não aparece; modo apontando para carro sem
  // passageiros volta para free.
  ctx.state.tokens[0].inCar = null;
  ctx.state.camMode = "car-1";
  ctx.camera.renderCamCars();
  assert.equal(ctx.state.camMode, "free");
  assert.match(box.innerHTML, /Nenhum veículo com passageiros/);
});

test("updatePcamMarker cria o marcador uma vez e o esconde fora do modo livre", () => {
  const ctx = makeCamCtx();
  ctx.camera.updatePcamMarker();
  const marker = ctx.camRuntime.pcamMarker;
  assert.ok(marker);
  assert.deepEqual(marker.lngLat, ctx.state.playerCam.center);
  assert.equal(marker.el.style.display, "block");
  ctx.camera.updatePcamMarker();
  assert.equal(ctx.camRuntime.pcamMarker, marker); // não recria
  ctx.state.camMode = "car-1";
  ctx.camera.updatePcamMarker();
  assert.equal(marker.el.style.display, "none");
});

test("bindCamEvents liga os botões e o hello responde com estado + câmera", () => {
  const ctx = makeCamCtx();
  ctx.camera.bindCamEvents();
  // hello da aba dos jogadores: o mestre responde na hora.
  ctx.runtime.syncChan.onmessage({ data: { t: "hello" } });
  const posted = ctx.runtime.syncChan.posted;
  assert.ok(posted.some((m) => m.t === "state"));
  assert.ok(posted.some((m) => m.t === "cam"));
  // Botão "assumir controle" alterna o camControl.
  ctx.doc.getElementById("btn-pcam-control").click();
  assert.equal(ctx.state.camControl, true);
});

// ---------------------------------------------------------------------------
// chaseTick
// ---------------------------------------------------------------------------

test("chaseTick persegue o carro com rampa de 1200 ms e para sem veículo", () => {
  const ctx = makeCamCtx({ playersMode: true });
  const car = carObj("car-1", { cx: -46.62, cy: -23.6575, rot: 0 });
  ctx.state.drawings.push(car);
  ctx.state.camMode = "car-1";
  ctx.camera.chaseTick(1000);
  assert.equal(ctx.camRuntime.chaseOn, true);
  assert.ok(ctx.camRuntime.chaseCur);
  assert.equal(ctx.map.jumpToCalls.length, 1);
  assert.equal(ctx.map.stopCalls, 1);
  const first = ctx.map.jumpToCalls[0];
  // Primeiro frame: rampa 0,35 e dt 0 — quase não se move do centro atual.
  assert.ok(Math.abs(first.center[0] - ctx.map.getCenter().lng) < 0.001);
  ctx.camera.chaseTick(1160); // 160 ms depois, rampa maior
  assert.equal(ctx.map.jumpToCalls.length, 2);
  const second = ctx.map.jumpToCalls[1];
  assert.ok(second.center[0] > first.center[0]); // avança para leste (rot 0)
  assert.ok(second.zoom > first.zoom); // aproxima do zoom do CHASE (20,7)
  // Sem veículo, o chase desliga.
  ctx.state.camMode = "free";
  ctx.camera.chaseTick(1200);
  assert.equal(ctx.camRuntime.chaseOn, false);
});

test("chaseTick usa o ajuste por tipo (ônibus mais afastado que carro)", () => {
  const runChase = (type) => {
    const ctx = makeCamCtx({ playersMode: true });
    const v = carObj(`${type}-1`, { type, cx: -46.62, cy: -23.6575, rot: 0 });
    ctx.state.drawings.push(v);
    ctx.state.camMode = `${type}-1`;
    for (let t = 1000; t <= 4000; t += 100) ctx.camera.chaseTick(t);
    return ctx.map.jumpToCalls.at(-1).zoom;
  };
  const busZoom = runChase("bus");
  const carZoom = runChase("car");
  // Zoom do ônibus (20,1) é menor que o do carro (20,7): câmera mais afastada.
  assert.ok(busZoom < carZoom);
  assert.ok(busZoom > 19.5 && busZoom <= 20.1);
  assert.ok(carZoom > 20.0 && carZoom <= 20.7);
});

// ---------------------------------------------------------------------------
// playersKeys
// ---------------------------------------------------------------------------

test("playersKeys: f alterna tela cheia, p liga o telefone, Escape fecha", () => {
  const ctx = makeCamCtx({ playersMode: true });
  ctx.doc.documentElement = { requestFullscreen: () => { ctx.calls.fullscreen = true; } };
  ctx.doc.exitFullscreen = () => { ctx.calls.fullscreen = false; };
  ctx.doc.fullscreenElement = null;
  ctx.camera.playersKeys({ key: "f" });
  assert.equal(ctx.calls.fullscreen, true);
  ctx.doc.fullscreenElement = {};
  ctx.camera.playersKeys({ key: "F" });
  assert.equal(ctx.calls.fullscreen, false);
  ctx.camera.playersKeys({ key: "p" });
  assert.equal(ctx.calls.phoneToggle, 1);
  ctx.camera.playersKeys({ key: "Escape" });
  assert.equal(ctx.calls.phoneEscape, 1);
});

test("playersKeys ignora teclas com foco em input", () => {
  const ctx = makeCamCtx({ playersMode: true });
  ctx.doc.activeElement = { tagName: "INPUT" };
  ctx.camera.playersKeys({ key: "p" });
  assert.equal(ctx.calls.phoneToggle, 0);
});
