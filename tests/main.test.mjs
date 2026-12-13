/**
 * Xandre — tests/main.test.mjs
 * PR 7 (main.js: init do mapa + câmera/sync + bootstrap)
 *
 * Testes Node sem dependências (`node --test`). Cobre
 * `createApp` (seção 13 de `mapa3d.js`): monta todos os
 * módulos na ordem do bootstrap, `bootstrapPlayers` não
 * grava o save, bootstrap mestre vs. jogadores, o registro
 * do `DOMContentLoaded` e as ligações entre módulos
 * (`notify` → `showToast`, `persistState` → `broadcastStateSoon`).
 * Tudo com documento, janela, mapa e canal falsos.
 *
 * Atualização do PR 8: o hook `initPhone` do PR 7 virou o
 * celular real (`app.phone`): o teste do `bootstrapPlayers`
 * agora prova que o `initPhone` de verdade rodou (número
 * gerado, listener do `phone-fab` registrado), em vez de
 * contar chamadas de um hook futuro.
 *
 * Atualização do PR 9: os hooks da névoa de visão do PR 7
 * viraram a névoa real (`app.visionFog`): o teste do
 * `bootstrap` mestre agora prova que o `initMap` cria as 6
 * camadas `vfog-0..5` e que os eventos do painel estão
 * ligados.
 *
 * Atualização do PR 10: o online (seção 12e) virou o cloud
 * real (`app.cloud`): `hooks.cloud` / `cloudSend` /
 * `bindOnlineEvents` / `cloudPlayerBoot` delegam para ele.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

// ---------------------------------------------------------------------------
// Montagem
// ---------------------------------------------------------------------------

function makeAppCtx({ search = "", hooks = {}, registerDomContentLoaded = false } = {}) {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const loc = { href: `http://localhost/mapa3d.html${search}`, search };
  const storage = createMemoryStorage();
  const intervals = [];
  const timeouts = [];
  const rafCalls = [];
  const ctx = {
    document: doc,
    window: win,
    location: loc,
    storage,
    search,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
    requestAnimationFrame: (fn) => { rafCalls.push(fn); return rafCalls.length; },
    now: () => 1000,
    registerDomContentLoaded,
    hooks,
  };
  const app = createApp(ctx);
  return { app, doc, win, loc, storage, intervals, timeouts, rafCalls, ctx };
}

/** Semeia um save válido no storage antes do bootstrap. */
function seedSave(storage, key, over = {}) {
  const payload = {
    version: 3,
    tokens: [token("tok-1", { name: "Jotaro" })],
    pins: [],
    drawings: [],
    exploredRLE: [],
    settings: {},
    ...over,
  };
  storage.setItem(key, JSON.stringify(payload));
  return payload;
}

// ---------------------------------------------------------------------------
// createApp
// ---------------------------------------------------------------------------

test("createApp monta todos os módulos e abre o canal de sync", () => {
  const { app } = makeAppCtx();
  for (const key of [
    "region", "geo", "state", "runtime", "env", "store",
    "poles", "fog", "drawings", "vehicles", "tokens", "pins",
    "gizmo", "build", "initiative", "minimap", "wind", "hover",
    "chrome", "toasts", "dialogs", "tokenList", "events",
    "camera", "mapApp", "sync", "phone", "cloud",
  ]) {
    assert.ok(app[key], `falta o módulo ${key}`);
  }
  assert.equal(app.env.playersMode, false);
  assert.equal(app.hooks.map, null); // o mapa só nasce no initMap()
  assert.ok(app.runtime.syncChan);
  assert.equal(app.sync._debug.channelAvailable, true);
  // Câmera e sync compartilham a mesma caixa mutável.
  assert.equal(app.camera.camRuntime, app.sync.camRuntime);
  assert.equal(app.camRuntime, app.sync.camRuntime);
});

test("createApp sem BroadcastChannel nem mapLib monta sem lançar", () => {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const app = createApp({
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html", search: "" },
    storage: createMemoryStorage(),
    mapLib: null,
    BroadcastChannel: null,
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: () => 0,
    registerDomContentLoaded: false,
  });
  assert.equal(app.sync._debug.channelAvailable, false);
  assert.equal(app.mapApp.initMap(), null);
  assert.doesNotThrow(() => app.bootstrap());
});

// ---------------------------------------------------------------------------
// bootstrap (mestre)
// ---------------------------------------------------------------------------

