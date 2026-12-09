/**
 * Xandre — tests/events.test.mjs
 * PR 6 (Interface geral + Eventos — seção 12 de `mapa3d.js`)
 *
 * Testes Node sem dependências (`node --test`). Cobre `bindEvents`
 * (cada handler da seção 12, na ordem do original), `handleKeyDown`
 * (teclado global, atalhos, guardas de foco/diálogo), `exportSave` e
 * `importSaveFile` — contra o original, com documento, janela e
 * mapa falsos (ver `tests/fakes.mjs`, PR 5 + PR 6).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { makeCtx, token, rectObj, isCellFogged } from "./fakes.mjs";
import { createEvents } from "../src/ui/events.js";

/** Mesa com os registros de botões que `bindEvents` lê na ligação. */
function wiredCtx() {
  const ctx = makeCtx();
  const toolMove = ctx.doc.getElementById("tool-move");
  toolMove.dataset.tool = "move";
  const toolReveal = ctx.doc.getElementById("tool-reveal");
  toolReveal.dataset.tool = "reveal";
  ctx.doc.toolSegButtons = [toolMove, toolReveal];
  const brush6 = ctx.doc.getElementById("brush-6");
  brush6.dataset.brush = "6";
  ctx.doc.brushButtons = [brush6];
  const presetNight = ctx.doc.getElementById("preset-night");
  presetNight.dataset.light = "night";
  ctx.doc.lightPresetButtons = [presetNight];
  const closeBtn = ctx.doc.getElementById("dlg-close");
  const dlg = ctx.doc.getElementById("dlg-confirm");
  closeBtn._label = dlg;
  ctx.doc.dialogCloseButtons = [closeBtn];
  ctx.events.bindEvents();
  return { ...ctx, toolMove, toolReveal, brush6, presetNight, closeBtn, dlg };
}

const el = (ctx, id) => ctx.doc.getElementById(id);

// ---------------------------------------------------------------------------
// sidebar / minimapa / checkboxes
// ---------------------------------------------------------------------------

test("btn-sidebar: alterna sidebarOpen e a classe sb-open no body", () => {
  const ctx = wiredCtx();
  const before = ctx.state.sidebarOpen;
  el(ctx, "btn-sidebar").fire("click");
  assert.equal(ctx.state.sidebarOpen, !before);
  assert.equal(ctx.doc.body.classList.contains("sb-open"), !before);
  el(ctx, "btn-sidebar").fire("click");
  assert.equal(ctx.state.sidebarOpen, before);
});

test("minimap: clique centraliza o mapa com easeTo de 550 ms", () => {
  const ctx = wiredCtx();
  el(ctx, "minimap").fire("click", { clientX: 400, clientY: 300 });
  assert.equal(ctx.map.easeToCalls.length, 1);
  const call = ctx.map.easeToCalls[0];
  assert.equal(call.duration, 550);
  // clique no meio do minimapa (400/800, 300/600) → meio dos limites da região
  const b = ctx.geo.bounds;
  assert.equal(call.center[0], b.west + 0.5 * (b.east - b.west));
  assert.equal(call.center[1], b.south + 0.5 * (b.north - b.south));
});

test("chk-wind / chk-shadows: mudam o estado, aplicam luz e salvam", () => {
  const ctx = wiredCtx();
  const persistBefore = ctx.calls.persist;
  el(ctx, "chk-wind").checked = true;
  el(ctx, "chk-wind").fire("change");
  assert.equal(ctx.state.wind, true);
  assert.equal(ctx.calls.persist, persistBefore + 1);

  el(ctx, "chk-shadows").checked = true;
  el(ctx, "chk-shadows").fire("change");
  assert.equal(ctx.state.shadows, true);
  assert.notEqual(ctx.map.light, null);
});

test("light-preset: muda o preset de luz e salva", () => {
  const ctx = wiredCtx();
  ctx.presetNight.fire("click");
  assert.equal(ctx.state.lightPreset, "night");
  assert.equal(ctx.calls.persist, 1);
});

