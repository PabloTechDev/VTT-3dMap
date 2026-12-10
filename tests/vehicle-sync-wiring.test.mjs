/**
 * Xandre — tests/vehicle-sync-wiring.test.mjs
 * PR 28 (veículos invisíveis / token duplicado ao embarcar / matos)
 *
 * Teste de REGRESSÃO no nível do app: monta o app REAL via
 * `createApp` (a mesma fiação do navegador), sem injetar os hooks
 * de veículos/tokens no ctx — se alguém voltar a fornecê-los aqui,
 * o teste volta a mascarar o bug.
 *
 * O bug: `src/main.js` nunca fornecia `hooks.refreshCars` nem
 * `hooks.syncTokenMarkers`. O `refreshCars` era mascarado pelo
 * `tests/fakes.mjs:644` (que o ligava direto); o
 * `syncTokenMarkers` nunca era exercitado via fiação do `main.js`
 * — os testes chamavam a caixa direto ou usavam o atalho local
 * de `events.js`, que prefere a caixa ao hook.
 * - `drawings.refreshDrawingsNow` exclui veículos da fonte de
 *   desenhos e chama `hooks.refreshCars()`: sem o hook, a fonte
 *   `cars-source` ficava vazia na criação e no carregamento
 *   inicial — o veículo só aparecia ao dirigir/mover (o
 *   `driveStep` chama a função interna). A fumaça, que vem do
 *   `tickSmoke` ligado direto no `main.js`, continuava visível.
 * - `vehicles.boardCar`/`exitCar` chamam
 *   `hooks.syncTokenMarkers()` para esconder/reexibir o marcador
 *   do passageiro: sem o hook, o marcador do mapa nunca era
 *   escondido ao embarcar — badge no veículo E token antigo
 *   visíveis ao mesmo tempo (duplicação até o reload, quando o
 *   `map.js` chama `syncTokenMarkers` no load).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

/** Monta o app real com 1 token e 1 carro já salvos, sem injetar hooks. */
function mountAppWithCar() {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const storage = createMemoryStorage();
  const app = createApp({
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html", search: "" },
    storage,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: (fn) => { fn(1000); return 0; },
    now: () => 1000,
    registerDomContentLoaded: false,
  });
  const payload = {
    version: 3,
    tokens: [token("tok-1", { name: "Jotaro", col: 10, row: 10 })],
    pins: [],
    drawings: [
      { id: "car-1", type: "car", cx: -46.62, cy: -23.6575, hx: 2.3, hy: 1, rot: 0, height: 1.5, color: "#b0b0b0" },
    ],
    exploredRLE: [],
    settings: {},
  };
  storage.setItem("jojo_vtt_fontes_ipiranga_v2", JSON.stringify(payload));
  app.bootstrap();
  // O `load` do MapLibre é o que cria as fontes e chama
  // `refreshDrawings`/`syncTokenMarkers` — nos testes ele é
  // disparado à mão, como em `tests/map-init.test.mjs`.
  if (app.runtime.map && !app.runtime.mapLoaded) app.runtime.map.fire("load");
  return app;
}

function carsSourceData(app) {
  const map = app.runtime.map;
  assert.ok(map, "mapa fake deve existir após bootstrap");
  const src = map.getSource("cars-source");
  return src && src.data ? src.data : { features: [] };
}

test("fiação: app.hooks tem refreshCars e syncTokenMarkers (PR 28)", () => {
  const app = mountAppWithCar();
  assert.equal(typeof app.hooks.refreshCars, "function", "hooks.refreshCars não ligado no main.js");
  assert.equal(typeof app.hooks.syncTokenMarkers, "function", "hooks.syncTokenMarkers não ligado no main.js");
});

test("carregamento inicial: o veículo salvo aparece em cars-source sem interação (PR 28)", () => {
  const app = mountAppWithCar();
  const car = app.state.drawings.find((d) => d.type === "car");
  assert.ok(car, "o carro do save deve carregar");
  const feats = carsSourceData(app).features || [];
  assert.ok(
    feats.some((f) => f.properties && f.properties.id === car.id),
    "cars-source deve conter o veículo logo no load (sem mover/dirigir antes)",
  );
});

test("embarcar esconde o marcador do mapa; sair reexibe — sem duplicação (PR 28)", () => {
  const app = mountAppWithCar();
  const car = app.state.drawings.find((d) => d.type === "car");
  const t = app.state.tokens[0];
  const entry = app.runtime.tokenMarkers.get(t.id);
  assert.ok(entry, "marcador do token deve existir");
  assert.notEqual(entry.el.style.display, "none", "fora do veículo o marcador aparece");

  app.vehicles.boardCar([t], car);
  assert.equal(t.inCar, car.id);
  assert.equal(entry.el.style.display, "none", "dentro do veículo o marcador do mapa deve sumir na hora");

  const cell = app.geo.lngLatToCell(car.cx, car.cy);
  app.vehicles.exitCar([t], cell, { lng: car.cx, lat: car.cy });
  assert.equal(t.inCar, null);
  assert.notEqual(entry.el.style.display, "none", "ao sair o marcador deve voltar");
});

test("criar veículo depois do load entra em cars-source pelo refreshDrawings (PR 28)", () => {
  const app = mountAppWithCar();
  const before = (carsSourceData(app).features || []).length;
  app.state.drawings.push(
    app.vehicles && app.state.drawings[0]
      ? { ...app.state.drawings[0], id: "car-2", cx: app.state.drawings[0].cx + 0.001 }
      : null,
  );
  app.drawings.refreshDrawingsNow();
  const feats = carsSourceData(app).features || [];
  assert.ok(feats.length > before, "o segundo veículo deve aparecer sem dirigir/mover");
  assert.ok(feats.some((f) => f.properties && f.properties.id === "car-2"));
});
