/**
 * Xandre — tests/chrome.test.mjs
 * PR 6 (Interface geral + Eventos — seção 11 de `mapa3d.js`)
 *
 * Testes Node sem dependências (`node --test`). Cobre `showToast`
 * (2800 ms / fade 0,25 s / remoção 260 ms), `setStatus`,
 * `applyToolUI` / `applyViewModeUI` / `applyLayersUI` /
 * `applySidebarUI`, `renderTokenList` e `openConfirm` — todos
 * contra o original, com documento e mapa falsos (ver
 * `tests/fakes.mjs`, PR 5 + PR 6).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { makeCtx, token } from "./fakes.mjs";
import {
  createToasts,
  TOAST_HIDE_MS,
  TOAST_FADE_MS,
  TOAST_REMOVE_MS,
} from "../src/ui/toasts.js";
import { createDialogs } from "../src/ui/dialogs.js";
import { createChrome } from "../src/ui/status.js";

// ---------------------------------------------------------------------------
// toasts
// ---------------------------------------------------------------------------

test("constantes de tempo do toast são as do original", () => {
  assert.equal(TOAST_HIDE_MS, 2800);
  assert.equal(TOAST_FADE_MS, 250);
  assert.equal(TOAST_REMOVE_MS, 260);
});

test("showToast: cria a div, some após 2800 ms com fade e é removida 260 ms depois", () => {
  const ctx = makeCtx();
  const queue = [];
  const toasts = createToasts({
    hooks: {
      ...ctx.hooks,
      setTimeout: (fn) => {
        queue.push(fn);
        return queue.length;
      },
    },
  });
  toasts.showToast("Mapa inteiro revelado.", "ok");
  const box = ctx.doc.getElementById("toasts");
  assert.equal(box.children.length, 1);
  const el = box.children[0];
  assert.equal(el.className, "toast ok");
  assert.equal(el.textContent, "Mapa inteiro revelado.");
  assert.equal(queue.length, 1);
  queue[0](); // 2800 ms: começa o fade
  assert.equal(el.style.transition, "opacity 0.25s");
  assert.equal(el.style.opacity, "0");
  assert.equal(queue.length, 2);
  queue[1](); // +260 ms: remove
  assert.equal(el.removed, true);
});

test("showToast: sem variante, a classe é 'toast ' (verbatim)", () => {
  const ctx = makeCtx();
  ctx.toasts.showToast("Oi");
  const el = ctx.doc.getElementById("toasts").children[0];
  assert.equal(el.className, "toast ");
});

test("showToast: sem documento, não faz nada em vez de lançar", () => {
  const toasts = createToasts({ hooks: {} });
  assert.doesNotThrow(() => toasts.showToast("Oi", "ok"));
});

// ---------------------------------------------------------------------------
// status
// ---------------------------------------------------------------------------

test("setStatus: escreve na linha de status", () => {
  const ctx = makeCtx();
  ctx.chrome.setStatus("Pronto.");
  assert.equal(ctx.doc.getElementById("status-line").textContent, "Pronto.");
});

function toolButtons(ctx) {
  const move = ctx.doc.getElementById("tool-move");
  move.dataset.tool = "move";
  const reveal = ctx.doc.getElementById("tool-reveal");
  reveal.dataset.tool = "reveal";
  ctx.doc.toolSegButtons = [move, reveal];
  const b1 = ctx.doc.getElementById("brush-1");
  b1.dataset.brush = "1";
  const b3 = ctx.doc.getElementById("brush-3");
  b3.dataset.brush = "3";
  const b6 = ctx.doc.getElementById("brush-6");
  b6.dataset.brush = "6";
  ctx.doc.brushButtons = [b1, b3, b6];
  return { move, reveal, b1, b3, b6 };
}

test("applyToolUI: marca a ferramenta ativa, mostra a caixa do pincel só em reveal/hide", () => {
  const ctx = makeCtx();
  const { move, reveal, b1, b3 } = toolButtons(ctx);
  ctx.state.activeTool = "reveal";
  ctx.state.brushRadius = 3;
  ctx.chrome.applyToolUI();
  assert.equal(reveal.attributes["aria-pressed"], "true");
  assert.equal(move.attributes["aria-pressed"], "false");
  assert.equal(ctx.doc.getElementById("brush-box").hidden, false);
  assert.equal(b3.attributes["aria-pressed"], "true");
  assert.equal(b1.attributes["aria-pressed"], "false");

  ctx.state.activeTool = "move";
  ctx.chrome.applyToolUI();
  assert.equal(ctx.doc.getElementById("brush-box").hidden, true);
  assert.equal(move.attributes["aria-pressed"], "true");
});

test("applyViewModeUI: jogador tem névoa 0.99, ícone de olho e rótulo; mestre, 0.48 e coroa", () => {
  const ctx = makeCtx();
  ctx.state.tokens = [token("t1")];
  ctx.map.layers.add("fog-layer");
  ctx.state.viewMode = "player";
  ctx.chrome.applyViewModeUI();
  assert.equal(ctx.doc.getElementById("view-label").textContent, "Visão dos jogadores");
  assert.match(ctx.doc.getElementById("view-icon").innerHTML, /#i-eye/);
  assert.equal(
    ctx.doc.getElementById("btn-view-mode").classList.contains("is-player"),
    true,
  );
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0.99);
  assert.match(ctx.doc.getElementById("token-list").innerHTML, /Token t1/);

  ctx.state.viewMode = "gm";
  ctx.chrome.applyViewModeUI();
  assert.equal(ctx.doc.getElementById("view-label").textContent, "Visão do mestre");
  assert.match(ctx.doc.getElementById("view-icon").innerHTML, /#i-crown/);
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0.48);
});

test("applyLayersUI: sincroniza os checkboxes e a visibilidade das camadas no mapa", () => {
  const ctx = makeCtx();
  for (const id of ["trees-trunks", "trees-canopy-lower", "trees-canopy-upper", "grid-lines"])
    ctx.map.layers.add(id);
  ctx.state.showTrees = false;
  ctx.state.showGrid = true;
  ctx.state.showPins = false;
  ctx.state.snapToGrid = false;
  ctx.chrome.applyLayersUI();
  assert.equal(ctx.doc.getElementById("chk-trees").checked, false);
  assert.equal(ctx.doc.getElementById("chk-grid").checked, true);
  assert.equal(ctx.doc.getElementById("chk-pins").checked, false);
  assert.equal(ctx.doc.getElementById("chk-snap-grid").checked, false);
  assert.equal(ctx.map.layout["trees-trunks"].visibility, "none");
  assert.equal(ctx.map.layout["grid-lines"].visibility, "visible");

  ctx.state.showTrees = true;
  ctx.state.showGrid = false;
  ctx.chrome.applyLayersUI();
  assert.equal(ctx.map.layout["trees-trunks"].visibility, "visible");
  assert.equal(ctx.map.layout["grid-lines"].visibility, "none");
});

test("applySidebarUI: alterna sb-open e sidebar-light no body", () => {
  const ctx = makeCtx();
  ctx.state.sidebarOpen = true;
  ctx.state.lightSidebar = true;
  ctx.chrome.applySidebarUI();
  assert.equal(ctx.doc.body.classList.contains("sb-open"), true);
  assert.equal(ctx.doc.body.classList.contains("sidebar-light"), true);
  ctx.state.sidebarOpen = false;
  ctx.state.lightSidebar = false;
  ctx.chrome.applySidebarUI();
  assert.equal(ctx.doc.body.classList.contains("sb-open"), false);
  assert.equal(ctx.doc.body.classList.contains("sidebar-light"), false);
});

// ---------------------------------------------------------------------------
// token-list
// ---------------------------------------------------------------------------

test("renderTokenList: vazio mostra o placeholder e zera o contador", () => {
  const ctx = makeCtx();
  ctx.state.tokens = [];
  ctx.tokenList.renderTokenList();
  assert.match(
    ctx.doc.getElementById("token-list").innerHTML,
    /Nenhum token ainda\. Crie o primeiro acima\./,
  );
  assert.equal(ctx.doc.getElementById("token-count").textContent, "");
});

test("renderTokenList: jogador com stand, inimigo na névoa, no carro e selecionado", () => {
  const ctx = makeCtx();
  const a = token("t1", { name: "Jotaro", stand: "Star Platinum", range: 50, vision: 3 });
  const b = token("t2", { name: "Inimigo", type: "enemy", col: 200, row: 200 });
  const c = token("t3", { name: "NoCarro", inCar: "car-1" });
  ctx.state.tokens = [a, b, c];
  ctx.state.selectedTokenIds = ["t1"];
  ctx.state.selectedTokenId = "t1";
  ctx.tokenList.renderTokenList();
  const html = ctx.doc.getElementById("token-list").innerHTML;
  assert.equal(ctx.doc.getElementById("token-count").textContent, "3");
  assert.match(html, /Jotaro/);
  assert.match(html, /Star Platinum/);
  assert.match(html, /50 m/);
  assert.match(html, /visão 3/);
  assert.match(html, /inimigo/);
  assert.match(html, /Na névoa/); // inimigo em célula não explorada
  assert.match(html, /No carro/);
  assert.match(html, /class="item selected"/);
  assert.match(html, /data-token="t1"/);
  assert.match(html, /data-token="t2"/);
});

test("renderTokenList: no modo jogador, o inimigo na névoa some da lista", () => {
  const ctx = makeCtx();
  ctx.state.tokens = [
    token("t1", { name: "Jogador" }),
    token("t2", { name: "Inimigo", type: "enemy", col: 200, row: 200 }),
  ];
  ctx.state.viewMode = "player";
  ctx.tokenList.renderTokenList();
  const html = ctx.doc.getElementById("token-list").innerHTML;
  assert.match(html, /Jogador/);
  assert.doesNotMatch(html, /Inimigo/);
});

test("renderTokenList: avatar é a imagem quando há, senão a inicial", () => {
  const ctx = makeCtx();
  ctx.state.tokens = [
    token("t1", { name: "ComFoto", image: "https://x/y.png" }),
    token("t2", { name: "SemFoto" }),
  ];
  ctx.tokenList.renderTokenList();
  const html = ctx.doc.getElementById("token-list").innerHTML;
  assert.match(html, /<img src="https:\/\/x\/y\.png"/);
  assert.match(html, />S</); // inicial de "SemFoto"
});

// ---------------------------------------------------------------------------
// dialogs
// ---------------------------------------------------------------------------

test("openConfirm: preenche o diálogo, mostra o extra e guarda o callback", () => {
  const ctx = makeCtx();
  let got = null;
  ctx.dialogs.openConfirm({
    title: "Excluir token",
    message: 'Remover "Jotaro" do mapa?',
    confirmText: "Excluir",
    showExtra: true,
    onConfirm: (keep) => {
      got = keep;
    },
  });
  assert.equal(ctx.doc.getElementById("cf-title").textContent, "Excluir token");
  assert.equal(ctx.doc.getElementById("cf-message").textContent, 'Remover "Jotaro" do mapa?');
  assert.equal(ctx.doc.getElementById("cf-ok").textContent, "Excluir");
  assert.equal(ctx.doc.getElementById("cf-extra").hidden, false);
  assert.equal(ctx.doc.getElementById("cf-extra-chk").checked, true);
  assert.equal(ctx.doc.getElementById("dlg-confirm").open, true);
  assert.equal(typeof ctx.runtime.confirmCallback, "function");

  ctx.doc.getElementById("cf-extra-chk").checked = false;
  ctx.dialogs.confirmDialogOk();
  assert.equal(got, false);
  assert.equal(ctx.runtime.confirmCallback, null);
  assert.equal(ctx.doc.getElementById("dlg-confirm").open, false);
});

test("openConfirm: sem showExtra, o extra fica escondido; texto padrão é 'Confirmar'", () => {
  const ctx = makeCtx();
  ctx.dialogs.openConfirm({ title: "T", message: "M", onConfirm: () => {} });
  assert.equal(ctx.doc.getElementById("cf-ok").textContent, "Confirmar");
  assert.equal(ctx.doc.getElementById("cf-extra").hidden, true);
});

test("confirmDialogOk: sem callback, só fecha sem lançar", () => {
  const ctx = makeCtx();
  assert.doesNotThrow(() => ctx.dialogs.confirmDialogOk());
});

test("createChrome sem state lança; createDialogs sem documento não lança ao abrir", () => {
  assert.throws(() => createChrome({}), /state é obrigatório/);
  const dialogs = createDialogs({ runtime: {} });
  assert.doesNotThrow(() =>
    dialogs.openConfirm({ title: "T", message: "M", onConfirm: () => {} }),
  );
});
