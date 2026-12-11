/**
 * Xandre — tests/history-undo.test.mjs (PR 24)
 *
 * Desfazer Ctrl+Z — estruturas (e a convivência com o
 * histórico de tokens do PR 4). Testes Node sem dependências
 * (`node --test`). Cobrem:
 * 1. `history.js` puro: snapshot de desenhos (criar some,
 *    refazer volta), no-op não empilha nem limpa o redo,
 *    limite de 20 somando os dois tipos, pilha mista token +
 *    desenho em ordem LIFO, poda da seleção, hooks chamados,
 *    snapshot sem apelido, pilha vazia não lança.
 * 2. `build.js` (mesa real): criar, mover (A→B, Ctrl+Z volta
 *    para A), apagar (um e vários), duplicar, forma e muro —
 *    cada um com desfazer e refazer; clique puro não empilha.
 * 3. `gizmo.js` (mesa real): redimensionar (borda e altura) e
 *    girar (roda) entram no histórico e o desfazer restaura.
 * 4. `events.js`: Ctrl+Z desfaz, Ctrl+Shift+Z e Ctrl+Y
 *    refazem, Ctrl+Z dentro de input NÃO desfaz o mapa, sem
 *    nada selecionado o Ctrl+Z funciona, e o botão
 *    `#btn-undo` habilita/desabilita.
 * 5. Interiores (PR 21): criar/apagar filho dentro do
 *    interior desfaz e refaz; desfazer a criação do pai aberto
 *    fecha o interior (a sessão não vale mais).
 * 6. Fim a fim (`createApp`, como o `main.test.mjs`): no
 *    bootstrap do mestre, criar + Ctrl+Z no teclado some a
 *    estrutura e Ctrl+Shift+Z traz de volta — prova a fiação
 *    do `main.js` (os hooks chegam à instância do `tokens`).
 *
 * O que NÃO está aqui (documentado em `docs/PR24.md`): edição
 * pelos campos do painel (cor, altura, rotação, etc.),
 * criar/apagar token e desfazer de câmera/seleção.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createStore, createMemoryStorage } from "../src/core/store.js";
import { sanitizeObject } from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS } from "../src/entities/specs.js";
import { createInteriors } from "../src/entities/interiors.js";
import {
  HISTORY_LIMIT,
  cloneDrawings,
  pushDrawingsHistory,
  applyDrawingsAction,
  updateHistoryButtons,
  createHistory,
} from "../src/core/history.js";
import { createApp } from "../src/main.js";
import {
  makeCtx,
  mapEvent,
  rectObj,
  token,
  FakeDocument,
  FakeWindow,
  FakeBroadcastChannel,
  FakeMapLibre,
  FakeMarker,
} from "./fakes.mjs";

const CX = -46.62, CY = -23.6575;

function pureState() {
  const region = getRegion("diadema");
  return createState(region, {});
}

function house(id = "obj-casa", over = {}) {
  return {
    id, type: "hut", cx: CX, cy: CY, hx: 7.5, hy: 7.5,
    rot: 0, fx: 1, fy: 1, height: 5, color: "#8a5a33", ...over,
  };
}

// ---------------------------------------------------------------------------
// 1. history.js puro
// ---------------------------------------------------------------------------

test("history: pushDrawingsHistory empilha before/after; undo some o criado, redo traz de volta", () => {
  const state = pureState();
  const calls = [];
  const hooks = {
    validateInterior: () => calls.push("validate"),
    refreshDrawings: () => calls.push("drawings"),
    refreshSelection: () => calls.push("selection"),
    updatePoleLighting: () => calls.push("poles"),
    persistState: () => calls.push("persist"),
  };
  const before = cloneDrawings(state.drawings);
  state.drawings.push(house());
  assert.equal(pushDrawingsHistory(state, before, hooks), true);
  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].kind, "drawings");
  assert.deepEqual(state.history[0].before, []);
  assert.equal(state.history[0].after.length, 1);

  const hist = createHistory({ state, hooks });
  hist.undoMove();
  assert.deepEqual(state.drawings, []);
  assert.equal(state.redo.length, 1);
  assert.deepEqual(calls, ["validate", "drawings", "selection", "poles", "persist"]);
  hist.redoMove();
  assert.equal(state.drawings.length, 1);
  assert.equal(state.drawings[0].id, "obj-casa");
  assert.equal(state.history.length, 1);
  assert.equal(state.redo.length, 0);
});

test("history: pushDrawingsHistory sem mudança não empilha e NÃO limpa o redo", () => {
  const state = pureState();
  state.drawings.push(house());
  const hist = createHistory({ state, hooks: {} });
  const before = cloneDrawings(state.drawings);
  hist.undoMove(); // nada para desfazer: sem efeito
  assert.equal(state.history.length, 0);
  // Empilha uma ação de verdade, desfaz (vai para o redo) e
  // tenta empilhar um no-op: o redo sobrevive.
  pushDrawingsHistory(state, [], {});
  assert.equal(state.history.length, 1);
  hist.undoMove();
  assert.equal(state.redo.length, 1);
  assert.equal(pushDrawingsHistory(state, cloneDrawings(state.drawings), {}), false);
  assert.equal(state.history.length, 0);
  assert.equal(state.redo.length, 1); // o no-op não limpou o redo
  hist.redoMove();
  assert.equal(state.drawings.length, 1);
});

test("history: limite de 20 soma os dois tipos; a 21ª descarta a mais antiga", () => {
  const state = pureState();
  const hist = createHistory({ state, hooks: {} });
  for (let i = 0; i < 11; i++) {
    state.tokens.push(token(`t${i}`, { col: i, row: i }));
    hist.pushHistory({ id: `t${i}`, from: { col: i, row: i }, to: { col: i + 1, row: i } });
  }
  for (let i = 0; i < 11; i++) {
    const before = cloneDrawings(state.drawings);
    state.drawings.push(house(`obj-${i}`));
    pushDrawingsHistory(state, before, {});
  }
  assert.equal(state.history.length, HISTORY_LIMIT);
  assert.equal(state.history[0].id, "t2"); // as 2 mais antigas caíram
  assert.equal(state.history.at(-1).kind, "drawings");
});

test("history: pilha mista desfaz em ordem LIFO — desenho, depois token", () => {
  const state = pureState();
  state.tokens.push(token("t1", { col: 10, row: 10 }));
  const hist = createHistory({ state, hooks: {} });
  hist.pushHistory({ id: "t1", from: { col: 10, row: 10 }, to: { col: 11, row: 10 } });
  state.tokens[0].col = 11;
  const before = cloneDrawings(state.drawings);
  state.drawings.push(house());
  pushDrawingsHistory(state, before, {});
  assert.equal(state.history.length, 2);
  hist.undoMove(); // desenho some
  assert.deepEqual(state.drawings, []);
  assert.equal(state.tokens[0].col, 11); // o token ainda não voltou
  hist.undoMove(); // token volta
  assert.equal(state.tokens[0].col, 10);
  hist.redoMove();
  assert.equal(state.tokens[0].col, 11);
  hist.redoMove();
  assert.equal(state.drawings.length, 1);
});

test("history: applyDrawingsAction poda a seleção para os ids que ainda existem", () => {
  const state = pureState();
  state.drawings.push(house(), rectObj("obj-outra"));
  state.selectedObjectIds = ["obj-casa", "obj-outra", "obj-fantasma"];
  state.selectedObjectId = "obj-fantasma";
  const action = {
    kind: "drawings",
    before: [house()],
    after: cloneDrawings(state.drawings),
  };
  applyDrawingsAction(state, action, true, {});
  assert.deepEqual(state.selectedObjectIds, ["obj-casa"]);
  assert.equal(state.selectedObjectId, "obj-casa");
  // Sem mais nada selecionável, o primário vira null.
  state.selectedObjectIds = ["obj-casa"];
  state.selectedObjectId = "obj-casa";
  applyDrawingsAction(state, { kind: "drawings", before: [], after: [house()] }, true, {});
  assert.deepEqual(state.selectedObjectIds, []);
  assert.equal(state.selectedObjectId, null);
});

test("history: o snapshot guardado não vira apelido do estado vivo", () => {
  const state = pureState();
  const before = cloneDrawings(state.drawings);
  state.drawings.push(house());
  pushDrawingsHistory(state, before, {});
  // Mutar o estado vivo depois do push não pode reescrever o
  // `after` guardado — senão o refazer restauraria o mutado.
  state.drawings[0].cx = -1;
  state.drawings[0].hx = 99;
  const hist = createHistory({ state, hooks: {} });
  hist.undoMove();
  hist.redoMove();
  assert.equal(state.drawings[0].cx, CX);
  assert.equal(state.drawings[0].hx, 7.5);
});

test("history: undo/redo com pilha vazia não lança; undo de filho restaura os children", () => {
  const state = pureState();
  const hist = createHistory({ state, hooks: {} });
  assert.doesNotThrow(() => { hist.undoMove(); hist.redoMove(); });
  const withChild = {
    ...house(),
    children: [{ id: "obj-mesa", type: "rect", cx: CX, cy: CY, hx: 1, hy: 0.6, rot: 0, fx: 1, fy: 1, height: 1, color: "#6b4a2f" }],
  };
  const before = cloneDrawings(state.drawings);
  state.drawings.push(withChild);
  pushDrawingsHistory(state, before, {});
  hist.undoMove();
  assert.deepEqual(state.drawings, []);
  hist.redoMove();
  assert.equal(state.drawings[0].children.length, 1);
  assert.equal(state.drawings[0].children[0].id, "obj-mesa");
});

// ---------------------------------------------------------------------------
// 2. build.js — criar, mover, apagar, duplicar, forma, muro
// ---------------------------------------------------------------------------

function undo(ctx) { ctx.tokens.undoMove(); }
function redo(ctx) { ctx.tokens.redoMove(); }
function drawing(ctx, id) { return ctx.state.drawings.find((d) => d.id === id); }

test("build: placePointObject + Ctrl+Z some; refazer traz de volta", () => {
  const ctx = makeCtx();
  ctx.build.placePointObject("rect", { lng: CX, lat: CY });
  assert.equal(ctx.state.drawings.length, 1);
  assert.equal(ctx.state.history.length, 1);
  undo(ctx);
  assert.deepEqual(ctx.state.drawings, []);
  redo(ctx);
  assert.equal(ctx.state.drawings.length, 1);
  assert.equal(ctx.state.drawings[0].type, "rect");
});

test("build: mover A→B + Ctrl+Z volta ao ponto A (o caso do Pablo)", () => {
  const ctx = makeCtx();
  const { state, build, gizmo } = ctx;
  const a = rectObj("a");
  const b = rectObj("b", { cx: -46.615 });
  state.drawings.push(a, b);
  gizmo.setObjSelection(["a", "b"]);
  build.setDrawMode("select");
  const down = mapEvent({ point: { x: 145, y: 215 }, lngLat: { lng: CX, lat: CY } });
  assert.equal(build.beginDraw(down), true);
  build.updateDraw(mapEvent({ point: { x: 155, y: 215 }, lngLat: { lng: -46.6199, lat: CY } }));
  assert.ok(Math.abs(drawing(ctx, "a").cx - -46.6199) < 1e-9); // ponto B
  assert.ok(Math.abs(drawing(ctx, "b").cx - -46.6149) < 1e-9);
  build.finishDraw(mapEvent({}));
  assert.equal(state.history.length, 1);
  // Ctrl+Z pelo teclado (o atalho do PR 24), sem nada de token.
  ctx.events.bindEvents();
  ctx.fakeWindow.fire("keydown", { key: "z", ctrlKey: true, preventDefault() {} });
  assert.ok(Math.abs(drawing(ctx, "a").cx - CX) < 1e-9); // ponto A
  assert.ok(Math.abs(drawing(ctx, "b").cx - -46.615) < 1e-9);
  // Refazer volta ao ponto B.
  ctx.fakeWindow.fire("keydown", { key: "z", ctrlKey: true, shiftKey: true, preventDefault() {} });
  assert.ok(Math.abs(drawing(ctx, "a").cx - -46.6199) < 1e-9);
});

test("build: clique puro (sem arrasto) não empilha nada", () => {
  const ctx = makeCtx();
  const { state, build, gizmo } = ctx;
  state.drawings.push(rectObj("a"));
  gizmo.selectObject("a");
  build.setDrawMode("select");
  const down = mapEvent({ point: { x: 145, y: 215 }, lngLat: { lng: CX, lat: CY } });
  assert.equal(build.beginDraw(down), true);
  build.finishDraw(mapEvent({})); // sem updateDraw: clique
  assert.equal(state.history.length, 0);
  assert.equal(state.redo.length, 0);
});

test("build: apagar + desfazer volta; apagar várias é UMA ação", () => {
  const ctx = makeCtx();
  const { state, build, gizmo } = ctx;
  state.drawings.push(rectObj("a"), rectObj("b", { cx: -46.615 }));
  build.deleteObject("a");
  assert.equal(state.drawings.length, 1);
  assert.equal(state.history.length, 1);
  undo(ctx);
  assert.equal(state.drawings.length, 2);
  assert.ok(drawing(ctx, "a"));
  // Apagar as duas de uma vez: uma entrada só no histórico
  // (a pilha tinha 0 — o desfazer anterior esvaziou — e o lote
  // empilha 1; o redo que sobrava é limpo pelo push novo).
  gizmo.setObjSelection(["a", "b"]);
  build.deleteSelectedObjects();
  assert.equal(state.drawings.length, 0);
  assert.equal(state.history.length, 1);
  assert.equal(state.redo.length, 0);
  undo(ctx);
  assert.equal(state.drawings.length, 2);
  redo(ctx);
  assert.equal(state.drawings.length, 0);
});

test("build: duplicar + desfazer apaga as cópias; forma e muro + desfazer somem", () => {
  const ctx = makeCtx();
  const { state, build, gizmo } = ctx;
  state.drawings.push(rectObj("a"));
  gizmo.selectObject("a");
  build.duplicateSelected();
  assert.equal(state.drawings.length, 2);
  assert.equal(state.history.length, 1);
  undo(ctx);
  assert.equal(state.drawings.length, 1);
  assert.ok(drawing(ctx, "a"));

  // Forma arrastada.
  build.setDrawMode("rect");
  build.beginDraw(mapEvent({ lngLat: { lng: CX, lat: CY } }));
  build.finishDraw(mapEvent({ lngLat: { lng: -46.619, lat: -23.6565 } }));
  assert.equal(state.drawings.length, 2);
  undo(ctx);
  assert.equal(state.drawings.length, 1);

  // Muro.
  build.setDrawMode("wall");
  build.beginDraw(mapEvent({ lngLat: { lng: CX, lat: CY } }));
  build.updateDraw(mapEvent({ lngLat: { lng: -46.619, lat: CY } }));
  build.finishDraw(mapEvent({ lngLat: { lng: -46.618, lat: CY } }));
  assert.equal(state.drawings.length, 2);
  assert.equal(state.drawings[1].type, "wall");
  undo(ctx);
  assert.equal(state.drawings.length, 1);
});

// ---------------------------------------------------------------------------
// 3. gizmo.js — redimensionar e girar
// ---------------------------------------------------------------------------

test("gizmo: arrastar a borda + desfazer restaura hx e centro; altura + desfazer restaura", () => {
  const ctx = makeCtx();
  const { state, gizmo, map } = ctx;
  map.pitch = 55;
  const d = rectObj("a", { hx: 10, hy: 8, height: 12 });
  state.drawings.push(d);
  gizmo.selectObject("a");
  const edge = gizmo._debug.gizmo.find((g) => g.kind === "edge" && g.axis === "x" && g.side === 1);
  const cen = map.project([d.cx, d.cy]);
  edge.el.fire("pointerdown", { button: 0, clientX: cen.x, clientY: cen.y, pointerId: 1, preventDefault() {}, stopPropagation() {} });
  edge.el.fire("pointermove", { clientX: cen.x + 10, clientY: cen.y, pointerId: 1 });
  assert.ok(drawing(ctx, "a").hx > 10);
  edge.el.fire("pointerup", {});
  assert.equal(state.history.length, 1);
  undo(ctx);
  assert.equal(drawing(ctx, "a").hx, 10);
  assert.equal(drawing(ctx, "a").cx, CX);

  // Altura.
  const height = gizmo._debug.gizmo.find((g) => g.kind === "height");
  const hEl = height.el;
  hEl.fire("pointerdown", { button: 0, clientX: cen.x, clientY: cen.y, pointerId: 2, preventDefault() {}, stopPropagation() {} });
  hEl.fire("pointermove", { clientX: cen.x, clientY: cen.y - 20, pointerId: 2 });
  assert.ok(drawing(ctx, "a").height > 12);
  hEl.fire("pointerup", {});
  // A pilha tinha 0 (o desfazer da borda esvaziou) — a altura empilha 1.
  assert.equal(state.history.length, 1);
  undo(ctx);
  assert.equal(drawing(ctx, "a").height, 12);
});

test("gizmo: girar pela roda + desfazer restaura o ângulo; clique na roda sem giro não empilha", () => {
  const ctx = makeCtx();
  const { state, gizmo, doc, map } = ctx;
  const d = rectObj("a", { rot: 0 });
  state.drawings.push(d);
  gizmo.selectObject("a");
  gizmo.bindWheel();
  gizmo.openWheel();
  const hit = doc.getElementById("rw-hit");
  const cen = map.project([d.cx, d.cy]);
  hit.fire("pointerdown", { button: 0, clientX: cen.x + 10, clientY: cen.y, pointerId: 1, preventDefault() {}, stopPropagation() {} });
  hit.fire("pointermove", { clientX: cen.x, clientY: cen.y - 10, pointerId: 1 });
  assert.ok(Math.abs(drawing(ctx, "a").rot - Math.PI / 2) < 0.05);
  hit.fire("pointerup", {});
  assert.equal(state.history.length, 1);
  undo(ctx);
  assert.ok(Math.abs(drawing(ctx, "a").rot) < 1e-9);

  // Abrir a roda e soltar sem girar: nada muda, nada empilha
  // (a pilha tinha 0 — o desfazer anterior esvaziou — e fica 0).
  gizmo.openWheel();
  hit.fire("pointerdown", { button: 0, clientX: cen.x + 10, clientY: cen.y, pointerId: 1, preventDefault() {}, stopPropagation() {} });
  hit.fire("pointerup", {});
  assert.equal(state.history.length, 0);
});

// ---------------------------------------------------------------------------
// 4. events.js — atalhos de teclado e botões
// ---------------------------------------------------------------------------

function keyCtx() {
  const ctx = makeCtx();
  ctx.events.bindEvents();
  return ctx;
}

test("events: Ctrl+Z desfaz, Ctrl+Shift+Z e Ctrl+Y refazem; Ctrl+Z vazio não lança", () => {
  const ctx = keyCtx();
  const t = token("t1", { col: 10, row: 10 });
  ctx.state.tokens = [t];
  ctx.tokens.selectToken("t1");
  ctx.tokens.moveTokenToCell(t, 11, 10);
  assert.equal(t.col, 11);
  ctx.fakeWindow.fire("keydown", { key: "z", ctrlKey: true, preventDefault() {} });
  assert.equal(t.col, 10);
  ctx.fakeWindow.fire("keydown", { key: "y", ctrlKey: true, preventDefault() {} });
  assert.equal(t.col, 11);
  ctx.fakeWindow.fire("keydown", { key: "z", ctrlKey: true, preventDefault() {} });
  assert.equal(t.col, 10);
  ctx.fakeWindow.fire("keydown", { key: "Z", ctrlKey: true, shiftKey: true, preventDefault() {} });
  assert.equal(t.col, 11);
  // Pilha vazia: nada para desfazer, sem lançar.
  ctx.state.history = [];
  ctx.state.redo = [];
  assert.doesNotThrow(() =>
    ctx.fakeWindow.fire("keydown", { key: "z", ctrlKey: true, preventDefault() {} }),
  );
});

test("events: Ctrl+Z dentro de input NÃO desfaz o mapa (fica com o navegador)", () => {
  const ctx = keyCtx();
  const t = token("t1", { col: 10, row: 10 });
  ctx.state.tokens = [t];
  ctx.tokens.selectToken("t1");
  ctx.tokens.moveTokenToCell(t, 11, 10);
  assert.equal(t.col, 11);
  ctx.doc.activeElement = { tagName: "INPUT" };
  ctx.fakeWindow.fire("keydown", { key: "z", ctrlKey: true, preventDefault() {} });
  assert.equal(t.col, 11); // o mapa não desfez
  assert.equal(ctx.state.history.length, 1);
  ctx.doc.activeElement = { tagName: "TEXTAREA" };
  ctx.fakeWindow.fire("keydown", { key: "z", ctrlKey: true, shiftKey: true, preventDefault() {} });
  assert.equal(ctx.state.redo.length, 0); // nem refez
  ctx.doc.activeElement = null;
  ctx.fakeWindow.fire("keydown", { key: "z", ctrlKey: true, preventDefault() {} });
  assert.equal(t.col, 10); // fora do campo, desfaz normal
});

test("events: Ctrl+Z desfaz estrutura sem token selecionado; botões habilitam/desabilitam", () => {
  const ctx = keyCtx();
  const undoEl = ctx.doc.getElementById("btn-undo");
  const redoEl = ctx.doc.getElementById("btn-redo");
  // Sem `document` global (Node), o `updateHistoryButtons`
  // interno não acha os botões — o teste passa os elementos
  // explícitos, como o `tokens.test.mjs` já faz.
  const buttons = () => updateHistoryButtons(ctx.state, { undoEl, redoEl });
  buttons();
  assert.equal(undoEl.disabled, true);
  ctx.build.placePointObject("rect", { lng: CX, lat: CY });
  buttons();
  assert.equal(undoEl.disabled, false);
  assert.equal(redoEl.disabled, true);
  // Nenhum token selecionado — o Ctrl+Z ainda desfaz a estrutura.
  ctx.fakeWindow.fire("keydown", { key: "z", ctrlKey: true, preventDefault() {} });
  assert.deepEqual(ctx.state.drawings, []);
  buttons();
  assert.equal(undoEl.disabled, true);
  assert.equal(redoEl.disabled, false);
  undoEl.fire("click"); // sem nada: não lança
  redoEl.fire("click"); // refaz pelo botão
  assert.equal(ctx.state.drawings.length, 1);
});

// ---------------------------------------------------------------------------
// 5. Interiores (PR 21)
// ---------------------------------------------------------------------------

function makeInteriorUndoCtx() {
  const ctx = makeCtx();
  const { state, geo, region, runtime, hooks } = ctx;
  const interiors = createInteriors({
    state, geo, region, runtime,
    hooks: {
      ...hooks,
      refreshDrawings: () => ctx.drawings.refreshDrawings(),
      applyInteriorView: () => {},
      drawVisionFogSoon: () => {},
    },
    deps: { sanitizeObject, maxObjects: MAX_OBJECTS, drawings: ctx.drawings },
  });
  ctx.hooks.interiors = interiors;
  // O histórico com os hooks reais (o que o `main.js` delega):
  // redesenho, seleção, postes e validação do interior.
  const hist = createHistory({
    state,
    hooks: {
      refreshDrawings: () => ctx.drawings.refreshDrawings(),
      refreshSelection: () => {
        ctx.gizmo.setObjSelection(state.selectedObjectIds);
        ctx.gizmo.afterObjectsChange(state.drawings);
      },
      updatePoleLighting: () => ctx.poles.updatePoleLighting(),
      validateInterior: () => { if (!interiors.validateActive()) interiors.exitInterior(); },
      persistState: () => ctx.store.persistState(),
    },
  });
  return { ...ctx, interiors, hist };
}

test("interiores: criar filho dentro + desfazer some o filho; apagar filho + desfazer volta", () => {
  const ctx = makeInteriorUndoCtx();
  const { state, interiors, hist } = ctx;
  state.drawings.push(house());
  interiors.enterInterior("obj-casa");
  assert.equal(interiors.isInside(), true);
  ctx.build.placePointObject("rect", { lng: CX, lat: CY });
  assert.equal(state.drawings[0].children.length, 1);
  const childId = state.drawings[0].children[0].id;
  hist.undoMove();
  assert.ok(!state.drawings[0].children); // filho sumiu
  assert.equal(interiors.isInside(), true); // a sessão sobrevive
  hist.redoMove();
  assert.equal(state.drawings[0].children.length, 1);

  ctx.build.deleteObject(childId);
  assert.ok(!state.drawings[0].children);
  hist.undoMove();
  assert.equal(state.drawings[0].children.length, 1);
  assert.equal(state.drawings[0].children[0].id, childId);
});

test("interiores: desfazer a criação do pai aberto fecha o interior", () => {
  const ctx = makeInteriorUndoCtx();
  const { state, interiors, hist } = ctx;
  ctx.build.placePointObject("hut", { lng: CX, lat: CY });
  const parentId = state.drawings[0].id;
  interiors.enterInterior(parentId);
  assert.equal(interiors.isInside(), true);
  // O desfazer da criação do pai apaga o pai — a sessão não vale
  // mais e o interior fecha (câmera e seleção voltam, PR 21).
  hist.undoMove();
  assert.deepEqual(state.drawings, []);
  assert.equal(interiors.isInside(), false);
  hist.redoMove();
  assert.equal(state.drawings.length, 1);
  assert.equal(interiors.isInside(), false); // refazer não re-entra
});

// ---------------------------------------------------------------------------
// 6. Fim a fim — createApp + bootstrap do mestre
// ---------------------------------------------------------------------------

function makeAppCtx({ search = "", hooks = {} } = {}) {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const loc = { href: `http://localhost/mapa3d.html${search}`, search };
  const storage = createMemoryStorage();
  const ctx = {
    document: doc,
    window: win,
    location: loc,
    storage,
    search,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: () => 0,
    now: () => 1000,
    registerDomContentLoaded: false,
    hooks,
  };
  const app = createApp(ctx);
  return { app, doc, win, storage, ctx };
}

test("e2e: no app do mestre, criar + Ctrl+Z some e Ctrl+Shift+Z volta (fiação do main.js)", () => {
  const { app, win } = makeAppCtx();
  app.bootstrap();
  app.build.placePointObject("rect", { lng: CX, lat: CY });
  assert.equal(app.state.drawings.length, 1);
  assert.equal(app.state.history.length, 1);
  win.fire("keydown", { key: "z", ctrlKey: true, preventDefault() {} });
  assert.deepEqual(app.state.drawings, []);
  win.fire("keydown", { key: "z", ctrlKey: true, shiftKey: true, preventDefault() {} });
  assert.equal(app.state.drawings.length, 1);
  assert.equal(app.state.drawings[0].type, "rect");
});

test("e2e: na aba dos jogadores não há bindEvents — Ctrl+Z não existe lá", () => {
  const { app, win } = makeAppCtx({ search: "?view=players&local=1" });
  assert.equal(app.env.playersMode, true);
  app.bootstrapPlayers();
  // Os keydowns da aba são o da câmera (`playersKeys`) e o da
  // movimentação do personagem (PR 40, WASD/setas — ignora
  // modificadores); o `handleKeyDown` do mestre (Ctrl+Z)
  // nunca é ligado.
  assert.equal(win.listeners.keydown.length, 2);
  assert.ok(win.listeners.keydown.includes(app.camera.playersKeys));
  assert.doesNotThrow(() =>
    win.fire("keydown", { key: "z", ctrlKey: true, preventDefault() {} }),
  );
  assert.equal(app.state.history.length, 0);
});