test("light-preset: trocar o horário recalcula a névoa da visão do jogador (PR 22)", () => {
  const ctx = wiredCtx();
  ctx.state.viewMode = "player";
  ctx.state.tokens = [token("t1", { type: "player", col: 100, row: 100, vision: 3 })];
  ctx.state.explored[ctx.geo.cellIndex(110, 100)] = 1; // 10 células: visível de dia
  ctx.fog.refreshFog();
  assert.equal(
    isCellFogged(ctx.map.getSource("fog-source").data, ctx.geo, 110, 100),
    false,
  ); // dia (FOV 20): vê
  ctx.presetNight.fire("click");
  assert.equal(ctx.state.lightPreset, "night");
  assert.equal(
    isCellFogged(ctx.map.getSource("fog-source").data, ctx.geo, 110, 100),
    true,
  ); // noite (FOV 4): a célula fecha junto com o horário, sem andar
});

test("chk-trees / chk-grid / chk-pins / chk-snap-grid: sincronizam camadas e salvam", () => {
  const ctx = wiredCtx();
  for (const id of ["trees-trunks", "trees-canopy-lower", "trees-canopy-upper", "grid-lines"])
    ctx.map.layers.add(id);
  el(ctx, "chk-trees").checked = false;
  el(ctx, "chk-trees").fire("change");
  assert.equal(ctx.state.showTrees, false);
  assert.equal(ctx.map.layout["trees-trunks"].visibility, "none");
  el(ctx, "chk-grid").checked = false;
  el(ctx, "chk-grid").fire("change");
  assert.equal(ctx.state.showGrid, false);
  assert.equal(ctx.calls.persist, 2);
});

// ---------------------------------------------------------------------------
// ferramentas / visão / iniciativa
// ---------------------------------------------------------------------------

test("tool-seg: escolhe a ferramenta e mostra a caixa do pincel em reveal", () => {
  const ctx = wiredCtx();
  ctx.toolReveal.fire("click");
  assert.equal(ctx.state.activeTool, "reveal");
  assert.equal(el(ctx, "brush-box").hidden, false);
  ctx.toolMove.fire("click");
  assert.equal(ctx.state.activeTool, "move");
  assert.equal(el(ctx, "brush-box").hidden, true);
});

test("brush-box: muda o raio do pincel e salva", () => {
  const ctx = wiredCtx();
  ctx.brush6.fire("click");
  assert.equal(ctx.state.brushRadius, 6);
  assert.equal(ctx.calls.persist, 1);
});

test("btn-view-mode: alterna mestre/jogador e avisa", () => {
  const ctx = wiredCtx();
  el(ctx, "btn-view-mode").fire("click");
  assert.equal(ctx.state.viewMode, "player");
  assert.match(ctx.calls.notify[0][0], /Visão dos jogadores/);
  el(ctx, "btn-view-mode").fire("click");
  assert.equal(ctx.state.viewMode, "gm");
  assert.match(ctx.calls.notify[1][0], /Visão do mestre/);
});

test("btn-next-turn: avança o turno; sem iniciativa, não faz nada", () => {
  const ctx = wiredCtx();
  // a lista é reconstruída a partir dos tokens; sem eles, some
  ctx.state.tokens = [
    token("a", { name: "A", color: "#fff" }),
    token("b", { name: "B", color: "#000" }),
  ];
  ctx.state.initiative = [
    { id: "a", name: "A", color: "#fff", score: 10 },
    { id: "b", name: "B", color: "#000", score: 5 },
  ];
  ctx.state.initiativeTurn = 0;
  el(ctx, "btn-next-turn").fire("click");
  assert.equal(ctx.state.initiativeTurn, 1);
  assert.equal(ctx.calls.persist, 1);
  ctx.state.initiative = [];
  ctx.state.tokens = [];
  el(ctx, "btn-next-turn").fire("click");
  assert.equal(ctx.state.initiativeTurn, 1);
});

test("initiative-list: trocar o placar reordena e salva", () => {
  const ctx = wiredCtx();
  ctx.state.tokens = [
    token("a", { name: "A", color: "#fff" }),
    token("b", { name: "B", color: "#000" }),
  ];
  ctx.state.initiative = [
    { id: "a", name: "A", color: "#fff", score: 10 },
    { id: "b", name: "B", color: "#000", score: 5 },
  ];
  el(ctx, "initiative-list").fire("change", {
    target: {
      matches: (s) => s === "[data-init-score]",
      dataset: { initScore: "a" },
      value: "12",
    },
  });
  assert.equal(ctx.state.initiative[0].score, 12);
  assert.equal(ctx.calls.persist, 1);
});

