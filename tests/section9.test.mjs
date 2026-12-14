/**
 * Xandre — tests/section9.test.mjs (PR 5)
 *
 * Testes da seção 9: iniciativa, luz do mapa, vento, minimapa,
 * hover, medição e clique no mapa — com a mesa real montada
 * por tests/fakes.mjs. As APIs aqui são as dos arquivos do PR 5
 * (verificadas contra `mapa3d.js` linhas 4063–4509), não as do
 * resumo da tarefa: a iniciativa é por pontos (score), o vento
 * trabalha sobre FeatureCollections de copas, o minimapa não
 * desenha árvores, e o hover não tem throttle nem tooltip de
 * token/estrutura.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { makeCtx, mapEvent, rectObj, token, FakeCanvas } from "./fakes.mjs";
import { buildInitiativeList } from "../src/ui/initiative.js";
import { buildWindModelData, applyWindToModel, MAP_LIGHT } from "../src/map/wind.js";
import { squaresMeters, brushFeatures } from "../src/ui/hover.js";

/** FeatureCollection com um anel quadrado centrado em (cx, cy). */
function crownFC(cx, cy, half = 0.00003) {
  const ring = [
    [cx - half, cy - half], [cx + half, cy - half], [cx + half, cy + half],
    [cx - half, cy + half], [cx - half, cy - half],
  ];
  return {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: { part: "crown" }, geometry: { type: "Polygon", coordinates: [ring] } }],
  };
}

// ---------- iniciativa ---------------------------------------------------

test("buildInitiativeList: só tokens com initiative, ordem por score, preserva score anterior", () => {
  const state = {
    tokens: [
      { id: "a", name: "Kai", color: "#f00", initiative: true },
      { id: "b", name: "Vulto", color: "#00f", initiative: true },
      { id: "c", name: "Fora", color: "#0f0", initiative: false },
    ],
    initiative: [{ id: "a", score: 12 }, { id: "b", score: 18 }],
  };
  const list = buildInitiativeList(state);
  assert.deepEqual(list.map((x) => x.id), ["b", "a"]); // 18 antes de 12
  assert.equal(list[0].score, 18);
  assert.equal(list[1].score, 12);
  assert.equal(list.find((x) => x.id === "c"), undefined);
  const fresh = buildInitiativeList({ tokens: state.tokens, initiative: [] });
  assert.ok(fresh.every((x) => x.score === 0));
});

test("renderInitiative: escreve a lista, marca o turno e limita initiativeTurn", () => {
  const ctx = makeCtx();
  const { state, initiative, doc } = ctx;
  state.tokens.push(
    token("t1", { name: "Kai", color: "#ff0000" }),
    token("t2", { name: "Vulto", color: "#0000ff" }),
  );
  state.initiative = [{ id: "t1", score: 5 }, { id: "t2", score: 9 }];
  state.initiativeTurn = 7; // fora do limite: volta para o último
  initiative.renderInitiative();
  assert.equal(state.initiativeTurn, 1);
  assert.deepEqual(state.initiative.map((x) => x.id), ["t2", "t1"]);
  const html = doc.getElementById("initiative-list").innerHTML;
  assert.ok(html.includes("Vulto"));
  assert.ok(html.indexOf("Vulto") < html.indexOf("Kai"));
  assert.ok(html.includes('class="initiative-item active"')); // Vulto é o da vez
  assert.ok(html.includes('data-init-score="t1"'));
  state.tokens = [];
  initiative.renderInitiative();
  assert.ok(doc.getElementById("initiative-list").innerHTML.includes("Marque “Adicionar ao rastreador”"));
});

test("selectInitiativeToken: leva a câmera ao token do turno e anuncia", () => {
  const ctx = makeCtx();
  const { state, initiative, map } = ctx;
  state.tokens.push(
    token("t1", { name: "Kai", col: 10, row: 20 }),
    token("t2", { name: "Vulto", col: 12, row: 22 }),
  );
  state.initiative = [{ id: "t2", score: 9 }, { id: "t1", score: 5 }];
  state.initiativeTurn = 0;
  initiative.selectInitiativeToken();
  assert.equal(state.selectedTokenId, "t2");
  assert.equal(map.easeToCalls.length, 1);
  assert.equal(map.easeToCalls[0].duration, 600);
  assert.deepEqual(map.easeToCalls[0].center, ctx.geo.cellToCenter(12, 22));
  assert.equal(ctx.calls.status.at(-1), "Turno de Vulto.");
  state.initiative = [];
  initiative.selectInitiativeToken(); // sem iniciativa: não faz nada
  assert.equal(map.easeToCalls.length, 1);
});

