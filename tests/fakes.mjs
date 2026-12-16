/**
 * Xandre — tests/fakes.mjs (PR 5 + PR 6)
 *
 * Fakes de DOM/MapLibre e um `makeCtx()` que monta a mesa inteira
 * com os módulos reais dos PRs 1–6, para os testes dos PRs 5 e 6.
 * Nada disto vai para o jogo — só para os testes Node.
 *
 * Atualização do PR 6: `FakeEl` ganhou `appendChild`/`append`,
 * `remove`, `click`, `showModal`/`close`, `matches` e
 * `style.setProperty`; `fire()` deixa `ev.target` vencer o
 * padrão; `FakeDocument` ganhou `body`, `querySelector` e os
 * registros de botões de `#tool-seg`, `#brush-box`,
 * `.light-preset` e `dialog [data-close]`; `FakeMap` ganhou
 * `flyTo`/`setPitch`; `makeCtx()` monta também `tokenList`,
 * `chrome`, `dialogs`, `toasts` e `events`, e liga
 * `hooks.renderTokenList` / `hooks.openConfirm` /
 * `hooks.confirmDialogOk` de verdade (contando as chamadas).
 *
 * Atualização do PR 8: `FakeEl` ganhou `focus()` e
 * `offsetWidth`; `FakeDocument` ganhou `head` e `title`;
 * `FakeContext` ganhou `drawImage`/`clip`/`fillText`/`font`/
 * `textAlign`/`textBaseline`; `FakeCanvas` ganhou `toDataURL`
 * e `getBoundingClientRect` — tudo para os testes do celular
 * (`captureScene`, `ytLoadApi`, `phoneShoot`).
 *
 * Atualização do PR 9: `makeCtx()` monta também a névoa de
 * visão (`createVisionFog`, seção 12d) e liga os hooks
 * `addVisionFogLayers` / `drawVisionFogSoon` /
 * `applyVisionFogStrength` / `syncVisionFogUI` /
 * `bindVisionFogEvents` de verdade, além de `persistState` /
 * `persistSoon` (que contam chamadas, como o store).
 *
 * Atualização do PR 10: `FakeEl` ganhou `contains(el)` —
 * o `renderGmPhones` do online (12e) não refaz a lista
 * enquanto o mestre mexe num controle.
 *
 * Atualização do PR 12: `FakeEl` ganhou `elements` (o
 * `form.elements[name]` dos modais do portal); `FakeDocument`
 * ganhou `addEventListener`/`removeEventListener`/`fire` e os
 * registros de botões `[data-open-auth]` / `[data-tab]` /
 * `.tab` (o `bind`/`setTab` do portal); `FakeWindow` ganhou
 * `scrollTo` (o `setTab` rola para o topo).
 */

import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createStore, createMemoryStorage } from "../src/core/store.js";
import { sanitizeObject } from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS } from "../src/entities/specs.js";
import { createPoleRuntime, createPoles } from "../src/entities/poles.js";
import { createDrawings } from "../src/entities/drawings.js";
import { createVehicles } from "../src/entities/vehicles.js";
import { createFog } from "../src/map/fog.js";
import { createVisionFog } from "../src/map/vision-fog.js";
import { createTokens } from "../src/entities/tokens.js";
import { createPins } from "../src/entities/pins.js";
import { createGizmo, hitFootprint } from "../src/ui/gizmo.js";
import { createBuild } from "../src/ui/build.js";
import { createInitiative } from "../src/ui/initiative.js";
import { createMinimap } from "../src/ui/minimap.js";
import { createWind } from "../src/map/wind.js";
import { createHover } from "../src/ui/hover.js";
import { createTokenList } from "../src/ui/token-list.js";
import { createChrome } from "../src/ui/status.js";
import { createDialogs } from "../src/ui/dialogs.js";
import { createToasts } from "../src/ui/toasts.js";
import { createEvents } from "../src/ui/events.js";

