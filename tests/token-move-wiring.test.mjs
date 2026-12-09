/**
 * Xandre — tests/token-move-wiring.test.mjs
 * PR 26 (tokens não se movem — regressão crítica)
 *
 * Teste de REGRESSÃO no nível do app: monta o app REAL via
 * `createApp` (a mesma fiação do navegador) e move um token pelos
 * caminhos que o jogador usa — clique-para-mover, WASD e movimento
 * em grupo. Estes testes FALHAM no código sem a correção e passam
 * com ela.
 *
 * ATENÇÃO — por que estes testes existem e os outros 668 não
 * pegaram o bug: `vehicles.groupMoveBy` lê `hooks.moveTokenToCell`
 * / `hooks.pushHistory` (`src/entities/vehicles.js:297`), e o
 * `main.js` nunca fornecia esses hooks — só o `tests/fakes.mjs`
 * ligava (`fakes.mjs:622-623`). Todos os testes de unidade de
 * movimento usavam os fakes, então a fiação real nunca era
 * exercitada. Por isso este arquivo monta com `createApp` e NÃO
 * passa `moveTokenToCell` / `pushHistory` / `selectToken` no
 * `ctx.hooks`: se alguém voltar a fornecê-los aqui, o teste volta
 * a mascarar o bug. A montagem é a mesma de `tests/main.test.mjs`
 * (`makeAppCtx`), sem os hooks de movimento.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

/** Monta o app real, com 1 token em (10,10), sem injetar hooks de movimento. */
function mountAppWithToken() {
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
    drawings: [],
    exploredRLE: [],
    settings: {},
  };
  storage.setItem("jojo_vtt_fontes_ipiranga_v2", JSON.stringify(payload));
  app.bootstrap();
  return app;
}

function keyEvent(key) {
  return { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, preventDefault() {} };
}

test("fiação: app.hooks tem moveTokenToCell, pushHistory e selectToken (PR 26)", () => {
  const app = mountAppWithToken();
  assert.equal(typeof app.hooks.moveTokenToCell, "function", "hooks.moveTokenToCell não ligado no main.js");
  assert.equal(typeof app.hooks.pushHistory, "function", "hooks.pushHistory não ligado no main.js");
  assert.equal(typeof app.hooks.selectToken, "function", "hooks.selectToken não ligado no main.js");
});

test("clique-para-mover com snap ligado move o token (PR 26)", () => {
  const app = mountAppWithToken();
  assert.equal(app.state.snapToGrid, true, "o padrão é snap ligado");
  const t = app.state.tokens[0];
  app.tokens.selectToken("tok-1");
  const c = app.geo.cellToCenter(12, 10);
  app.hover.handleMapClick({ lngLat: { lng: c[0], lat: c[1] }, point: { x: 0, y: 0 } });
  assert.equal(t.col, 12);
  assert.equal(t.row, 10);
});

test("WASD move o token selecionado (PR 26)", () => {
  const app = mountAppWithToken();
  const t = app.state.tokens[0];
  app.tokens.selectToken("tok-1");
  app.events.handleKeyDown(keyEvent("d"));
  assert.equal(t.col, 11);
  assert.equal(t.row, 10);
  app.events.handleKeyDown(keyEvent("w"));
  assert.equal(t.col, 11);
  assert.equal(t.row, 11);
});

test("movimento em grupo move os dois tokens e empilha 1 ação de grupo (PR 26)", () => {
  const app = mountAppWithToken();
  const t1 = app.state.tokens[0];
  const t2 = token("tok-2", { name: "Joseph", col: 10, row: 11 });
  app.state.tokens.push(t2);
  app.vehicles.setTokenSelection(["tok-1", "tok-2"]);
  app.vehicles.groupMoveBy([t1, t2], 2, 0);
  assert.equal(t1.col, 12);
  assert.equal(t2.col, 12);
  assert.equal(app.state.history.length, 1);
  assert.equal(app.state.history[0].group.length, 2);
});

test("controle: com snap desligado o caminho livre move (sempre funcionou)", () => {
  const app = mountAppWithToken();
  const t = app.state.tokens[0];
  app.state.snapToGrid = false;
  app.tokens.selectToken("tok-1");
  const c = app.geo.cellToCenter(14, 10);
  app.vehicles.moveSelectedTokensTo([t], { col: 14, row: 10 }, { lng: c[0], lat: c[1] });
  assert.equal(t.col, 14);
  assert.equal(t.row, 10);
});
