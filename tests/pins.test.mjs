/**
 * Xandre — tests/pins.test.mjs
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
 * é um `FakeDocument` (com radios de ícone), o mapa é um
 * objeto falso e os marcadores são `FakeMarker`s.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { ICON_CHOICES } from "../src/config/constants.js";
import { createPins } from "../src/entities/pins.js";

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
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  click() { (this._listeners.click || []).forEach((fn) => fn({ stopPropagation() {} })); }
  showModal() { this.shown = true; }
  close() { this.closed = true; }
  focus() { this.focused = true; }
}

class FakeDocument {
  constructor() {
    // Radios do mesmo grupo: marcar um desmarca os outros,
    // como o navegador faz com `name="pn-icon"`.
    this.radios = ICON_CHOICES.map((name) => {
      const el = new FakeEl("input");
      el.value = name;
      let checked = false;
      Object.defineProperty(el, "checked", {
        get: () => checked,
        set: (v) => {
          checked = !!v;
          if (checked) this.radios.forEach((r) => { if (r !== el) r.checked = false; });
        },
      });
      return el;
    });
  }
  createElement(tag) { return new FakeEl(tag); }
  querySelector(sel) {
    const byValue = sel.match(/input\[name="pn-icon"\]\[value="([^"]+)"\]/);
    if (byValue) return this.radios.find((r) => r.value === byValue[1]) || null;
    if (sel === 'input[name="pn-icon"]:checked') return this.radios.find((r) => r.checked) || null;
    return null;
  }
}

class FakeMarker {
  constructor(el, opts) {
    this.el = el;
    this.opts = opts;
    this.lngLat = null;
    this.removed = false;
  }
  setLngLat(v) { this.lngLat = Array.isArray(v) ? { lng: v[0], lat: v[1] } : v; return this; }
  addTo(map) { this.map = map; return this; }
  remove() { this.removed = true; }
}

function fakeMap() {
  return {
    getCenter: () => ({ lng: -46.62, lat: -23.6575 }),
    getZoom: () => 16,
  };
}

const pin = (over = {}) => ({
  id: "pin-1", name: "SESI 426", desc: "Escola do grupo.", icon: "school",
  color: "#d9ab3a", coords: [-46.6295, -23.6462], gmOnly: false, ...over,
});

function makeCtx(overrides = {}) {
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const notes = [];
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, new FakeEl("div"));
    return els.get(id);
  };
  const doc = new FakeDocument();
  const markers = [];
  const pins = createPins({
    state, geo, region, runtime,
    hooks: {
      notify: (m, v) => notes.push([m, v]),
      persistState: () => {},
      getEl,
      document: doc,
      createMarker: (el, opts) => { const mk = new FakeMarker(el, opts); markers.push(mk); return mk; },
      ...(overrides.hooks || {}),
    },
  });
  return { geo, state, runtime, pins, notes, els, getEl, doc, markers };
}

// ---------------------------------------------------------------------------
// buildPinMarkers / updatePinVisibility
// ---------------------------------------------------------------------------

test("buildPinMarkers: cria marcadores com label e cor; sem mapa, não cria", () => {
  const ctx = makeCtx();
  ctx.state.pins = [pin({}), pin({ id: "pin-2", name: "Zoo", icon: "paw" })];
  ctx.pins.buildPinMarkers(); // sem mapa
  assert.equal(ctx.markers.length, 0);
  ctx.runtime.map = fakeMap();
  ctx.pins.buildPinMarkers();
  assert.equal(ctx.markers.length, 2);
  assert.equal(ctx.runtime.pinMarkers.size, 2);
  const el = ctx.markers[0].el;
  assert.equal(el.className, "pin");
  assert.equal(el.style["--pc"], "#d9ab3a");
  assert.equal(el.children[0].tagName, "SPAN");
  assert.equal(el.children[0].textContent, "SESI 426");
});

test("buildPinMarkers: reconstruir remove os marcadores antigos", () => {
  const ctx = makeCtx();
  ctx.runtime.map = fakeMap();
  ctx.state.pins = [pin({})];
  ctx.pins.buildPinMarkers();
  const first = ctx.markers[0];
  ctx.pins.buildPinMarkers();
  assert.equal(first.removed, true);
  assert.equal(ctx.runtime.pinMarkers.size, 1);
});

test("updatePinVisibility: gm vê tudo; player só vê pin dentro do FOV e não-gmOnly (PR 22)", () => {
  const ctx = makeCtx();
  ctx.runtime.map = fakeMap();
  const explored = pin({ id: "p1", name: "Visível" });
  const hidden = pin({ id: "p2", name: "Na névoa", coords: [-46.60, -23.66] });
  const gmOnly = pin({ id: "p3", name: "Só mestre", gmOnly: true, coords: [-46.6295, -23.6462] });
  ctx.state.pins = [explored, hidden, gmOnly];
  ctx.pins.buildPinMarkers();
  // revela a célula do pin visível (e a do gmOnly, mesma coordenada)
  const cell = ctx.geo.lngLatToCell(-46.6295, -23.6462);
  ctx.state.explored[ctx.geo.cellIndex(cell.col, cell.row)] = 1;
  // PR 22: `explored` sozinho não basta mais — o pin só aparece para
  // o jogador se a célula dele está no FOV ATUAL de algum jogador.
  // Sem jogador por perto, o pin some mesmo revelado (era o rastro
  // permanente: revelado uma vez, visível para sempre).
  ctx.state.viewMode = "player";
  ctx.pins.updatePinVisibility();
  const disp = (id) => ctx.runtime.pinMarkers.get(id).el.style.display;
  assert.equal(disp("p1"), "none"); // explorado, mas fora do FOV
  // Um jogador parado na célula do pin abre o FOV sobre ele.
  ctx.state.tokens.push({ id: "t1", type: "player", vision: 3, col: cell.col, row: cell.row });
  ctx.pins.updatePinVisibility();
  assert.equal(disp("p1"), "flex");
  assert.equal(disp("p2"), "none");
  assert.equal(disp("p3"), "none"); // gmOnly, mesmo revelado e no FOV
  // O jogador vai embora: o pin fecha junto com o FOV, mesmo com a
  // célula continuando em `explored`.
  ctx.state.tokens[0].col = 0;
  ctx.state.tokens[0].row = 0;
  ctx.pins.updatePinVisibility();
  assert.equal(disp("p1"), "none");
  assert.equal(ctx.state.explored[ctx.geo.cellIndex(cell.col, cell.row)], 1); // o dado não muda
  // gm vê tudo (inclusive na névoa)
  ctx.state.viewMode = "gm";
  ctx.pins.updatePinVisibility();
  assert.equal(disp("p1"), "flex");
  assert.equal(disp("p2"), "flex");
  assert.equal(disp("p3"), "flex");
  // showPins desligado esconde tudo
  ctx.state.showPins = false;
  ctx.pins.updatePinVisibility();
  assert.equal(disp("p1"), "none");
});

test("updatePinVisibility: pin fora do grid some no modo player", () => {
  const ctx = makeCtx();
  ctx.runtime.map = fakeMap();
  ctx.state.pins = [pin({ coords: [-46.0, -23.0] })]; // fora da região
  ctx.pins.buildPinMarkers();
  ctx.state.viewMode = "player";
  ctx.pins.updatePinVisibility();
  assert.equal(ctx.runtime.pinMarkers.get("pin-1").el.style.display, "none");
});

test("clique no pin: gm abre o diálogo; player vê o toast com a descrição", () => {
  const ctx = makeCtx();
  ctx.runtime.map = fakeMap();
  ctx.state.pins = [pin({})];
  ctx.pins.buildPinMarkers();
  const el = ctx.markers[0].el;
  el.click(); // gm
  assert.equal(ctx.getEl("dlg-pin").shown, true);
  assert.equal(ctx.runtime.pinDraft.id, "pin-1");
  // player
  ctx.state.viewMode = "player";
  ctx.getEl("dlg-pin").shown = false;
  el.click();
  assert.equal(ctx.getEl("dlg-pin").shown, false);
  assert.equal(ctx.notes[0][0], "SESI 426: Escola do grupo.");
  // com placing ativo, o clique não faz nada
  ctx.state.placing = true;
  ctx.notes.length = 0;
  el.click();
  assert.equal(ctx.notes.length, 0);
});

// ---------------------------------------------------------------------------
// lista e picker
// ---------------------------------------------------------------------------

test("renderPinList: vazia mostra o vazio; com pins, nomes, tag Mestre e contador", () => {
  const ctx = makeCtx();
  ctx.state.pins = [];
  ctx.pins.renderPinList();
  assert.match(ctx.getEl("pin-list").innerHTML, /Nenhum pin/);
  assert.equal(ctx.getEl("pin-count").textContent, "");
  ctx.state.pins = [pin({}), pin({ id: "p2", name: "Base", gmOnly: true, desc: "" })];
  ctx.pins.renderPinList();
  const html = ctx.getEl("pin-list").innerHTML;
  assert.match(html, /SESI 426/);
  assert.match(html, /Mestre/);
  assert.match(html, /Sem descrição/);
  assert.equal(ctx.getEl("pin-count").textContent, "2");
});

test("renderIconPicker: lista todos os ícones", () => {
  const ctx = makeCtx();
  ctx.pins.renderIconPicker();
  const html = ctx.getEl("pn-icons").innerHTML;
  for (const name of ICON_CHOICES) assert.match(html, new RegExp(`value="${name}"`));
});

// ---------------------------------------------------------------------------
// formulário
// ---------------------------------------------------------------------------

test("fillPinForm/readPinForm: ida e volta; nome vazio vira 'Pin'; sem ícone, 'pin'", () => {
  const ctx = makeCtx();
  ctx.runtime.pinDraft = {
    id: "pin-9", name: "Base", desc: "Q", icon: "tree", color: "#00ff00",
    coords: [-46.62, -23.65], gmOnly: true,
  };
  ctx.pins.fillPinForm();
  assert.equal(ctx.getEl("pin-dlg-title").textContent, "Editar pin");
  assert.equal(ctx.getEl("pn-name").value, "Base");
  assert.equal(ctx.getEl("pn-gm").checked, true);
  assert.equal(ctx.getEl("btn-pin-delete").hidden, false);
  assert.equal(ctx.doc.radios.find((r) => r.value === "tree").checked, true);
  // edita e lê de volta
  ctx.getEl("pn-name").value = "  ";
  ctx.getEl("pn-desc").value = " Nova ";
  ctx.doc.radios.forEach((r) => { r.checked = false; });
  ctx.pins.readPinForm();
  assert.equal(ctx.runtime.pinDraft.name, "Pin");
  assert.equal(ctx.runtime.pinDraft.desc, "Nova");
  assert.equal(ctx.runtime.pinDraft.icon, "pin");
});

test("openPinDialog: novo pin nasce no centro, ícone pin, cor padrão; edição copia as coords", () => {
  const ctx = makeCtx();
  ctx.pins.openPinDialog();
  const draft = ctx.runtime.pinDraft;
  assert.equal(draft.id, null);
  assert.equal(draft.icon, "pin");
  assert.equal(draft.color, "#d9ab3a");
  assert.deepEqual(draft.coords, ctx.geo.clampLngLat(-46.62, -23.6575));
  assert.equal(ctx.getEl("dlg-pin").shown, true);
  // edição: copia as coordenadas (não a mesma referência)
  const p = pin({ coords: [-46.61, -23.66] });
  ctx.pins.openPinDialog(p);
  assert.equal(ctx.runtime.pinDraft.id, "pin-1");
  assert.deepEqual(ctx.runtime.pinDraft.coords, [-46.61, -23.66]);
  assert.notEqual(ctx.runtime.pinDraft.coords, p.coords);
});

test("savePinFromForm: cria pin novo com id e avisa; edição atualiza sem duplicar", () => {
  const ctx = makeCtx();
  ctx.pins.openPinDialog();
  ctx.getEl("pn-name").value = "Mirante";
  ctx.getEl("pn-desc").value = "Vista boa";
  ctx.doc.radios.find((r) => r.value === "eye").checked = true;
  ctx.pins.savePinFromForm();
  assert.equal(ctx.state.pins.length, 1);
  const p = ctx.state.pins[0];
  assert.equal(p.name, "Mirante");
  assert.equal(p.icon, "eye");
  assert.match(p.id, /^pin-/);
  assert.equal(ctx.notes[0][0], 'Pin "Mirante" salvo.');
  assert.equal(ctx.getEl("dlg-pin").closed, true);
  // edição
  ctx.pins.openPinDialog(p);
  ctx.getEl("pn-name").value = "Mirante 2";
  ctx.pins.savePinFromForm();
  assert.equal(ctx.state.pins.length, 1);
  assert.equal(ctx.state.pins[0].name, "Mirante 2");
});

test("savePinFromForm: ícone inválido vira 'pin' via readPinForm", () => {
  const ctx = makeCtx();
  ctx.pins.openPinDialog();
  ctx.getEl("pn-name").value = "X";
  ctx.doc.radios.forEach((r) => { r.checked = false; });
  ctx.pins.savePinFromForm();
  assert.equal(ctx.state.pins[0].icon, "pin");
});

test("deletePinFromForm: com openConfirm, remove e avisa; sem ele, não remove", () => {
  const ctx = makeCtx({
    hooks: { openConfirm: ({ onConfirm }) => onConfirm() },
  });
  ctx.state.pins = [pin({}), pin({ id: "p2", name: "Outro" })];
  ctx.runtime.pinDraft = { id: "pin-1" };
  ctx.pins.deletePinFromForm();
  assert.deepEqual(ctx.state.pins.map((p) => p.id), ["p2"]);
  assert.equal(ctx.notes[0][0], 'Pin "SESI 426" removido.');
  // sem openConfirm (default): o pin fica
  const ctx2 = makeCtx();
  ctx2.state.pins = [pin({})];
  ctx2.runtime.pinDraft = { id: "pin-1" };
  ctx2.pins.deletePinFromForm();
  assert.equal(ctx2.state.pins.length, 1);
  // pin inexistente: não faz nada
  ctx.runtime.pinDraft = { id: "nao-existe" };
  ctx.pins.deletePinFromForm();
  assert.equal(ctx.state.pins.length, 1);
});

// ---------------------------------------------------------------------------
// placing
// ---------------------------------------------------------------------------

test("startPlacing/endPlacing: liga/desliga o modo, banner e texto, e fixa as coords", () => {
  const calls = [];
  const ctx = makeCtx({ hooks: { clearHoverHelpers: () => calls.push("hover") } });
  ctx.pins.openPinDialog();
  ctx.getEl("pn-name").value = "Novo";
  ctx.pins.startPlacing();
  assert.equal(ctx.state.placing, true);
  assert.equal(ctx.getEl("map").classList.contains("cursor-place"), true);
  assert.equal(ctx.getEl("placing-banner").hidden, false);
  assert.match(ctx.getEl("placing-text").textContent, /Novo/);
  assert.deepEqual(calls, ["hover"]);
  assert.equal(ctx.getEl("dlg-pin").closed, true);
  ctx.pins.endPlacing({ lng: -46.61, lat: -23.66 });
  assert.equal(ctx.state.placing, false);
  assert.equal(ctx.getEl("map").classList.contains("cursor-place"), false);
  assert.equal(ctx.getEl("placing-banner").hidden, true);
  assert.deepEqual(ctx.runtime.pinDraft.coords, ctx.geo.clampLngLat(-46.61, -23.66));
  assert.equal(ctx.getEl("dlg-pin").shown, true);
  // endPlacing sem coords mantém as anteriores
  const before = ctx.runtime.pinDraft.coords;
  ctx.pins.startPlacing();
  ctx.pins.endPlacing(null);
  assert.deepEqual(ctx.runtime.pinDraft.coords, before);
});