test("btn-undo / btn-redo: desfaz e refaz o movimento do token", () => {
  const ctx = wiredCtx();
  const t = token("t1");
  ctx.state.tokens = [t];
  ctx.tokens.moveTokenToCell(t, 11, 10);
  assert.equal(t.col, 11);
  el(ctx, "btn-undo").fire("click");
  assert.equal(t.col, 10);
  assert.equal(t.row, 10);
  el(ctx, "btn-redo").fire("click");
  assert.equal(t.col, 11);
});

// ---------------------------------------------------------------------------
// tokens: diálogo, lista, imagem
// ---------------------------------------------------------------------------

test("btn-new-token abre o diálogo; tk-type ajusta a visão (inimigo 0, jogador 3)", () => {
  const ctx = wiredCtx();
  el(ctx, "btn-new-token").fire("click");
  assert.notEqual(ctx.runtime.tokenDraft, null);
  assert.equal(ctx.runtime.tokenDraft.id, null);

  const type = el(ctx, "tk-type");
  type.value = "enemy";
  type.fire("change");
  assert.equal(el(ctx, "tk-vision").value, "0");
  type.value = "player";
  type.fire("change");
  assert.equal(el(ctx, "tk-vision").value, "3");
});

test("tk-url: digitar a URL atualiza o rascunho e a prévia", () => {
  const ctx = wiredCtx();
  el(ctx, "btn-new-token").fire("click");
  const url = el(ctx, "tk-url");
  url.value = "https://img/x.png";
  url.fire("input");
  assert.equal(ctx.runtime.tokenDraft.image, "https://img/x.png");
});

test("btn-tk-clear: limpa a imagem do rascunho e os campos", () => {
  const ctx = wiredCtx();
  el(ctx, "btn-new-token").fire("click");
  ctx.runtime.tokenDraft.image = "https://img/x.png";
  el(ctx, "tk-url").value = "https://img/x.png";
  el(ctx, "btn-tk-clear").fire("click");
  assert.equal(ctx.runtime.tokenDraft.image, "");
  assert.equal(el(ctx, "tk-url").value, "");
  assert.equal(el(ctx, "tk-file").value, "");
});

test("tk-file: arquivo válido vira data URL no rascunho", async () => {
  const ctx = wiredCtx();
  el(ctx, "btn-new-token").fire("click");
  class StubReader {
    readAsDataURL() {
      this.result = "data:image/png;base64,AAAA";
      if (this.onload) this.onload();
    }
  }
  class StubImage {
    constructor() { this.width = 200; this.height = 100; }
    set src(v) { this._src = v; if (this.onload) this.onload(); }
    get src() { return this._src; }
  }
  ctx.hooks.FileReader = StubReader;
  ctx.hooks.Image = StubImage;
  ctx.hooks.createCanvas = () => ({
    width: 0, height: 0,
    getContext: () => ({ drawImage() {} }),
    toDataURL: () => "data:image/png;base64,resized",
  });
  const file = el(ctx, "tk-file");
  file.files = [{ name: "foto.png" }];
  file.fire("change");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(ctx.runtime.tokenDraft.image, "data:image/png;base64,resized");
});

test("token-list: clique seleciona; focus voa até o token; delete confirma e remove", () => {
  const ctx = wiredCtx();
  const t = token("t1");
  ctx.state.tokens = [t];
  const item = { dataset: { token: "t1" } };
  const list = el(ctx, "token-list");

  list.fire("click", {
    target: { closest: (s) => (s === "[data-token]" ? item : null), shiftKey: false },
    shiftKey: false,
  });
  assert.equal(ctx.state.selectedTokenId, "t1");

  const actFocus = { dataset: { act: "focus" }, closest: () => item };
  list.fire("click", {
    target: { closest: (s) => (s === "[data-act]" ? actFocus : s === "[data-token]" ? item : null) },
    stopPropagation() {},
  });
  assert.equal(ctx.map.flyToCalls.length, 1);
  assert.equal(ctx.map.flyToCalls[0].zoom, 18.5);
  assert.equal(ctx.map.flyToCalls[0].duration, 800);

  const actDelete = { dataset: { act: "delete" }, closest: () => item };
  list.fire("click", {
    target: { closest: (s) => (s === "[data-act]" ? actDelete : s === "[data-token]" ? item : null) },
    stopPropagation() {},
  });
  assert.equal(el(ctx, "cf-title").textContent, "Excluir token");
  ctx.dialogs.confirmDialogOk();
  assert.equal(ctx.state.tokens.length, 0);
});