test("toggleTracker: mostra/esconde e renderiza ao mostrar", () => {
  const ctx = makeCtx();
  const { state, initiative, doc } = ctx;
  state.tokens.push(token("t1", { name: "Kai" }));
  initiative.toggleTracker(true);
  assert.equal(doc.getElementById("initiative-tracker").hidden, false);
  assert.ok(doc.getElementById("initiative-list").innerHTML.includes("Kai"));
  initiative.toggleTracker(false);
  assert.equal(doc.getElementById("initiative-tracker").hidden, true);
});

// ---------- luz do mapa ----------------------------------------------------

test("applyMapLight: dia/entardecer/noite — setLight, fundo e classes", () => {
  const ctx = makeCtx();
  const { state, wind, map, doc } = ctx;
  map.styleLayers = [
    { id: "background", type: "background" },
    { id: "labels", type: "symbol" },
  ];
  state.shadows = true;
  state.showMapLabels = true;
  state.lightPreset = "night";
  wind.applyMapLight();
  assert.deepEqual(map.light, { anchor: "viewport", position: MAP_LIGHT.night.position, intensity: 0.09 });
  assert.equal(map.paint.background["background-color"], "#080714");
  assert.equal(map.layout.labels.visibility, "visible");
  assert.ok(doc.getElementById("map")._classes.has("map-night"));
  state.lightPreset = "dusk";
  wind.applyMapLight();
  // PR 63: tarde é o meio-termo derivado da paleta, não o
  // fundo escuro fixo que ficava preto igual à noite.
  assert.equal(map.paint.background["background-color"], "#ae9973");
  assert.ok(doc.getElementById("map")._classes.has("map-dusk"));
  assert.ok(!doc.getElementById("map")._classes.has("map-night"));
  state.lightPreset = "day";
  wind.applyMapLight();
  assert.equal(map.paint.background["background-color"], "#f2d492");
  assert.deepEqual(map.light.position, MAP_LIGHT.day.position);
  assert.equal(map.light.intensity, 0.55);
  state.shadows = false; // sem sombras: intensidade fixa 0,16
  wind.applyMapLight();
  assert.equal(map.light.intensity, 0.16);
  state.showMapLabels = false;
  wind.applyMapLight();
  assert.equal(map.layout.labels.visibility, "none");
});

// ---------- vento ----------------------------------------------------------

test("buildWindModelData: centros, fase e cópias base/work independentes", () => {
  const trees = { lower: crownFC(-46.62, -23.6575), upper: crownFC(-46.61, -23.6575) };
  const model = buildWindModelData(trees);
  assert.equal(model.lower.items.length, 1);
  assert.equal(model.upper.items.length, 1);
  const it = model.lower.items[0];
  assert.ok(Math.abs(it.cx - (-46.62)) < 1e-9);
  assert.ok(Math.abs(it.cy - (-23.6575)) < 1e-9);
  assert.equal(it.n, 4);
  assert.ok(it.phase >= 0 && it.phase < Math.PI * 2);
  assert.notEqual(it.work, it.base); // cópias, não o mesmo array
  assert.deepEqual(it.work, it.base);
  assert.equal(model.lower.fc.features[0].geometry.coordinates[0], it.work); // a feature aponta para work
});

test("applyWindToModel: venta empurra a copa, still devolve ao original", () => {
  const trees = { lower: crownFC(-46.62, -23.6575), upper: crownFC(-46.62, -23.6575) };
  const model = buildWindModelData(trees);
  const lowerSrc = { data: null, sets: 0, setData(d) { this.data = d; this.sets++; } };
  applyWindToModel(model, 0, false, { lower: lowerSrc });
  const item = model.lower.items[0];
  const maxDisp = Math.max(...item.work.map((p, k) => Math.hypot(p[0] - item.base[k][0], p[1] - item.base[k][1])));
  assert.ok(maxDisp > 0); // alguma aresta da copa se moveu
  assert.equal(lowerSrc.sets, 1);
  assert.equal(lowerSrc.data.features[0].geometry.coordinates[0][0][0], item.work[0][0]);
  applyWindToModel(model, 10, true);
  assert.deepEqual(model.lower.items[0].work, model.lower.items[0].base); // voltou
  // Sem fontes: só muta o modelo, não quebra.
  applyWindToModel(model, 1, false);
  assert.ok(model.lower.items[0].work[0][0] !== model.lower.items[0].base[0][0]);
});