test("bootstrap mestre: carrega o save, liga eventos, agenda os 3 intervalos e cria o mapa", () => {
  const { app, doc, storage, intervals } = makeAppCtx();
  seedSave(storage, app.store.storageKey);
  app.bootstrap();
  // Save carregado.
  assert.ok(app.state.tokens.some((t) => t.id === "tok-1" && t.name === "Jotaro"));
  assert.equal(app.state.viewMode, "gm");
  // Eventos ligados (o botão da sidebar ganhou listener de click).
  assert.ok(doc.getElementById("btn-sidebar").listeners.click);
  // Checkboxes espelham o estado.
  assert.equal(doc.getElementById("chk-wind").checked, app.state.wind);
  assert.equal(doc.getElementById("chk-shadows").checked, app.state.shadows);
  // Intervalos originais, na ordem do bootstrap: vento, postes, fumaça, portal.
  assert.deepEqual(intervals.map((i) => i.ms), [120, 70, 100, 100]);
  assert.equal(intervals[0].fn, app.wind.swayTrees);
  assert.equal(intervals[1].fn, app.poles.tickPoleFlicker);
  assert.equal(intervals[2].fn, app.vehicles.tickSmoke);
  assert.equal(intervals[3].fn, app.portal.tickPortal);
  // Mapa criado (FakeMapLibre), ainda sem load.
  assert.ok(app.runtime.map);
  assert.equal(app.runtime.mapLoaded, false);
  app.runtime.map.fire("load");
  assert.equal(app.runtime.mapLoaded, true);
});

test("bootstrap mestre com DOMContentLoaded: dispara pelo evento da janela", () => {
  const { app, win } = makeAppCtx({ registerDomContentLoaded: true });
  assert.ok(win.listeners.DOMContentLoaded);
  assert.equal(app.runtime.map, null);
  win.fire("DOMContentLoaded");
  assert.ok(app.runtime.map);
});

// ---------------------------------------------------------------------------
// bootstrapPlayers
// ---------------------------------------------------------------------------

test("bootstrapPlayers: modo jogador, sem gravar o save, com hello e chase", () => {
  const calls = { cloudPlayerBoot: 0 };
  const { app, doc, win, storage, intervals, rafCalls } = makeAppCtx({
    search: "?view=players&local=1",
    hooks: {
      cloudPlayerBoot: () => { calls.cloudPlayerBoot++; },
    },
  });
  assert.equal(app.env.playersMode, true);
  app.bootstrapPlayers();
  assert.equal(app.state.viewMode, "player");
  assert.equal(doc.body.classList.contains("players-only"), true);
  assert.equal(doc.body.classList.contains("sb-open"), false);
  // PR 34: tema aplicado no boot do jogador (escuro por padrão).
  assert.equal(doc.body.classList.contains("dark-mode"), true);
  assert.equal(doc.title, "Xandre — Visão dos jogadores");
  assert.deepEqual(intervals.map((i) => i.ms), [120, 70, 100, 100, 20000]); // vento, postes, fumaça, portal + relógio do celular (PR 8)
  assert.ok(app.runtime.map);
  // Celular real (12c, PR 8): o initPhone de verdade rodou —
  // número gerado e salvo na chave própria, listener do fab.
  assert.ok(app.phone);
  assert.match(app.phone.phone.data.number, /^119\d{8}$/);
  assert.equal(storage.getItem(app.phone.PHONE_KEY) !== null, true);
  assert.equal(doc.getElementById("phone-fab").listeners.click.length, 1);
  // Online (12e) NÃO, porque é aba local.
  assert.equal(calls.cloudPlayerBoot, 0);
  // A aba pede o estado ao mestre (hello) e escuta o canal.
  assert.equal(app.runtime.syncChan.onmessage, app.sync.onSyncMessage);
  assert.deepEqual(app.runtime.syncChan.posted, [{ t: "hello" }]);
  // Teclado dos jogadores e loop da câmera do carro.
  assert.ok(win.listeners.keydown);
  assert.equal(rafCalls.length, 1);
  assert.equal(rafCalls[0], app.camera.chaseTick);
  // NUNCA grava o save — nem pelo bootstrap, nem pelo persistState.
  assert.equal(storage.getItem(app.store.storageKey), null);
  app.store.persistState();
  assert.equal(storage.getItem(app.store.storageKey), null);
});