export class FakeEl {
  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
    this.style = {
      setProperty(k, v) {
        this[k] = v;
      },
    };
    this.className = "";
    this.hidden = false;
    this._textContent = "";
    this.innerHTML = "";
    this.value = "";
    this.checked = false;
    this.title = "";
    this.dataset = {};
    this.attributes = {};
    this.listeners = {};
    this.children = [];
    this.firstChild = { style: {} };
    this._label = { hidden: false, close: () => {} };
    this._modalOpen = false;
    this._closed = 0;
    this._clicked = 0;
    this.removed = false;
    this.files = [];
    this.open = false;
    this.elements = {};
  }
  // Como no DOM real: atribuir a `textContent` vira string
  // (o `bind` do portal faz `textContent = ano`, número).
  get textContent() { return this._textContent; }
  set textContent(v) { this._textContent = String(v); }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  removeEventListener(type, fn) {
    if (!this.listeners[type]) return;
    this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
  }
  fire(type, ev = {}) {
    // `ev` vence os padrões: os testes do PR 6 passam `target`
    // próprios (item de lista, botão de ação) por aqui.
    for (const fn of this.listeners[type] || [])
      fn({ target: this, currentTarget: this, ...ev });
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k]; }
  appendChild(child) {
    this.children.push(child);
    return child;
  }
  append(...children) {
    for (const c of children) this.children.push(c);
  }
  remove() {
    this.removed = true;
  }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  click() {
    this._clicked++;
    this.fire("click", {});
  }
  showModal() {
    this._modalOpen = true;
    this.open = true;
  }
  close() {
    this._modalOpen = false;
    this.open = false;
    this._closed++;
  }
  matches(sel) {
    if (!sel) return false;
    const m = /^\[data-([a-zA-Z-]+)\]$/.exec(sel);
    if (m) {
      const key = m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return this.dataset[key] !== undefined;
    }
    return false;
  }
  closest() { return this._label; }
  contains(el) {
    if (!el) return false;
    if (el === this) return true;
    return this.children.includes(el);
  }
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  // PR 56: canvas do tempo (weather.js) monta sobre #map.
  get clientWidth() { return 800; }
  get clientHeight() { return 600; }
  getContext() { if (!this._ctx) this._ctx = new FakeContext(this); return this._ctx; }
  setPointerCapture() {}
  blur() { this._blurred = true; }
  focus() { this._focused = true; }
  get offsetWidth() { return 100; }
  get classList() {
    const self = this;
    return {
      toggle(name, force) {
        const has = self._classes?.has(name);
        const on = force !== undefined ? force : !has;
        if (!self._classes) self._classes = new Set();
        if (on) self._classes.add(name); else self._classes.delete(name);
      },
      add(name) { (self._classes ||= new Set()).add(name); },
      remove(name) { self._classes?.delete(name); },
      contains(name) { return !!self._classes?.has(name); },
    };
  }
}

export class FakeWindow {
  constructor() {
    this.listeners = {};
    this.opened = [];
    this.intervals = [];
    this.openReturns = undefined; // se null, open() simula bloqueio de pop-up
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) {
    if (!this.listeners[type]) return;
    this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
  }
  fire(type, ev = {}) {
    for (const fn of this.listeners[type] || []) fn({ ...ev, target: this });
  }
  open(url, target) {
    this.opened.push({ url, target });
    return this.openReturns !== undefined ? this.openReturns : { closed: false };
  }
  setInterval(fn, ms) {
    this.intervals.push({ fn, ms });
    return this.intervals.length;
  }
  scrollTo() {}
}

/** BroadcastChannel falso com barramento estático: `postMessage`
 *  entrega para as outras instâncias com o mesmo nome, na hora. */
export class FakeBroadcastChannel {
  static instances = [];
  static reset() { FakeBroadcastChannel.instances = []; }
  constructor(name) {
    this.name = name;
    this.onmessage = null;
    this.posted = [];
    FakeBroadcastChannel.instances.push(this);
  }
  postMessage(msg) {
    this.posted.push(msg);
    for (const inst of FakeBroadcastChannel.instances) {
      if (inst !== this && inst.name === this.name && typeof inst.onmessage === "function") {
        inst.onmessage({ data: msg });
      }
    }
  }
  close() {
    FakeBroadcastChannel.instances = FakeBroadcastChannel.instances.filter((i) => i !== this);
  }
};