test("createWind: swayTrees liga/desliga e restaura as copas quando o vento para", () => {
  const ctx = makeCtx();
  const { state, wind, map } = ctx;
  const trees = { lower: crownFC(-46.62, -23.6575), upper: crownFC(-46.62, -23.6575) };
  wind.buildWindModel(trees);
  assert.ok(wind._debug.windModel);
  state.wind = 50;
  state.showTrees = true;
  wind.swayTrees();
  assert.equal(wind._debug.windWasOn, true);
  const lowerSrc = map.sources.get("trees-lower-src");
  assert.ok(lowerSrc.sets >= 1);
  assert.notDeepEqual(
    lowerSrc.data.features[0].geometry.coordinates[0],
    wind._debug.windModel.lower.items[0].base,
  ); // alguma aresta da copa se moveu
  state.wind = 0;
  wind.swayTrees();
  assert.equal(wind._debug.windWasOn, false);
  const restored = map.sources.get("trees-lower-src").data.features[0].geometry.coordinates[0][0];
  assert.deepEqual(restored, wind._debug.windModel.lower.items[0].base[0]);
  // Sem vento e sem ter ligado: não escreve nada.
  const setsAfterRestore = lowerSrc.sets;
  wind.swayTrees();
  assert.equal(map.sources.get("trees-lower-src").sets, setsAfterRestore);
});

test("createWind.applyWind: sem modelo, não faz nada", () => {
  const ctx = makeCtx();
  ctx.wind.applyWind(1, false); // sem buildWindModel antes: no-op
  assert.equal(ctx.map.sources.has("trees-lower-src"), false);
});

// ---------- minimapa -------------------------------------------------------

test("drawMinimap: fundo, névoa 6 em 6, tokens e moldura da câmera", () => {
  const ctx = makeCtx();
  const { state, minimap, doc, geo } = ctx;
  const canvas = new FakeCanvas(100, 100);
  const mmEl = doc.getElementById("minimap");
  mmEl.getContext = () => canvas.getContext("2d");
  mmEl.width = 100;
  mmEl.height = 100;
  state.tokens.push(
    token("t1", { name: "Kai", type: "player", col: 5, row: 5, color: "#ff0000" }),
    token("t2", { name: "Vulto", type: "enemy", col: 6, row: 6, color: "#0000ff" }),
  );
  state.explored.fill(0);
  state.explored[geo.cellIndex(6, 6)] = 1;
  state.explored[geo.cellIndex(5, 5)] = 1; // fora da grade 6 em 6: não desenha
  minimap.drawMinimap();
  const ops = canvas.ctx.ops;
  const fills = ops.filter((o) => o.op === "fillRect");
  assert.ok(fills.some((f) => f.style === "#1a1a1a" && f.w === 100 && f.h === 100));
  // Só a célula (6,6) — amostrada — desenha o quadrado de névoa.
  const fogFills = fills.filter((f) => f.style === "#4b5563");
  assert.equal(fogFills.length, 1);
  assert.ok(Math.abs(fogFills[0].w - (7 / geo.cols) * 100) < 1e-9);
  const arcs = ops.filter((o) => o.op === "arc");
  assert.equal(arcs.length, 2);
  assert.ok(arcs.every((a) => a.r === 3 && a.start === 0 && a.end === 7));
  const tokenFills = ops.filter((o) => o.op === "fill");
  assert.ok(tokenFills.some((f) => f.style === "#ff0000"));
  assert.ok(tokenFills.some((f) => f.style === "#0000ff"));
  // Moldura da câmera: strokeRect na cor de destaque do tema (PR 34).
  const frames = ops.filter((o) => o.op === "strokeRect");
  assert.equal(frames.length, 1);
  assert.equal(frames[0].style, "#ffffff");
});