test("token-list: edit abre o diálogo com o token", () => {
  const ctx = wiredCtx();
  ctx.state.tokens = [token("t1")];
  const item = { dataset: { token: "t1" } };
  const actEdit = { dataset: { act: "edit" }, closest: () => item };
  el(ctx, "token-list").fire("click", {
    target: { closest: (s) => (s === "[data-act]" ? actEdit : s === "[data-token]" ? item : null) },
    stopPropagation() {},
  });
  assert.equal(ctx.runtime.tokenDraft.id, "t1");
});

// ---------------------------------------------------------------------------
// pins / névoa
// ---------------------------------------------------------------------------

test("pin-list: clique voa até o pin; edit abre o diálogo do pin", () => {
  const ctx = wiredCtx();
  ctx.state.pins = [{
    id: "p1", name: "P", icon: "pin", color: "#d9ab3a",
    coords: [-46.62, -23.6575], gmOnly: false, desc: "",
  }];
  const item = { dataset: { pin: "p1" } };
  const list = el(ctx, "pin-list");
  list.fire("click", {
    target: { closest: (s) => (s === "[data-pin]" ? item : null) },
  });
  assert.equal(ctx.map.flyToCalls.length, 1);
  assert.deepEqual(ctx.map.flyToCalls[0].center, [-46.62, -23.6575]);
  assert.equal(ctx.map.flyToCalls[0].zoom, 17);
  assert.equal(ctx.map.flyToCalls[0].duration, 700);

  const actEdit = { dataset: { act: "edit" }, closest: () => item };
  list.fire("click", {
    target: { closest: (s) => (s === "[data-act]" ? actEdit : s === "[data-pin]" ? item : null) },
    stopPropagation() {},
  });
  assert.equal(ctx.runtime.pinDraft.id, "p1");
});

test("btn-reveal-all: revela o mapa inteiro e avisa", () => {
  const ctx = wiredCtx();
  ctx.state.explored.fill(0);
  el(ctx, "btn-reveal-all").fire("click");
  assert.equal(ctx.state.explored[0], 1);
  assert.equal(ctx.state.explored[ctx.state.explored.length - 1], 1);
  assert.match(ctx.calls.notify[0][0], /Mapa inteiro revelado/);
});

test("btn-reset-fog: confirma e zera a névoa; com o extra, mantém o entorno dos jogadores", () => {
  const ctx = wiredCtx();
  ctx.state.tokens = [token("t1", { col: 10, row: 10, vision: 3, type: "player" })];
  ctx.state.explored.fill(1);
  el(ctx, "btn-reset-fog").fire("click");
  assert.equal(el(ctx, "cf-title").textContent, "Resetar névoa");
  el(ctx, "cf-extra-chk").checked = true;
  ctx.dialogs.confirmDialogOk();
  assert.equal(ctx.fog.isCellExplored(10, 10), true);
  assert.equal(ctx.fog.isCellExplored(200, 200), false);
  assert.match(ctx.calls.notify[0][0], /Névoa resetada/);
});

test("chk-snap-grid: soltar/prender tokens limpa freeCoords e avisa", () => {
  const ctx = wiredCtx();
  const t = token("t1", { freeCoords: [1, 2] });
  ctx.state.tokens = [t];
  ctx.state.snapToGrid = true;
  const chk = el(ctx, "chk-snap-grid");
  // soltar: as coordenadas livres são MANTIDAS (o original só limpa ao prender)
  chk.checked = false;
  chk.fire("change");
  assert.equal(ctx.state.snapToGrid, false);
  assert.deepEqual(t.freeCoords, [1, 2]);
  assert.match(ctx.calls.notify[0][0], /Tokens livres: arraste-os ou clique no mapa\./);
  // prender: limpa as coordenadas livres
  chk.checked = true;
  chk.fire("change");
  assert.equal(ctx.state.snapToGrid, true);
  assert.equal(t.freeCoords, null);
  assert.match(ctx.calls.notify[1][0], /Tokens presos ao centro do grid\./);
});

