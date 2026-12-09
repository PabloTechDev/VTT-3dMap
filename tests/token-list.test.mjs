/**
 * Xandre — tests/token-list.test.mjs (PR 18)
 *
 * Destaque da sidebar acompanha o token selecionado — via o app
 * inteiro (`createApp`), não só os módulos isolados: o bug 2 era
 * de wiring do `main.js` (o `fakes.mjs` já ligava
 * `hooks.renderTokenList`, por isso os 501 testes não o viam).
 *
 * - Clicar num token move o destaque para ele (antes, a lista
 *   ficava congelada no primeiro render e o primeiro token
 *   continuava destacado).
 * - Após recarregar, nenhum token nasce destacado: a seleção não
 *   é salva e o `applyPayload` não escolhe mais `tokens[0]`.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

/** Monta o app inteiro, como `tests/main.test.mjs`. */
function makeAppCtx({ tokens: seedTokens = [] } = {}) {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const loc = { href: "http://localhost/mapa3d.html", search: "" };
  const storage = createMemoryStorage();
  const app = createApp({
    document: doc,
    window: win,
    location: loc,
    storage,
    search: "",
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: () => 0,
    now: () => 1000,
    registerDomContentLoaded: false,
  });
  storage.setItem(app.store.storageKey, JSON.stringify({
    version: 3,
    tokens: seedTokens,
    pins: [],
    drawings: [],
    exploredRLE: [],
    settings: {},
  }));
  app.bootstrap();
  return { app, doc, win, storage };
}

const SEED = [
  token("tok-1", { name: "Jotaro" }),
  token("tok-2", { name: "Jonathan" }),
  token("tok-3", { name: "Joseph" }),
];

/** Ids dos itens com a classe `selected` no HTML da sidebar. */
function selectedInList(doc) {
  const html = doc.getElementById("token-list").innerHTML;
  return [...html.matchAll(/class="item selected" data-token="([^"]+)"/g)].map((m) => m[1]);
}

test("PR 18 — hooks.renderTokenList está ligado no main.js", () => {
  const { app } = makeAppCtx({ tokens: SEED });
  assert.equal(typeof app.hooks.renderTokenList, "function");
});

test("PR 18 — clicar no token da sidebar move o destaque para ele (reprodução do bug 2)", () => {
  const { app, doc } = makeAppCtx({ tokens: SEED });
  assert.deepEqual(selectedInList(doc), []); // nada selecionado ao abrir
  app.tokens.selectToken("tok-2"); // Jonathan
  assert.equal(app.state.selectedTokenId, "tok-2"); // a seleção em si funcionava
  assert.deepEqual(selectedInList(doc), ["tok-2"]); // ...mas o destaque não acompanhava
  app.tokens.selectToken("tok-3"); // Joseph
  assert.deepEqual(selectedInList(doc), ["tok-3"]);
});

test("PR 18 — após recarregar, nenhum token nasce destacado", () => {
  // Primeiro "uso": o mestre seleciona o Jonathan e o estado é
  // persistido (o save NÃO guarda a seleção).
  const first = makeAppCtx({ tokens: SEED });
  first.app.tokens.selectToken("tok-2");
  assert.deepEqual(selectedInList(first.doc), ["tok-2"]);
  // "Recarregar": app novo, mesmo storage. Antes da correção, o
  // `applyPayload` escolhia `tokens[0]` e o Jotaro nascia destacado.
  const reloaded = makeAppCtx({ tokens: SEED });
  assert.equal(reloaded.app.state.selectedTokenId, null);
  assert.deepEqual(reloaded.app.state.selectedTokenIds, []);
  assert.deepEqual(selectedInList(reloaded.doc), []);
});

test("PR 18 — desselecionar tira o destaque de todos", () => {
  const { app, doc } = makeAppCtx({ tokens: SEED });
  app.tokens.selectToken("tok-2");
  assert.deepEqual(selectedInList(doc), ["tok-2"]);
  app.tokens.deselectToken();
  assert.equal(app.state.selectedTokenId, null);
  assert.deepEqual(selectedInList(doc), []);
});

test("PR 18 — seleção múltipla destaca todos os selecionados, e só eles", () => {
  const { app, doc } = makeAppCtx({ tokens: SEED });
  app.vehicles.setTokenSelection(["tok-1", "tok-3"]);
  assert.deepEqual(selectedInList(doc), ["tok-1", "tok-3"]);
  app.vehicles.setTokenSelection(["tok-2"]);
  assert.deepEqual(selectedInList(doc), ["tok-2"]);
});