test("drawMinimap: sem canvas, não faz nada", () => {
  const ctx = makeCtx();
  ctx.minimap.drawMinimap(); // #minimap sem getContext: no-op
});

// ---------- hover: puras ---------------------------------------------------

test("squaresMeters: Chebyshev para quadros, hipotenusa para metros", () => {
  assert.deepEqual(squaresMeters(3, 4), { squares: 4, meters: 75 });
  assert.deepEqual(squaresMeters(0, 0), { squares: 0, meters: 0 });
  assert.deepEqual(squaresMeters(-2, 1), { squares: 2, meters: 34 });
});

test("brushFeatures: raio 1 em volta da célula, regra (r+0,35)²", () => {
  const ctx = makeCtx();
  const cell = ctx.geo.lngLatToCell(-46.62, -23.6575);
  const feats = brushFeatures(ctx.geo, cell, 1);
  // Raio 1: centro + 4 vizinhos ortogonais (as diagonais ficam fora de 1,35²).
  assert.equal(feats.length, 5);
  assert.ok(feats.every((f) => f.type === "Feature"));
});

// ---------- hover: helpers e tooltip ---------------------------------------

test("clearHoverHelpers: esconde tooltip, limpa fontes e hover da estrutura", () => {
  const ctx = makeCtx();
  const { state, hover, map, doc, runtime } = ctx;
  runtime.measureStart = { col: 10, row: 10 };
  state.drawings.push(rectObj("a"));
  hover.clearHoverHelpers();
  assert.equal(doc.getElementById("measure-tooltip").hidden, true);
  const hoverSrc = map.sources.get("hover-cell-source");
  const measureSrc = map.sources.get("measure-line-source");
  assert.deepEqual(hoverSrc.data, { type: "FeatureCollection", features: [] });
  assert.deepEqual(measureSrc.data, { type: "FeatureCollection", features: [] });
});

test("showTooltip: escreve, posiciona com offset (+14, -14) e esconde pelo clear", () => {
  const ctx = makeCtx();
  const { hover, doc } = ctx;
  hover.showTooltip("2 quad. · 30 m", 100, 200);
  const tip = doc.getElementById("measure-tooltip");
  assert.equal(tip.hidden, false);
  assert.equal(tip.textContent, "2 quad. · 30 m");
  assert.equal(tip.style.left, "114px");
  assert.equal(tip.style.top, "186px");
});

// ---------- hover: mousemove -----------------------------------------------

test("handleMouseMove: régua — com measureStart mostra quadros e metros", () => {
  const ctx = makeCtx();
  const { runtime, hover, doc, map } = ctx;
  const start = ctx.geo.lngLatToCell(-46.62, -23.6575);
  runtime.measureStart = start;
  hover.handleMouseMove(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.619, lat: -23.6575 }, originalEvent: { clientX: 100, clientY: 100 } }));
  const tip = doc.getElementById("measure-tooltip");
  assert.equal(tip.hidden, false);
  // De (-46.62,-23.6575) a (-46.619,-23.6575): ~7 colunas, ~102 m.
  assert.ok(tip.textContent.includes("quad."));
  assert.ok(tip.textContent.includes("m"));
  const src = map.sources.get("measure-line-source");
  assert.equal(src.data.features[0].geometry.type, "LineString");
  assert.equal(src.data.features[0].geometry.coordinates.length, 2);
});

test("handleMouseMove: pincel de névoa — revelar pinta de branco e mostra o raio", () => {
  const ctx = makeCtx();
  const { state, hover, doc, map } = ctx;
  state.activeTool = "reveal";
  state.brushRadius = 2;
  hover.handleMouseMove(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: { clientX: 100, clientY: 100 } }));
  assert.equal(map.paint["hover-cell-fill"]["fill-color"], "#ffffff");
  assert.equal(map.paint["hover-cell-outline"]["line-color"], "#ffffff");
  const tip = doc.getElementById("measure-tooltip");
  assert.ok(tip.textContent.includes("Revelar"));
  assert.ok(tip.textContent.includes("raio 2 quad. (30 m)"));
  const src = map.sources.get("hover-cell-source");
  assert.ok(src.data.features.length > 1);
  state.activeTool = "hide";
  hover.handleMouseMove(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: { clientX: 100, clientY: 100 } }));
  assert.equal(map.paint["hover-cell-fill"]["fill-color"], "#000000");
  assert.ok(doc.getElementById("measure-tooltip").textContent.includes("Cobrir"));
});