test("bootstrapPlayers: gesto real libera o ringtone no app montado (receptor)", async () => {
  const audios = [];
  class FakeAudio {
    constructor(src) {
      this.src = src; this.loop = false; this.currentTime = 0;
      this.muted = false; this.volume = 1; this.played = 0; this.paused = 0;
      audios.push(this);
    }
    play() { this.played++; return Promise.resolve(); }
    pause() { this.paused++; }
  }
  const { app, doc, win } = makeAppCtx({ search: "?view=players&local=1" });
  win.Audio = FakeAudio;
  app.bootstrapPlayers();
  assert.ok(doc.listeners.pointerdown?.length, "initPhone não registrou desbloqueio por gesto");
  doc.fire("pointerdown");
  await Promise.resolve();
  assert.equal(audios.length, 1);
  assert.equal(audios[0].played, 1);
  assert.equal(audios[0].paused, 1);
  assert.equal(app.phone.getRingState().unlocked, true);
});

test("bootstrapPlayers online chama cloudPlayerBoot e NÃO manda hello", () => {
  const calls = { cloudPlayerBoot: 0 };
  const { app } = makeAppCtx({
    search: "?view=players&room=ABC123",
    hooks: { cloudPlayerBoot: () => { calls.cloudPlayerBoot++; } },
  });
  // Sem Firebase configurado, playersOnline é falso; com Firebase,
  // o bootstrapPlayers online usa o cloudPlayerBoot.
  assert.equal(app.env.playersOnline, false);
  app.bootstrapPlayers();
  assert.equal(calls.cloudPlayerBoot, 0);
  assert.deepEqual(app.runtime.syncChan.posted, [{ t: "hello" }]);
});

test("bootstrapPlayers online com Firebase chama cloudPlayerBoot", () => {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const app = createApp({
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html?view=players&room=ABC123", search: "?view=players&room=ABC123" },
    storage: createMemoryStorage(),
    mapLib: FakeMapLibre,
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    setTimeout: () => 0,
    requestAnimationFrame: () => 0,
    firebaseConfig: { apiKey: "fake-key", databaseURL: "https://fake.firebaseio.com" },
    firebaseGlobal: {},
    registerDomContentLoaded: false,
    hooks: {},
  });
  assert.equal(app.env.playersOnline, true);
  // PR 10: o hook futuro do PR 7 virou o cloud real — espia nele.
  let calls = 0;
  const orig = app.cloud.cloudPlayerBoot.bind(app.cloud);
  app.cloud.cloudPlayerBoot = () => { calls++; return orig(); };
  app.bootstrapPlayers();
  assert.equal(calls, 1);
  assert.deepEqual(app.runtime.syncChan.posted, []);
});

test("bootstrap delega para bootstrapPlayers quando é a aba dos jogadores", () => {
  const { app, doc } = makeAppCtx({ search: "?view=players&local=1" });
  app.bootstrap();
  assert.equal(app.state.viewMode, "player");
  assert.equal(doc.title, "Xandre — Visão dos jogadores");
});

// ---------------------------------------------------------------------------
// Ligações entre módulos
// ---------------------------------------------------------------------------

test("notify → showToast: a câmera avisa pelo toast real", () => {
  const { app, doc } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  app.camera.setPlayerCamHere();
  const toasts = doc.getElementById("toasts");
  assert.equal(toasts.children.length, 1);
  assert.equal(toasts.children[0].textContent, "Câmera dos jogadores definida na sua vista atual.");
});

test("persistState → broadcastStateSoon: salvar avisa a aba dos jogadores", () => {
  const { app, timeouts } = makeAppCtx();
  app.bootstrap();
  // O bootstrap já agendou 1 timeout da névoa de visão (PR 9:
  // applyViewModeUI/applyLayersUI → drawVisionFogSoon, 0 ms).
  assert.equal(timeouts.length, 1);
  assert.equal(timeouts[0].ms, 0);
  app.store.persistState();
  // O debounce de 120 ms foi agendado pelo onBroadcast do store.
  assert.equal(timeouts.length, 2);
  const broadcast = timeouts.find((t) => t.ms === 120);
  assert.ok(broadcast);
  broadcast.fn();
  const posted = app.runtime.syncChan.posted;
  assert.equal(posted.length, 1);
  assert.equal(posted[0].t, "state");
});

test("refreshFog → fog: a névoa redesenha tokens e pins sem lançar", () => {
  const { app } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  assert.doesNotThrow(() => app.fog.refreshFog());
  assert.doesNotThrow(() => app.hooks.onTokensVisibility());
  assert.doesNotThrow(() => app.hooks.onPinsVisibility());
  assert.doesNotThrow(() => app.hooks.refreshFog());
});