/** Contexto 2D falso: grava as operações para os testes do minimapa. */
export class FakeContext {
  constructor(canvas) {
    this.canvas = canvas;
    this.ops = [];
    this._fillStyle = "#000000";
    this._strokeStyle = "#000000";
    this._lineWidth = 1;
  }
  set fillStyle(v) { this._fillStyle = v; }
  get fillStyle() { return this._fillStyle; }
  set strokeStyle(v) { this._strokeStyle = v; }
  get strokeStyle() { return this._strokeStyle; }
  set lineWidth(v) { this._lineWidth = v; }
  get lineWidth() { return this._lineWidth; }
  fillRect(x, y, w, h) { this.ops.push({ op: "fillRect", x, y, w, h, style: this._fillStyle }); }
  clearRect(x, y, w, h) { this.ops.push({ op: "clearRect", x, y, w, h }); }
  beginPath() { this.ops.push({ op: "beginPath" }); }
  moveTo(x, y) { this.ops.push({ op: "moveTo", x, y }); }
  lineTo(x, y) { this.ops.push({ op: "lineTo", x, y }); }
  closePath() { this.ops.push({ op: "closePath" }); }
  arc(x, y, r, start, end) { this.ops.push({ op: "arc", x, y, r, start, end }); }
  ellipse(x, y, rx, ry) { this.ops.push({ op: "ellipse", x, y, rx, ry }); }
  setTransform(...a) { this.ops.push({ op: "setTransform", a }); }
  fill() { this.ops.push({ op: "fill", style: this._fillStyle }); }
  stroke() { this.ops.push({ op: "stroke", style: this._strokeStyle, lineWidth: this._lineWidth }); }
  strokeRect(x, y, w, h) { this.ops.push({ op: "strokeRect", x, y, w, h, style: this._strokeStyle }); }
  setLineDash(d) { this.ops.push({ op: "setLineDash", dash: d }); }
  save() { this.ops.push({ op: "save" }); }
  restore() { this.ops.push({ op: "restore" }); }
  drawImage(img, ...args) { this.ops.push({ op: "drawImage", img, args }); }
  clip() { this.ops.push({ op: "clip" }); }
  fillText(text, x, y) { this.ops.push({ op: "fillText", text, x, y }); }
  set font(v) { this._font = v; }
  get font() { return this._font || "10px sans-serif"; }
  set textAlign(v) { this._textAlign = v; }
  get textAlign() { return this._textAlign || "start"; }
  set textBaseline(v) { this._textBaseline = v; }
  get textBaseline() { return this._textBaseline || "alphabetic"; }
}

export class FakeCanvas {
  constructor(width = 100, height = 100) {
    this.width = width;
    this.height = height;
    this.ctx = new FakeContext(this);
  }
  getContext() { return this.ctx; }
  toDataURL(type, quality) { return "data:image/jpeg;base64,fake"; }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height }; }
}

export class FakeDocument {
  constructor() {
    this.els = new Map();
    this.activeElement = null;
    this.drawButtons = [];
    this.body = new FakeEl("body");
    this.head = new FakeEl("head");
    this.title = "";
    this.toolSegButtons = [];
    this.brushButtons = [];
    this.lightPresetButtons = [];
    this.weatherButtons = []; // PR 56
    this.dialogCloseButtons = [];
    this.openDialog = null; // devolvido por querySelector("dialog[open]")
    this.listeners = {};
    this.authButtons = [];
    this.tabButtons = [];
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) {
    if (!this.listeners[type]) return;
    this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
  }
  fire(type, ev = {}) {
    for (const fn of this.listeners[type] || []) fn({ ...ev, target: this });
  }
  getElementById(id) {
    if (!this.els.has(id)) this.els.set(id, new FakeEl());
    return this.els.get(id);
  }
  createElement(tag) { return new FakeEl(tag); }
  querySelector(sel) {
    if (sel === "dialog[open]") return this.openDialog;
    return null;
  }
  querySelectorAll(sel) {
    if (sel === "[data-draw]") return this.drawButtons;
    if (sel === "#tool-seg button") return this.toolSegButtons;
    if (sel === "#brush-box button") return this.brushButtons;
    if (sel === ".light-preset") return this.lightPresetButtons;
    if (sel === "[data-weather]") return this.weatherButtons;
    if (sel === "dialog [data-close]") return this.dialogCloseButtons;
    if (sel === "[data-open-auth]") return this.authButtons;
    if (sel === "[data-tab]") return this.tabButtons;
    if (sel === ".tab") return this.tabButtons;
    return [];
  }
}