// ---------------------------------------------------------------------------
// câmera / export / import / diálogo
// ---------------------------------------------------------------------------

test("câmera: 3D, 2D, norte, reset e o slider de pitch", () => {
  const ctx = wiredCtx();
  el(ctx, "btn-cam-3d").fire("click");
  assert.deepEqual(ctx.map.easeToCalls[0], { pitch: 58, bearing: -15, duration: 600 });
  el(ctx, "btn-cam-2d").fire("click");
  assert.deepEqual(ctx.map.easeToCalls[1], { pitch: 0, bearing: 0, duration: 600 });
  el(ctx, "btn-cam-north").fire("click");
  assert.deepEqual(ctx.map.easeToCalls[2], { bearing: 0, duration: 500 });
  el(ctx, "btn-cam-reset").fire("click");
  assert.equal(ctx.map.flyToCalls[0].duration, 850);
  assert.equal(ctx.map.flyToCalls[0].zoom, ctx.region.initialView.zoom);

  const rng = el(ctx, "rng-pitch");
  rng.value = "30";
  rng.fire("input");
  assert.deepEqual(ctx.map.setPitchCalls, [30]);
});

test("btn-export: baixa o save em JSON com o nome do original", () => {
  const ctx = wiredCtx();
  el(ctx, "btn-export").fire("click");
  assert.match(ctx.calls.notify[0][0], /Save exportado/);
  const a = ctx.doc.body.children.find((c) => c.tagName === "A");
  assert.ok(a, "link de download criado");
  assert.match(a.download, /^jojo-vtt-save-.*\.json$/);
  assert.equal(a._clicked, 1);
  assert.equal(a.removed, true);
});

test("btn-import / inp-import: JSON válido é aplicado e avisa; inválido, não", () => {
  const ctx = wiredCtx();
  class StubReader {
    readAsText(file) {
      this.result = file._text;
      if (this.onload) this.onload();
    }
  }
  ctx.hooks.FileReader = StubReader;

  const payload = ctx.store.buildSavePayload();
  payload.tokens = [token("imp1", { name: "Importado" })];
  ctx.state.tokens = [];
  const input = el(ctx, "inp-import");
  input.files = [{ _text: JSON.stringify(payload) }];
  input.fire("change");
  assert.equal(ctx.state.tokens.length, 1);
  assert.equal(ctx.state.tokens[0].id, "imp1");
  assert.equal(ctx.calls.notify.at(-1)[0], "Save importado.");

  input.files = [{ _text: "{não-json" }];
  input.fire("change");
  // PR 16: a mensagem genérica virou "Importação falhou: <motivo real>".
  assert.match(ctx.calls.notify.at(-1)[0], /Importação falhou:/);
  assert.equal(ctx.state.tokens.length, 1); // o estado não mudou
});

test("btn-import: limpa o input e abre o seletor de arquivo", () => {
  const ctx = wiredCtx();
  const input = el(ctx, "inp-import");
  input.value = "save.json";
  el(ctx, "btn-import").fire("click");
  assert.equal(input.value, "");
  assert.equal(input._clicked, 1);
});

test("inp-import: sem arquivo, não faz nada", () => {
  const ctx = wiredCtx();
  const input = el(ctx, "inp-import");
  input.files = [];
  assert.doesNotThrow(() => input.fire("change"));
});

test("cf-ok: executa o callback do diálogo aberto", () => {
  const ctx = wiredCtx();
  ctx.state.explored.fill(1);
  el(ctx, "btn-reset-fog").fire("click");
  el(ctx, "cf-ok").fire("click");
  assert.equal(ctx.state.explored[0], 0);
});

test("dialog [data-close]: fecha o diálogo mais próximo", () => {
  const ctx = wiredCtx();
  ctx.closeBtn.fire("click");
  assert.equal(ctx.dlg._closed, 1);
});

