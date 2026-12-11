/**
 * Xandre — tests/pr32-portal-tick.test.mjs
 * PR 32 (correção do bug dos VFX do portal)
 *
 * Causa raiz: `tickPortal(now)` exigia o timestamp, mas o
 * `setInterval` do navegador chama o callback SEM argumento —
 * `now` era `undefined`, `t` era `NaN` e 17 das 29 feições do
 * portal (partículas, discos e halo) nasciam com coordenadas/
 * alturas NaN; os raios renderizavam congelados. Os testes da
 * PR 31 sempre chamavam `tickPortal(100000)` com timestamp
 * explícito, então o defeito escapou da suíte.
 *
 * Estes testes chamam o tick do jeito que o navegador chama:
 * sem argumento nenhum, com o relógio vindo de `hooks.now`
 * (o mesmo padrão do `tickSmoke`, PR 3). Fail-before: na
 * árvore PR 1–31 os dois testes falham (feições com NaN).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker } from "./fakes.mjs";

const D = (over = {}) => ({
  id: "obj-portal-1", type: "portal-interdimensional",
  cx: -46.62, cy: -23.6575, hx: 4.5, hy: 4.5, rot: 0, fx: 1, fy: 1,
  height: 9, color: "#7b5cff", alpha: 0, ...over,
});

/**
 * App real (createApp, sem fakes injetando a conexão sob teste)
 * com relógio controlável: `now` avança quando o teste manda,
 * como o `performance.now` avança no navegador. Os callbacks de
 * `setInterval` são capturados para o teste poder dispará-los
 * exatamente como o navegador dispara: sem argumento.
 */
function makeAppCtx() {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const storage = createMemoryStorage();
  let clock = 100000;
  const intervals = [];
  const ctx = {
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html", search: "" },
    storage,
    search: "",
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: (fn) => { fn(clock); return 1; },
    now: () => clock,
    registerDomContentLoaded: false,
    hooks: {},
  };
  return {
    app: createApp(ctx),
    intervals,
    advanceClock: (ms) => { clock += ms; },
  };
}

function assertFiniteFeatures(features) {
  assert.ok(features.length > 0, "portal-source vazia");
  for (const f of features) {
    assert.ok(Number.isFinite(f.properties.base), `base não finita: ${f.properties.base}`);
    assert.ok(Number.isFinite(f.properties.height), `height não finita: ${f.properties.height}`);
    for (const ring of f.geometry.coordinates)
      for (const [lng, lat] of ring) {
        assert.ok(Number.isFinite(lng), `lng não finita: ${lng}`);
        assert.ok(Number.isFinite(lat), `lat não finita: ${lat}`);
      }
  }
}

test("vfx: tickPortal() sem argumento (como o setInterval chama) gera feições finitas e animadas", () => {
  const { app, advanceClock } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  const src = app.runtime.map.getSource("portal-source");
  assert.ok(src, "portal-source não criada pelo initMap");
  app.state.drawings.push(D());
  // Sem argumento: é assim que o setInterval do navegador chama.
  app.portal.tickPortal();
  assert.equal(src.data.features.length, 29);
  assertFiniteFeatures(src.data.features);
  const first = JSON.stringify(src.data);
  advanceClock(100);
  app.portal.tickPortal();
  assertFiniteFeatures(src.data.features);
  assert.notEqual(JSON.stringify(src.data), first, "VFX congelado entre dois ticks reais");
});

test("vfx: callbacks de intervalo do bootstrap, disparados sem argumento, animam o portal", () => {
  const { app, intervals, advanceClock } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  app.state.drawings.push(D());
  const src = app.runtime.map.getSource("portal-source");
  assert.ok(src, "portal-source não criada pelo initMap");
  // O navegador dispara cada callback de setInterval sem argumento.
  const fireAll = () => { for (const { fn } of intervals) fn(); };
  fireAll();
  assert.equal(src.data.features.length, 29);
  assertFiniteFeatures(src.data.features);
  const first = JSON.stringify(src.data);
  advanceClock(100);
  fireAll();
  assertFiniteFeatures(src.data.features);
  assert.notEqual(JSON.stringify(src.data), first, "VFX congelado entre dois disparos de intervalo");
});