test("handleMouseMove: token livre mostra distância e alcance; na grade mostra quadros", () => {
  const ctx = makeCtx();
  const { state, hover, doc, map } = ctx;
  const t = token("t1", { name: "Kai", type: "player", col: 10, row: 20, range: 50 });
  state.tokens.push(t);
  state.selectedTokenId = "t1";
  // Livre (snapToGrid desligado): distância em metros do token.
  state.snapToGrid = false;
  hover.handleMouseMove(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: { clientX: 100, clientY: 100 } }));
  const tip = doc.getElementById("measure-tooltip");
  assert.ok(tip.textContent.includes(" m"));
  // Na grade: célula preta e "N quad. · M m" (PR 34).
  state.snapToGrid = true;
  hover.handleMouseMove(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: { clientX: 100, clientY: 100 } }));
  assert.equal(map.paint["hover-cell-fill"]["fill-color"], "#000000");
  assert.ok(tip.textContent.includes("quad."));
  assert.ok(tip.textContent.includes(" m"));
  // Na própria célula do token: sem linha e tooltip escondido.
  const [clng, clat] = ctx.geo.cellToCenter(10, 20);
  hover.handleMouseMove(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: clng, lat: clat }, originalEvent: { clientX: 100, clientY: 100 } }));
  assert.equal(tip.hidden, true);
});

test("handleMouseMove: sem token selecionado limpa; com placing não faz nada; fora da grade limpa", () => {
  const ctx = makeCtx();
  const { state, hover, doc } = ctx;
  state.tokens.push(token("t1", { name: "Kai" }));
  hover.handleMouseMove(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: { clientX: 100, clientY: 100 } }));
  assert.equal(doc.getElementById("measure-tooltip").hidden, true);
  state.selectedTokenId = "t1";
  state.placing = true;
  hover.handleMouseMove(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: { clientX: 100, clientY: 100 } }));
  assert.equal(doc.getElementById("measure-tooltip").hidden, true); // placing: retorno cedo
  state.placing = false;
  hover.handleMouseMove(mapEvent({ point: { x: 1, y: 1 }, lngLat: { lng: -46.0, lat: -23.0 }, originalEvent: { clientX: 1, clientY: 1 } }));
  assert.equal(doc.getElementById("measure-tooltip").hidden, true); // fora da grade
});

test("handleMouseMove: com drawMode, delega ao hover de construção", () => {
  const ctx = makeCtx();
  const { state, hover, gizmo } = ctx;
  state.drawings.push(rectObj("a"));
  state.drawMode = "select";
  hover.handleMouseMove(mapEvent({ point: { x: 145, y: 215 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: { clientX: 145, clientY: 215 } }));
  assert.equal(gizmo._debug.hoverKey, "a|select");
});

// ---------- hover: medir ---------------------------------------------------

test("beginMeasure: só com Alt; finishMeasure limpa e suprime o clique por 250 ms", () => {
  const ctx = makeCtx();
  const { state, hover, map, runtime, clock } = ctx;
  const alt = mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: { altKey: true, shiftKey: false, button: 0, clientX: 100, clientY: 100 } });
  hover.beginMeasure(alt);
  assert.deepEqual(runtime.measureStart, ctx.geo.lngLatToCell(-46.62, -23.6575));
  assert.equal(map.dragPanDisabled, 1);
  const noAlt = mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: { altKey: false, shiftKey: false, button: 0, clientX: 100, clientY: 100 } });
  runtime.measureStart = null;
  hover.beginMeasure(noAlt);
  assert.equal(runtime.measureStart, null); // sem Alt, não mede
  state.placing = true;
  hover.beginMeasure(alt);
  assert.equal(runtime.measureStart, null); // placing: não mede
  state.placing = false;
  runtime.measureStart = ctx.geo.lngLatToCell(-46.62, -23.6575);
  hover.finishMeasure(mapEvent({}));
  assert.equal(runtime.measureStart, null);
  assert.equal(runtime.suppressMapClick, clock.now + 250);
  assert.equal(map.dragPanEnabled, 1);
});