export class FakeSource {
  constructor() { this.data = null; this.sets = 0; this.updates = 0; this.diffs = []; }
  setData(d) { this.data = d; this.sets++; }
  // PR 66: imita o `GeoJSONSource.updateData` do MapLibre
  // 4.7.1 — aplica o diff (`add`/`remove`/`update` por id de
  // feição) sobre uma CÓPIA da lista atual (nunca muta o
  // objeto compartilhado que veio no `addSource`/`setData`).
  // Como o real, recusa fonte cujas feições não têm id único.
  updateData(diff) {
    const feats = this.data && Array.isArray(this.data.features) ? this.data.features : [];
    const byId = new Map();
    for (const f of feats) {
      if (!f || f.id === undefined || f.id === null || byId.has(f.id))
        throw new Error("updateData: fonte sem ids únicos de feição");
      byId.set(f.id, f);
    }
    this.updates++;
    this.diffs.push(diff);
    if (diff.removeAll) byId.clear();
    for (const id of diff.remove || []) byId.delete(id);
    for (const f of diff.add || []) byId.set(f.id, f);
    for (const u of diff.update || []) {
      const cur = byId.get(u.id);
      if (!cur) continue; // o MapLibre ignora update de id ausente
      const properties = u.removeAllProperties ? {} : { ...(cur.properties || {}) };
      for (const k of u.removeProperties || []) delete properties[k];
      for (const { key, value } of u.addOrUpdateProperties || []) properties[key] = value;
      byId.set(u.id, {
        type: "Feature",
        id: cur.id,
        properties,
        geometry: u.newGeometry || cur.geometry,
      });
    }
    this.data = { type: "FeatureCollection", features: [...byId.values()] };
  }
}

export class FakeMarker {
  constructor(el, opts = {}) {
    this.el = el;
    this.opts = opts;
    this.lngLat = opts.lngLat || null;
    this.removed = false;
    this._listeners = {};
  }
  setLngLat(ll) { this.lngLat = ll; return this; }
  getLngLat() { return this.lngLat; }
  setRotation(r) { this.rotation = r; return this; }
  getElement() { return this.el; }
  setDraggable(d) { this.draggable = d; return this; }
  addTo() { return this; }
  remove() { this.removed = true; }
  on(type, fn) {
    (this._listeners[type] ||= []).push(fn);
    return this;
  }
  off(type, fn) {
    if (!this._listeners[type]) return this;
    this._listeners[type] = this._listeners[type].filter((f) => f !== fn);
    return this;
  }
}

