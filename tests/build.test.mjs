/**
 * Xandre — tests/build.test.mjs (PR 5)
 *
 * Testes da UI de construção: makeShape / makeWallObj / wallLenM
 * (puros), placePointObject, delete/duplicate, modos de desenho,
 * atalhos e bindBuildEvents — com a mesa real montada por
 * tests/fakes.mjs. Sem dependências, sem DOM real.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { makeCtx, mapEvent, rectObj, token, FakeEl } from "./fakes.mjs";
import { makeShape, makeWallObj, wallLenM } from "../src/ui/build.js";
import { OBJ_COLOR, OBJ_DEF_H, MAX_OBJECTS } from "../src/entities/specs.js";

const A = [-46.62, -23.6575];
const B = [-46.619, -23.6565]; // ~98 m E, ~111 m N de A

test("makeShape retângulo: centro, meias-medidas e altura 12", () => {
  const o = makeShape("rect", A, B, false, 0, { newObjId: () => "id-1" });
  assert.equal(o.id, "id-1");
  assert.equal(o.type, "rect");
  assert.equal(o.height, 12);
  assert.equal(o.color, OBJ_COLOR.rect);
  assert.ok(Math.abs(o.cx - (A[0] + B[0]) / 2) < 1e-12);
  assert.ok(Math.abs(o.cy - (A[1] + B[1]) / 2) < 1e-12);
  assert.ok(o.hx > 40 && o.hx < 60); // metade de ~98 m
  assert.ok(o.hy > 50 && o.hy < 60); // metade de ~111 m
  assert.equal(o.fx, 1);
  assert.equal(o.fy, 1);
});

test("makeShape retângulo com giro 90°: eixos da tela, não do mapa", () => {
  const o = makeShape("rect", A, B, false, Math.PI / 2, { newObjId: () => "id-2" });
  // Com rot = 90°, u = dym e v = -dxm: hx/hy trocam de lugar.
  assert.ok(Math.abs(o.hx - 55.5) < 2);
  assert.ok(Math.abs(o.hy - 51) < 2);
});

test("makeShape círculo: hx == hy == distância; prédio: altura 24 e seed", () => {
  const c = makeShape("circle", A, B, false, 0, { newObjId: () => "id-3" });
  assert.ok(Math.abs(c.hx - c.hy) < 1e-9);
  assert.ok(Math.abs(c.hx - Math.hypot(98, 111)) < 5);
  const b = makeShape("building", A, B, false, 0, { newObjId: () => "id-4", random: () => 0.5 });
  assert.equal(b.height, 24);
  assert.equal(b.seed, Math.floor(0.5 * 4294967295));
  const p = makeShape("rect", A, B, true, 0, { newObjId: () => "nunca" });
  assert.equal(p.id, "preview");
});

test("makeWallObj + wallLenM: pontos em metros locais, centro na caixa", () => {
  const path = [[-46.62, -23.6575], [-46.619, -23.6575]]; // ~98 m para leste
  const len = wallLenM(path);
  assert.ok(len > 90 && len < 105);
  const w = makeWallObj(path, false, { newObjId: () => "wall-1" });
  assert.equal(w.type, "wall");
  assert.equal(w.height, OBJ_DEF_H.wall);
  assert.equal(w.w, 1.2);
  assert.equal(w.alpha, 0);
  assert.ok(Math.abs(w.cx - (-46.6195)) < 1e-9);
  assert.deepEqual(w.pts[0], [w.pts[0][0], 0]);
  assert.ok(Math.abs(w.pts[1][0] - w.pts[0][0] - len) < 1);
  assert.ok(w.hx >= 0.75 && w.hy >= 0.75); // MIN_HALF
  assert.equal(wallLenM([A]), 0);
});

test("placePointObject: rocha, poste e carro com as regras do original", () => {
  const ctx = makeCtx();
  const { state, build } = ctx;
  state.poleFaulty = true;
  state.vehLights = true;
  build.placePointObject("rock", { lng: -46.62, lat: -23.6575 });
  const rock = state.drawings[0];
  assert.equal(rock.type, "rock");
  assert.equal(rock.hx, 4);
  assert.equal(rock.hy, 4);
  assert.ok(Number.isInteger(rock.seed));
  build.placePointObject("pole", { lng: -46.621, lat: -23.6575 });
  const pole = state.drawings[1];
  assert.equal(pole.faulty, true);
  assert.ok(Math.abs(pole.hx - 9 * 0.04) < 1e-9); // poleRadius(9 m) = 0,36
  build.placePointObject("car", { lng: -46.622, lat: -23.6575 });
  const car = state.drawings[2];
  assert.equal(car.hx, 2.3);
  assert.equal(car.hy, 1);
  assert.equal(car.lights, true);
  assert.equal(state.selectedObjectId, car.id); // placePointObject seleciona
  assert.ok(ctx.calls.persist >= 3);
});

test("placePointObject: no limite MAX_OBJECTS, avisa e não coloca", () => {
  const ctx = makeCtx();
  const { state, build } = ctx;
  for (let i = 0; i < MAX_OBJECTS; i++) state.drawings.push(rectObj(`o-${i}`));
  build.placePointObject("rock", { lng: -46.62, lat: -23.6575 });
  assert.equal(state.drawings.length, MAX_OBJECTS);
  assert.deepEqual(ctx.calls.notify.at(-1), [`Limite de ${MAX_OBJECTS} estruturas atingido.`, "warn"]);
});

test("deleteObject / deleteSelectedObjects: remove, limpa seleção e avisa", () => {
  const ctx = makeCtx();
  const { state, build, gizmo } = ctx;
  const a = rectObj("a");
  const b = rectObj("b", { cx: -46.61 });
  state.drawings.push(a, b);
  gizmo.setObjSelection(["a", "b"]);
  build.deleteObject("a");
  assert.equal(state.drawings.length, 1);
  assert.deepEqual(state.selectedObjectIds, ["b"]);
  assert.equal(ctx.calls.notify.at(-1)[0], "Retângulo removido.");
  build.deleteSelectedObjects();
  assert.equal(state.drawings.length, 0);
  assert.equal(ctx.calls.notify.at(-1)[0], "Estrutura removida.");
  build.deleteObject("inexistente"); // não faz nada, não quebra
  assert.equal(state.drawings.length, 0);
});

test("duplicateSelected: cópias ao lado, pts clonados, seleção vai para as cópias", () => {
  const ctx = makeCtx();
  const { state, build, gizmo } = ctx;
  const wall = {
    id: "w1", type: "wall", cx: -46.62, cy: -23.6575, hx: 10, hy: 2, rot: 0,
    fx: 1, fy: 1, height: 2.5, color: "#8a7f72", w: 1.2, alpha: 0,
    pts: [[-10, 0], [10, 0]],
  };
  state.drawings.push(wall);
  gizmo.setObjSelection(["w1"]);
  const before = ctx.calls.persist;
  build.duplicateSelected();
  assert.equal(state.drawings.length, 2);
  const copy = state.drawings[1];
  assert.ok(copy.id.startsWith("w1") === false); // id novo, não o original
  assert.notEqual(copy.pts, wall.pts); // clone profundo
  assert.deepEqual(copy.pts, wall.pts);
  assert.ok(copy.cx !== wall.cx || copy.cy !== wall.cy); // deslocada
  assert.deepEqual(state.selectedObjectIds, [copy.id]);
  assert.ok(ctx.calls.persist > before);
  assert.deepEqual(ctx.calls.notify.at(-1), ["Estrutura duplicada.", "ok"]);
});

test("setDrawMode: liga/desliga, status, aria-pressed e classes do cursor", () => {
  const ctx = makeCtx();
  const { state, build, doc } = ctx;
  const btnRect = new FakeEl("button");
  btnRect.dataset.draw = "rect";
  const btnSel = new FakeEl("button");
  btnSel.dataset.draw = "select";
  doc.drawButtons = [btnRect, btnSel];
  build.setDrawMode("rect");
  assert.equal(state.drawMode, "rect");
  assert.equal(btnRect.attributes["aria-pressed"], "true");
  assert.equal(btnSel.attributes["aria-pressed"], "false");
  assert.ok(doc.getElementById("map")._classes.has("cursor-build"));
  assert.equal(ctx.calls.status.at(-1), "Retângulo: segure o botão esquerdo e arraste (fica alinhado com a sua tela) · Espaço + arrastar move a câmera.");
  build.setDrawMode("rect"); // de novo: desliga
  assert.equal(state.drawMode, null);
  assert.equal(ctx.calls.status.at(-1), "Construção desligada.");
  build.setDrawMode("erase");
  assert.ok(doc.getElementById("map")._classes.has("cursor-erase"));
  assert.deepEqual(state.selectedObjectIds, []);
});

test("beginDraw/updateDraw/finishDraw: forma nasce, prévia e confirmação", () => {
  const ctx = makeCtx();
  const { state, build, map } = ctx;
  build.setDrawMode("rect");
  const down = mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } });
  assert.equal(build.beginDraw(down), true);
  assert.deepEqual(state.drawStart, [-46.62, -23.6575]);
  assert.equal(map.dragPanDisabled, 1);
  const move = mapEvent({ lngLat: { lng: -46.619, lat: -23.6565 } });
  assert.equal(build.updateDraw(move), true);
  // A prévia foi enviada à camada de formas (fonte drawings-source).
  const src = map.sources.get("drawings-source");
  assert.ok(src && src.sets >= 1);
  const up = mapEvent({ lngLat: { lng: -46.619, lat: -23.6565 } });
  assert.equal(build.finishDraw(up), true);
  assert.equal(state.drawings.length, 1);
  assert.equal(state.drawings[0].type, "rect");
  assert.equal(state.drawStart, null);
  // dragPan.enable: 1× em setDrawMode→cancelBuildDrag + 1× em finishDraw.
  assert.equal(map.dragPanEnabled, 2);
});

test("finishDraw: arrasto minúsculo não cria estrutura", () => {
  const ctx = makeCtx();
  const { state, build } = ctx;
  build.setDrawMode("rect");
  build.beginDraw(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
  build.finishDraw(mapEvent({ lngLat: { lng: -46.620001, lat: -23.657501 } }));
  assert.equal(state.drawings.length, 0);
});

test("beginDraw/finishDraw: muro vira UM objeto quando o caminho tem 2 m+", () => {
  const ctx = makeCtx();
  const { state, build } = ctx;
  build.setDrawMode("wall");
  build.beginDraw(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
  assert.equal(state.drawPath.length, 1);
  build.updateDraw(mapEvent({ lngLat: { lng: -46.619, lat: -23.6575 } }));
  assert.ok(state.drawPath.length >= 2);
  build.finishDraw(mapEvent({ lngLat: { lng: -46.618, lat: -23.6575 } }));
  assert.equal(state.drawings.length, 1);
  assert.equal(state.drawings[0].type, "wall");
  assert.ok(state.drawings[0].pts.length >= 2);
});

test("beginDraw select: clique move, arrasto move junto, clique simples recolapsa o grupo", () => {
  const ctx = makeCtx();
  const { state, build, gizmo } = ctx;
  const a = rectObj("a");
  const b = rectObj("b", { cx: -46.615 });
  state.drawings.push(a, b);
  gizmo.setObjSelection(["a", "b"]);
  build.setDrawMode("select");
  // Clique em "a" com o grupo selecionado: começa arrasto com collapse.
  const down = mapEvent({ point: { x: 145, y: 215 }, lngLat: { lng: -46.62, lat: -23.6575 } });
  assert.equal(build.beginDraw(down), true);
  assert.equal(state.moveDrag.collapse, true);
  // Arrastar 10 px para a direita move as duas.
  build.updateDraw(mapEvent({ point: { x: 155, y: 215 }, lngLat: { lng: -46.6199, lat: -23.6575 } }));
  assert.ok(Math.abs(a.cx - (-46.6199)) < 1e-9);
  assert.ok(Math.abs(b.cx - (-46.6149)) < 1e-9);
  const before = ctx.calls.persist;
  build.finishDraw(mapEvent({}));
  assert.ok(ctx.calls.persist > before);
  assert.equal(state.moveDrag, null);
});

test("updateBuildHover: throttle de 45 ms (~20x/s)", () => {
  const ctx = makeCtx();
  const { state, build, gizmo, clock } = ctx;
  state.drawings.push(rectObj("a"));
  build.setDrawMode("select");
  const e = mapEvent({ point: { x: 145, y: 215 }, lngLat: { lng: -46.62, lat: -23.6575 } });
  build.updateBuildHover(e);
  assert.equal(gizmo._debug.hoverKey, "a|select");
  // Fora da estrutura, mas dentro dos 45 ms: não reavalia.
  clock.now += 10;
  build.updateBuildHover(mapEvent({ point: { x: 700, y: 500 }, lngLat: { lng: -46.60, lat: -23.64 } }));
  assert.equal(gizmo._debug.hoverKey, "a|select");
  clock.now += 40;
  build.updateBuildHover(mapEvent({ point: { x: 700, y: 500 }, lngLat: { lng: -46.60, lat: -23.64 } }));
  assert.equal(gizmo._debug.hoverKey, "");
});

test("handleBuildClick: erase apaga, ponto coloca, select seleciona", () => {
  const ctx = makeCtx();
  const { state, build, gizmo } = ctx;
  state.drawings.push(rectObj("a"));
  build.setDrawMode("erase");
  build.handleBuildClick(mapEvent({ point: { x: 145, y: 215 }, lngLat: { lng: -46.62, lat: -23.6575 } }));
  assert.equal(state.drawings.length, 0);
  build.setDrawMode("rock");
  build.handleBuildClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
  assert.equal(state.drawings.length, 1);
  assert.equal(state.drawings[0].type, "rock");
  build.setDrawMode("select");
  build.handleBuildClick(mapEvent({ point: { x: 145, y: 215 }, lngLat: { lng: -46.62, lat: -23.6575 } }));
  assert.deepEqual(state.selectedObjectIds, [state.drawings[0].id]);
});

test("handleBuildKey: V, R, Delete, Ctrl+D e Esc", () => {
  const ctx = makeCtx();
  const { state, build, gizmo } = ctx;
  const key = (k, over = {}) => ({
    key: k, ctrlKey: false, metaKey: false, altKey: false,
    preventDefault() {}, ...over,
  });
  assert.equal(build.handleBuildKey(key("v")), true);
  assert.equal(state.drawMode, "select");
  state.drawings.push(rectObj("a"));
  gizmo.setObjSelection(["a"]);
  assert.equal(build.handleBuildKey(key("r")), true);
  assert.equal(state.wheelOpen, true);
  assert.equal(build.handleBuildKey(key("escape")), true);
  assert.equal(state.wheelOpen, false); // Esc fecha a roda primeiro
  assert.equal(build.handleBuildKey(key("escape")), true);
  assert.deepEqual(state.selectedObjectIds, []); // depois, limpa a seleção
  gizmo.setObjSelection(["a"]);
  assert.equal(build.handleBuildKey(key("d", { ctrlKey: true })), true);
  assert.equal(state.drawings.length, 2); // Ctrl+D duplicou
  assert.equal(build.handleBuildKey(key("delete")), true);
  assert.equal(state.drawings.length, 1); // Delete apagou a cópia selecionada; o original fica
  assert.equal(state.drawings[0].id, "a");
  assert.equal(build.handleBuildKey(key("x")), false);
  // Com drawMode ligado mas sem seleção, Ctrl+D só avisa (não duplica).
  assert.equal(build.handleBuildKey(key("d", { ctrlKey: true })), true);
  assert.equal(ctx.calls.notify.at(-1)[0], "Selecione uma ou mais estruturas para duplicar (Ctrl+D).");
  // Com drawMode desligado e sem seleção, Ctrl+D não faz nada.
  build.setDrawMode("select"); // desliga o modo select
  assert.equal(state.drawMode, null);
  assert.equal(build.handleBuildKey(key("d", { ctrlKey: true })), false);
});

test("syncBuildUI espelha os checkboxes no estado", () => {
  const ctx = makeCtx();
  const { state, build, doc } = ctx;
  state.poleFaulty = true;
  state.vehLights = true;
  build.syncBuildUI();
  assert.equal(doc.getElementById("chk-pole-faulty").checked, true);
  assert.equal(doc.getElementById("chk-veh-faulty").checked, false);
  assert.equal(doc.getElementById("chk-veh-lights").checked, true);
});

test("bindBuildEvents: botão de desenho, cor da estrutura e excluir", () => {
  const ctx = makeCtx();
  const { state, build, gizmo, doc } = ctx;
  const btn = new FakeEl("button");
  btn.dataset.draw = "rect";
  doc.drawButtons = [btn];
  build.bindBuildEvents();
  btn.fire("click");
  assert.equal(state.drawMode, "rect");
  state.drawings.push(rectObj("a"));
  gizmo.setObjSelection(["a"]);
  const colorEl = doc.getElementById("obj-color");
  colorEl.value = "#ff0000";
  colorEl.fire("input");
  assert.equal(state.drawings[0].color, "#ff0000");
  assert.ok(ctx.calls.persistSoon >= 1);
  const delBtn = doc.getElementById("btn-obj-delete");
  delBtn.fire("click");
  assert.equal(state.drawings.length, 0);
});

test("bindBuildEvents: selecionar jogadores fora do carro", () => {
  const ctx = makeCtx();
  const { state, build, doc, vehicles } = ctx;
  state.tokens.push(
    token("t1", { type: "player", col: 5, row: 5 }),
    token("t2", { type: "player", col: 6, row: 6, inCar: "car-1" }),
    token("t3", { type: "enemy", col: 7, row: 7 }),
  );
  build.bindBuildEvents();
  doc.getElementById("btn-select-players").fire("click");
  assert.deepEqual(vehicles.getSelectedTokens().map((t) => t.id), ["t1"]);
  state.tokens = state.tokens.filter((t) => t.type !== "player" || t.inCar);
  doc.getElementById("btn-select-players").fire("click");
  assert.deepEqual(ctx.calls.notify.at(-1), ["Nenhum jogador fora do carro.", "warn"]);
});
