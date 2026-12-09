/**
 * Xandre — tests/pr23.test.mjs
 * PR 23 (Pins vazando árvores para o interior + Câmera dos jogadores no interior)
 *
 * Reprodução antes da correção (estes testes FALHAM na árvore PR 1–22
 * e PASSAM com o delta do PR 23 — ver docs/PR23.md):
 *
 * 1. VAZAMENTO DE CAMADAS: dentro de um interior, `applyLayersUI()`
 *    (chamado ao alternar QUALQUER checkbox de camada — Árvores,
 *    Grade ou Pins —, ao importar um save e ao receber um sync
 *    remoto) reaplica a visibilidade das camadas da cidade a partir
 *    de `state.showTrees`/`state.showGrid`, sem saber que se está
 *    dentro de um interior — e as árvores (e a grade) da cidade
 *    reaparecem lá dentro. `applyMapLight()` faz o mesmo com as
 *    camadas de símbolo do estilo base (rótulos das ruas), e
 *    `applyViewModeUI()` reacende a opacidade da névoa de exploração
 *    (`fog-layer`) lá dentro. Os pins da cidade (marcadores DOM)
 *    também vazam: `updatePinVisibility()` não filtra pela pegada
 *    do pai.
 * 2. CÂMERA DOS JOGADORES NO INTERIOR: `setPlayerCamHere()` grava
 *    só `{center, zoom, pitch, bearing}` — sem dizer que a câmera
 *    foi definida dentro de um interior — e `sanitizeCam()` descarta
 *    qualquer campo extra; a aba dos jogadores nunca entra no
 *    interior ao receber a câmera (nem pelo `state`, nem pelo
 *    `cam`), e o botão continua "Definir câmera dos jogadores aqui"
 *    mesmo lá dentro.
 *
 * Tudo aqui é testado com os módulos reais montados pelo `makeCtx`
 * (`tests/fakes.mjs`) + `createInteriors` / `createMapApp` /
 * `createCamera` / `createSync` reais, com o `FakeMap` e o
 * `FakeBroadcastChannel` dos testes anteriores.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { sanitizeObject } from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS } from "../src/entities/specs.js";
import { createInteriors, interiorCamera } from "../src/entities/interiors.js";
import { createMapApp } from "../src/map/map.js";
import { createCamera } from "../src/camera/camera.js";
import { createSync } from "../src/camera/sync.js";
import { makeCtx, token, FakeBroadcastChannel, FakeMarker, FakeWindow } from "./fakes.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");

const CX = -46.62, CY = -23.6575;
const house = {
  id: "obj-casa", type: "hut",
  cx: CX, cy: CY, hx: 7.5, hy: 7.5, rot: 0, fx: 1, fy: 1,
  height: 5, color: "#8a5a33",
};
const car = {
  id: "obj-carro", type: "car",
  cx: CX, cy: CY, hx: 2.2, hy: 1.1, rot: 0, fx: 1, fy: 1,
  height: 1.5, color: "#b03a3a",
};

function pin(id, coords, over = {}) {
  return {
    id, name: id, desc: "", icon: "pin", color: "#d9ab3a",
    coords, gmOnly: false, ...over,
  };
}

/**
 * Monta um contexto PR 23 sobre o `makeCtx()`: interiores, mapa,
 * câmera e sync reais, com as ligações que o `main.js` faz
 * (hooks de interior, `applyInteriorView`, `renderCamUI`).
 * `resetBus: false` para o segundo lado de um par mestre↔jogadores.
 */
