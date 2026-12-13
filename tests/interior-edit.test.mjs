/**
 * Xandre — tests/interior-edit.test.mjs
 * PR 29 (Frente 1 — modo de edição de interiores)
 *
 * Fail-before: na árvore PR 1–28 não existe flag `editing`, não
 * existe `enterEditInterior`, o pai continua selecionável lá
 * dentro e o Esc sai do interior direto. Cada teste abaixo
 * falha sem a implementação.
 *
 * Montagem: módulos reais (interiors + gizmo + build) com os
 * hooks ligados entre si, como o `main.js` faz — sem fakes
 * injetando as conexões sob teste (ver skill
 * verify_assembled_app_wiring).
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
import { sanitizeObject } from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS } from "../src/entities/specs.js";
import {
  canEnter,
  addChildToParent,
  createInteriors,
} from "../src/entities/interiors.js";
import { createDrawings } from "../src/entities/drawings.js";
import { createGizmo } from "../src/ui/gizmo.js";
import { createBuild } from "../src/ui/build.js";
import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeMap, FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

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

function makeEditCtx() {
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
    persistState: () => {},
    persistSoon: () => {},
  };
  const interiors = createInteriors({ state, geo, region, runtime, hooks });
  // Fiação módulo↔módulo, igual à do main.js (a conexão sob teste
  // é a existência do predicado, não um fake que a simule).
  hooks.isEditingInterior = () => interiors.isEditingInterior();
  hooks.interiorParent = () => interiors.activeParent();
  hooks.isInsideInterior = () => interiors.isInside();
  hooks.canEnterInterior = (d) => canEnter(d);
  const drawings = createDrawings({ state, geo, runtime, hooks });
  const gizmo = createGizmo({ state, geo, runtime, drawings, hooks });
  const build = createBuild({ state, geo, runtime, drawings, gizmo, interiors, hooks });
  return { region, geo, state, runtime, map, doc, getEl, calls, hooks, interiors, drawings, gizmo, build };
}

function withHouseAndChild(ctx) {
  ctx.state.drawings.push(sanitizeObject({ ...house, children: [table, chair] }, 0));
  return ctx.state.drawings[0];
}

// ---------------------------------------------------------------------------
// Sessão / flag de modo
// ---------------------------------------------------------------------------

test("editar: enterEditInterior entra com editing=true e NÃO seleciona o pai; enterInterior continua selecionando", () => {
  const ctx = makeEditCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house }, 0));
  const res = ctx.interiors.enterEditInterior("obj-casa");
  assert.equal(res.ok, true);
  assert.equal(ctx.interiors.isEditingInterior(), true);
  assert.equal(ctx.interiors._debug.active.editing, true);
  assert.equal(ctx.state.selectedObjectId, null);
  assert.deepEqual(ctx.state.selectedObjectIds, []);
  ctx.interiors.exitInterior();
  const plain = ctx.interiors.enterInterior("obj-casa");
  assert.equal(plain.ok, true);
  assert.equal(ctx.interiors.isEditingInterior(), false);
  assert.equal(ctx.interiors._debug.active.editing, false);
  assert.equal(ctx.state.selectedObjectId, "obj-casa");
});

test("editar: enterInteriorFromSelection({editing:true}) entra em edição; sem opts entra normal", () => {
  const ctx = makeEditCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house }, 0));
  ctx.state.selectedObjectId = "obj-casa";
  ctx.state.selectedObjectIds = ["obj-casa"];
  const res = ctx.interiors.enterInteriorFromSelection({ editing: true });
  assert.equal(res.ok, true);
  assert.equal(ctx.interiors.isEditingInterior(), true);
  assert.equal(ctx.state.selectedObjectId, null);
  ctx.interiors.exitInterior();
  ctx.state.selectedObjectId = "obj-casa";
  ctx.state.selectedObjectIds = ["obj-casa"];
  ctx.interiors.enterInteriorFromSelection();
  assert.equal(ctx.interiors.isEditingInterior(), false);
  assert.equal(ctx.state.selectedObjectId, "obj-casa");
});

test("editar: exitEditMode sai só do modo (fica dentro, sem editing) e a barra mostra o botão Concluir", () => {
  const ctx = makeEditCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house }, 0));
  ctx.interiors.enterEditInterior("obj-casa");
  assert.equal(ctx.doc.getElementById("btn-exit-edit-interior").hidden, false);
  assert.match(ctx.doc.getElementById("interior-bar-label").textContent, /Editando/);
  ctx.interiors.exitEditMode();
  assert.equal(ctx.interiors.isEditingInterior(), false);
  assert.equal(ctx.interiors.isInside(), true);
  assert.equal(ctx.doc.getElementById("btn-exit-edit-interior").hidden, true);
  assert.doesNotMatch(ctx.doc.getElementById("interior-bar-label").textContent, /Editando/);
});

test("editar: isParentLocked só trava o pai ativo em edição", () => {
  const ctx = makeEditCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house }, 0), sanitizeObject({ ...car }, 1));
  assert.equal(ctx.interiors.isParentLocked("obj-casa"), false);
  ctx.interiors.enterInterior("obj-casa");
  assert.equal(ctx.interiors.isParentLocked("obj-casa"), false, "entrar normal não trava");
  ctx.interiors.exitInterior();
  ctx.interiors.enterEditInterior("obj-casa");
  assert.equal(ctx.interiors.isParentLocked("obj-casa"), true);
  assert.equal(ctx.interiors.isParentLocked("obj-carro"), false);
});

// ---------------------------------------------------------------------------
// Trava de seleção / pick / gizmo
// ---------------------------------------------------------------------------

test("editar: setObjSelection filtra o pai em edição; fora dela, seleciona normal", () => {
  const ctx = makeEditCtx();
  withHouseAndChild(ctx);
  ctx.interiors.enterEditInterior("obj-casa");
  ctx.gizmo.setObjSelection(["obj-casa"]);
  assert.deepEqual(ctx.state.selectedObjectIds, [], "o pai não pode ser selecionado em edição");
  ctx.gizmo.setObjSelection(["obj-mesa"]);
  assert.deepEqual(ctx.state.selectedObjectIds, ["obj-mesa"]);
  ctx.gizmo.setObjSelection(["obj-mesa", "obj-casa"]);
  assert.deepEqual(ctx.state.selectedObjectIds, ["obj-mesa"], "o pai é filtrado do grupo");
  ctx.interiors.exitEditMode();
  ctx.gizmo.setObjSelection(["obj-casa"]);
  assert.deepEqual(ctx.state.selectedObjectIds, ["obj-casa"], "fora do modo, o pai seleciona normal");
});

test("editar: pickObject no chão do interior não devolve o pai; no filho, devolve o filho", () => {
  const ctx = makeEditCtx();
  withHouseAndChild(ctx);
  ctx.interiors.enterEditInterior("obj-casa");
  // Ponto no centro do pai, longe dos filhos (filhos estão no centro...
  // a mesa está no centro; usar um canto da pegada, sem filho).
  const empty = ctx.gizmo.pickObject(
    { x: 100, y: 100 },
    { lng: CX + 0.00006, lat: CY + 0.00006 },
  );
  assert.equal(empty, null, "clique no chão vazio do interior não seleciona o pai");
  const onChild = ctx.gizmo.pickObject(
    { x: 100, y: 100 },
    { lng: CX, lat: CY },
  );
  assert.equal(onChild && onChild.id, "obj-mesa");
});

test("editar: buildGizmo não cria alças para o pai em edição; para o filho, cria", () => {
  const ctx = makeEditCtx();
  withHouseAndChild(ctx);
  ctx.interiors.enterEditInterior("obj-casa");
  ctx.state.selectedObjectId = "obj-casa";
  ctx.state.selectedObjectIds = ["obj-casa"];
  ctx.gizmo.buildGizmo();
  assert.equal(ctx.gizmo._debug.gizmo.length, 0, "sem alças no pai travado");
  ctx.gizmo.setObjSelection(["obj-mesa"]);
  assert.ok(ctx.gizmo._debug.gizmo.length > 0, "filho tem gizmo");
  assert.equal(ctx.gizmo._debug.gizmoId, "obj-mesa");
});

test("editar: finishBoxSelect dentro do interior em edição seleciona os filhos, nunca o pai", () => {
  const ctx = makeEditCtx();
  withHouseAndChild(ctx);
  ctx.interiors.enterEditInterior("obj-casa");
  ctx.build.setDrawMode("select");
  // Shift + arrastar no vazio abre a caixa (a mesa e a cadeira
  // estão perto do centro; a caixa cobre o mapa inteiro do fake).
  ctx.build.beginDraw({
    originalEvent: { button: 0, shiftKey: true, clientX: 1400, clientY: 2100 },
    point: { x: 10, y: 10 },
    lngLat: { lng: CX + 0.0002, lat: CY + 0.0002 },
  });
  ctx.build.updateBoxSelect({ originalEvent: { clientX: 1500, clientY: 2250 } });
  ctx.build.finishBoxSelect();
  assert.ok(ctx.state.selectedObjectIds.includes("obj-mesa"), "filho na caixa");
  assert.ok(ctx.state.selectedObjectIds.includes("obj-cadeira"), "filho na caixa");
  assert.ok(!ctx.state.selectedObjectIds.includes("obj-casa"), "o pai nunca entra na caixa em edição");
});

test("editar: deleteObject recusa apagar o pai em edição (e o pai continua lá)", () => {
  const ctx = makeEditCtx();
  withHouseAndChild(ctx);
  ctx.interiors.enterEditInterior("obj-casa");
  ctx.build.deleteObject("obj-casa");
  assert.ok(ctx.state.drawings.some((d) => d.id === "obj-casa"), "pai intacto");
  assert.equal(ctx.interiors.isInside(), true);
  assert.ok(ctx.calls.notify.some(([m]) => /pai|interior/i.test(m)), "avisa o motivo");
  // O filho continua apagável em edição.
  ctx.build.deleteObject("obj-mesa");
  assert.ok(!ctx.state.drawings[0].children.some((c) => c.id === "obj-mesa"));
});

// ---------------------------------------------------------------------------
// Esc em dois níveis + botões
// ---------------------------------------------------------------------------

test("editar: 1º Esc sai só do modo (fica dentro); 2º Esc sai do interior", () => {
  const ctx = makeEditCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house }, 0));
  ctx.interiors.enterEditInterior("obj-casa");
  assert.equal(ctx.build.handleBuildKey({ key: "Escape" }), true);
  assert.equal(ctx.interiors.isEditingInterior(), false);
  assert.equal(ctx.interiors.isInside(), true);
  assert.equal(ctx.build.handleBuildKey({ key: "Escape" }), true);
  assert.equal(ctx.interiors.isInside(), false);
});

test("editar: mapa3d.html tem os botões do modo e build.js os liga; CSS dá alvo ~44px", () => {
  const html = read("mapa3d.html");
  assert.ok(html.includes('id="btn-edit-interior"'), "falta #btn-edit-interior no painel");
  assert.ok(html.includes('id="btn-exit-edit-interior"'), "falta #btn-exit-edit-interior na barra");
  const buildSrc = read("src/ui/build.js");
  assert.ok(buildSrc.includes("btn-edit-interior"), "build não liga o botão Editar interior");
  assert.ok(buildSrc.includes("btn-exit-edit-interior"), "build não liga o botão Concluir edição");
  const css = read("mapa3d.css");
  assert.ok(css.includes("btn-edit-interior") || css.includes("btn-exit-edit-interior"), "falta regra de alvo ~44px nos botões do modo");
});

// ---------------------------------------------------------------------------
// Veículo como filho (PR 55: entra guardado no interior)
// ---------------------------------------------------------------------------

test("editar: veículo entra como filho do interior (addChild + placePointObject)", () => {
  const ctx = makeEditCtx();
  ctx.state.drawings.push(sanitizeObject({ ...house }, 0));
  const res = addChildToParent(ctx.state, "obj-casa", car, { sanitizeObject, maxObjects: MAX_OBJECTS });
  assert.equal(res.ok, true, "carro guardado no interior");
  assert.equal(ctx.state.drawings[0].children[0].type, "car");
  assert.ok(Number.isFinite(ctx.state.drawings[0].children[0].lx), "posição relativa ao pai (lx)");
  // Pela construção: clicar com o carro lá dentro cria outro filho.
  ctx.interiors.enterEditInterior("obj-casa");
  ctx.build.placePointObject("bike", { lng: CX, lat: CY });
  assert.equal(ctx.state.drawings[0].children.length, 2);
  assert.equal(ctx.state.drawings[0].children[1].type, "bike");
  // E a mesa continua entrando como filha, igual a antes.
  ctx.build.placePointObject("mesa", { lng: CX, lat: CY });
  assert.equal(ctx.state.drawings[0].children.length, 3);
  assert.equal(ctx.state.drawings[0].children[2].type, "mesa");
});

// ---------------------------------------------------------------------------
// Fiação no nível do app (createApp real)
// ---------------------------------------------------------------------------

function mountAppWithHouse() {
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
    drawings: [house],
    exploredRLE: [],
    settings: {},
  };
  storage.setItem("jojo_vtt_fontes_ipiranga_v2", JSON.stringify(payload));
  app.bootstrap();
  if (app.runtime.map && !app.runtime.mapLoaded) app.runtime.map.fire("load");
  return { app, doc, win };
}

test("fiação: app.hooks tem isEditingInterior; clicar em Editar interior entra em edição", () => {
  const { app, doc } = mountAppWithHouse();
  assert.equal(typeof app.hooks.isEditingInterior, "function", "hooks.isEditingInterior não ligado no main.js");
  app.gizmo.selectObject("obj-casa");
  assert.equal(doc.getElementById("btn-edit-interior").hidden, false, "botão Editar visível para o pai selecionado");
  doc.getElementById("btn-edit-interior").click();
  assert.equal(app.interiors.isEditingInterior(), true);
  assert.equal(app.state.selectedObjectId, null);
  doc.getElementById("btn-exit-edit-interior").click();
  assert.equal(app.interiors.isEditingInterior(), false);
  assert.equal(app.interiors.isInside(), true);
});

test("fiação: entrar pelo hook (caminho do sync/câmera) NUNCA entra em edição", () => {
  const { app } = mountAppWithHouse();
  const res = app.hooks.enterInterior("obj-casa");
  assert.equal(res.ok, true);
  assert.equal(app.interiors.isEditingInterior(), false, "a aba dos jogadores não pode cair em modo de edição");
});