export class FakeMap {
  constructor() {
    this.sources = new Map();
    this.layers = new Set();
    this.paint = {};
    this.layout = {};
    this.light = null;
    this.styleLayers = [];
    this.dragPanDisabled = 0;
    this.dragPanEnabled = 0;
    this.easeToCalls = [];
    this.flyToCalls = [];
    this.jumpToCalls = [];
    this.stopCalls = 0;
    this.layerOrder = [];
    this.layerBefore = {};
    this.layerDefs = {};
    this.controls = [];
    this.handlers = {};
    this.zoomRanges = {};
    this.setPitchCalls = [];
    this.bearing = -15;
    this.zoom = 15;
    this.pitch = 55;
    this.center = { lat: -23.6575, lng: -46.62 };
    this.dragPan = {
      disable: () => { this.dragPanDisabled++; },
      enable: () => { this.dragPanEnabled++; },
    };
  }
  getSource(name) {
    if (!this.sources.has(name)) this.sources.set(name, new FakeSource());
    return this.sources.get(name);
  }
  addSource(name, def = {}) {
    const src = new FakeSource();
    src.data = def.data || null;
    src.def = def;
    this.sources.set(name, src);
    return src;
  }
  addLayer(layer, beforeId) {
    this.layers.add(layer.id);
    this.layerOrder.push(layer.id);
    this.layerDefs[layer.id] = layer;
    if (beforeId) this.layerBefore[layer.id] = beforeId;
    return this;
  }
  addControl(ctrl, pos) { this.controls.push({ ctrl, pos }); return this; }
  setLayerZoomRange(id, min, max) { this.zoomRanges[id] = [min, max]; }
  on(type, fn) { (this.handlers[type] ||= []).push(fn); return this; }
  fire(type, ev = {}) {
    for (const fn of this.handlers[type] || []) fn(ev);
    return this;
  }
  stop() { this.stopCalls++; return this; }
  jumpTo(opts = {}) {
    this.jumpToCalls.push(opts);
    if (opts.center) this.center = { lng: opts.center[0], lat: opts.center[1] };
    if (opts.zoom !== undefined) this.zoom = opts.zoom;
    if (opts.pitch !== undefined) this.pitch = opts.pitch;
    if (opts.bearing !== undefined) this.bearing = opts.bearing;
    return this;
  }
  getCamera() {
    const c = this.getCenter();
    return { center: [c.lng, c.lat], zoom: this.zoom, pitch: this.pitch, bearing: this.bearing };
  }
  getLayer(id) { return this.layers.has(id); }
  // PR 48: texturas de luz (gradiente radial dos postes).
  hasImage(id) { return !!(this.images && this.images.has(id)); }
  addImage(id, image) { (this.images ||= new Map()).set(id, image); return this; }
  setPaintProperty(layer, prop, value) { (this.paint[layer] ||= {})[prop] = value; }
  setLayoutProperty(layer, prop, value) { (this.layout[layer] ||= {})[prop] = value; }
  setLight(light) { this.light = light; }
  getStyle() { return { layers: this.styleLayers }; }
  getCanvas() { return { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) }; }
  project([lng, lat]) {
    // Como no mapa real: x cresce para leste, y cresce para o sul.
    return { x: (lng + 46.6345) * 100000, y: (-23.6358 - lat) * 100000 };
  }
  unproject([x, y]) {
    return { lng: x / 100000 - 46.6345, lat: -23.6358 - y / 100000 };
  }
  getCenter() { return this.center; }
  getZoom() { return this.zoom; }
  getPitch() { return this.pitch; }
  getBearing() { return this.bearing; }
  easeTo(opts) { this.easeToCalls.push(opts); }
  flyTo(opts) {
    this.flyToCalls.push(opts);
    if (opts.center) this.center = { lng: opts.center[0], lat: opts.center[1] };
    if (opts.zoom !== undefined) this.zoom = opts.zoom;
  }
  setPitch(p) { this.setPitchCalls.push(p); this.pitch = p; }
  getBounds() {
    return {
      getWest: () => -46.63, getSouth: () => -23.67,
      getEast: () => -46.61, getNorth: () => -23.64,
      getCenter: () => ({ lng: -46.62, lat: -23.6575 }),
    };
  }
  queryRenderedFeatures() { return []; }
}

/** MapLibre falso: `Map` é um `FakeMap` que guarda as opções do
 *  construtor; `Marker` é o `FakeMarker` dos PRs anteriores. */
export class FakeMapLibreMap extends FakeMap {
  constructor(opts = {}) {
    super();
    this.opts = opts;
  }
}
export const FakeMapLibre = {
  Map: FakeMapLibreMap,
  NavigationControl: class FakeNavigationControl {
    constructor(opts = {}) { this.opts = opts; }
  },
  ScaleControl: class FakeScaleControl {
    constructor(opts = {}) { this.opts = opts; }
  },
  Marker: FakeMarker,
};

/** Evento de mapa falso (mousemove / click / mousedown). */
export function mapEvent(overrides = {}) {
  return {
    point: { x: 400, y: 300 },
    lngLat: { lng: -46.62, lat: -23.6575 },
    originalEvent: {
      button: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
      clientX: 400, clientY: 300,
      preventDefault() {}, stopPropagation() {},
    },
    ...overrides,
  };
}

