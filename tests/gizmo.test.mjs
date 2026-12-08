/**
 * Xandre — tests/gizmo.test.mjs (PR 5)
 *
 * Testes de seleção, hover, gizmo, roda de giro e painel —
 * com a mesa real montada por tests/fakes.mjs.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { makeCtx, mapEvent, rectObj, FakeEl } from "./fakes.mjs";
import { viewRot, groupCenter, hitFootprint } from "../src/ui/gizmo.js";

test("viewRot: bearing -15° vira +15° em radianos; sem mapa, 0", () => {
  const ctx = makeCtx();
  assert.ok(Math.abs(viewRot(ctx.map) - (15 * Math.PI) / 180) < 1e-9);
  assert.equal(viewRot(null), 0);
  assert.equal(viewRot({}), 0);
});

test("groupCenter: média dos centros", () => {
  assert.deepEqual(groupCenter([
    { cx: 0, cy: 0 }, { cx: 10, cy: 20 },
  ]), [5, 10]);
});

test("hitFootprint: retângulo, poste, círculo, muro e veículo", () => {
  const rect = rectObj("r"); // cx -46.62, cy -23.6575, hx 10, hy 8, rot 0
  assert.equal(hitFootprint(rect, -46.62, -23.6575), true);
  assert.equal(hitFootprint(rect, -46.62, -23.6575 + 0.0002), false); // ~22 m fora (hy 8 m)
  const pole = { id: "p", type: "pole", cx: -46.62, cy: -23.6575, hx: 0.36, hy: 0.36, rot: 0, height: 9 };
  assert.equal(hitFootprint(pole, -46.62, -23.6575), true);
  assert.equal(hitFootprint(pole, -46.62 + 0.00003, -23.6575), false); // ~3 m: raio máx(0,36*3, 2,5) = 2,5 m
  const circle = { id: "c", type: "circle", cx: -46.62, cy: -23.6575, hx: 10, hy: 10, rot: 0 };
  assert.equal(hitFootprint(circle, -46.62, -23.6575), true);
  assert.equal(hitFootprint(circle, -46.62 + 0.0002, -23.6575), false); // ~20 m > 10 m
  const wall = {
    id: "w", type: "wall", cx: -46.62, cy: -23.6575, hx: 10, hy: 1, rot: 0, w: 1.2,
    pts: [[-10, 0], [10, 0]],
  };
  assert.equal(hitFootprint(wall, -46.62, -23.6575), true);
  assert.equal(hitFootprint(wall, -46.62, -23.6575 + 0.00005), false); // ~5,5 m do segmento
  const car = { id: "k", type: "car", cx: -46.62, cy: -23.6575, hx: 2.3, hy: 1, rot: 0 };
  assert.equal(hitFootprint(car, -46.62 + 0.00003, -23.6575), true); // hx + 1,5 m de margem
});

test("setObjSelection/selectObject: uma estrutura monta o gizmo, várias não", () => {
  const ctx = makeCtx();
  const { state, gizmo } = ctx;
  state.drawings.push(rectObj("a"), rectObj("b", { cx: -46.61 }));
  gizmo.selectObject("a");
  assert.deepEqual(state.selectedObjectIds, ["a"]);
  assert.equal(state.selectedObjectId, "a");
  assert.equal(gizmo._debug.gizmo.length, 5); // 4 bordas + altura
  assert.equal(gizmo._debug.gizmoId, "a");
  gizmo.setObjSelection(["a", "b"]);
  assert.equal(gizmo._debug.gizmo.length, 0); // grupo: sem gizmo
  assert.equal(gizmo._debug.gizmoId, null);
  assert.equal(ctx.calls.status.at(-1), "2 estruturas selecionadas · arraste para mover juntas · Ctrl+D duplica · R gira o grupo · Delete apaga.");
  gizmo.selectObject(null);
  assert.deepEqual(state.selectedObjectIds, []);
  gizmo.selectObject("inexistente"); // id inválido: seleção vazia, sem quebrar
  assert.deepEqual(state.selectedObjectIds, []);
});

test("buildGizmo: poste só tem altura, veículo não tem alça, muro só tem altura", () => {
  const ctx = makeCtx();
  const { state, gizmo } = ctx;
  state.drawings.push(
    { id: "p", type: "pole", cx: -46.62, cy: -23.6575, hx: 0.36, hy: 0.36, rot: 0, height: 9, color: "#2b2b35" },
    { id: "c", type: "car", cx: -46.61, cy: -23.6575, hx: 2.3, hy: 1, rot: 0, height: 1.8, color: "#b83a4b" },
    { id: "w", type: "wall", cx: -46.60, cy: -23.6575, hx: 10, hy: 1, rot: 0, height: 2.5, color: "#8a7f72", pts: [[-10, 0], [10, 0]] },
  );
  gizmo.selectObject("p");
  assert.deepEqual(gizmo._debug.gizmo.map((g) => g.kind), ["height"]);
  gizmo.selectObject("c");
  assert.deepEqual(gizmo._debug.gizmo, []);
  gizmo.selectObject("w");
  assert.deepEqual(gizmo._debug.gizmo.map((g) => g.kind), ["height"]); // muro: sem bordas, mas com altura
});

test("positionGizmo: bordas nos cantos locais, altura com translateY", () => {
  const ctx = makeCtx();
  const { state, gizmo, map } = ctx;
  map.pitch = 55;
  map.zoom = 15;
  const d = rectObj("a", { height: 12 });
  state.drawings.push(d);
  gizmo.selectObject("a");
  const edgeX = gizmo._debug.gizmo.find((g) => g.kind === "edge" && g.axis === "x" && g.side === 1);
  assert.ok(edgeX);
  // A alça +x fica em localToLngLat(d, +hx, 0): lng maior que o centro.
  assert.ok(edgeX.marker.lngLat[0] > d.cx);
  assert.ok(Math.abs(edgeX.marker.lngLat[1] - d.cy) < 1e-9);
  const height = gizmo._debug.gizmo.find((g) => g.kind === "height");
  assert.ok(height.el.firstChild.style.transform.startsWith("translateY(-"));
});

test("setObjHover: escreve na fonte, vermelho no erase, limpa com null", () => {
  const ctx = makeCtx();
  const { state, gizmo, map } = ctx;
  state.drawings.push(rectObj("a"));
  gizmo.setObjHover(state.drawings[0], "select");
  const src = map.sources.get("obj-hover-source");
  assert.ok(src.sets >= 1);
  assert.equal(src.data.type, "FeatureCollection");
  assert.equal(map.paint["obj-hover-line"]["line-color"], "#a78bfa");
  assert.equal(gizmo._debug.hoverKey, "a|select");
  gizmo.setObjHover(state.drawings[0], "select"); // mesma chave: não reescreve
  assert.equal(src.sets, 1);
  gizmo.setObjHover(state.drawings[0], "erase");
  assert.equal(map.paint["obj-hover-line"]["line-color"], "#ef4444");
  gizmo.setObjHover(null);
  assert.deepEqual(src.data, { type: "FeatureCollection", features: [] });
});

test("pickObject: camada do mapa primeiro, depois a pegada (de trás para frente)", () => {
  const ctx = makeCtx();
  const { state, gizmo, map } = ctx;
  const a = rectObj("a");
  const b = rectObj("b"); // mesmo lugar que "a", por cima (depois no array)
  state.drawings.push(a, b);
  map.layers.add("drawings-3d");
  map.queryRenderedFeatures = () => [{ properties: { id: "a" } }];
  const byLayer = gizmo.pickObject({ x: 145, y: 215 }, { lng: -46.62, lat: -23.6575 });
  assert.equal(byLayer.id, "a");
  map.queryRenderedFeatures = () => [];
  const byFootprint = gizmo.pickObject({ x: 145, y: 215 }, { lng: -46.62, lat: -23.6575 });
  assert.equal(byFootprint.id, "b"); // último do array ganha
  assert.equal(gizmo.pickObject({ x: 1, y: 1 }, { lng: -46.60, lat: -23.64 }), null);
});

test("refreshSelectionOutline escreve os contornos na fonte", () => {
  const ctx = makeCtx();
  const { state, gizmo, map } = ctx;
  state.drawings.push(rectObj("a"), rectObj("b", { cx: -46.61 }));
  gizmo.setObjSelection(["a", "b"]);
  const src = map.sources.get("selected-source");
  assert.ok(src.sets >= 1);
  assert.equal(src.data.features.length, 2);
  gizmo.selectObject(null);
  assert.deepEqual(src.data, { type: "FeatureCollection", features: [] });
});

test("gizmo drag: arrastar a borda +x estica e desloca o centro; altura muda a altura", () => {
  const ctx = makeCtx();
  const { state, gizmo, map } = ctx;
  map.pitch = 55;
  const d = rectObj("a", { hx: 10, hy: 8, height: 12 });
  state.drawings.push(d);
  gizmo.selectObject("a");
  const edge = gizmo._debug.gizmo.find((g) => g.kind === "edge" && g.axis === "x" && g.side === 1);
  const el = edge.el;
  const cen = map.project([d.cx, d.cy]); // centro projetado na tela
  // pointerdown no centro da estrutura.
  const down = {
    button: 0, clientX: cen.x, clientY: cen.y, pointerId: 1,
    preventDefault() {}, stopPropagation() {},
  };
  el.fire("pointerdown", down);
  // Mover o mouse 10 px para leste: a borda +x vai para u ≈ +10 m.
  const move = { clientX: cen.x + 10, clientY: cen.y, pointerId: 1 };
  el.fire("pointermove", move);
  // A borda +x foi para u ≈ +10 m: hx novo ≈ (10 + 10)/2 = 10? O centro
  // desloca metade e hx cresce metade do deslocamento.
  assert.ok(d.hx > 10 && d.hx < 11);
  assert.ok(d.cx > -46.62 && d.cx < -46.619);
  const height = gizmo._debug.gizmo.find((g) => g.kind === "height");
  const hEl = height.el;
  hEl.fire("pointerdown", { button: 0, clientX: cen.x, clientY: cen.y, pointerId: 2, preventDefault() {}, stopPropagation() {} });
  hEl.fire("pointermove", { clientX: cen.x, clientY: cen.y - 20, pointerId: 2 }); // 20 px para cima
  assert.ok(d.height > 12); // subiu
  assert.ok(d.height <= 300);
  hEl.fire("pointerup", {});
});

test("roda de giro: abre, posiciona com graus e gira o objeto", () => {
  const ctx = makeCtx();
  const { state, gizmo, doc, map } = ctx;
  gizmo.openWheel();
  assert.equal(state.wheelOpen, false); // sem seleção, não abre
  const d = rectObj("a", { rot: 0 });
  state.drawings.push(d);
  gizmo.selectObject("a");
  gizmo.bindWheel(); // as alças da roda são ligadas por build.bindBuildEvents no jogo
  gizmo.openWheel();
  assert.equal(state.wheelOpen, true);
  assert.equal(doc.getElementById("rot-wheel").hidden, false);
  assert.equal(doc.getElementById("rw-text").textContent, "0°");
  const hit = doc.getElementById("rw-hit");
  // pointerdown a leste do centro (ângulo 0) e arrasto para o norte (ângulo +90°).
  const cen = map.project([d.cx, d.cy]);
  hit.fire("pointerdown", {
    button: 0, clientX: cen.x + 10, clientY: cen.y, pointerId: 1,
    preventDefault() {}, stopPropagation() {},
  });
  hit.fire("pointermove", { clientX: cen.x, clientY: cen.y - 10, pointerId: 1 });
  assert.ok(Math.abs(d.rot - Math.PI / 2) < 0.05);
  hit.fire("pointerup", {});
  assert.ok(ctx.calls.persist >= 1); // soltar persiste
  gizmo.toggleWheel();
  assert.equal(state.wheelOpen, false);
  assert.equal(doc.getElementById("rot-wheel").hidden, true);
});

test("roda de giro com Shift: passos de 15°", () => {
  const ctx = makeCtx();
  const { state, gizmo, doc, map } = ctx;
  const d = rectObj("a", { rot: 0 });
  state.drawings.push(d);
  gizmo.selectObject("a");
  gizmo.bindWheel(); // as alças da roda são ligadas por build.bindBuildEvents no jogo
  gizmo.openWheel();
  const hit = doc.getElementById("rw-hit");
  const cen = map.project([d.cx, d.cy]);
  hit.fire("pointerdown", {
    button: 0, clientX: cen.x + 10, clientY: cen.y, pointerId: 1,
    preventDefault() {}, stopPropagation() {},
  });
  // ~20° para o norte-leste, com Shift: arredonda para 15°.
  const ang = (20 * Math.PI) / 180;
  hit.fire("pointermove", {
    clientX: cen.x + Math.cos(ang) * 10, clientY: cen.y - Math.sin(ang) * 10,
    pointerId: 1, shiftKey: true,
  });
  assert.ok(Math.abs(d.rot - Math.PI / 12) < 0.05);
  hit.fire("pointerup", {});
});

test("updateObjPanel: título, altura, veículo esconde altura, muro mostra espessura", () => {
  const ctx = makeCtx();
  const { state, gizmo, doc } = ctx;
  const rect = rectObj("a", { height: 12, alpha: 20 });
  const car = { id: "c", type: "car", cx: -46.61, cy: -23.6575, hx: 2.3, hy: 1, rot: 0, height: 1.8, color: "#b83a4b", lights: true, faulty: false };
  const wall = { id: "w", type: "wall", cx: -46.60, cy: -23.6575, hx: 10, hy: 1, rot: 0, height: 2.5, color: "#8a7f72", w: 2.4, pts: [[-10, 0], [10, 0]] };
  state.drawings.push(rect, car, wall);
  gizmo.selectObject("a");
  assert.equal(doc.getElementById("obj-title").textContent, "Retângulo");
  assert.equal(doc.getElementById("obj-height").value, 12);
  assert.equal(doc.getElementById("obj-alpha-out").textContent, "20%");
  gizmo.selectObject("c");
  assert.equal(doc.getElementById("obj-title").textContent, "Carro");
  assert.equal(doc.getElementById("obj-height")._label.hidden, true); // veículo: sem altura
  assert.equal(doc.getElementById("obj-lights-wrap").hidden, false);
  assert.equal(doc.getElementById("obj-lights").checked, true);
  gizmo.selectObject("w");
  assert.equal(doc.getElementById("obj-thick-wrap").hidden, false);
  assert.equal(doc.getElementById("obj-thick").value, 2.4);
  gizmo.setObjSelection(["a", "c"]);
  assert.equal(doc.getElementById("obj-title").textContent, "2 estruturas");
  assert.equal(doc.getElementById("obj-rot")._label.hidden, true); // grupo: giro só pela roda
  gizmo.selectObject(null);
  assert.equal(doc.getElementById("obj-panel").hidden, true);
});

test("afterObjectsChange: redesenha, reposiciona e religa a luz do poste", () => {
  const ctx = makeCtx();
  const { state, gizmo, map } = ctx;
  const pole = { id: "p", type: "pole", cx: -46.62, cy: -23.6575, hx: 0.36, hy: 0.36, rot: 0, height: 9, color: "#2b2b35" };
  state.drawings.push(pole);
  gizmo.selectObject("p");
  const before = map.sources.get("drawings-source")?.sets || 0;
  gizmo.afterObjectChange(pole);
  assert.ok((map.sources.get("drawings-source")?.sets || 0) > before); // redesenhou
  assert.equal(gizmo._debug.gizmoId, "p"); // seleção e gizmo intactos
});
