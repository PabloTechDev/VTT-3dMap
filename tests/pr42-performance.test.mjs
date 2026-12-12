/**
 * Xandre — tests/pr42-performance.test.mjs
 * PR 42 (passada de performance do mapa — três portões).
 *
 * Auditoria: ~/workspace/your_files/auditoria-performance-xandre-pr42.md
 * 1. Vento sem portão de zoom (reescrevia as 588 árvores ~8×/s
 *    mesmo com o mapa afastado).
 * 2. Nenhum tick respeitava aba oculta (celular no bolso rodando
 *    os 4 intervalos) — com a ressalva de que o tick do portal
 *    sincroniza a célula dos ocupantes: refeita no primeiro tick
 *    visível ao voltar.
 * 3. tickPoleFlicker varria todos os drawings a cada 70 ms mesmo
 *    sem nenhum faulty.
 *
 * Todos os ticks são chamados SEM argumento, como o setInterval
 * do navegador chama (lição da PR 32). Fail-before: na árvore
 * PR 1–41 estes testes falham (vento escreve afastado/oculto,
 * ticks escrevem ocultos, varredura completa a cada tick).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createWind, WIND_MIN_ZOOM } from "../src/map/wind.js";
import { createPoles, createPoleRuntime } from "../src/entities/poles.js";
import { sanitizeObject } from "../src/entities/objects.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker } from "./fakes.mjs";

const region = getRegion("diadema");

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

function makeWindCtx() {
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  runtime.mapLoaded = true;
  let sets = 0;
  const sources = {};
  const doc = { hidden: false };
  let zoom = 16;
  let clock = 100000;
  const map = {
    getSource: (name) => (sources[name] ??= { data: null, setData(d) { this.data = d; sets++; } }),
    getZoom: () => zoom,
    getLayer: () => null,
  };
  runtime.map = map;
  const wind = createWind({ state, geo, runtime, hooks: { document: doc, map, now: () => clock } });
  wind.buildWindModel({ lower: crownFC(-46.62, -23.6575), upper: crownFC(-46.62, -23.6575) });
  state.wind = 50;
  state.showTrees = true;
  return {
    state, wind, doc,
    sets: () => sets,
    setZoom: (z) => { zoom = z; },
    advance: (ms) => { clock += ms; },
  };
}

test("vento: zoom afastado congela as copas uma vez e para de escrever; aproximar retoma", () => {
  const ctx = makeWindCtx();
  ctx.wind.swayTrees(); // zoom de jogo: balança e escreve
  assert.ok(ctx.sets() > 0);
  const animated = JSON.stringify(ctx.wind._debug.windModel.lower.items[0].work);
  assert.notEqual(animated, JSON.stringify(ctx.wind._debug.windModel.lower.items[0].base));

  ctx.setZoom(WIND_MIN_ZOOM - 2); // mapa afastado
  ctx.advance(120);
  ctx.wind.swayTrees(); // congela na posição original (escrita única)
  assert.deepEqual(
    ctx.wind._debug.windModel.lower.items[0].work,
    ctx.wind._debug.windModel.lower.items[0].base,
  );
  const afterFreeze = ctx.sets();
  for (let i = 0; i < 25; i++) { ctx.advance(120); ctx.wind.swayTrees(); }
  assert.equal(ctx.sets(), afterFreeze, "vento continuou escrevendo com o mapa afastado");

  ctx.setZoom(16); // aproximou: retoma sem piscar (mesma escrita de sempre)
  ctx.advance(120);
  ctx.wind.swayTrees();
  assert.ok(ctx.sets() > afterFreeze, "vento não retomou ao aproximar");
});

test("vento: aba oculta não escreve; voltar retoma", () => {
  const ctx = makeWindCtx();
  ctx.wind.swayTrees();
  const before = ctx.sets();
  ctx.doc.hidden = true;
  for (let i = 0; i < 25; i++) { ctx.advance(120); ctx.wind.swayTrees(); }
  assert.equal(ctx.sets(), before, "vento escreveu com a aba oculta");
  ctx.doc.hidden = false;
  ctx.advance(120);
  ctx.wind.swayTrees();
  assert.ok(ctx.sets() > before, "vento não retomou ao voltar");
});

test("postes: sem faulty, a varredura completa não roda a cada tick; faulty novo entra em até 1 s", () => {
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  runtime.mapLoaded = true;
  let typeGets = 0;
  for (let i = 0; i < 798; i++) {
    const d = { id: `b${i}`, cx: -46.62, cy: -23.6575, faulty: false };
    Object.defineProperty(d, "type", { get() { typeGets++; return "building"; } });
    state.drawings.push(d);
  }
  const pole = sanitizeObject({ type: "pole", cx: -46.62, cy: -23.65, height: 9, faulty: true }, 0);
  state.drawings.push(pole);
  let now = 1000;
  const poles = createPoles({
    state, geo, runtime, poleRuntime: createPoleRuntime(),
    hooks: { document: { hidden: false }, now: () => now, random: () => 0.5 },
  });
  poles.tickPoleFlicker(); // primeira varredura: acha o faulty, cria rt (next = 3000)
  assert.equal(poles.poleRuntime.get(pole.id).on, true);
  typeGets = 0;
  // 13 ticks de 70 ms = 910 ms: sem nova varredura completa.
  for (let i = 0; i < 13; i++) { now += 70; poles.tickPoleFlicker(); }
  assert.ok(typeGets < 100, `varredura completa repetida: ${typeGets} leituras de type em 910 ms`);
  // O flicker do faulty conhecido continua no ritmo de sempre.
  now = 3000;
  poles.tickPoleFlicker();
  assert.equal(poles.poleRuntime.get(pole.id).on, false, "faulty conhecido parou de piscar");
  // Faulty novo (criado/ligado depois) é detectado na revarredura (≤ 1 s).
  const pole2 = sanitizeObject({ type: "pole", cx: -46.61, cy: -23.65, height: 9, faulty: true }, 1);
  state.drawings.push(pole2);
  now += 1001;
  poles.tickPoleFlicker();
  assert.ok(poles.poleRuntime.has(pole2.id), "faulty novo não foi detectado após a revarredura");
});

test("postes: aba oculta não pisca nem varre; voltar retoma", () => {
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  runtime.mapLoaded = true;
  const pole = sanitizeObject({ type: "pole", cx: -46.62, cy: -23.65, height: 9, faulty: true }, 0);
  state.drawings.push(pole);
  const doc = { hidden: false };
  let now = 1000;
  const poles = createPoles({
    state, geo, runtime, poleRuntime: createPoleRuntime(),
    hooks: { document: doc, now: () => now, random: () => 0.5 },
  });
  poles.tickPoleFlicker(); // rt criado, next = 3000
  doc.hidden = true;
  now = 10000; // muito depois do next, mas oculto: nada muda
  poles.tickPoleFlicker();
  assert.equal(poles.poleRuntime.get(pole.id).on, true, "poste piscou com a aba oculta");
  doc.hidden = false;
  poles.tickPoleFlicker(); // voltou: o flicker atrasado acontece
  assert.equal(poles.poleRuntime.get(pole.id).on, false, "flicker não retomou ao voltar");
});

// ---------------------------------------------------------------------------
// App real montado: os 4 intervalos do bootstrap, disparados sem
// argumento como o navegador dispara, com a aba oculta.
// ---------------------------------------------------------------------------

function makeAppCtx() {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const storage = createMemoryStorage();
  let clock = 100000;
  const intervals = [];
  const app = createApp({
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html", search: "" },
    storage,
    search: "",
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: (fn) => { fn(clock); return 1; },
    now: () => clock,
    registerDomContentLoaded: false,
    hooks: {},
  });
  return { app, doc, intervals, advance: (ms) => { clock += ms; } };
}

const totalSets = (map) => [...map.sources.values()].reduce((n, s) => n + s.sets, 0);

test("app real: aba oculta congela os 4 ticks; ocupante do portal ressincroniza ao voltar", () => {
  const { app, doc, intervals, advance } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  const map = app.runtime.map;
  map.zoom = 16;
  // Portal com ocupante + fogueira (fumaça/fogo) na cena.
  const portal = {
    id: "obj-portal-1", type: "portal-interdimensional",
    cx: -46.62, cy: -23.6575, hx: 4.5, hy: 4.5, rot: 0, fx: 1, fy: 1,
    height: 9, color: "#7b5cff", alpha: 0,
  };
  app.state.drawings.push(portal);
  app.state.drawings.push(sanitizeObject(
    { type: "campfire", cx: -46.62, cy: -23.6575, hx: 1.3, hy: 1.3, seed: 1 }, 2,
  ));
  const occupant = {
    id: "tok-1", name: "Ana", stand: "", type: "player", color: "#8f63d9",
    size: "M", image: "", initiative: false, freeCoords: null, range: 50,
    vision: 3, col: 0, row: 0, inCar: null, inPortal: portal.id,
  };
  app.state.tokens.push(occupant);
  const fireAll = () => { for (const { fn } of intervals) fn(); };

  fireAll(); // visível: portal anima e ocupante sincroniza na célula do portal
  const cell = app.geo.lngLatToCell(portal.cx, portal.cy);
  assert.equal(occupant.col, cell.col);
  assert.equal(occupant.row, cell.row);
  assert.ok(map.getSource("portal-source").data.features.length > 0);

  // Aba oculta + portal movido "por fora" (outra aba/sync): nenhum
  // tick escreve, e a célula do ocupante fica para a volta.
  doc.hidden = true;
  portal.cx += app.geo.dlon * 3;
  portal.cy += app.geo.dlat * 2;
  const setsBefore = totalSets(map);
  for (let i = 0; i < 10; i++) { advance(120); fireAll(); }
  assert.equal(totalSets(map), setsBefore, "algum tick escreveu com a aba oculta");

  // Voltou o foco: primeiro tick visível ressincroniza o ocupante
  // na célula nova do portal e o VFX volta a animar.
  doc.hidden = false;
  advance(120);
  fireAll();
  const newCell = app.geo.lngLatToCell(portal.cx, portal.cy);
  assert.equal(occupant.col, newCell.col, "ocupante dessincronizado após aba oculta");
  assert.equal(occupant.row, newCell.row, "ocupante dessincronizado após aba oculta");
  assert.ok(totalSets(map) > setsBefore, "ticks não retomaram ao voltar");
  assert.ok(map.getSource("portal-source").data.features.length > 0);
});

test("app real: vento com mapa afastado não escreve nas fontes das árvores", () => {
  const { app, intervals, advance } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  const map = app.runtime.map;
  app.state.wind = 50;
  app.state.showTrees = true;
  map.zoom = 16;
  const windTick = intervals[0].fn;
  assert.equal(intervals[0].ms, 120);
  windTick();
  const lower = map.getSource("trees-lower-src");
  const upper = map.getSource("trees-upper-src");
  assert.ok(lower.sets > 0 && upper.sets > 0, "vento não escreveu no zoom de jogo");
  map.zoom = WIND_MIN_ZOOM - 2;
  advance(120);
  windTick(); // congela uma vez
  const frozen = lower.sets + upper.sets;
  for (let i = 0; i < 10; i++) { advance(120); windTick(); }
  assert.equal(lower.sets + upper.sets, frozen, "vento escreveu com o mapa afastado no app real");
});