export function token(id, over = {}) {
  return {
    id, name: `Token ${id}`, stand: "", type: "player", color: "#8f63d9",
    size: "M", image: "", initiative: true, freeCoords: null,
    range: 50, vision: 3, col: 10, row: 10, inCar: null, ...over,
  };
}

export function rectObj(id, over = {}) {
  return {
    id, type: "rect", cx: -46.62, cy: -23.6575, hx: 10, hy: 8, rot: 0,
    fx: 1, fy: 1, height: 12, color: "#6f5a8d", alpha: 0, ...over,
  };
}

/**
 * A célula (col, row) está coberta por alguma feature de uma
 * névoa em GeoJSON? (PR 22.) As features da névoa são retângulos
 * por linha, então basta o teste de caixa envolvente no centro da
 * célula. `false` = a célula está visível (sem névoa).
 */
export function isCellFogged(fc, geo, col, row) {
  if (!fc || !Array.isArray(fc.features)) return false;
  const lng = geo.bounds.west + (col + 0.5) * geo.dlon;
  const lat = geo.bounds.south + (row + 0.5) * geo.dlat;
  for (const f of fc.features) {
    const ring = f.geometry.coordinates[0];
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    if (
      lng >= Math.min(...xs) &&
      lng < Math.max(...xs) &&
      lat >= Math.min(...ys) &&
      lat < Math.max(...ys)
    )
      return true;
  }
  return false;
}

/**
 * Monta a mesa com os módulos reais. `now` é o relógio injetado
 * (o teste avança `ctx.clock.now` para testar throttles).
 * `hooks.setTimeout` roda na hora (debounce de 16 ms do
 * `refreshDrawings` vira síncrono nos testes).
 */
