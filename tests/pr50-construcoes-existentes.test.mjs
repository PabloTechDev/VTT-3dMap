/**
 * Xandre — tests/pr50-construcoes-existentes.test.mjs
 * PR 50: lista de construções existentes agrupada, seleção
 * múltipla, edição em massa (excluir/cor/tamanho/altura),
 * substituir em massa e fiação no HTML/main.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeCtx, rectObj, token } from "./fakes.mjs";
import { flattenExisting, groupExisting } from "../src/ui/build.js";

const pole = (id, over = {}) =>
  rectObj(id, { type: "pole", hx: 0.36, hy: 0.36, height: 9, color: "#333333", faulty: false, ...over });

function ctxWith(drawings) {
  const ctx = makeCtx();
  ctx.state.drawings = drawings;
  ctx.state.history = [];
  ctx.state.future = [];
  return ctx;
}

test("PR50: agrupamento por tipo com contagem, filhos incluídos, busca sem acento", () => {
  const drawings = [
    pole("p1"), pole("p2"),
    rectObj("casa", { type: "sobrado", children: [rectObj("mesa1", { type: "mesa" })] }),
    rectObj("bus", { type: "ponto-de-onibus" }),
  ];
  assert.equal(flattenExisting(drawings).length, 5);
  const groups = groupExisting(drawings);
  assert.equal(groups.find((g) => g.type === "pole").items.length, 2);
  assert.equal(groups.find((g) => g.type === "mesa").items[0].parent.id, "casa");
  assert.deepEqual(groupExisting(drawings, "onibus").map((g) => g.type), ["ponto-de-onibus"]);
  assert.deepEqual(groupExisting(drawings, "poste").map((g) => g.type), ["pole"]);
});

test("PR50: excluir em massa confirma, um undo só, persist uma vez", () => {
  const ctx = ctxWith([pole("p1"), pole("p2"), rectObj("r1")]);
  ctx.state.selectedObjectIds = ["p1", "p2"];
  let asked = "";
  ctx.hooks.confirm = (m) => { asked = m; return true; };
  const persistBefore = ctx.calls.persist;
  const res = ctx.build.bulkDelete();
  assert.equal(res.removed, 2);
  assert.match(asked, /Excluir 2 construções/);
  assert.deepEqual(ctx.state.drawings.map((d) => d.id), ["r1"]);
  assert.equal(ctx.calls.persist - persistBefore, 1);
  assert.equal(ctx.state.history.length, 1);
  ctx.tokens.undoMove();
  assert.equal(ctx.state.drawings.length, 3);
});

test("PR50: excluir cancelado não muda nada; pai com filhos leva tudo sem órfão", () => {
  const ctx = ctxWith([rectObj("casa", { type: "sobrado", children: [rectObj("m", { type: "mesa" })] })]);
  ctx.state.selectedObjectIds = ["casa", "m"];
  ctx.hooks.confirm = () => false;
  assert.equal(ctx.build.bulkDelete().cancelled, true);
  assert.equal(ctx.state.drawings.length, 1);
  ctx.hooks.confirm = () => true;
  assert.equal(ctx.build.bulkDelete().removed, 2);
  assert.equal(ctx.state.drawings.length, 0);
});

test("PR50: cor/tamanho/altura em massa só onde aplicável, undo único cada", () => {
  const car = rectObj("car", { type: "car", hx: 2.3, hy: 1, height: 1.5, scale: 1 });
  const ctx = ctxWith([rectObj("r1"), car, pole("p1")]);
  ctx.state.selectedObjectIds = ["r1", "car", "p1"];
  assert.equal(ctx.build.bulkColor("#ff0000").changed, 3);
  assert.ok(ctx.state.drawings.every((d) => d.color === "#ff0000"));
  assert.equal(ctx.build.bulkScale(2).changed, 3);
  assert.equal(ctx.state.drawings[0].hx, 20);
  assert.equal(ctx.state.drawings[1].scale, 2);
  assert.equal(ctx.build.bulkHeight(20).changed, 2); // veículo fora
  assert.equal(ctx.state.drawings[0].height, 20);
  assert.notEqual(ctx.state.drawings[1].height, 20);
  assert.equal(ctx.state.drawings[2].hx, 20 * 0.04); // poste: raio segue altura
  assert.equal(ctx.state.history.length, 3);
});

test("PR50: substituir vários preserva posição/rotação/cor/footprint, undo único", () => {
  const ctx = ctxWith([
    rectObj("b1", { cx: -46.62, cy: -23.65, rot: 0.5, hx: 12, hy: 9, height: 15, color: "#aabbcc" }),
    rectObj("b2", { cx: -46.61, cy: -23.66, rot: -0.3, hx: 10, hy: 10, height: 12, color: "#112233" }),
  ]);
  ctx.state.selectedObjectIds = ["b1", "b2"];
  let asked = "";
  ctx.hooks.confirm = (m) => { asked = m; return true; };
  const res = ctx.build.replaceSelected("sobrado");
  assert.equal(res.replaced, 2);
  assert.match(asked, /Substituir 2 construções por Sobrado/);
  const [a, b] = ctx.state.drawings;
  assert.equal(a.type, "sobrado");
  assert.equal(a.cx, -46.62); assert.equal(a.rot, 0.5);
  assert.equal(a.hx, 12); assert.equal(a.height, 15); assert.equal(a.color, "#aabbcc");
  assert.equal(b.rot, -0.3);
  assert.equal(ctx.state.history.length, 1);
  ctx.tokens.undoMove();
  assert.ok(ctx.state.drawings.every((d) => d.type === "rect"));
});

test("PR50: substituir bloqueia interior/veículo ocupado/portal ocupado; igual não quebra", () => {
  const ctx = ctxWith([
    rectObj("casa", { type: "sobrado", children: [rectObj("m", { type: "mesa" })] }),
    rectObj("car", { type: "car", hx: 2.3, hy: 1, scale: 1 }),
    rectObj("portal", { type: "portal-interdimensional", hx: 4.5, hy: 4.5 }),
    pole("p1"),
  ]);
  ctx.state.tokens = [token("t1", { inCar: "car" }), token("t2", { inPortal: "portal" })];
  ctx.state.selectedObjectIds = ["casa", "car", "portal", "p1"];
  ctx.hooks.confirm = () => true;
  const res = ctx.build.replaceSelected("loja");
  assert.equal(res.replaced, 1);
  assert.equal(res.blocked.length, 3);
  assert.equal(ctx.state.drawings.find((d) => d.id === "p1").type, "loja");
  assert.equal(ctx.state.drawings.find((d) => d.id === "casa").type, "sobrado");
  // destino igual à origem: nada muda, sem histórico novo
  ctx.state.selectedObjectIds = ["p1"];
  const hist = ctx.state.history.length;
  assert.equal(ctx.build.replaceSelected("loja").replaced, 0);
  assert.equal(ctx.state.history.length, hist);
});

test("PR50: cancelar substituição armada não muda nada; postes antigos viram novos", () => {
  const ctx = ctxWith([pole("old1"), pole("old2")]);
  ctx.state.selectedObjectIds = ["old1", "old2"];
  assert.equal(ctx.build.armReplace(), true);
  assert.equal(ctx.build._replaceArmed(), true);
  assert.equal(ctx.build.cancelReplace(), true);
  assert.ok(ctx.state.drawings.every((d) => d.type === "pole"));
  ctx.hooks.confirm = () => true;
  assert.equal(ctx.build.replaceSelected("pole").replaced, 0); // já é poste
  assert.equal(ctx.build.replaceSelected("semaforo").replaced, 2);
  assert.ok(ctx.state.drawings.every((d) => d.type === "semaforo"));
});

test("PR50: localizar voa a câmera e seleciona; render lista agrupado com contagem", () => {
  const ctx = ctxWith([pole("p1"), pole("p2")]);
  assert.equal(ctx.build.locateExisting("p2"), true);
  assert.deepEqual(ctx.state.selectedObjectIds, ["p2"]);
  ctx.build.renderExisting();
  const list = ctx.getEl("existing-list");
  assert.match(list.innerHTML, /× 2/);
  assert.match(list.innerHTML, /data-existing-type="pole"/);
});

test("PR50: HTML tem a seção e o main não expõe ao jogador (bootstrap separado)", () => {
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  for (const id of ["existing-opts", "existing-search", "existing-list", "btn-existing-all",
    "btn-existing-delete", "btn-existing-replace", "btn-existing-color"])
    assert.ok(html.includes(`id="${id}"`), id);
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  assert.match(main, /createBuild\(\{ state, geo, runtime, drawings, poles, vehicles, portal, gizmo, store, interiors, hooks \}\)/);
  assert.match(main, /if \(env\.playersMode\) \{\s*bootstrapPlayers\(\);/);
});