test("bindCamEvents / bindVisionFogEvents / bindOnlineEvents: hooks chamados na ligação", () => {
  const ctx = makeCtx();
  const called = [];
  ctx.hooks.bindCamEvents = () => called.push("cam");
  ctx.hooks.bindVisionFogEvents = () => called.push("vision");
  ctx.hooks.bindOnlineEvents = () => called.push("online");
  ctx.events.bindEvents();
  assert.deepEqual(called, ["cam", "vision", "online"]);
});

// ---------------------------------------------------------------------------
// teclado global
// ---------------------------------------------------------------------------

function keydownCtx() {
  const ctx = wiredCtx();
  ctx.state.tokens = [token("t1", { col: 10, row: 10 })];
  ctx.tokens.selectToken("t1");
  return ctx;
}

test("keydown: W move o token selecionado para o norte; S volta", () => {
  const ctx = keydownCtx();
  const t = ctx.state.tokens[0];
  const before = ctx.calls.persist;
  ctx.fakeWindow.fire("keydown", { key: "w", preventDefault() {} });
  assert.equal(t.row, 11);
  assert.equal(t.col, 10);
  assert.ok(ctx.calls.persist > before);
  ctx.fakeWindow.fire("keydown", { key: "s", preventDefault() {} });
  assert.equal(t.row, 10);
  ctx.fakeWindow.fire("keydown", { key: "ArrowUp", preventDefault() {} });
  assert.equal(t.row, 11);
});

test("keydown: não move quando digitando em input nem com diálogo aberto", () => {
  const ctx = keydownCtx();
  const t = ctx.state.tokens[0];
  ctx.doc.activeElement = { tagName: "INPUT" };
  ctx.fakeWindow.fire("keydown", { key: "w", preventDefault() {} });
  assert.equal(t.row, 10);
  ctx.doc.activeElement = null;
  ctx.doc.openDialog = ctx.doc.getElementById("dlg-confirm");
  ctx.fakeWindow.fire("keydown", { key: "w", preventDefault() {} });
  assert.equal(t.row, 10);
});

test("keydown: token no carro não anda pelo teclado; WASD vai para o carro selecionado", () => {
  const ctx = keydownCtx();
  const t = ctx.state.tokens[0];
  t.inCar = "car-1";
  ctx.fakeWindow.fire("keydown", { key: "w", preventDefault() {} });
  assert.equal(t.row, 10);
  assert.match(ctx.calls.notify.at(-1)[0], /Esse token está no carro/);

  // Carro selecionado: a tecla vai para a direção, não para o token.
  t.inCar = null;
  const car = rectObj("car-1", { type: "car", cx: -46.62, cy: -23.6575, rot: 0 });
  ctx.state.drawings = [car];
  ctx.gizmo.selectObject("car-1");
  ctx.fakeWindow.fire("keydown", { key: "w", preventDefault() {} });
  assert.equal(ctx.vehicles._debug.driveKeys.has("w"), true);
  assert.equal(t.row, 10); // o token não andou
  ctx.vehicles.stopDrive(); // cancela o raf da direção
});

test("keydown: Escape cancela o placing do pin", () => {
  const ctx = wiredCtx();
  ctx.state.placing = true;
  ctx.fakeWindow.fire("keydown", { key: "Escape", preventDefault() {} });
  assert.equal(ctx.state.placing, false);
});

test("keydown: Escape sem placing e sem seleção não faz nada", () => {
  const ctx = wiredCtx();
  assert.doesNotThrow(() =>
    ctx.fakeWindow.fire("keydown", { key: "Escape", preventDefault() {} }),
  );
});

// ---------------------------------------------------------------------------
// factories
// ---------------------------------------------------------------------------

test("createEvents sem state/geo lança; bindEvents sem documento não lança", () => {
  assert.throws(() => createEvents({}), /state e geo são obrigatórios/);
  const ctx = makeCtx();
  const ev = createEvents({
    state: ctx.state,
    geo: ctx.geo,
    runtime: ctx.runtime,
    hooks: {},
  });
  assert.doesNotThrow(() => ev.bindEvents());
});