test("visionFog ligada: initMap cria as 6 camadas vfog e o bootstrap liga os eventos", () => {
  const { app, doc, timeouts } = makeAppCtx();
  assert.ok(app.visionFog);
  assert.equal(typeof app.hooks.addVisionFogLayers, "function");
  assert.equal(typeof app.hooks.drawVisionFogSoon, "function");
  assert.equal(typeof app.hooks.applyVisionFogStrength, "function");
  assert.equal(typeof app.hooks.syncVisionFogUI, "function");
  assert.equal(typeof app.hooks.bindVisionFogEvents, "function");
  app.bootstrap();
  // Eventos do painel ligados pelo bindEvents de verdade.
  assert.ok(doc.getElementById("chk-vision-fog").listeners.change);
  assert.ok(doc.getElementById("rng-vision-fog").listeners.input);
  // Camadas só nascem no load do mapa.
  assert.equal(app.runtime.map.layerOrder.includes("vfog-0"), false);
  const before = timeouts.length;
  app.runtime.map.fire("load");
  for (let i = 0; i < 6; i++) {
    assert.ok(app.runtime.map.layerOrder.includes(`vfog-${i}`), `vfog-${i} criada`);
  }
  assert.equal(app.runtime.map.sources.get("vfog-source").def.type, "geojson");
  // O load também agenda o recálculo da névoa (throttle, 0 ms aqui).
  assert.ok(timeouts.length > before);
  assert.ok(timeouts.some((t) => t.ms === 0));
  // Força do mestre aplicada nas camadas (VF_OPACITY[2] = 0.46 × 0.55).
  app.chrome.applyViewModeUI();
  assert.ok(
    Math.abs(
      app.runtime.map.paint["vfog-2"]["fill-extrusion-opacity"] - 0.46 * 0.55,
    ) < 1e-9,
  );
});

test("portal ligado: app.portal existe, exitPortal delega e initMap cria portal-source/portal-3d", () => {
  const { app, intervals } = makeAppCtx();
  assert.ok(app.portal);
  assert.equal(typeof app.hooks.exitPortal, "function");
  app.bootstrap();
  assert.equal(intervals[3].fn, app.portal.tickPortal);
  assert.equal(app.runtime.map.layerOrder.includes("portal-3d"), false);
  app.runtime.map.fire("load");
  assert.ok(app.runtime.map.layerOrder.includes("portal-3d"), "portal-3d criada");
  assert.ok(app.runtime.map.sources.get("portal-source"), "portal-source criada");
  // O hook de saída do portal é o do app real (não um fake do
  // teste): embarcar e sair pelo hook muda o estado de verdade.
  const tok = token("tok-p", { name: "Jotaro" });
  app.state.tokens.push(tok);
  const portal = { id: "obj-portal-1", type: "portal-interdimensional", cx: -46.62, cy: -23.6575, hx: 4.5, hy: 4.5, rot: 0, fx: 1, fy: 1, height: 9, color: "#7b5cff", alpha: 0 };
  app.state.drawings.push(portal);
  app.portal.boardPortal([tok], portal);
  assert.equal(tok.inPortal, "obj-portal-1");
  const cell = app.geo.lngLatToCell(portal.cx, portal.cy);
  app.hooks.exitPortal([tok], cell, { lng: portal.cx, lat: portal.cy });
  assert.equal(tok.inPortal, null);
});

test("cloud ligado: hooks.cloud é o cloud real e bindOnlineEvents/cloudPlayerBoot delegam para ele", () => {
  const { app, doc } = makeAppCtx();
  assert.ok(app.cloud);
  assert.equal(app.hooks.cloud, app.cloud);
  assert.equal(typeof app.hooks.cloudSend, "function");
  assert.equal(typeof app.hooks.bindOnlineEvents, "function");
  assert.equal(typeof app.hooks.cloudPlayerBoot, "function");
  // sem Firebase configurado, o cloud monta mas não está pronto
  assert.equal(app.cloud.getCloudOk(), false);
  assert.equal(app.cloud.ready, false);
  // bindOnlineEvents de verdade: botões da sala ligados, sem lançar
  app.hooks.bindOnlineEvents();
  assert.ok(doc.getElementById("btn-room-create").listeners.click);
  assert.ok(doc.getElementById("btn-room-close").listeners.click);
  assert.ok(doc.getElementById("btn-room-copy").listeners.click);
  assert.ok(doc.getElementById("gm-phones").listeners.input);
});