function makePr23Ctx({ playersMode = false, resetBus = true } = {}) {
  if (resetBus) FakeBroadcastChannel.reset();
  const base = makeCtx();
  const { state, geo, region, runtime } = base;
  const hooks = base.hooks;
  hooks.BroadcastChannel = FakeBroadcastChannel;
  hooks.location = { href: "http://localhost/mapa3d.html", search: "" };
  hooks.window = new FakeWindow();
  hooks.mapLib = { Marker: FakeMarker };
  hooks.isPlayersMode = () => playersMode;
  // Camadas da cidade no mapa falso (como o `initMap` as criaria).
  for (const id of [
    "trees-trunks", "trees-canopy-lower", "trees-canopy-upper",
    "grid-lines", "fog-layer", "drawings-3d", "props-3d", "sway-3d",
    "interior-floor", "water", "road-label",
  ])
    base.map.layers.add(id);
  base.map.styleLayers = [
    { id: "water", type: "fill" },
    { id: "road-label", type: "symbol" },
    { id: "building", type: "fill-extrusion" },
  ];
  state.drawings.push(sanitizeObject({ ...house }, 0));

  const interiors = createInteriors({
    state, geo, region, runtime, hooks,
    deps: { sanitizeObject, maxObjects: MAX_OBJECTS, drawings: base.drawings },
  });
  hooks.visibleDrawings = () => interiors.visibleDrawings();
  hooks.suppressVisionFog = () => interiors.shouldSuppressVisionFog();
  hooks.isInsideInterior = () => interiors.isInside();
  hooks.enterInterior = (id) => interiors.enterInterior(id);
  hooks.exitInterior = () => interiors.exitInterior();
  hooks.interiorParent = () => interiors.activeParent();

  const mapApp = createMapApp({
    state, geo, region, runtime, env: { playersMode }, hooks,
    deps: {
      pins: base.pins, tokens: base.tokens, fog: base.fog,
      drawings: base.drawings, wind: base.wind, poles: base.poles,
      vehicles: base.vehicles,
    },
  });
  hooks.applyInteriorView = (active) => mapApp.applyInteriorView(active);

  const camRuntime = {
    gmCamBackup: null, camSendRAF: 0, pcamMarker: null, chaseOn: false,
    chaseCur: null, chaseStart: 0, chaseLast: 0, lastRemoteSmoke: 0,
    playersGotFirst: false,
  };
  const rafCalls = [];
  const deps = {
    chrome: base.chrome, wind: base.wind, fog: base.fog,
    tokens: base.tokens, pins: base.pins, drawings: base.drawings,
    vehicles: base.vehicles, interiors, store: base.store,
  };
  const sync = createSync({
    state, geo, region, runtime, env: { playersMode, roomParam: "" },
    hooks: {
      ...hooks,
      requestAnimationFrame: (fn) => { rafCalls.push(fn); return rafCalls.length; },
    },
    deps, getStore: () => base.store, camRuntime,
  });
  deps.sync = sync;
  const camera = createCamera({
    state, geo, region, runtime, env: { playersMode, roomParam: "" },
    hooks, deps, camRuntime,
  });
  deps.camera = camera;
  hooks.renderCamUI = () => camera.renderCamUI();

  return {
    ...base, hooks, interiors, mapApp, sync, camera, camRuntime, rafCalls,
    playersMode,
  };
}

/** Par mestre↔jogadores ligado pelo mesmo `FakeBroadcastChannel`. */
function makePair() {
  FakeBroadcastChannel.reset();
  const master = makePr23Ctx({ playersMode: false, resetBus: false });
  const players = makePr23Ctx({ playersMode: true, resetBus: false });
  return { master, players };
}

/** Visibilidade de uma camada no FakeMap (`undefined` = nunca escrita = visível). */
const vis = (ctx, id) => ctx.map.layout[id] && ctx.map.layout[id].visibility;

/** Entra na cabana e "pousa" a câmera na vista do interior. */
function enterHouse(ctx) {
  const r = ctx.interiors.enterInterior("obj-casa");
  assert.equal(r.ok, true, "entrar na cabana");
  ctx.map.jumpTo(interiorCamera(ctx.state.drawings.find((d) => d.id === "obj-casa")));
  return r;
}

// ---------------------------------------------------------------------------
// 1. Vazamento de camadas — o bug dos Pins (reprodução)
// ---------------------------------------------------------------------------

test("REPRO: alternar Pins dentro do interior faz as árvores da cidade reaparecerem", () => {
  const ctx = makePr23Ctx();
  enterHouse(ctx);
  assert.equal(vis(ctx, "trees-trunks"), "none", "árvores escondidas ao entrar");
  assert.equal(vis(ctx, "trees-canopy-lower"), "none");
  assert.equal(vis(ctx, "trees-canopy-upper"), "none");
  assert.equal(vis(ctx, "grid-lines"), "none", "grade escondida ao entrar");
  // O gatilho do bug: marcar/desmarcar a checkbox de Pins chama
  // `applyLayersUI()` — que reaplica árvores/grade a partir do estado.
  ctx.state.showPins = false;
  ctx.chrome.applyLayersUI();
  assert.equal(vis(ctx, "trees-trunks"), "none", "árvores NÃO voltam ao alternar Pins");
  assert.equal(vis(ctx, "trees-canopy-lower"), "none");
  assert.equal(vis(ctx, "trees-canopy-upper"), "none");
  assert.equal(vis(ctx, "grid-lines"), "none", "grade NÃO volta ao alternar Pins");
  ctx.state.showPins = true;
  ctx.chrome.applyLayersUI();
  assert.equal(vis(ctx, "trees-trunks"), "none", "árvores NÃO voltam ao religar Pins");
});

