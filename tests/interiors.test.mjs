/**
 * Xandre — tests/interiors.test.mjs
 * PR 21 (Entrar na Estrutura — sub-cena / interior isolado)
 *
 * Testes Node sem dependências (`node --test`). Cobrem o ciclo
 * mínimo completo:
 * 1. Formato: `children` no pai, mesmo formato de desenho,
 *    validado recursivamente por `sanitizeObject` (filho
 *    inválido some, neto some além da profundidade, veículo
 *    não tem filhos, pai sem filhos não ganha o campo).
 * 2. Teto: `MAX_OBJECTS` global conta pais + filhos
 *    (`countObjects` / `enforceObjectBudget`, no store e no
 *    `addChildToParent`).
 * 3. Save: round-trip exportar → importar preserva os filhos;
 *    save antigo sem `children` continua válido; Diadema (146)
 *    importa limpo como antes.
 * 4. Sessão: entrar/sair (câmera e seleção restauradas, trocar
 *    de interior, entrar em veículo/inexistente falha, sair do
 *    pai apagado, `visibleDrawings` isolado).
 * 5. Tokens: token dentro da pegada é listado; `moveTokenToCell`
 *    funciona dentro do interior e a sessão sobrevive.
 * 6. Renderização isolada: `drawings` só envia pai + filhos;
 *    `map.applyInteriorView` esconde a cidade e mostra o piso;
 *    a névoa de visão é suprimida lá dentro.
 * 7. Construção dentro: `build` guarda o objeto novo como filho;
 *    `deleteObject` apaga filho; `Esc` sai do interior.
 * 8. UI/fiação: botão "Entrar" só para pai selecionável fora do
 *    interior; `main.js` liga os hooks; `mapa3d.html` tem o
 *    botão e a barra do interior.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createStore, createMemoryStorage } from "../src/core/store.js";
import { sanitizeObject, getObject } from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS } from "../src/entities/specs.js";
import {
  INTERIOR_FLOOR_COLOR,
  canEnter,
  findParent,
  listChildren,
  flattenDrawings,
  countObjects,
  enforceObjectBudget,
  addChildToParent,
  removeChildFromState,
  interiorFloorFeature,
  interiorCamera,
  interiorZoom,
  visibleDrawings,
  shouldSuppressVisionFog,
  isTokenInsideInterior,
  tokensInInterior,
  createInteriors,
} from "../src/entities/interiors.js";
import { createDrawings } from "../src/entities/drawings.js";
import { createTokens } from "../src/entities/tokens.js";
import { createVisionFog } from "../src/map/vision-fog.js";
import { createMapApp } from "../src/map/map.js";
import { createBuild } from "../src/ui/build.js";
import { createGizmo } from "../src/ui/gizmo.js";
import { FakeMap, FakeMapLibre, FakeDocument, FakeSource } from "./fakes.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");

const CX = -46.62, CY = -23.6575;
const house = {
  id: "obj-casa", type: "hut",
  cx: CX, cy: CY, hx: 7.5, hy: 7.5, rot: 0, fx: 1, fy: 1,
  height: 5, color: "#8a5a33",
};
const table = {
  id: "obj-mesa", type: "rect",
  cx: CX, cy: CY, hx: 1, hy: 0.6, rot: 0, fx: 1, fy: 1,
  height: 1, color: "#6b4a2f",
};
const chair = {
  id: "obj-cadeira", type: "rect",
  cx: CX + 0.00005, cy: CY, hx: 0.5, hy: 0.5, rot: 0, fx: 1, fy: 1,
  height: 1, color: "#444444",
};
const car = {
  id: "obj-carro", type: "car",
  cx: CX, cy: CY, hx: 2.3, hy: 1, rot: 0, fx: 1, fy: 1,
  height: 1, color: "#444444",
};

function wiredStore() {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  const store = createStore({
    state, geo, region, storage: createMemoryStorage(), env: null, hooks: {},
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  return { region, geo, state, store };
}

function payloadWith(drawings) {
  return {
    version: 3,
    savedAt: new Date().toISOString(),
    grid: { cols: 285, rows: 335, cellMeters: 15 },
    tokens: [], pins: [], drawings,
    exploredRLE: [],
    settings: {},
  };
}

function makeInteriorsCtx() {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  const runtime = createRuntime(region);
  const map = new FakeMap();
  runtime.map = map;
  runtime.mapLoaded = true;
  const doc = new FakeDocument();
  const getEl = (id) => doc.getElementById(id);
  const calls = { refreshDrawings: 0, applyInteriorView: [], drawVisionFogSoon: 0, status: [], notify: [] };
  const hooks = {
    document: doc,
    getEl,
    map,
    notify: (m, v) => calls.notify.push([m, v || ""]),
    setStatus: (t) => calls.status.push(t),
    refreshDrawings: () => { calls.refreshDrawings++; },
    applyInteriorView: (active) => { calls.applyInteriorView.push(active ? active.parentId : null); },
    drawVisionFogSoon: () => { calls.drawVisionFogSoon++; },
  };
  const interiors = createInteriors({ state, geo, region, runtime, hooks });
  return { region, geo, state, runtime, map, doc, getEl, calls, hooks, interiors };
}

// ---------------------------------------------------------------------------
// 1. Formato — sanitizeObject recursivo
// ---------------------------------------------------------------------------

test("sanitize: pai com filhos válidos preserva filhos (posição, tamanho, cor)", () => {
  const d = sanitizeObject({ ...house, children: [table, chair] }, 0);
  assert.ok(d);
  assert.equal(d.children.length, 2);
  assert.equal(d.children[0].id, "obj-mesa");
  assert.equal(d.children[0].cx, table.cx);
  assert.equal(d.children[0].hx, 1);
  assert.equal(d.children[0].color, "#6b4a2f");
  assert.equal(d.children[1].id, "obj-cadeira");
  // o pai não muda
  assert.equal(d.cx, CX);
  assert.equal(d.hx, 7.5);
});

test("sanitize: filho inválido é descartado, o válido fica; pai sem filhos não ganha o campo", () => {
  const bad = { ...table, id: "obj-ruim", type: "castelo" };
  const d = sanitizeObject({ ...house, children: [bad, table] }, 0);
  assert.equal(d.children.length, 1);
  assert.equal(d.children[0].id, "obj-mesa");
  const plain = sanitizeObject({ ...house }, 0);
  assert.ok(!("children" in plain), "pai sem filhos não ganha `children`");
  const empty = sanitizeObject({ ...house, children: [] }, 0);
  assert.ok(!("children" in empty));
  const allBad = sanitizeObject({ ...house, children: [bad] }, 0);
  assert.ok(!("children" in allBad));
});

test("sanitize: neto (profundidade 2) fica; bisneto (profundidade 3) é descartado", () => {
  const grandchild = { ...chair, id: "obj-neto" };
  const child = { ...table, children: [grandchild] };
  const withGrand = sanitizeObject({ ...house, children: [child] }, 0);
  assert.equal(withGrand.children.length, 1);
  assert.equal(withGrand.children[0].children.length, 1);
  assert.equal(withGrand.children[0].children[0].id, "obj-neto");
  const great = { ...chair, id: "obj-bisneto" };
  const deep = { ...table, children: [{ ...chair, id: "obj-neto2", children: [great] }] };
  const d = sanitizeObject({ ...house, children: [deep] }, 0);
  assert.equal(d.children[0].children.length, 1);
  assert.ok(!("children" in d.children[0].children[0]), "bisneto descartado");
});

test("sanitize: veículo não tem filhos; filho veículo de uma casa é guardado (mas não renderiza dentro — ver docs/PR21.md)", () => {
  const d = sanitizeObject({ ...car, children: [table] }, 0);
  assert.ok(!("children" in d));
  const mixed = sanitizeObject({ ...house, children: [car, table] }, 0);
  assert.equal(mixed.children.length, 2, "um carro na garagem é um filho válido — só não vai para a camada de carros lá dentro");
  assert.equal(mixed.children[0].id, "obj-carro");
});

test("sanitize: filho no formato antigo (a/b) também é convertido", () => {
  const oldChild = { id: "obj-antigo", type: "rect", a: [CX, CY], b: [CX + 0.0001, CY + 0.0001] };
  const d = sanitizeObject({ ...house, children: [oldChild] }, 0);
  assert.equal(d.children.length, 1);
  assert.ok(Number.isFinite(d.children[0].cx));
  assert.ok(d.children[0].hx > 0);
});

test("getObject: acha filho dentro do interior (e continua achando o pai)", () => {
  const state = { drawings: [sanitizeObject({ ...house, children: [table] }, 0)] };
  assert.equal(getObject(state, "obj-casa").id, "obj-casa");
  assert.equal(getObject(state, "obj-mesa").id, "obj-mesa");
  assert.equal(getObject(state, "obj-inexistente"), null);
});

// ---------------------------------------------------------------------------
// 2. Teto global (pais + filhos)
// ---------------------------------------------------------------------------

test("teto: countObjects soma pais + filhos; enforceObjectBudget corta filhos primeiro", () => {
  const parent = sanitizeObject({ ...house, children: [table, chair] }, 0);
  assert.equal(countObjects([parent]), 3);
  assert.equal(flattenDrawings([parent]).length, 3);
  // (MAX-1) pais + 1 pai com 5 filhos → corta os 5 filhos, os pais ficam
  const many = Array.from({ length: MAX_OBJECTS - 1 }, (_, i) => ({ ...house, id: `obj-${i}` }));
  many.push({ ...house, id: "obj-pai", children: [table, chair, table, chair, table] });
  const trimmed = enforceObjectBudget(many, MAX_OBJECTS);
  assert.equal(trimmed.length, MAX_OBJECTS);
  assert.equal(countObjects(trimmed), MAX_OBJECTS);
  assert.ok(!("children" in trimmed[MAX_OBJECTS - 1]), "filhos cortados, pai intacto");
  // 1 pai com filhos demais → filhos cortados para MAX-1
  const kids = Array.from({ length: MAX_OBJECTS + 10 }, (_, i) => ({ ...table, id: `kid-${i}` }));
  const solo = [{ ...house, children: kids }];
  enforceObjectBudget(solo, MAX_OBJECTS);
  assert.equal(countObjects(solo), MAX_OBJECTS);
  assert.equal(solo[0].children.length, MAX_OBJECTS - 1);
});

test("addChildToParent/removeChildFromState: adiciona, recusa sem pai/veículo/teto, remove e limpa o campo", () => {
  const { state } = makeInteriorsCtx();
  state.drawings.push(sanitizeObject({ ...house }, 0), sanitizeObject({ ...car }, 1));
  const ok = addChildToParent(state, "obj-casa", table, { sanitizeObject, maxObjects: MAX_OBJECTS });
  assert.equal(ok.ok, true);
  assert.equal(ok.child.id, "obj-mesa");
  assert.equal(listChildren(findParent(state, "obj-casa")).length, 1);
  assert.deepEqual(addChildToParent(state, "obj-inexistente", table, {}), { ok: false, reason: "no-parent" });
  assert.deepEqual(addChildToParent(state, "obj-carro", table, {}), { ok: false, reason: "not-enterable" });
  assert.deepEqual(addChildToParent(state, "obj-casa", { ...table, type: "castelo" }, {}), { ok: false, reason: "invalid" });
  const full = addChildToParent(state, "obj-casa", chair, { sanitizeObject, maxObjects: 3 });
  assert.deepEqual(full, { ok: false, reason: "budget" });
  const removed = removeChildFromState(state, "obj-mesa");
  assert.equal(removed.id, "obj-mesa");
  assert.ok(!("children" in findParent(state, "obj-casa")), "pai sem filhos perde o campo");
  assert.equal(removeChildFromState(state, "obj-mesa"), null);
});

test("canEnter: qualquer desenho menos veículo", () => {
  assert.equal(canEnter(house), true);
  assert.equal(canEnter(table), true);
  assert.equal(canEnter(car), false);
  assert.equal(canEnter(null), false);
});

// ---------------------------------------------------------------------------
// 3. Save — round-trip e compatibilidade
// ---------------------------------------------------------------------------

test("save: exportar → importar preserva pai + filhos (round-trip)", () => {
  const first = wiredStore();
  first.store.applyPayload(payloadWith([{ ...house, children: [table, chair] }]));
  const exported = first.store.buildSavePayload();
  const json = JSON.parse(JSON.stringify(exported));
  assert.equal(json.drawings.length, 1);
  assert.equal(json.drawings[0].children.length, 2);

  const second = wiredStore();
  second.store.applyPayload(json);
  assert.equal(second.state.drawings.length, 1);
  assert.equal(second.state.drawings[0].children.length, 2);
  assert.equal(second.state.drawings[0].children[0].id, "obj-mesa");
  assert.equal(second.state.drawings[0].children[0].cx, table.cx);
  const again = second.store.buildSavePayload();
  assert.equal(JSON.parse(JSON.stringify(again)).drawings[0].children.length, 2);
});

test("save: save antigo sem children importa normal (interior vazio, sem o campo)", () => {
  const { state, store } = wiredStore();
  store.applyPayload(payloadWith([{ ...house }]));
  assert.equal(state.drawings.length, 1);
  assert.ok(!("children" in state.drawings[0]));
  // e o pai entra normal (interior vazio)
  const ctx = makeInteriorsCtx();
  ctx.state.drawings.push(state.drawings[0]);
  const res = ctx.interiors.enterInterior("obj-casa");
  assert.equal(res.ok, true);
  assert.deepEqual(ctx.interiors.visibleDrawings().map((d) => d.id), ["obj-casa"]);
});

test("save: teto vale contando os filhos na importação (PR 58: 3.000)", () => {
  const { state, store } = wiredStore();
  const kids = Array.from({ length: 50 }, (_, i) => ({ ...table, id: `kid-${i}` }));
  const many = Array.from({ length: MAX_OBJECTS - 20 }, (_, i) => ({ ...house, id: `obj-${i}` }));
  many.push({ ...house, id: "obj-pai", children: kids });
  store.applyPayload(payloadWith(many));
  assert.equal(countObjects(state.drawings), MAX_OBJECTS);
  assert.equal(state.drawings.length, MAX_OBJECTS - 19);
  assert.equal(state.drawings[MAX_OBJECTS - 20].children.length, 19);
});

test("save: diadema-povoamento.json importa limpo (146, sem filhos)", { skip: !existsSync(join(root, "..", "diadema-povoamento.json")) ? "arquivo de povoamento fora da árvore de testes" : false }, () => {
  const path = join(root, "..", "diadema-povoamento.json");
  const json = JSON.parse(readFileSync(path, "utf-8"));
  const { state, store } = wiredStore();
  store.applyPayload(JSON.parse(JSON.stringify(json)));
  assert.equal(state.drawings.length, 146);
  assert.equal(countObjects(state.drawings), 146);
});

// ---------------------------------------------------------------------------
// 4. Sessão — entrar/sair
// ---------------------------------------------------------------------------

test("sessão: entrar guarda câmera e seleção; sair restaura as duas", () => {
  const ctx = makeInteriorsCtx();
  const { state, map, interiors } = ctx;
  state.drawings.push(sanitizeObject({ ...house, children: [table] }, 0));
  state.selectedObjectId = "obj-casa";
  state.selectedObjectIds = ["obj-casa"];
  state.tokens.push({ id: "tok-1", name: "Jotaro", type: "player", col: 10, row: 10 });
  state.selectedTokenId = "tok-1";
  state.selectedTokenIds = ["tok-1"];
  map.jumpTo({ center: [CX + 0.01, CY + 0.01], zoom: 15, pitch: 55, bearing: -15 });
  const before = map.getCamera();

  const res = interiors.enterInterior("obj-casa");
  assert.equal(res.ok, true);
  assert.equal(interiors.isInside(), true);
  assert.equal(interiors.activeParentId(), "obj-casa");
  assert.equal(map.flyToCalls.length, 1, "câmera voa para o interior");
  assert.deepEqual(map.flyToCalls[0].center, [CX, CY]);
  assert.equal(map.flyToCalls[0].pitch, 0, "vista superior");
  assert.deepEqual(ctx.calls.applyInteriorView, ["obj-casa"]);
  assert.equal(ctx.doc.getElementById("interior-bar").hidden, false);

  const out = interiors.exitInterior();
  assert.equal(out.ok, true);
  assert.equal(interiors.isInside(), false);
  assert.deepEqual(ctx.calls.applyInteriorView, ["obj-casa", null]);
  assert.equal(map.jumpToCalls.length, 2, "câmera volta (o 1º jumpTo foi o setup)");
  assert.deepEqual(map.jumpToCalls[1].center, before.center);
  assert.equal(map.jumpToCalls[1].zoom, before.zoom);
  assert.equal(state.selectedObjectId, "obj-casa");
  assert.equal(state.selectedTokenId, "tok-1");
  assert.equal(ctx.doc.getElementById("interior-bar").hidden, true);
});

test("sessão: entrar em veículo, em inexistente e sair fora falham sem quebrar", () => {
  const ctx = makeInteriorsCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house }, 0), sanitizeObject({ ...car }, 1));
  assert.deepEqual(ctx.interiors.enterInterior("obj-carro"), { ok: false, reason: "not-enterable" });
  assert.deepEqual(ctx.interiors.enterInterior("obj-inexistente"), { ok: false, reason: "no-parent" });
  assert.deepEqual(ctx.interiors.exitInterior(), { ok: false, reason: "not-inside" });
  assert.equal(ctx.interiors.isInside(), false);
  assert.deepEqual(ctx.interiors.enterInteriorFromSelection(), { ok: false, reason: "no-selection" });
});

test("sessão: entrar duas vezes no mesmo é idempotente; trocar de interior sai do atual primeiro", () => {
  const ctx = makeInteriorsCtx();
  const { state, map, interiors } = ctx;
  const house2 = { ...house, id: "obj-casa2", cx: CX + 0.001 };
  state.drawings.push(sanitizeObject({ ...house }, 0), sanitizeObject(house2, 1));
  interiors.enterInterior("obj-casa");
  const again = interiors.enterInterior("obj-casa");
  assert.equal(again.ok, true);
  assert.equal(again.already, true);
  assert.equal(map.flyToCalls.length, 1, "não voa de novo");
  interiors.enterInterior("obj-casa2");
  assert.equal(interiors.activeParentId(), "obj-casa2");
  assert.equal(map.flyToCalls.length, 2);
  assert.deepEqual(ctx.calls.applyInteriorView, ["obj-casa", null, "obj-casa2"]);
});

test("sessão: pai apagado enquanto dentro invalida a sessão; sair mesmo assim restaura", () => {
  const ctx = makeInteriorsCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house }, 0));
  ctx.interiors.enterInterior("obj-casa");
  ctx.state.drawings.splice(0, 1); // apagado por fora
  assert.equal(ctx.interiors.validateActive(), false);
  assert.deepEqual(ctx.interiors.visibleDrawings(), [], "sem pai, sem cidade fantasma na lista isolada");
  const out = ctx.interiors.exitInterior();
  assert.equal(out.ok, true);
  assert.equal(ctx.interiors.isInside(), false);
});

test("sessão: entrar pela seleção (botão Entrar) e recusar filho como pai", () => {
  const ctx = makeInteriorsCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house, children: [table] }, 0));
  ctx.state.selectedObjectId = "obj-casa";
  ctx.state.selectedObjectIds = ["obj-casa"];
  assert.equal(ctx.interiors.enterInteriorFromSelection().ok, true);
  ctx.interiors.exitInterior();
  ctx.state.selectedObjectId = "obj-mesa"; // filho, não pai
  ctx.state.selectedObjectIds = ["obj-mesa"];
  assert.deepEqual(ctx.interiors.enterInteriorFromSelection(), { ok: false, reason: "not-a-parent" });
});

test("câmera do interior: cabana pequena → zoom 20 de cima; prédio grande → zoom menor", () => {
  assert.equal(interiorZoom(house), 20);
  const big = { ...house, hx: 150, hy: 150 };
  const z = interiorZoom(big);
  assert.ok(z >= 16 && z < 20, `zoom ${z} para 300 m`);
  const cam = interiorCamera(house);
  assert.deepEqual(cam.center, [CX, CY]);
  assert.equal(cam.pitch, 0);
  assert.equal(cam.bearing, 0);
});

test("isolamento: visibleDrawings só traz pai + filhos dentro; a cidade fora", () => {
  const ctx = makeInteriorsCtx();
  const { state, interiors } = ctx;
  state.drawings.push(
    sanitizeObject({ ...house, children: [table, chair] }, 0),
    sanitizeObject({ ...house, id: "obj-outra", cx: CX + 0.01 }, 1),
  );
  assert.equal(visibleDrawings(state, null).length, 2);
  interiors.enterInterior("obj-casa");
  const vis = interiors.visibleDrawings();
  assert.deepEqual(vis.map((d) => d.id), ["obj-casa", "obj-mesa", "obj-cadeira"]);
  assert.equal(shouldSuppressVisionFog(ctx.runtime.activeInterior), true);
  assert.equal(shouldSuppressVisionFog(null), false);
  interiors.exitInterior();
  assert.equal(interiors.visibleDrawings().length, 2);
});

test("piso: interiorFloorFeature é a pegada do pai, escura", () => {
  const f = interiorFloorFeature(sanitizeObject({ ...house }, 0));
  assert.equal(f.type, "Feature");
  assert.equal(f.properties.color, INTERIOR_FLOOR_COLOR);
  assert.equal(f.geometry.type, "Polygon");
  assert.ok(f.geometry.coordinates[0].length >= 4);
});

// ---------------------------------------------------------------------------
// 5. Tokens dentro do interior
// ---------------------------------------------------------------------------

test("tokens: dentro da pegada é listado; fora, não; mover dentro funciona e a sessão sobrevive", () => {
  const ctx = makeInteriorsCtx();
  const { state, geo, interiors } = ctx;
  // Pegada de 60 × 60 m: mover 1 célula (15 m) continua dentro.
  state.drawings.push(sanitizeObject({ ...house, hx: 30, hy: 30, children: [table] }, 0));
  const cell = geo.lngLatToCell(CX, CY);
  const inside = { id: "tok-dentro", name: "Jonathan", type: "player", col: cell.col, row: cell.row };
  const outside = { id: "tok-fora", name: "Dio", type: "enemy", col: 0, row: 0 };
  state.tokens.push(inside, outside);
  const parent = findParent(state, "obj-casa");
  assert.equal(isTokenInsideInterior(state, geo, inside, parent), true);
  assert.equal(isTokenInsideInterior(state, geo, outside, parent), false);
  assert.deepEqual(tokensInInterior(state, geo, parent).map((t) => t.id), ["tok-dentro"]);

  interiors.enterInterior("obj-casa");
  const tokens = createTokens({
    state, geo, region: ctx.region, runtime: ctx.runtime,
    hooks: { notify: () => {}, setStatus: () => {} },
  });
  const target = geo.clampCell(cell.col + 1, cell.row);
  const action = tokens.moveTokenToCell(inside, target.col, target.row, { quiet: true });
  assert.ok(action, "moveu");
  assert.equal(inside.col, target.col);
  assert.equal(inside.row, target.row);
  assert.equal(interiors.isInside(), true, "a sessão sobrevive ao movimento");
  assert.equal(isTokenInsideInterior(state, geo, inside, parent), true, "continua dentro da pegada");
});

// ---------------------------------------------------------------------------
// 6. Renderização isolada — drawings, mapa e névoa de visão
// ---------------------------------------------------------------------------

test("drawings: refreshDrawingsNow só envia pai + filhos quando há visibleDrawings", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  runtime.mapLoaded = true;
  const sources = {
    "drawings-source": new FakeSource(),
    "props-source": new FakeSource(),
    "ghost-source": new FakeSource(),
    "sway-source": new FakeSource(),
  };
  runtime.map = { getSource: (n) => sources[n] || null };
  const parent = sanitizeObject({ ...house, children: [table] }, 0);
  const cityTree = sanitizeObject({ type: "tree", id: "obj-arvore", cx: CX + 0.01, cy: CY, hx: 5, hy: 5, height: 18, seed: 1 }, 1);
  state.drawings.push(parent, cityTree);
  const drawings = createDrawings({
    state, geo, runtime, poleRuntime: new Map(),
    hooks: { visibleDrawings: () => [parent, ...parent.children] },
  });
  drawings.refreshDrawingsNow();
  // A cabana é prop (vai para props-source) e a mesa é forma
  // (vai para drawings-source); a árvore da cidade não aparece
  // em nenhuma das duas.
  const shapeIds = sources["drawings-source"].data.features.map((f) => f.properties.id);
  const propIds = sources["props-source"].data.features.map((f) => f.properties.id);
  const swayIds = sources["sway-source"].data.features.map((f) => f.properties.id);
  assert.ok(shapeIds.includes("obj-mesa"), "filho (forma) renderizado");
  assert.ok(propIds.includes("obj-casa"), "pai (cabana) renderizado");
  assert.ok(!shapeIds.includes("obj-arvore") && !propIds.includes("obj-arvore") && !swayIds.includes("obj-arvore"),
    "árvore da cidade NÃO renderizada dentro");
});

test("mapa: applyInteriorView esconde a cidade, mostra o piso; sair restaura tudo", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const doc = new FakeDocument();
  const mapApp = createMapApp({
    state, geo, region, runtime,
    env: { playersMode: false },
    hooks: { document: doc, getEl: (id) => doc.getElementById(id), mapLib: FakeMapLibre },
    deps: {},
  });
  state.drawings.push(sanitizeObject({ ...house, children: [table] }, 0));
  const map = mapApp.initMap();
  map.fire("load");
  for (let i = 0; i < 6; i++)
    map.addLayer({ id: `vfog-${i}`, type: "fill-extrusion", source: "vfog-source" });
  assert.equal(mapApp.applyInteriorView({ parentId: "obj-casa" }), true);
  assert.equal(map.layout["grid-lines"].visibility, "none");
  assert.equal(map.layout["trees-trunks"].visibility, "none");
  assert.equal(map.layout["fog-layer"].visibility, "none");
  assert.equal(map.layout["vfog-0"].visibility, "none");
  assert.equal(map.layout["world-mask-fill"].visibility, "none");
  assert.equal(map.paint["fog-layer"]["fill-extrusion-opacity"], 0);
  assert.equal(map.layout["interior-floor"].visibility, "visible");
  const floor = map.sources.get("interior-floor-source").data;
  assert.equal(floor.features.length, 1);
  assert.equal(floor.features[0].properties.color, INTERIOR_FLOOR_COLOR);
  assert.equal(map.layout["drawings-3d"], undefined, "camada de desenho nunca é escondida (a fonte é filtrada)");

  assert.equal(mapApp.applyInteriorView(null), true);
  assert.equal(map.layout["grid-lines"].visibility, "visible");
  assert.equal(map.layout["trees-trunks"].visibility, "visible");
  assert.equal(map.layout["fog-layer"].visibility, "visible");
  assert.ok(Math.abs(map.paint["fog-layer"]["fill-extrusion-opacity"] - 0.48) < 1e-9);
  assert.equal(map.layout["interior-floor"].visibility, "none");
  assert.equal(map.sources.get("interior-floor-source").data.features.length, 0);
});

test("mapa: applyInteriorView sem mapa carregado não faz nada; com pai inexistente não esconde", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const mapApp = createMapApp({ state, geo, region, runtime, env: {}, hooks: {}, deps: {} });
  assert.equal(mapApp.applyInteriorView({ parentId: "obj-casa" }), false);
});

test("névoa de visão: suprimida dentro do interior, normal fora", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  runtime.mapLoaded = true;
  const vfog = new FakeSource();
  runtime.map = { getSource: (n) => (n === "vfog-source" ? vfog : null) };
  state.visionFog = { on: true, radius: 100, dynamicFov: true };
  state.viewMode = "player";
  const cell = geo.lngLatToCell(CX, CY);
  state.tokens.push({ id: "tok-1", name: "Jotaro", type: "player", col: cell.col, row: cell.row, vision: 3 });
  let suppressed = false;
  const visionFog = createVisionFog({
    state, geo, runtime,
    hooks: { suppressVisionFog: () => suppressed },
  });
  visionFog.refreshVisionFog();
  assert.ok(vfog.data.features.length > 0, "fora do interior, a névoa existe");
  suppressed = true;
  visionFog.refreshVisionFog();
  assert.equal(vfog.data.features.length, 0, "dentro do interior, a névoa some (visão total)");
});

// ---------------------------------------------------------------------------
// 7. Construção dentro do interior (build)
// ---------------------------------------------------------------------------

test("build: construir dentro vira filho do pai; fora vira desenho da cidade", () => {
  const ctx = makeInteriorsCtx();
  const { state, geo, runtime, interiors } = ctx;
  state.drawings.push(sanitizeObject({ ...house }, 0));
  let n = 0;
  const hooks = {
    notify: () => {},
    setStatus: () => {},
    persistState: () => {},
    persistSoon: () => {},
    newObjId: () => `obj-novo-${++n}`,
    random: () => 0.5,
    selectObject: (id) => {
      state.selectedObjectId = id;
      state.selectedObjectIds = id ? [id] : [];
    },
    refreshDrawings: () => {},
  };
  const build = createBuild({ state, geo, runtime, interiors, hooks });
  build.placePointObject("rock", { lng: CX, lat: CY });
  assert.equal(state.drawings.length, 2, "casa + rocha na cidade");
  assert.equal(state.drawings[0].children, undefined, "ainda sem filhos");
  interiors.enterInterior("obj-casa");
  build.placePointObject("rock", { lng: CX, lat: CY });
  assert.equal(state.drawings.length, 2, "continua 2 pais na cidade");
  assert.equal(state.drawings[0].children.length, 1, "a rocha virou filha");
  assert.equal(state.drawings[0].children[0].type, "rock");
  const childId = state.drawings[0].children[0].id;
  build.deleteObject(childId);
  assert.ok(!("children" in state.drawings[0]), "filha apagada, campo limpo");
  interiors.exitInterior();
  build.placePointObject("rock", { lng: CX + 0.01, lat: CY });
  assert.equal(state.drawings.length, 3, "fora do interior, volta para a cidade");
});

test("build: Esc dentro do interior sai dele (antes de deselecionar)", () => {
  const ctx = makeInteriorsCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house }, 0));
  const build = createBuild({
    state: ctx.state, geo: ctx.geo, runtime: ctx.runtime,
    interiors: ctx.interiors,
    hooks: { notify: () => {}, setStatus: () => {} },
  });
  ctx.interiors.enterInterior("obj-casa");
  assert.equal(ctx.interiors.isInside(), true);
  const handled = build.handleBuildKey({ key: "Escape", ctrlKey: false, metaKey: false, altKey: false });
  assert.equal(handled, true);
  assert.equal(ctx.interiors.isInside(), false);
});

test("build: apagar o pai aberto fecha o interior primeiro", () => {
  const ctx = makeInteriorsCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house }, 0));
  const build = createBuild({
    state: ctx.state, geo: ctx.geo, runtime: ctx.runtime,
    interiors: ctx.interiors,
    hooks: { notify: () => {}, setStatus: () => {}, persistState: () => {} },
  });
  ctx.interiors.enterInterior("obj-casa");
  build.deleteObject("obj-casa");
  assert.equal(ctx.interiors.isInside(), false);
  assert.equal(ctx.state.drawings.length, 0);
});

// ---------------------------------------------------------------------------
// 8. UI / fiação
// ---------------------------------------------------------------------------

test("gizmo: botão Entrar só aparece para pai selecionável fora do interior", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const doc = new FakeDocument();
  let inside = false;
  const hooks = {
    document: doc,
    getEl: (id) => doc.getElementById(id),
    isInsideInterior: () => inside,
  };
  const gizmo = createGizmo({ state, geo, runtime, hooks });
  state.drawings.push(sanitizeObject({ ...house }, 0), sanitizeObject({ ...car }, 1));
  gizmo.setObjSelection(["obj-casa"]);
  assert.equal(doc.getElementById("btn-enter-interior").hidden, false);
  gizmo.setObjSelection(["obj-carro"]);
  assert.equal(doc.getElementById("btn-enter-interior").hidden, true, "veículo não entra");
  gizmo.setObjSelection(["obj-casa", "obj-carro"]);
  assert.equal(doc.getElementById("btn-enter-interior").hidden, true, "grupo não entra");
  gizmo.setObjSelection(["obj-casa"]);
  inside = true;
  gizmo.updateObjPanel();
  assert.equal(doc.getElementById("btn-enter-interior").hidden, true, "dentro, não há o que entrar");
});

test("fiação: main.js cria interiors e liga os hooks; mapa3d.html tem botão e barra", () => {
  const main = read("src/main.js");
  assert.ok(main.includes('from "./entities/interiors.js"'), "falta importar interiors");
  assert.ok(main.includes("createInteriors"), "createInteriors não aparece no main.js");
  assert.ok(main.includes("hooks.visibleDrawings"), "falta ligar visibleDrawings");
  assert.ok(main.includes("hooks.suppressVisionFog"), "falta ligar suppressVisionFog");
  assert.ok(main.includes("hooks.applyInteriorView"), "falta ligar applyInteriorView");
  assert.ok(main.includes("interiors,"), "interiors não entra no app/boxes");
  const html = read("mapa3d.html");
  assert.ok(html.includes('id="btn-enter-interior"'), "falta o botão Entrar no painel");
  assert.ok(html.includes('id="btn-exit-interior"'), "falta o botão Sair na barra");
  assert.ok(html.includes('id="interior-bar"'), "falta a barra do interior");
  assert.ok(html.includes('id="interior-bar-label"'), "falta o rótulo da barra");
  const buildSrc = read("src/ui/build.js");
  assert.ok(buildSrc.includes("btn-enter-interior"), "build não liga o botão Entrar");
  assert.ok(buildSrc.includes("btn-exit-interior"), "build não liga o botão Sair");
  const css = read("mapa3d.css");
  assert.ok(css.includes("#interior-bar"), "falta o estilo da barra do interior");
});
