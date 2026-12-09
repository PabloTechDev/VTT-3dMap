/**
 * Xandre — tests/tokens.test.mjs
 * PR 4 (Tokens + Pins)
 *
 * Testes Node sem dependências (`node --test`). Os testes dos
 * PRs 1–3 continuam em `tests/store.test.mjs`,
 * `tests/map.test.mjs` e `tests/entities.test.mjs` e devem
 * passar sem regressão — rode todos juntos numa árvore
 * PR 1 + PR 2 + PR 3 + delta PR 4 (que é o que a branch do
 * PR 4 será sobre a `main`).
 *
 * Tudo aqui é testado sem DOM e sem MapLibre real: o documento
 * é um `FakeDocument`, o mapa é um objeto falso com
 * `getSource()`/`getCenter()`/`getZoom()`/`flyTo()`/
 * `setPaintProperty()`, e os marcadores são `FakeMarker`s.
 * Os hooks de UI (PR 5) são funções que registram chamadas.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createStore, createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { createFog } from "../src/map/fog.js";
import { createHistory, pushHistory, undoMove, redoMove, HISTORY_LIMIT } from "../src/core/history.js";
import { sanitizeObject, isVehicle, MAX_OBJECTS } from "../src/entities/index.js";
import { createPoles } from "../src/entities/poles.js";
import { createVehicles } from "../src/entities/vehicles.js";
import {
  tokenSignature, getSelectedToken, isTokenVisibleToPlayers,
  resizeImageSize, fileToDataURL, createTokens,
} from "../src/entities/tokens.js";

const region = getRegion("diadema");

// ---------------------------------------------------------------------------
// Fakes (DOM, mapa, marcadores)
// ---------------------------------------------------------------------------

class FakeEl {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this._classes = new Set();
    this.style = { setProperty: (k, v) => { this.style[k] = v; } };
    this._text = "";
    this._html = "";
    this.hidden = false;
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.title = "";
    this.alt = "";
    this.src = "";
    this.draggable = false;
    this._listeners = {};
    this.parent = null;
    this.shown = false;
    this.closed = false;
    this.focused = false;
  }
  get className() { return [...this._classes].join(" "); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() {
    const set = this._classes;
    return {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) { if (set.has(c)) set.delete(c); else set.add(c); }
        else if (force) set.add(c); else set.delete(c);
      },
      contains: (c) => set.has(c),
    };
  }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); if (v === "") this.children = []; }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); }
  appendChild(child) { this.children.push(child); child.parent = this; return child; }
  append(...els) { els.forEach((e) => this.appendChild(e)); }
  replaceWith(el) {
    if (!this.parent) return;
    const i = this.parent.children.indexOf(this);
    if (i >= 0) this.parent.children[i] = el;
    el.parent = this.parent;
  }
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  click() { (this._listeners.click || []).forEach((fn) => fn({ stopPropagation() {} })); }
  querySelector(sel) {
    if (sel.startsWith(".")) {
      const want = sel.slice(1);
      const walk = (el) => {
        for (const c of el.children) {
          if (c._classes && c._classes.has(want)) return c;
          const found = walk(c);
          if (found) return found;
        }
        return null;
      };
      return walk(this);
    }
    return null;
  }
  showModal() { this.shown = true; }
  close() { this.closed = true; }
  focus() { this.focused = true; }
}

class FakeDocument {
  constructor() { this.els = []; }
  createElement(tag) { const el = new FakeEl(tag); this.els.push(el); return el; }
  querySelector() { return null; }
}

class FakeMarker {
  constructor(el, opts) {
    this.el = el;
    this.opts = opts;
    this.lngLat = null;
    this.handlers = {};
    this.removed = false;
    this.draggable = opts.draggable;
  }
  setLngLat(v) {
    this.lngLat = Array.isArray(v) ? { lng: v[0], lat: v[1] } : v;
    return this;
  }
  getLngLat() { return this.lngLat; }
  addTo(map) { this.map = map; return this; }
  on(evt, fn) { this.handlers[evt] = fn; return this; }
  remove() { this.removed = true; }
  setDraggable(b) { this.draggable = b; }
  trigger(evt) { if (this.handlers[evt]) this.handlers[evt](); }
}

function fakeSource() {
  return { data: null, setData(d) { this.data = d; } };
}
function fakeMap(sources = {}) {
  return {
    sources,
    flyToArgs: null,
    paints: [],
    getSource: (name) => sources[name] || null,
    getCenter: () => ({ lng: -46.62, lat: -23.6575 }),
    getZoom: () => 16,
    flyTo(args) { this.flyToArgs = args; },
    setPaintProperty(layer, prop, val) { this.paints.push([layer, prop, val]); },
  };
}

const token = (over = {}) => ({
  id: "tok-1", name: "Jotaro", stand: "Star Platinum", type: "player",
  color: "#8f63d9", size: "M", image: "", initiative: true, freeCoords: null,
  range: 50, vision: 3, col: 100, row: 100, inCar: null, ...over,
});

function makeCtx(overrides = {}) {
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const fog = createFog({ state, geo, runtime });
  const notes = [];
  const statuses = [];
  const sharedHooks = {
    notify: (m, v) => notes.push([m, v]),
    setStatus: (m) => statuses.push(m),
    persistState: () => {},
    ...(overrides.hooks || {}),
  };
  const doc = overrides.doc || new FakeDocument();
  const vehiclesBox = {};
  const polesBox = {};
  const tokens = createTokens({
    state, geo, region, runtime, fog,
    vehicles: vehiclesBox, poles: polesBox,
    hooks: { ...sharedHooks, document: doc, ...(overrides.tokenHooks || {}) },
  });
  const poles = createPoles({
    state, geo, runtime,
    hooks: { onTokensVisibility: () => tokens.updateTokenVisibility() },
  });
  Object.assign(polesBox, poles);
  sharedHooks.updatePoleLighting = (...a) => poles.updatePoleLighting(...a);
  const vehicles = createVehicles({
    state, geo, runtime, fog, poles,
    hooks: {
      ...sharedHooks,
      moveTokenToCell: tokens.moveTokenToCell,
      pushHistory: tokens.pushHistory,
      getSelectedToken: tokens.getSelectedToken,
      syncTokenMarkers: tokens.syncTokenMarkers,
      updateStandRange: tokens.updateStandRange,
      selectToken: tokens.selectToken,
      isTokenVisibleToPlayers: tokens.isTokenVisibleToPlayers,
      renderTokenList: () => {},
    },
  });
  Object.assign(vehiclesBox, vehicles);
  return { geo, state, runtime, fog, poles, vehicles, tokens, notes, statuses, doc, sharedHooks };
}

// ---------------------------------------------------------------------------
// history (src/core/history.js, puro)
// ---------------------------------------------------------------------------

test("history: pushHistory empilha, limita a 20 e limpa o redo", () => {
  const { state } = makeCtx();
  const hist = createHistory({ state, hooks: {} });
  for (let i = 0; i < 22; i++) hist.pushHistory({ id: `tok-${i}` });
  assert.equal(state.history.length, HISTORY_LIMIT);
  assert.equal(state.history[0].id, "tok-2");
  state.redo = [{ id: "x" }];
  hist.pushHistory({ id: "novo" });
  assert.deepEqual(state.redo, []);
});

test("history: updateHistoryButtons habilita/desabilita os botões", () => {
  const { state } = makeCtx();
  const undoEl = new FakeEl("button");
  const redoEl = new FakeEl("button");
  const hist = createHistory({ state, hooks: { undoEl, redoEl } });
  hist.updateHistoryButtons();
  assert.equal(undoEl.disabled, true);
  hist.pushHistory({ id: "a" });
  assert.equal(undoEl.disabled, false);
  assert.equal(redoEl.disabled, true);
});

test("history: undo/redo move o token ida e volta e zera freeCoords", () => {
  const { state, tokens } = makeCtx();
  state.tokens = [token({ col: 10, row: 10, freeCoords: [-46.6, -23.65] })];
  const t = state.tokens[0];
  tokens.moveTokenToCell(t, 12, 11, { quiet: true });
  assert.equal(t.col, 12);
  assert.equal(t.freeCoords, null);
  tokens.undoMove();
  assert.equal(t.col, 10);
  assert.equal(t.row, 10);
  assert.equal(t.freeCoords, null);
  assert.equal(state.redo.length, 1);
  tokens.redoMove();
  assert.equal(t.col, 12);
  assert.equal(t.row, 11);
  assert.equal(state.history.length, 1);
  assert.equal(state.redo.length, 0);
  // undo sem nada não lança nem muda nada
  tokens.undoMove();
  tokens.undoMove();
  assert.equal(t.col, 10);
});

// ---------------------------------------------------------------------------
// visibilidade e assinatura
// ---------------------------------------------------------------------------

test("isTokenVisibleToPlayers: jogador sempre; inimigo só dentro do FOV atual ou com poste (PR 19)", () => {
  const { state, geo, runtime } = makeCtx();
  state.lightPreset = "day"; // FOV dia = 300 m = 20 células
  const enemy = token({ id: "e1", type: "enemy", col: 5, row: 5 });
  assert.equal(isTokenVisibleToPlayers(state, geo, enemy, runtime.poleLit), false);
  // PR 19: célula explorada NÃO revela mais sozinha — sem memória
  // permanente de descoberta; a visibilidade é a posição atual.
  state.explored[geo.cellIndex(5, 5)] = 1;
  assert.equal(isTokenVisibleToPlayers(state, geo, enemy, runtime.poleLit), false);
  state.explored[geo.cellIndex(5, 5)] = 0;
  // Jogador perto revela; longe, fecha de novo.
  const player = token({ id: "p1", type: "player", col: 6, row: 5 });
  state.tokens.push(player);
  assert.equal(isTokenVisibleToPlayers(state, geo, enemy, runtime.poleLit), true);
  player.col = 100;
  player.row = 100;
  assert.equal(isTokenVisibleToPlayers(state, geo, enemy, runtime.poleLit), false);
  // Poste aceso continua revelando.
  runtime.poleLit[geo.cellIndex(5, 5)] = 1;
  assert.equal(isTokenVisibleToPlayers(state, geo, enemy, runtime.poleLit), true);
  assert.equal(isTokenVisibleToPlayers(state, geo, token({}), runtime.poleLit), true);
});

test("tokenSignature muda quando qualquer campo visual muda", () => {
  const a = token({});
  const b = token({ color: "#ff0000" });
  assert.notEqual(tokenSignature(a), tokenSignature(b));
  assert.equal(tokenSignature(a), tokenSignature(token({})));
  assert.equal(getSelectedToken({ tokens: [], selectedTokenId: null }), null);
});

// ---------------------------------------------------------------------------
// seleção
// ---------------------------------------------------------------------------

test("selectToken/deselectToken: simples, aditivo e troca de seleção", () => {
  const { state, tokens } = makeCtx();
  state.tokens = [token({ id: "a" }), token({ id: "b" }), token({ id: "c" })];
  tokens.selectToken("a");
  assert.equal(state.selectedTokenId, "a");
  assert.deepEqual(state.selectedTokenIds, ["a"]);
  tokens.selectToken("b", true);
  assert.deepEqual(state.selectedTokenIds, ["a", "b"]);
  assert.equal(state.selectedTokenId, "b");
  tokens.selectToken("a", true); // tira o "a"
  assert.deepEqual(state.selectedTokenIds, ["b"]);
  assert.equal(state.selectedTokenId, "b");
  tokens.selectToken("b", true); // tira o último
  assert.deepEqual(state.selectedTokenIds, []);
  assert.equal(state.selectedTokenId, null);
  tokens.selectToken("inexistente");
  assert.equal(state.selectedTokenId, null);
  tokens.selectToken("c");
  tokens.deselectToken();
  assert.equal(state.selectedTokenId, null);
  assert.deepEqual(state.selectedTokenIds, []);
});

test("selectToken: jogador não seleciona inimigo invisível no modo player", () => {
  const { state, geo, tokens } = makeCtx();
  state.viewMode = "player";
  state.tokens = [token({ id: "e1", type: "enemy", col: 5, row: 5 })];
  tokens.selectToken("e1");
  assert.equal(state.selectedTokenId, null);
  // PR 19: revelar a célula no `explored` não basta mais — é preciso
  // um jogador dentro do FOV atual do inimigo.
  state.explored[geo.cellIndex(5, 5)] = 1;
  tokens.selectToken("e1");
  assert.equal(state.selectedTokenId, null);
  state.tokens.push(token({ id: "p1", type: "player", col: 6, row: 5 }));
  tokens.selectToken("e1");
  assert.equal(state.selectedTokenId, "e1");
});

test("selectToken: com carro selecionado, chama selectObject(null)", () => {
  const calls = [];
  const { state, tokens } = makeCtx({
    tokenHooks: { selectObject: (id) => calls.push(id) },
  });
  state.tokens = [token({ id: "a" })];
  state.drawings = [{ id: "car-1", type: "car", cx: -46.62, cy: -23.6575, hx: 2.3, hy: 1, h: 1.8, rot: 0, color: "#b83a4b" }];
  state.selectedObjectId = "car-1";
  state.selectedObjectIds = ["car-1"];
  tokens.selectToken("a");
  assert.deepEqual(calls, [null]);
});

// ---------------------------------------------------------------------------
// movimento
// ---------------------------------------------------------------------------

test("moveTokenToCell: mesma célula devolve null e não empilha histórico", () => {
  const { state, tokens } = makeCtx();
  const t = token({ col: 10, row: 10 });
  state.tokens = [t];
  assert.equal(tokens.moveTokenToCell(t, 10, 10), null);
  assert.equal(state.history.length, 0);
});

test("moveTokenToCell: move, empilha, revela névoa e anuncia 'andou 2 quad. (30 m)'", () => {
  const { state, geo, tokens, notes, statuses } = makeCtx();
  const t = token({ col: 10, row: 10, freeCoords: [-46.6, -23.65] });
  state.tokens = [t];
  const action = tokens.moveTokenToCell(t, 12, 10);
  assert.deepEqual(action, { id: "tok-1", from: { col: 10, row: 10 }, to: { col: 12, row: 10 } });
  assert.equal(t.col, 12);
  assert.equal(t.freeCoords, null);
  assert.equal(state.history.length, 1);
  // a célula de destino foi revelada (visão 3, dia 1.5x → raio 5)
  assert.equal(state.explored[geo.cellIndex(12, 10)], 1);
  assert.equal(notes[0][0], "Jotaro andou 2 quad. (30 m)");
  assert.equal(statuses[0], "Jotaro andou 2 quad. (30 m)");
});

test("moveTokenToCell: fora do grid é clampado; quiet não anuncia; noHistory não empilha", () => {
  const { state, tokens, notes } = makeCtx();
  const t = token({ col: 10, row: 10 });
  state.tokens = [t];
  tokens.moveTokenToCell(t, 9999, -5, { quiet: true, noHistory: true });
  assert.equal(t.col, 284);
  assert.equal(t.row, 0);
  assert.equal(state.history.length, 0);
  assert.equal(notes.length, 0);
});

test("moveTokenToCell: inimigo sem visão não revela névoa, só atualiza visibilidade", () => {
  const { state, tokens } = makeCtx();
  const t = token({ id: "e1", type: "enemy", vision: 0, col: 10, row: 10 });
  state.tokens = [t];
  tokens.moveTokenToCell(t, 11, 10, { quiet: true });
  assert.equal(state.explored.some((v) => v === 1), false);
});

test("moveTokenToCell: com marcador, a animação de 230 ms termina no destino", () => {
  let now = 1000;
  const rafs = [];
  const markers = [];
  const ctx = makeCtx({
    tokenHooks: {
      now: () => now,
      requestAnimationFrame: (fn) => { rafs.push(fn); return 1; },
      cancelAnimationFrame: () => {},
      createMarker: (el, opts) => { const mk = new FakeMarker(el, opts); markers.push(mk); return mk; },
    },
  });
  ctx.runtime.map = fakeMap();
  ctx.runtime.mapLoaded = true;
  const t = token({ col: 10, row: 10 });
  ctx.state.tokens = [t];
  ctx.tokens.syncTokenMarkers();
  assert.equal(markers.length, 1);
  ctx.tokens.moveTokenToCell(t, 12, 10, { quiet: true });
  assert.equal(rafs.length, 1);
  now = 1300; // 300 ms depois → t = 1, animação completa
  rafs[0](now);
  assert.deepEqual(markers[0].lngLat, { lng: ctx.geo.cellToCenter(12, 10)[0], lat: ctx.geo.cellToCenter(12, 10)[1] });
});

// ---------------------------------------------------------------------------
// marcadores e visibilidade
// ---------------------------------------------------------------------------

test("syncTokenMarkers: cria, recria quando a assinatura muda e remove o órfão", () => {
  const markers = [];
  const ctx = makeCtx({
    tokenHooks: {
      createMarker: (el, opts) => { const mk = new FakeMarker(el, opts); markers.push(mk); return mk; },
    },
  });
  ctx.runtime.map = fakeMap();
  ctx.runtime.mapLoaded = true;
  ctx.state.tokens = [token({ id: "a", name: "A" })];
  ctx.tokens.syncTokenMarkers();
  assert.equal(markers.length, 1);
  assert.equal(ctx.runtime.tokenMarkers.size, 1);
  ctx.state.tokens[0].color = "#ff0000"; // muda a assinatura
  ctx.tokens.syncTokenMarkers();
  assert.equal(markers.length, 2);
  assert.equal(markers[0].removed, true);
  assert.equal(ctx.runtime.tokenMarkers.size, 1);
  ctx.state.tokens = [];
  ctx.tokens.syncTokenMarkers();
  assert.equal(markers[1].removed, true);
  assert.equal(ctx.runtime.tokenMarkers.size, 0);
});

test("syncTokenMarkers: sem mapa, não faz nada", () => {
  const ctx = makeCtx();
  ctx.state.tokens = [token({})];
  ctx.tokens.syncTokenMarkers(); // não lança
  assert.equal(ctx.runtime.tokenMarkers.size, 0);
});

test("updateTokenVisibility: no modo player o inimigo na névoa some; no gm fica opaco", () => {
  const markers = [];
  const ctx = makeCtx({
    tokenHooks: {
      createMarker: (el, opts) => { const mk = new FakeMarker(el, opts); markers.push(mk); return mk; },
    },
  });
  ctx.runtime.map = fakeMap();
  ctx.runtime.mapLoaded = true;
  const enemy = token({ id: "e1", type: "enemy", col: 5, row: 5 });
  ctx.state.tokens = [enemy];
  ctx.tokens.syncTokenMarkers();
  const el = markers[0].el;
  // modo gm: visível, opaco, selo "Névoa" aparece
  assert.equal(el.style.display, "flex");
  assert.equal(el.style.opacity, "0.75");
  // modo player: some
  ctx.state.viewMode = "player";
  ctx.tokens.updateTokenVisibility();
  assert.equal(el.style.display, "none");
  // token dentro do carro some nos dois modos
  enemy.inCar = "car-1";
  ctx.state.viewMode = "gm";
  ctx.tokens.updateTokenVisibility();
  assert.equal(el.style.display, "none");
});

test("createTokenElement: estrutura, inicial sem imagem e clique seleciona", () => {
  const ctx = makeCtx();
  ctx.state.tokens = [token({ id: "a", name: "Jotaro" }), token({ id: "b", name: "Dio", image: "https://x/img.png" })];
  const elA = ctx.tokens.createTokenElement(ctx.state.tokens[0]);
  assert.equal(elA.className, "tk");
  assert.equal(elA.title, "Jotaro · Star Platinum");
  const ini = elA.querySelector(".tk-initial");
  assert.ok(ini);
  assert.equal(ini.textContent, "J");
  const elB = ctx.tokens.createTokenElement(ctx.state.tokens[1]);
  assert.ok(elB.children.some((c) => c.className === "tk-figure"));
  elA.click();
  assert.equal(ctx.state.selectedTokenId, "a");
});

test("deleteToken: remove, a seleção cai no primeiro e avisa", () => {
  const { state, tokens, notes } = makeCtx();
  state.tokens = [token({ id: "a" }), token({ id: "b" })];
  state.selectedTokenId = "a";
  tokens.deleteToken("a");
  assert.deepEqual(state.tokens.map((t) => t.id), ["b"]);
  assert.equal(state.selectedTokenId, "b");
  assert.equal(notes[0][0], 'Token "Jotaro" removido.');
  tokens.deleteToken("inexistente"); // não lança
  assert.equal(state.tokens.length, 1);
});

test("focusToken: voa até o token com zoom mínimo 18.5", () => {
  const ctx = makeCtx();
  const map = fakeMap();
  ctx.runtime.map = map;
  ctx.state.tokens = [token({ id: "a", col: 10, row: 10 })];
  ctx.tokens.focusToken("a");
  assert.ok(map.flyToArgs);
  assert.equal(map.flyToArgs.zoom, 18.5);
  assert.equal(map.flyToArgs.pitch, 58);
  ctx.tokens.focusToken("inexistente"); // não lança, não voa de novo
  assert.equal(map.flyToArgs.zoom, 18.5);
});

// ---------------------------------------------------------------------------
// alcance do Stand
// ---------------------------------------------------------------------------

test("updateStandRange: desenha o círculo do alcance; sem token, limpa", () => {
  const src = fakeSource();
  const ctx = makeCtx();
  const map = fakeMap({ "stand-range-source": src });
  ctx.runtime.map = map;
  ctx.runtime.mapLoaded = true;
  ctx.state.tokens = [token({ id: "a", range: 50 })];
  ctx.state.selectedTokenId = "a";
  ctx.tokens.updateStandRange();
  assert.equal(src.data.features.length, 1);
  assert.equal(src.data.features[0].geometry.coordinates[0].length, 65); // 64 passos + fecho
  assert.deepEqual(map.paints[0], ["stand-range-fill", "fill-color", "#8f63d9"]);
  ctx.state.selectedTokenId = null;
  ctx.tokens.updateStandRange();
  assert.deepEqual(src.data.features, []);
});

test("updateStandRange: token no carro ou mapa descarregado não desenha", () => {
  const src = fakeSource();
  const ctx = makeCtx();
  const map = fakeMap({ "stand-range-source": src });
  ctx.runtime.map = map;
  ctx.runtime.mapLoaded = false;
  ctx.state.tokens = [token({ id: "a" })];
  ctx.state.selectedTokenId = "a";
  ctx.tokens.updateStandRange();
  assert.equal(src.data, null);
  ctx.runtime.mapLoaded = true;
  ctx.state.tokens[0].inCar = "car-1";
  ctx.tokens.updateStandRange();
  assert.deepEqual(src.data.features, []);
});

// ---------------------------------------------------------------------------
// diálogo e formulário de token
// ---------------------------------------------------------------------------

function fakeFormEls(values = {}) {
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) {
      const el = new FakeEl("input");
      el.value = values[id] !== undefined ? values[id] : "";
      if (values[id] !== undefined && typeof values[id] === "boolean") el.checked = values[id];
      els.set(id, el);
    }
    return els.get(id);
  };
  return { els, getEl };
}

test("openTokenDialog/saveTokenFromForm: cria token no centro da tela e na iniciativa", () => {
  const { getEl } = fakeFormEls();
  const ctx = makeCtx({ tokenHooks: { getEl } });
  ctx.tokens.openTokenDialog();
  assert.equal(ctx.runtime.tokenDraft.id, null);
  assert.equal(getEl("token-dlg-title").textContent, "Novo token");
  // (openTokenDialog reseta os campos, como no original — os
  // valores do formulário são preenchidos depois dele.)
  getEl("tk-name").value = "Josuke";
  getEl("tk-stand").value = "Crazy Diamond";
  getEl("tk-type").value = "player";
  getEl("tk-size").value = "M";
  getEl("tk-color").value = "#00ff00";
  getEl("tk-range").value = "80";
  getEl("tk-vision").value = "4";
  getEl("tk-initiative").checked = true;
  ctx.tokens.saveTokenFromForm();
  assert.equal(ctx.state.tokens.length, 1);
  const t = ctx.state.tokens[0];
  assert.equal(t.name, "Josuke");
  assert.equal(t.range, 80);
  assert.equal(t.vision, 4);
  // nasce na célula do centro da tela (INITIAL_VIEW), não no meio do grid
  const centerCell = ctx.geo.lngLatToCell(-46.62, -23.6575);
  assert.equal(t.col, centerCell.col);
  assert.equal(t.row, centerCell.row);
  assert.equal(ctx.state.initiative.length, 1);
  assert.equal(ctx.state.initiative[0].score, 0);
  assert.equal(ctx.notes[0][0], '"Josuke" adicionado ao centro da tela.');
});

test("saveTokenFromForm: sem nome não cria; edição atualiza; limites clampados", () => {
  const { getEl } = fakeFormEls();
  const ctx = makeCtx({ tokenHooks: { getEl } });
  ctx.tokens.openTokenDialog();
  // sem nome: não cria
  ctx.tokens.saveTokenFromForm();
  assert.equal(ctx.state.tokens.length, 0);
  // valores inválidos: tipo, tamanho, cor, range, visão
  getEl("tk-name").value = "Inimigo";
  getEl("tk-type").value = "enemy";
  getEl("tk-size").value = "XX";
  getEl("tk-color").value = "";
  getEl("tk-range").value = "99999";
  getEl("tk-vision").value = "99";
  getEl("tk-initiative").checked = false;
  ctx.tokens.saveTokenFromForm();
  const t = ctx.state.tokens[0];
  assert.equal(t.type, "enemy");
  assert.equal(t.size, "M"); // tamanho inválido → M
  assert.equal(t.range, 2000); // clamp
  assert.equal(t.vision, 15); // clamp
  assert.equal(t.color, "#8f63d9"); // cor vazia → padrão
  assert.equal(ctx.state.initiative.length, 0); // initiative false
  // edição
  ctx.tokens.openTokenDialog(t);
  assert.equal(getEl("token-dlg-title").textContent, "Editar token");
  getEl("tk-name").value = "Inimigo Forte";
  getEl("tk-range").value = "10";
  ctx.tokens.saveTokenFromForm();
  assert.equal(ctx.state.tokens.length, 1);
  assert.equal(ctx.state.tokens[0].name, "Inimigo Forte");
  assert.equal(ctx.state.tokens[0].range, 10);
});

test("setTokenPreview: sem imagem mostra 'Sem imagem'; com imagem, cria o img", () => {
  const { getEl } = fakeFormEls();
  const ctx = makeCtx({ tokenHooks: { getEl } });
  const box = getEl("tk-preview");
  ctx.tokens.setTokenPreview("");
  assert.equal(box.textContent, "Sem imagem");
  ctx.tokens.setTokenPreview("https://x/img.png");
  assert.equal(box.children.length, 1);
  assert.equal(box.children[0].tagName, "IMG");
});

// ---------------------------------------------------------------------------
// fileToDataURL
// ---------------------------------------------------------------------------

test("resizeImageSize: mantém a proporção e o teto de 320", () => {
  assert.deepEqual(resizeImageSize(640, 480), { w: 320, h: 240 });
  assert.deepEqual(resizeImageSize(100, 100), { w: 100, h: 100 });
  assert.deepEqual(resizeImageSize(100, 1000, 320), { w: 32, h: 320 });
});

test("fileToDataURL: redimensiona com stubs e resolve o data URL", async () => {
  let canvasWH = null;
  class StubReader {
    readAsDataURL() { this.result = "data:image/png;base64,AAA"; this.onload(); }
  }
  class StubImage {
    set src(v) { this._src = v; this.width = 640; this.height = 480; this.onload(); }
    get src() { return this._src; }
  }
  const createCanvas = (w, h) => {
    canvasWH = [w, h];
    return { width: w, height: h, getContext: () => ({ drawImage() {} }), toDataURL: () => "data:image/png;fake" };
  };
  const url = await fileToDataURL({}, { FileReader: StubReader, Image: StubImage, createCanvas });
  assert.equal(url, "data:image/png;fake");
  assert.deepEqual(canvasWH, [320, 240]);
});

test("fileToDataURL: imagem inválida rejeita; sem FileReader lança erro claro", async () => {
  class StubReader {
    readAsDataURL() { this.result = "data:image/png;base64,AAA"; this.onload(); }
  }
  class BadImage {
    set src(v) { this.onerror(); }
  }
  await assert.rejects(
    fileToDataURL({}, { FileReader: StubReader, Image: BadImage, createCanvas: () => ({}) }),
    /Imagem inválida/,
  );
  assert.throws(() => fileToDataURL({}), /FileReader indisponível/);
});

// ---------------------------------------------------------------------------
// integração com store (PR 1) e veículos (PR 3)
// ---------------------------------------------------------------------------

test("integração: store salva o token movido e recarrega com sanitizeToken", () => {
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const storage = createMemoryStorage();
  const store = createStore({
    state, geo, region, storage, env: resolveEnv({ search: "" }),
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  const tokens = createTokens({ state, geo, region, runtime, store, hooks: { notify: () => {} } });
  store.loadInitialState();
  const t = store.sanitizeToken({ id: "tok-1", name: "Jotaro", col: 10, row: 10, vision: 3, type: "player" }, 0);
  state.tokens = [t];
  tokens.moveTokenToCell(t, 13, 12, { quiet: true });
  const payload = JSON.parse(storage.getItem(store.storageKey));
  assert.equal(payload.tokens[0].col, 13);
  assert.equal(payload.tokens[0].row, 12);
  assert.equal(payload.version, 3);
  // recarrega em outro estado
  const state2 = createState(region);
  const store2 = createStore({
    state: state2, geo, region, storage, env: resolveEnv({ search: "" }),
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  store2.loadInitialState();
  assert.equal(state2.tokens[0].col, 13);
  assert.equal(state2.tokens[0].name, "Jotaro");
});

test("integração: groupMoveBy dos veículos move o grupo com um único pushHistory", () => {
  const ctx = makeCtx();
  ctx.state.tokens = [token({ id: "a", col: 10, row: 10 }), token({ id: "b", col: 11, row: 10 })];
  ctx.tokens.selectToken("a");
  ctx.tokens.selectToken("b", true);
  ctx.vehicles.groupMoveBy(ctx.vehicles.getSelectedTokens(), 1, 1);
  assert.equal(ctx.state.tokens[0].col, 11);
  assert.equal(ctx.state.tokens[1].col, 12);
  assert.equal(ctx.state.tokens[0].row, 11);
  assert.equal(ctx.state.history.length, 1);
  assert.equal(ctx.state.history[0].group.length, 2);
});