test("REPRO: alternar Árvores/Grade dentro do interior não reexibe a cidade — e o estado é preservado ao sair", () => {
  const ctx = makePr23Ctx();
  enterHouse(ctx);
  ctx.state.showTrees = true;
  ctx.chrome.applyLayersUI();
  assert.equal(vis(ctx, "trees-trunks"), "none", "showTrees ligado NÃO reexibe árvores lá dentro");
  ctx.state.showGrid = true;
  ctx.chrome.applyLayersUI();
  assert.equal(vis(ctx, "grid-lines"), "none", "showGrid ligado NÃO reexibe a grade lá dentro");
  // Ao sair, tudo volta conforme o estado (as flags nunca mudaram).
  ctx.interiors.exitInterior();
  ctx.chrome.applyLayersUI();
  assert.equal(vis(ctx, "trees-trunks"), "visible", "árvores voltam ao sair");
  assert.equal(vis(ctx, "grid-lines"), "visible", "grade volta ao sair");
});

test("REPRO: trocar o preset de luz dentro do interior não reexibe os rótulos do mapa base", () => {
  const ctx = makePr23Ctx();
  enterHouse(ctx);
  assert.equal(vis(ctx, "road-label"), "none", "rótulo do estilo base escondido ao entrar");
  ctx.state.lightPreset = "night";
  ctx.wind.applyMapLight();
  assert.equal(vis(ctx, "road-label"), "none", "rótulo NÃO volta ao trocar Dia → Noite lá dentro");
  ctx.state.lightPreset = "day";
  ctx.wind.applyMapLight();
  assert.equal(vis(ctx, "road-label"), "none");
  // Fora, o preset volta a mandar nos rótulos.
  ctx.interiors.exitInterior();
  ctx.wind.applyMapLight();
  assert.equal(vis(ctx, "road-label"), "visible", "rótulo volta ao sair");
});

test("REPRO: trocar o modo de visão dentro do interior não reacende a névoa de exploração", () => {
  const ctx = makePr23Ctx();
  ctx.map.layers.add("fog-layer");
  enterHouse(ctx);
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0, "névoa apagada ao entrar");
  ctx.state.viewMode = "player";
  ctx.chrome.applyViewModeUI();
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0, "névoa continua apagada ao trocar a vista lá dentro");
  ctx.state.viewMode = "gm";
  ctx.chrome.applyViewModeUI();
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0);
  // Fora, a vista volta a mandar na opacidade.
  ctx.interiors.exitInterior();
  ctx.chrome.applyViewModeUI();
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0.48, "mestre: 0.48 ao sair");
});

test("REPRO: pins da cidade não vazam para dentro — só o pin dentro da pegada do pai aparece", () => {
  const ctx = makePr23Ctx();
  const inside = pin("pin-dentro", [CX, CY]);
  const outside = pin("pin-fora", [CX + 0.01, CY]); // ~1 km a leste da cabana
  ctx.state.pins = [inside, outside];
  ctx.pins.buildPinMarkers();
  const disp = (id) => ctx.runtime.pinMarkers.get(id).el.style.display;
  assert.equal(disp("pin-dentro"), "flex");
  assert.equal(disp("pin-fora"), "flex", "fora: visível na cidade");
  enterHouse(ctx);
  ctx.pins.updatePinVisibility();
  assert.equal(disp("pin-dentro"), "flex", "pin dentro da cabana continua visível lá dentro");
  assert.equal(disp("pin-fora"), "none", "pin da rua NÃO aparece dentro da cabana");
  ctx.interiors.exitInterior();
  ctx.pins.updatePinVisibility();
  assert.equal(disp("pin-fora"), "flex", "pin da rua volta ao sair");
});

// ---------------------------------------------------------------------------
// 2. Câmera dos jogadores no interior
// ---------------------------------------------------------------------------

test("setPlayerCamHere dentro do interior grava `interior` e o botão vira '... (Interior)'", () => {
  const ctx = makePr23Ctx();
  enterHouse(ctx);
  ctx.camera.setPlayerCamHere();
  const cam = ctx.state.playerCam;
  const expected = interiorCamera(ctx.state.drawings.find((d) => d.id === "obj-casa"));
  assert.equal(cam.interior, "obj-casa");
  assert.deepEqual(cam.center, expected.center);
  assert.equal(cam.zoom, expected.zoom);
  assert.equal(cam.pitch, 0);
  assert.equal(cam.bearing, 0);
  assert.equal(
    ctx.doc.getElementById("btn-pcam-set").textContent,
    "Definir câmera dos jogadores aqui (Interior)",
  );
});

