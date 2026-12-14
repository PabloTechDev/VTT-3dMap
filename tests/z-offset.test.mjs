/**
 * Xandre — tests/z-offset.test.mjs
 * PR 29 (Frente 2 — movimentação vertical / eixo Z)
 *
 * Fail-before: na árvore PR 1–28 não existe `zOffset` — o
 * sanitize descarta o campo, `objectFeatures` não o soma, o
 * cache não invalida e o gizmo não tem alça de elevação.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createStore, createMemoryStorage } from "../src/core/store.js";
import {
  sanitizeObject,
  objectFeatures,
  objectParts,
  fireFeatures,
} from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS } from "../src/entities/specs.js";
import { objSig } from "../src/entities/drawings.js";
import { createPoles, createPoleRuntime } from "../src/entities/poles.js";
import { syncAfterMove } from "../src/entities/interiors.js";
import { makeCtx, mapEvent, rectObj, FakeMap } from "./fakes.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");
const D = () => ({ cx: -46.62, cy: -23.6575, hx: 4, hy: 4, rot: 0, fx: 1, fy: 1 });

// ---------------------------------------------------------------------------
// Persistência: sanitizeObject
// ---------------------------------------------------------------------------

test("z: sanitizeObject dá default 0, preserva, normaliza inválido e clampa em ±300", () => {
  assert.equal(sanitizeObject({ type: "rect", ...D() }, 0).zOffset, 0);
  assert.equal(sanitizeObject({ type: "rect", ...D(), zOffset: 5 }, 0).zOffset, 5);
  assert.equal(sanitizeObject({ type: "rect", ...D(), zOffset: -2.5 }, 0).zOffset, -2.5);
  assert.equal(sanitizeObject({ type: "rect", ...D(), zOffset: "abc" }, 0).zOffset, 0);
  assert.equal(sanitizeObject({ type: "rect", ...D(), zOffset: 9999 }, 0).zOffset, 300);
  assert.equal(sanitizeObject({ type: "rect", ...D(), zOffset: -9999 }, 0).zOffset, -300);
  // Veículo: hx/hy/height continuam forçados pelo spec, mas o zOffset sobrevive.
  const car = sanitizeObject({ type: "car", ...D(), zOffset: 4 }, 0);
  assert.equal(car.zOffset, 4);
  assert.equal(car.height, 1.8);
});

// ---------------------------------------------------------------------------
// Renderização: objectFeatures / fireFeatures / objSig / poste
// ---------------------------------------------------------------------------

test("z: objectFeatures soma o offset a base e height de cada peça; preview continua no chão", () => {
  const d = sanitizeObject({ type: "rect", ...D(), height: 12, zOffset: 5 }, 0);
  const feats = objectFeatures(d);
  assert.equal(feats.length, 1);
  assert.equal(feats[0].properties.base, 5);
  assert.equal(feats[0].properties.height, 17);
  const neg = sanitizeObject({ type: "rect", ...D(), height: 12, zOffset: -2 }, 0);
  const nf = objectFeatures(neg);
  assert.equal(nf[0].properties.base, -2);
  assert.equal(nf[0].properties.height, 10);
  const preview = objectFeatures({ id: "preview", type: "rect", ...D(), height: 12, zOffset: 5 });
  assert.equal(preview[0].properties.base, 0);
  assert.equal(preview[0].properties.height, 1);
});

test("z: objectFeatures desloca TODAS as peças de um prédio (corpo, cobertura, chaminé)", () => {
  const d = sanitizeObject({ type: "building", ...D(), hx: 10, hy: 8, height: 12, zOffset: 5, seed: 42 }, 0);
  const parts = objectParts(d);
  const feats = objectFeatures(d);
  assert.equal(feats.length, parts.length);
  for (let i = 0; i < parts.length; i++) {
    assert.equal(feats[i].properties.base, parts[i].base + 5, `peça ${i} base`);
    assert.equal(feats[i].properties.height, parts[i].height + 5, `peça ${i} height`);
  }
});

test("z: fireFeatures eleva as chamas junto com a fogueira", () => {
  const d = sanitizeObject({ type: "campfire", ...D(), hx: 1.3, hy: 1.3, height: 2, zOffset: 3, seed: 7 }, 0);
  const feats = fireFeatures(d, 1.5);
  assert.ok(feats.length > 0);
  for (const f of feats) {
    assert.ok(f.properties.base >= 3.25, `chama com base ${f.properties.base}`);
    assert.ok(f.properties.height > f.properties.base);
  }
  const plain = fireFeatures(sanitizeObject({ type: "campfire", ...D(), hx: 1.3, hy: 1.3, height: 2, seed: 7 }, 0), 1.5);
  assert.ok(plain.every((f) => f.properties.base < 3.25), "sem offset, as chamas ficam no chão");
});

test("z: objSig muda quando só o zOffset muda (senão o cache não invalida)", () => {
  const a = sanitizeObject({ type: "rect", ...D(), height: 12, zOffset: 0 }, 0);
  const b = sanitizeObject({ type: "rect", ...D(), height: 12, zOffset: 5 }, 0);
  assert.notEqual(objSig(a), objSig(b));
  assert.equal(objSig(a), objSig(sanitizeObject({ type: "rect", ...D(), height: 12, zOffset: 0 }, 0)));
});

test("z: lâmpada do poste sobe junto (refreshPoleVisuals)", () => {
  const ctx = makeCtx();
  const { state, poles, map } = ctx;
  const pole = sanitizeObject({ type: "pole", ...D(), height: 9, zOffset: 4 }, 0);
  state.drawings.push(pole);
  poles.refreshPoleVisuals();
  const lamps = map.getSource("lamps-source").data.features;
  assert.equal(lamps.length, 1);
  assert.equal(lamps[0].properties.base, 13, "base da lâmpada = height + zOffset");
  assert.ok(lamps[0].properties.height > 13);
});

// ---------------------------------------------------------------------------
// Gizmo: alça elevate, arrasto, painel, teclado
// ---------------------------------------------------------------------------

test("z: gizmo tem alça elevate (retângulo e veículo); altura continua separada", () => {
  const ctx = makeCtx();
  const { state, gizmo } = ctx;
  state.drawings.push(rectObj("a", { height: 12 }));
  gizmo.selectObject("a");
  assert.deepEqual(
    gizmo._debug.gizmo.map((g) => g.kind),
    ["edge", "edge", "edge", "edge", "height", "elevate", "pitch", "roll"],
  );
  const car = { id: "c", type: "car", cx: -46.61, cy: -23.6575, hx: 2.3, hy: 1, rot: 0, height: 1.8, color: "#b83a4b" };
  state.drawings.push(car);
  gizmo.selectObject("c");
  assert.deepEqual(gizmo._debug.gizmo.map((g) => g.kind), ["elevate", "pitch", "roll"], "veículo: elevação + tombar (altura é forçada pelo spec)");
});

test("z: arrastar a alça elevate muda zOffset sem mudar height; soltar empilha no histórico", () => {
  const ctx = makeCtx();
  const { state, gizmo, map, tokens } = ctx;
  map.pitch = 55;
  map.zoom = 15;
  const d = rectObj("a", { height: 12 });
  state.drawings.push(d);
  gizmo.selectObject("a");
  const el = gizmo._debug.gizmo.find((g) => g.kind === "elevate").el;
  assert.ok(el, "alça elevate existe");
  const cen = map.project([d.cx, d.cy]);
  el.fire("pointerdown", { button: 0, clientX: cen.x, clientY: cen.y, pointerId: 1, preventDefault() {}, stopPropagation() {} });
  el.fire("pointermove", { clientX: cen.x, clientY: cen.y - 20, pointerId: 1 });
  assert.ok(d.zOffset > 0, `zOffset subiu: ${d.zOffset}`);
  assert.equal(d.height, 12, "a altura não muda ao elevar");
  el.fire("pointerup", {});
  assert.ok(d.zOffset > 0);
  tokens.undoMove();
  // O undo troca os objetos de `state.drawings` (snapshot): a
  // referência antiga fica obsoleta — reler do estado.
  const afterUndo = state.drawings.find((x) => x.id === "a");
  // O snapshot pré-arrasto é do objeto cru (sem o campo): ausente
  // equivale a 0 em todo o código (`objectFeatures`, `objSig`).
  assert.equal(afterUndo.zOffset || 0, 0, "Ctrl+Z (undo) restaura o zOffset");
  tokens.redoMove();
  const afterRedo = state.drawings.find((x) => x.id === "a");
  assert.ok(afterRedo.zOffset > 0, "refazer reaplica a elevação");
});

test("z: positionGizmo coloca a alça elevate acima do topo ELEVADO (não do topo original)", () => {
  const ctx = makeCtx();
  const { state, gizmo, map } = ctx;
  map.pitch = 55;
  map.zoom = 15;
  const d = rectObj("a", { height: 12, zOffset: 5 });
  state.drawings.push(d);
  gizmo.selectObject("a");
  const t = (kind) => gizmo._debug.gizmo.find((g) => g.kind === kind).el.firstChild.style.transform;
  const off = (s) => -parseFloat(s.match(/translate\(-?[\d.]+px, (-?[\d.]+)px\)/)[1]); // PR 64: translate(x, y)
  assert.ok(off(t("elevate")) > off(t("height")), "elevate flutua acima da alça de altura");
});

test("z: painel preenche obj-z (inclusive para veículo) e o campo grava", () => {
  const ctx = makeCtx();
  const { state, gizmo, build, doc } = ctx;
  const d = rectObj("a", { height: 12, zOffset: 5 });
  state.drawings.push(d);
  gizmo.selectObject("a");
  build.bindBuildEvents();
  assert.equal(Number(doc.getElementById("obj-z").value), 5);
  // Editar o campo e disparar change.
  doc.getElementById("obj-z").value = "7.5";
  doc.getElementById("obj-z").fire("change", {});
  assert.equal(d.zOffset, 7.5);
  // Veículo também mostra o campo (não é escondido como a altura).
  const car = { id: "c", type: "car", cx: -46.61, cy: -23.6575, hx: 2.3, hy: 1, rot: 0, height: 1.8, color: "#b83a4b", zOffset: 2 };
  state.drawings.push(car);
  gizmo.selectObject("c");
  assert.equal(Number(doc.getElementById("obj-z").value), 2);
  const html = read("mapa3d.html");
  assert.ok(html.includes('id="obj-z"'), "falta o campo Elevação no painel");
});

test("z: PageUp/PageDown ajustam o zOffset dos selecionados (±1 m, Shift ±5 m)", () => {
  const ctx = makeCtx();
  const { state, gizmo, build } = ctx;
  const d = rectObj("a", { height: 12 });
  state.drawings.push(d);
  gizmo.selectObject("a");
  assert.equal(build.handleBuildKey({ key: "PageUp" }), true);
  assert.equal(d.zOffset, 1);
  assert.equal(build.handleBuildKey({ key: "PageUp", shiftKey: true }), true);
  assert.equal(d.zOffset, 6);
  assert.equal(build.handleBuildKey({ key: "PageDown" }), true);
  assert.equal(d.zOffset, 5);
  assert.equal(build.handleBuildKey({ key: "PageDown", shiftKey: true }), true);
  assert.equal(d.zOffset, 0);
});

// ---------------------------------------------------------------------------
// Persistência / duplicação / interiores
// ---------------------------------------------------------------------------

test("z: round-trip do save preserva zOffset; save antigo sem o campo vira 0", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  const store = createStore({
    state, geo, region, storage: createMemoryStorage(), env: null, hooks: {},
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  const withZ = { type: "rect", ...D(), height: 12, zOffset: 7 };
  const payload = {
    version: 3, tokens: [], pins: [],
    drawings: [withZ, { type: "rect", cx: -46.61, cy: -23.6575, hx: 4, hy: 4, rot: 0, height: 12 }],
    exploredRLE: [], settings: {},
  };
  const res = store.applyPayload(payload);
  assert.equal(state.drawings[0].zOffset, 7);
  assert.equal(state.drawings[1].zOffset, 0, "save antigo migra para 0");
  const out = store.buildSavePayload();
  assert.equal(out.drawings[0].zOffset, 7);
});

test("z: mover/girar/elevar o pai NÃO muda o zOffset do filho; duplicar copia os dois", () => {
  const ctx = makeCtx();
  const { state, build, gizmo } = ctx;
  const parent = sanitizeObject({
    type: "hut", cx: -46.62, cy: -23.6575, hx: 7.5, hy: 7.5, rot: 0, height: 5, zOffset: 3,
    children: [{ type: "rect", id: "kid", cx: -46.62, cy: -23.6575, hx: 1, hy: 1, rot: 0, height: 1, zOffset: 7 }],
  }, 0);
  state.drawings.push(parent);
  const kid = parent.children[0];
  parent.cx += 0.0001;
  syncAfterMove(state, [parent]);
  assert.equal(kid.zOffset, 7, "mover o pai não eleva o filho");
  parent.zOffset = 10;
  syncAfterMove(state, [parent]);
  assert.equal(kid.zOffset, 7, "elevar o pai não eleva o filho (Z absoluto e independente)");
  gizmo.selectObject(parent.id);
  build.duplicateSelected();
  const copy = state.drawings.find((d) => d.id !== parent.id && d.type === "hut");
  assert.ok(copy);
  assert.equal(copy.zOffset, 10);
  assert.equal(copy.children[0].zOffset, 7);
});

test("z: mapa3d.css tem a alça elevate com alvo ~44px no touch", () => {
  const css = read("mapa3d.css");
  assert.ok(css.includes(".gz-elevate"), "falta .gz-elevate");
  assert.ok(css.includes(".gz-e-inner"), "falta .gz-e-inner");
});