export function makeCtx() {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  runtime.mapLoaded = true;
  // Rascunho de pin (o `endPlacing` do PR 4 escreve `coords` nele;
  // no jogo ele nasce em `openPinDialog`, antes do placing).
  runtime.pinDraft = { id: null, name: "Pin de teste", desc: "", icon: "pin", color: "#d9ab3a", gmOnly: false };
  const map = new FakeMap();
  runtime.map = map;
  const doc = new FakeDocument();
  const fakeWindow = new FakeWindow();
  const getEl = (id) => doc.getElementById(id);
  const clock = { now: 100000 };
  const calls = { persist: 0, persistSoon: 0, notify: [], status: [], renderTokenList: 0, drawMinimap: 0 };
  const hooks = {
    document: doc,
    window: fakeWindow,
    getEl,
    map,
    now: () => clock.now,
    setTimeout: (fn) => { fn(); return 0; },
    notify: (m, v) => calls.notify.push([m, v || ""]),
    setStatus: (t) => calls.status.push(t),
    createMarker: (el, opts) => new FakeMarker(el, opts),
  };
  // PR 6: o diálogo existe antes de `tokens`/`pins`, para que
  // `pins` capture o `openConfirm` real na criação (o comentário
  // do PR 4 dizia que "o PR 5 liga o openConfirm real aqui").
  const dialogs = createDialogs({ runtime, hooks });
  hooks.openConfirm = (opts) => dialogs.openConfirm(opts);

  const storage = createMemoryStorage();
  const store = createStore({
    state, geo, region,
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
    storage,
    hooks: { notify: hooks.notify, onBroadcast: () => {}, saveInfoEl: doc.getElementById("save-info") },
  });
  // O store real gravaria no storage; nos testes da UI, contar
  // chamadas basta — mas manter o store real ligado prova a
  // integração (persistState de verdade).
  const realPersist = store.persistState.bind(store);
  store.persistState = () => { calls.persist++; return realPersist(); };
  // persistSoon real agendaria um timer de 300 ms (o processo de
  // teste ficaria vivo e o contador mudaria depois); nos testes
  // basta contar as chamadas, sem agendar.
  store.persistSoon = () => { calls.persistSoon++; };
  // A névoa de visão (12d, PR 9) persiste pelos hooks, como no
  // `main.js` — contar chamadas basta aqui também.
  hooks.persistState = () => store.persistState();
  hooks.persistSoon = () => store.persistSoon();

  const poleRuntime = createPoleRuntime();
  const poles = createPoles({ state, geo, runtime, poleRuntime, hooks });
  const fog = createFog({ state, geo, runtime, hooks });
  // Névoa de visão (12d, PR 9): os hooks dos PRs 3/6/7 que
  // chamavam `drawVisionFogSoon` etc. agora são reais.
  const visionFog = createVisionFog({ state, geo, runtime, poleRuntime, hooks });
  hooks.addVisionFogLayers = visionFog.addVisionFogLayers;
  hooks.drawVisionFogSoon = visionFog.drawVisionFogSoon;
  hooks.applyVisionFogStrength = visionFog.applyVisionFogStrength;
  hooks.syncVisionFogUI = visionFog.syncVisionFogUI;
  hooks.bindVisionFogEvents = visionFog.bindVisionFogEvents;
  const drawings = createDrawings({ state, geo, runtime, poleRuntime, poles, hooks });
  const vehicles = createVehicles({ state, geo, runtime, poleRuntime, fog, poles, hooks });
  const tokens = createTokens({ state, geo, region, runtime, fog, poles, vehicles, store, hooks });
  const pins = createPins({ state, geo, region, runtime, hooks });
  const gizmo = createGizmo({ state, geo, runtime, drawings, poles, store, hooks });
  const build = createBuild({ state, geo, runtime, drawings, poles, vehicles, gizmo, store, hooks });
  const initiative = createInitiative({ state, geo, runtime, tokens, hooks });
  const minimap = createMinimap({ state, geo, runtime, hooks });
  const wind = createWind({ state, geo, runtime, drawings, poles, hooks });
  const hover = createHover({ state, geo, runtime, fog, tokens, vehicles, build, gizmo, pins, store, hooks });
  const tokenList = createTokenList({ state, geo, runtime, tokens, fog, vehicles, hooks });
  const chrome = createChrome({ state, geo, runtime, tokens, pins, fog, hooks });
  const toasts = createToasts({ hooks });
  const events = createEvents({
    state, geo, region, runtime, store, fog, tokens, pins, vehicles,
    build, gizmo, initiative, wind, chrome, dialogs, drawings, hooks,
  });

  // Ligações cruzadas (o `main.js` do PR 7 fará o mesmo).
  hooks.moveTokenToCell = tokens.moveTokenToCell;
  hooks.pushHistory = tokens.pushHistory;
  hooks.refreshFog = () => fog.refreshFog(); // PR 22: espelha o `main.js`
  hooks.selectObject = gizmo.selectObject;
  hooks.setObjSelection = gizmo.setObjSelection;
  hooks.hitFootprint = hitFootprint;
  hooks.selectToken = tokens.selectToken;
  hooks.getSelectedToken = tokens.getSelectedToken;
  hooks.updateTokenVisibility = tokens.updateTokenVisibility;
  hooks.updatePinVisibility = pins.updatePinVisibility;
  // PR 6: a lista e o diálogo passam a ser os reais (contando as
  // chamadas, para os testes do PR 5 não mudarem de comportamento).
  hooks.renderTokenList = () => { calls.renderTokenList++; tokenList.renderTokenList(); };
  hooks.confirmDialogOk = () => dialogs.confirmDialogOk();
  hooks.drawMinimap = () => { calls.drawMinimap++; minimap.drawMinimap(); };
  hooks.renderInitiative = initiative.renderInitiative;
  hooks.clearHoverHelpers = hover.clearHoverHelpers;
  hooks.clearGizmo = gizmo.clearGizmo;
  hooks.closeWheel = gizmo.closeWheel;
  hooks.refreshSelectionOutline = gizmo.refreshSelectionOutline;
  hooks.syncBuildUI = build.syncBuildUI;
  hooks.syncCarBadges = vehicles.syncCarBadges;
  hooks.refreshCars = vehicles.refreshCars;
  hooks.updateStandRange = tokens.updateStandRange;

  return {
    region, geo, state, runtime, map, doc, fakeWindow, getEl, clock, calls, hooks,
    store, storage, poleRuntime, poles, fog, visionFog, drawings, vehicles,
    tokens, pins, gizmo, build, initiative, minimap, wind, hover,
    tokenList, chrome, dialogs, toasts, events,
  };
}