// ---------- hover: clique ---------------------------------------------------

test("handleMapClick: supressão de 250 ms e clique em marcador (140 ms) ignoram", () => {
  const ctx = makeCtx();
  const { hover, runtime, clock } = ctx;
  runtime.suppressMapClick = clock.now + 1000;
  hover.handleMapClick(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: {} }));
  assert.equal(ctx.calls.notify.length, 0); // nada aconteceu
  runtime.suppressMapClick = 0;
  runtime.lastMarkerClickTime = clock.now;
  hover.handleMapClick(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: {} }));
  assert.equal(ctx.calls.notify.length, 0);
  clock.now += 200;
  hover.handleMapClick(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: {} }));
  assert.deepEqual(ctx.calls.notify.at(-1), ["Selecione um token primeiro.", "warn"]);
});

test("handleMapClick: ordem — drawMode, placing, pincel de névoa, carro, token", () => {
  const ctx = makeCtx();
  const { state, hover, map } = ctx;
  const click = (lng, lat, point = { x: 100, y: 100 }) =>
    mapEvent({ point, lngLat: { lng, lat }, originalEvent: {} });
  const t = token("t1", { name: "Kai", type: "player", col: 10, row: 20 });
  state.tokens.push(t);
  const car = { id: "car-1", type: "car", cx: -46.62, cy: -23.6575, hx: 2.3, hy: 1, rot: 0, height: 1.8, color: "#b83a4b" };
  state.drawings.push(car);
  // 1) drawMode ganha de tudo: delega ao build (seleciona a estrutura).
  state.drawMode = "select";
  hover.handleMapClick(click(-46.62, -23.6575));
  assert.deepEqual(state.selectedObjectIds, ["car-1"]);
  state.drawMode = null;
  // 2) Placing ganha do carro e do token.
  state.placing = true;
  hover.handleMapClick(click(-46.62, -23.6575));
  assert.equal(state.placing, false);
  assert.deepEqual(state.selectedObjectIds, ["car-1"]); // placing não tocou na seleção
  // 3) Pincel de névoa revela a célula e persiste.
  state.activeTool = "reveal";
  state.brushRadius = 1;
  const before = ctx.calls.persist;
  hover.handleMapClick(click(-46.62, -23.6575));
  assert.ok(ctx.calls.persist > before);
  const cell = ctx.geo.lngLatToCell(-46.62, -23.6575);
  assert.equal(state.explored[ctx.geo.cellIndex(cell.col, cell.row)], 1);
  state.activeTool = "move";
  // 4) Carro ganha do token: sem token selecionado, seleciona o carro.
  hover.handleMapClick(click(-46.62, -23.6575));
  assert.deepEqual(state.selectedObjectIds, ["car-1"]);
  assert.equal(ctx.calls.status.at(-1), "Carro selecionado: use WASD para conduzir · Esc solta.");
  // 5) Com token selecionado, o clique no carro embarca o token.
  state.selectedTokenIds = ["t1"];
  state.selectedTokenId = "t1";
  hover.handleMapClick(click(-46.62, -23.6575));
  assert.equal(t.inCar, "car-1");
  // 6) Sem carro no ponto, o token selecionado anda para a célula.
  state.drawings = [];
  state.selectedTokenIds = ["t1"];
  state.selectedTokenId = "t1";
  hover.handleMapClick(click(-46.619, -23.6575));
  const dest = ctx.geo.lngLatToCell(-46.619, -23.6575);
  assert.equal(t.col, dest.col);
  assert.equal(t.row, dest.row);
  assert.equal(t.inCar, null); // saiu do carro ao andar
});

test("handleMapClick: fora da grade não faz nada; sem token avisa", () => {
  const ctx = makeCtx();
  const { hover } = ctx;
  hover.handleMapClick(mapEvent({ point: { x: 1, y: 1 }, lngLat: { lng: -46.0, lat: -23.0 }, originalEvent: {} }));
  assert.equal(ctx.calls.notify.length, 0);
  hover.handleMapClick(mapEvent({ point: { x: 100, y: 100 }, lngLat: { lng: -46.62, lat: -23.6575 }, originalEvent: {} }));
  assert.deepEqual(ctx.calls.notify.at(-1), ["Selecione um token primeiro.", "warn"]);
});