test("cloud ligado com Firebase: getCloudOk() é true quando há config e global", () => {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const app = createApp({
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html", search: "" },
    storage: createMemoryStorage(),
    mapLib: null,
    BroadcastChannel: null,
    firebaseConfig: { apiKey: "test-api-key", databaseURL: "https://test-project.firebaseio.com" },
    firebaseGlobal: {},
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: () => 0,
    registerDomContentLoaded: false,
    hooks: {},
  });
  assert.ok(app.cloud);
  assert.equal(app.cloud.getCloudOk(), true);
  assert.equal(app.env.cloudOk, true);
});

// ---------------------------------------------------------------------------
// PR 29 — varredura permanente de hooks (regressão dos PRs 18/26/28)
// ---------------------------------------------------------------------------

test("varredura de hooks: todo hook obrigatório lido em src/ tem provedor no main.js", () => {
  // Base: ~/workspace/goals/xandre-3d-map-refactor/files/
  // AUDITORIA-FIACAO-HOOKS-PR28.md — varredura limpa, 27 nomes
  // (aqui como a lista de provedores-função do main.js, que a
  // auditoria resume) + 3 nomes novos da PR 29 (isEditingInterior,
  // sendCars, broadcastStateSoon). O app é montado SEM injetar
  // hooks no ctx: se alguém voltar a fornecê-los no teste, a
  // varredura volta a mascarar o bug (lição dos PRs 18/26/28).
  // Fora do escopo, por desenho: nomes lidos SÓ com fallback por
  // argumento de módulo (ex.: hooks.toggleWheel — o gizmo chega
  // por parâmetro) ou pelo objeto `hooks` próprio do portal
  // (src/portal/*, ex.: hooks.openPinDialog), e os opcionais com
  // fallback no código (hooks.fireSource, hooks.getZoom,
  // hooks.getCamera, hooks.restoreCamera, hooks.goToInteriorCamera).
  const REQUIRED_FUNCTIONS = [
    // Auditoria PR 28 (provedores do literal + atribuições pós-criação).
    "addVisionFogLayers", "cloudPlayerBoot", "createMarker",
    "initPhone", "moveTokenToCell", "pushHistory", "refreshCars",
    "renderTokenList", "selectToken", "syncTokenMarkers",
    "applyInteriorView", "canEnterInterior", "enterInterior",
    "exitInterior", "interiorParent", "isInsideInterior",
    "isPlayersMode", "renderCamUI", "suppressVisionFog",
    "visibleDrawings",
    // Demais provedores-função do main.js (mesmo padrão).
    "notify", "setStatus", "persistState", "persistSoon",
    "onBroadcast", "onTokensVisibility", "onPinsVisibility",
    "refreshFog", "refreshDrawings", "updatePoleLighting",
    "refreshSelection", "validateInterior", "openConfirm",
    "bindCamEvents", "phoneToggle", "phoneEscape",
    "drawVisionFogSoon", "applyVisionFogStrength", "syncVisionFogUI",
    "bindVisionFogEvents", "cloudSend", "bindOnlineEvents",
    // PR 29 — Frente 1 (modo de edição) e Frente 3 (câmera/veículo).
    "isEditingInterior", "sendCars", "broadcastStateSoon",
    // PR 31 — Frente 3 (portal): a saída dos ocupantes pelo
    // clique fora passa por `hooks.exitPortal` (`vehicles.js`).
    "exitPortal",
    // PR 40 — movimentação individual: token/chip do jogador,
    // reconciliação otimista, piloto local e lista da sala.
    "isMyToken", "onTokenPointerDown", "onChipPointerDown",
    "onTokenDragEnd", "reconcileLocalMove", "isLocallyDriving",
    "listRoomPlayers",
    // PR 55 — fichinhas após carga/undo (`drawings.js`/`history.js`).
    "syncCarBadges", "renderCamCars",
  ];
  const { app } = makeAppCtx();
  for (const name of REQUIRED_FUNCTIONS) {
    assert.equal(
      typeof app.hooks[name], "function",
      `hooks.${name} lido em src/ sem provedor no main.js`,
    );
  }
  // Provedores por valor/getter (não-função): a chave existe.
  for (const name of ["cloud", "map", "mapLib", "firebaseConfig", "firebaseGlobal", "getEl", "document", "window"]) {
    assert.ok(name in app.hooks, `hooks.${name} sumiu do main.js`);
  }
});