test("fora do interior, setPlayerCamHere não grava `interior` e o rótulo volta ao original", () => {
  const ctx = makePr23Ctx();
  enterHouse(ctx);
  ctx.camera.setPlayerCamHere();
  assert.equal(ctx.state.playerCam.interior, "obj-casa");
  ctx.interiors.exitInterior();
  assert.equal(
    ctx.doc.getElementById("btn-pcam-set").textContent,
    "Definir câmera dos jogadores aqui",
    "rótulo volta ao sair do interior",
  );
  ctx.camera.setPlayerCamHere();
  assert.ok(!("interior" in ctx.state.playerCam), "fora: sem marcador de interior");
  assert.equal(
    ctx.calls.notify.at(-1)[0],
    "Câmera dos jogadores definida na sua vista atual.",
    "toast original preservado fora do interior",
  );
});

test("sanitizeCam preserva `interior` válido e descarta inválido ou órfão", () => {
  const ctx = makePr23Ctx();
  const base = { center: [CX, CY], zoom: 20, pitch: 0, bearing: 0 };
  const kept = ctx.store.sanitizeCam({ ...base, interior: "obj-casa" });
  assert.equal(kept.interior, "obj-casa");
  assert.equal(kept.zoom, 20);
  const orphan = ctx.store.sanitizeCam({ ...base, interior: "obj-inexistente" });
  assert.ok(!("interior" in orphan), "pai apagado: marcador descartado");
  const notString = ctx.store.sanitizeCam({ ...base, interior: 42 });
  assert.ok(!("interior" in notString));
  const plain = ctx.store.sanitizeCam({ ...base });
  assert.deepEqual(Object.keys(plain).sort(), ["bearing", "center", "pitch", "zoom"]);
});

test("save com playerCam no interior: exportar → importar preserva o marcador", () => {
  const ctx = makePr23Ctx();
  enterHouse(ctx);
  ctx.camera.setPlayerCamHere();
  const payload = JSON.parse(JSON.stringify(ctx.store.buildSavePayload()));
  assert.equal(payload.settings.playerCam.interior, "obj-casa", "o save guarda onde a câmera foi definida");
  // Campanha nova, mesmo mapa: importar traz a câmera com o marcador.
  const fresh = makePr23Ctx();
  fresh.store.applyPayload(payload);
  assert.equal(fresh.state.playerCam.interior, "obj-casa");
  assert.deepEqual(fresh.state.playerCam.center, [CX, CY]);
  // Save antigo (sem `interior`) continua válido: câmera da cidade.
  const oldPayload = JSON.parse(JSON.stringify(payload));
  delete oldPayload.settings.playerCam.interior;
  const older = makePr23Ctx();
  older.store.applyPayload(oldPayload);
  assert.ok(!("interior" in older.state.playerCam));
});

test("aba dos jogadores entra no interior ao receber a câmera do mestre", () => {
  const { master, players } = makePair();
  enterHouse(master);
  master.camera.setPlayerCamHere(); // envia { t: "cam", cam: {..., interior} }
  assert.equal(players.interiors.isInside(), true, "jogadores entram na cabana");
  assert.equal(players.interiors.activeParentId(), "obj-casa");
  // `applyRemoteCam` (live=false) pousa a câmera com `easeTo` — a
  // câmera final é a do interior (a mesma do mestre lá dentro).
  const ease = players.map.easeToCalls.at(-1);
  assert.deepEqual(ease.center, [CX, CY]);
  assert.equal(ease.pitch, 0);
  assert.equal(ease.bearing, 0);
});

test("aba dos jogadores sai do interior quando a câmera do mestre volta para a cidade", () => {
  const { master, players } = makePair();
  enterHouse(master);
  master.camera.setPlayerCamHere();
  assert.equal(players.interiors.isInside(), true);
  master.interiors.exitInterior();
  master.camera.setPlayerCamHere(); // câmera da cidade, sem `interior`
  assert.equal(players.interiors.isInside(), false, "jogadores voltam à cidade");
  assert.equal(players.interiors.activeParentId(), null);
});

test("aba dos jogadores entra no interior pelo state sync (entrada tardia, sem mensagem de câmera)", () => {
  const { master, players } = makePair();
  enterHouse(master);
  // Define a câmera SEM enviar (isola o caminho do `state`):
  master.state.playerCam = {
    ...interiorCamera(master.state.drawings.find((d) => d.id === "obj-casa")),
    interior: "obj-casa",
  };
  assert.equal(players.interiors.isInside(), false, "antes do sync, fora");
  master.sync.broadcastStateNow(); // { t: "state", payload com settings.playerCam }
  assert.equal(players.interiors.isInside(), true, "jogadores entram pelo state");
  assert.equal(players.interiors.activeParentId(), "obj-casa");
  // E um sync depois, sem mudar nada, NÃO reexibe as árvores lá dentro.
  master.sync.broadcastStateNow();
  assert.equal(vis(players, "trees-trunks"), "none", "sync não vaza árvores no interior dos jogadores");
  assert.equal(players.interiors.isInside(), true, "continua dentro");
});

test("camMode de veículo tira os jogadores (e o mestre) do interior", () => {
  const { master, players } = makePair();
  master.state.drawings.push(sanitizeObject({ ...car }, 0));
  players.state.drawings.push(sanitizeObject({ ...car }, 0));
  // A câmera de veículo só fica ativa com passageiro (o `renderCamCars`
  // volta para "free" quando o carro está vazio — comportamento original).
  master.state.tokens.push(token("tok-motorista", { inCar: "obj-carro" }));
  players.state.tokens.push(token("tok-motorista", { inCar: "obj-carro" }));
  enterHouse(master);
  master.camera.setPlayerCamHere();
  assert.equal(players.interiors.isInside(), true);
  master.camera.setCamMode("obj-carro"); // mestre dentro → sai; envia a cam do carro
  assert.equal(master.interiors.isInside(), false, "mestre sai ao trocar para a câmera do carro");
  assert.equal(players.interiors.isInside(), false, "jogadores saem ao receber a câmera do carro");
  assert.equal(players.state.camMode, "obj-carro");
});

test("mestre: assumir o controle com playerCam no interior entra no interior", () => {
  const ctx = makePr23Ctx();
  enterHouse(ctx);
  ctx.camera.setPlayerCamHere(); // playerCam com `interior`
  ctx.interiors.exitInterior();
  assert.equal(ctx.interiors.isInside(), false);
  ctx.camera.setCamControl(true); // a câmera dos jogadores está lá dentro
  assert.equal(ctx.interiors.isInside(), true, "mestre entra para controlar de lá");
  assert.equal(ctx.interiors.activeParentId(), "obj-casa");
});

test("onControlledMove dentro do interior mantém o marcador `interior`", () => {
  const ctx = makePr23Ctx();
  enterHouse(ctx);
  ctx.camera.setPlayerCamHere();
  ctx.camera.setCamControl(true);
  // O mestre move a câmera lá dentro (o mapa falso registra o centro novo).
  ctx.map.jumpTo({ center: [CX + 0.00002, CY], zoom: 20, pitch: 0, bearing: 0 });
  ctx.camera.onControlledMove();
  assert.equal(ctx.state.playerCam.interior, "obj-casa", "ao vivo, a câmera continua sendo do interior");
  assert.deepEqual(ctx.state.playerCam.center, [CX + 0.00002, CY]);
});

test("barra do interior na aba dos jogadores não promete Esc/Sair (botão morto lá)", () => {
  const { master, players } = makePair();
  enterHouse(master);
  master.camera.setPlayerCamHere();
  const label = players.doc.getElementById("interior-bar-label").textContent;
  assert.match(label, /Interior: Cabana/);
  assert.doesNotMatch(label, /Esc/, "jogadores não têm Esc/Sair — a instrução não aparece");
  const masterLabel = master.doc.getElementById("interior-bar-label").textContent;
  assert.match(masterLabel, /Esc ou "Sair" para voltar/, "mestre mantém a instrução");
  assert.match(
    read("mapa3d.css"),
    /body\.players-only #btn-exit-interior/,
    "CSS esconde o botão Sair na aba dos jogadores",
  );
});

// ---------------------------------------------------------------------------
// 3. Puro — ponto dentro da pegada do pai
// ---------------------------------------------------------------------------

test("isPointInsideParent: retângulo e elipse (formas redondas)", async () => {
  const { isPointInsideParent } = await import("../src/entities/interiors.js");
  assert.equal(isPointInsideParent(house, CX, CY), true);
  assert.equal(isPointInsideParent(house, CX + 0.00005, CY), true, "dentro (5 m a leste)");
  assert.equal(isPointInsideParent(house, CX + 0.01, CY), false, "fora (1 km a leste)");
  const round = { ...house, type: "tree", hx: 7.5, hy: 7.5 };
  assert.equal(isPointInsideParent(round, CX, CY), true);
  assert.equal(isPointInsideParent(round, CX + 0.00004, CY + 0.00004), true, "elipse: diagonal interna (~4 m, ~4 m)");
  assert.equal(isPointInsideParent(round, CX + 0.00008, CY + 0.00008), false, "elipse: canto fora");
  assert.equal(isPointInsideParent(null, CX, CY), false);
});
