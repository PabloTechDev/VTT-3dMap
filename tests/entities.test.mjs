/**
 * Xandre — tests/entities.test.mjs
 * PR 3 (Entidades: estruturas, postes e veículos)
 *
 * Testes Node sem dependências (`node --test`). Os testes do PR 1
 * e do PR 2 continuam em `tests/store.test.mjs` e
 * `tests/map.test.mjs` e devem passar sem regressão — rode os
 * três juntos numa árvore PR 1 + PR 2 + delta PR 3 (que é o que
 * a branch do PR 3 será sobre a `main`).
 *
 * Tudo aqui é testado sem DOM e sem MapLibre real: o mapa é um
 * objeto falso com `getSource()`/`getLayer()`/`getZoom()`/
 * `getBounds()`/`project()`/`dragPan`, e os hooks de UI
 * (PR 4/5) são funções que registram chamadas.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createStore, createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { createFog } from "../src/map/fog.js";
import {
  OBJ_TYPES, VEHICLE_SPEC, isVehicle, OBJ_COLOR, OBJ_DEF_H, GHOST_TIERS,
  MIN_HALF, MAX_OBJECTS, POLE_TRIGGER_M, POLE_LIGHT_FACTOR,
  HL_ON, HL_OFF, TL_ON, TL_OFF, LAMP_ON, LAMP_OFF,
} from "../src/entities/specs.js";
import {
  getObject, newObjId, poleRadius, poleLightRadius, poleIsOn, rotDeg,
  vehicleLit, sanitizeObject, localToLngLat, lngLatToLocal, placeRing,
  boxPts, ellipsePts, localRing, objectParts, vehicleParts, vehicleBeams,
  wallParts, hutParts, campfireParts, fireFeatures, palmParts, grassParts,
  objectFeatures, outlinePts, outlineRing,
} from "../src/entities/objects.js";
import { createPoleRuntime, createPoles } from "../src/entities/poles.js";
import { createDrawings, objSig } from "../src/entities/drawings.js";
import {
  SMOKE_LIFE, SMOKE_MAX, SPIRAL, DRIVE_KEYS, mixHex, emitSmoke,
  carBadgeSig, createVehicles,
} from "../src/entities/vehicles.js";

const region = getRegion("diadema");

function makeCtx(overrides = {}) {
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const fog = createFog({ state, geo, runtime });
  const poles = createPoles({ state, geo, runtime, hooks: overrides.poleHooks || {} });
  const drawings = createDrawings({
    state, geo, runtime, poleRuntime: poles.poleRuntime, poles,
    hooks: overrides.drawHooks || {},
  });
  const notes = [];
  const vehicles = createVehicles({
    state, geo, runtime, fog, poles,
    hooks: {
      notify: (m, v) => notes.push([m, v]),
      setStatus: () => {},
      persistState: () => {},
      ...(overrides.vehicleHooks || {}),
    },
  });
  // Liga o refreshCars dos veículos no factory de desenhos (como o PR 7 fará).
  drawings._debug; // (sem efeito — só documenta que o debug existe)
  return { geo, state, runtime, fog, poles, drawings, vehicles, notes };
}

function fakeSource() {
  return { data: null, setData(d) { this.data = d; } };
}
function fakeMap(sources = {}) {
  return {
    getSource: (name) => sources[name] || null,
    getLayer: () => null,
    getZoom: () => 16,
    getBounds: () => ({
      getWest: () => -47, getEast: () => -46, getSouth: () => -24, getNorth: () => -23,
    }),
    project: ([lng, lat]) => ({ x: (lng + 46.62) * 10000, y: (lat + 23.65) * 10000 }),
    dragPan: { disable() {}, enable() {} },
    getCanvas: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0 }) }),
    setPaintProperty() {},
  };
}
const carObj = (over = {}) => sanitizeObject({ type: "car", cx: -46.62, cy: -23.6575, hx: 2.3, hy: 1, ...over }, 0);
const token = (over = {}) => ({
  id: "tok-1", name: "Jotaro", stand: "Star Platinum", type: "player",
  color: "#8f63d9", size: "M", image: "", initiative: true, freeCoords: null,
  range: 50, vision: 3, col: 100, row: 100, inCar: null, ...over,
});

// ---------------------------------------------------------------------------
// specs
// ---------------------------------------------------------------------------

test("specs: VEHICLE_SPEC, OBJ_COLOR, OBJ_DEF_H e constantes idênticos ao original", () => {
  assert.deepEqual(VEHICLE_SPEC.car, { hx: 2.3, hy: 1, h: 1.8, cap: 8, speed: 18, turn: 7, label: "Carro", em: "dentro do carro", beam: 14 });
  assert.deepEqual(VEHICLE_SPEC.bus, { hx: 6, hy: 1.3, h: 3.1, cap: 60, speed: 15, turn: 4, label: "Ônibus", em: "dentro do ônibus", beam: 18 });
  assert.deepEqual(VEHICLE_SPEC.metro, { hx: 19.4, hy: 1.5, h: 3.4, cap: 99, speed: 22, turn: 2.2, label: "Metrô", em: "dentro do metrô", beam: 26 });
  assert.deepEqual(VEHICLE_SPEC.bike, { hx: 1, hy: 0.35, h: 1.1, cap: 2, speed: 10, turn: 8, label: "Bicicleta", em: "na bicicleta", beam: 7, smoke: false, photo: true });
  // PR 30: 3 veículos novos (ver tests/pr30-structures.test.mjs para a geometria e a direção)
  assert.deepEqual(VEHICLE_SPEC.trator, { hx: 2.2, hy: 1.1, h: 2.6, cap: 2, speed: 8, turn: 5, label: "Trator", em: "no trator", beam: 12 });
  assert.deepEqual(VEHICLE_SPEC["rolo-compressor"], { hx: 2.8, hy: 1.2, h: 2.4, cap: 1, speed: 6, turn: 3.5, label: "Rolo compressor", em: "no rolo compressor", beam: 10 });
  assert.deepEqual(VEHICLE_SPEC.caminhao, { hx: 4.5, hy: 1.3, h: 3.2, cap: 3, speed: 16, turn: 3.5, label: "Caminhão", em: "no caminhão", beam: 16 });
  assert.equal(OBJ_COLOR.car, "#b83a4b");
  assert.equal(OBJ_COLOR.pole, "#2b2b35");
  assert.equal(OBJ_COLOR.grassH, "#2f8a3a");
  assert.equal(OBJ_DEF_H.building, 24);
  assert.equal(OBJ_DEF_H.campfire, 0.5);
  assert.equal(MAX_OBJECTS, 3000); // PR 58
  assert.equal(MIN_HALF, 0.75);
  assert.equal(POLE_TRIGGER_M, 100);
  assert.equal(POLE_LIGHT_FACTOR, 3.3);
  assert.equal(HL_ON, "#fff7c2");
  assert.equal(TL_ON, "#ff3b3b");
  assert.equal(LAMP_ON, "#fff1b0");
  assert.equal(GHOST_TIERS.join(","), "20,40,60,80");
  assert.equal(OBJ_TYPES.length, 51); // PR 14: 18 originais + tenda; PR 20: + 5 estruturas; PR 29: + 4 móveis; PR 30: + 22 estruturas; PR 31: + portal interdimensional
  assert.equal(isVehicle({ type: "car" }), true);
  assert.equal(isVehicle({ type: "bus" }), true);
  assert.equal(isVehicle({ type: "rect" }), false);
  assert.equal(isVehicle(null), false);
});

// ---------------------------------------------------------------------------
// sanitizeObject
// ---------------------------------------------------------------------------

test("sanitizeObject: rect, pole, veículo, defaults e clamps", () => {
  const r = sanitizeObject({ type: "rect", cx: -46.62, cy: -23.65, hx: 2, hy: 3 }, 0);
  assert.equal(r.height, 12); // default para tipo sem OBJ_DEF_H
  assert.equal(r.color, "#6f5a8d");
  assert.equal(r.fx, 1);
  const pole = sanitizeObject({ type: "pole", cx: -46.62, cy: -23.65, height: 9, faulty: true }, 1);
  assert.equal(pole.height, 9);
  assert.equal(pole.hx, poleRadius(pole));
  assert.equal(pole.faulty, true);
  const car = carObj();
  assert.deepEqual([car.hx, car.hy, car.height], [2.3, 1, 1.8]);
  assert.equal(car.lights, false);
  assert.equal(car.faulty, false);
  const small = sanitizeObject({ type: "rect", cx: -46.62, cy: -23.65, hx: 0.1, hy: 0.1, height: 999 }, 2);
  assert.equal(small.hx, MIN_HALF);
  assert.equal(small.height, 300);
  const badColor = sanitizeObject({ type: "rect", cx: -46.62, cy: -23.65, color: "vermelho" }, 3);
  assert.equal(badColor.color, "#6f5a8d");
  assert.equal(sanitizeObject({ type: "nave", cx: 0, cy: 0 }, 4), null);
  assert.equal(sanitizeObject({ type: "rect" }, 5), null);
  assert.equal(sanitizeObject(null, 6), null);
});

test("sanitizeObject: formato antigo a/b, wall, alpha e seed", () => {
  const old = sanitizeObject({ type: "rect", a: [-46.63, -23.66], b: [-46.62, -23.65] }, 0);
  assert.ok(old);
  assert.equal(old.cx, (-46.63 + -46.62) / 2);
  const circle = sanitizeObject({ type: "circle", a: [-46.63, -23.66], b: [-46.62, -23.65] }, 0);
  assert.equal(circle.cx, -46.63); // círculo usa o canto `a` como centro
  const wall = sanitizeObject({ type: "wall", cx: -46.62, cy: -23.65, pts: [[0, 0], [10, 0], [10, 5]] }, 0);
  assert.equal(wall.pts.length, 3);
  assert.equal(wall.w, 1.2);
  assert.equal(wall.hx, 10);
  assert.equal(sanitizeObject({ type: "wall", cx: -46.62, cy: -23.65, pts: [[0, 0]] }, 0), null);
  assert.equal(sanitizeObject({ type: "wall", cx: -46.62, cy: -23.65 }, 0), null);
  const ghost = sanitizeObject({ type: "rect", cx: -46.62, cy: -23.65, alpha: 40 }, 0);
  assert.equal(ghost.alpha, 40);
  const ghostCar = sanitizeObject({ type: "car", cx: -46.62, cy: -23.65, alpha: 40 }, 0);
  assert.equal(ghostCar.alpha, 0); // veículo nunca é fantasma
  const rock = sanitizeObject({ type: "rock", cx: -46.62, cy: -23.65 }, 2);
  assert.equal(typeof rock.seed, "number");
  assert.equal(rock.seed, sanitizeObject({ type: "rock", cx: -46.62, cy: -23.65 }, 2).seed);
});

// ---------------------------------------------------------------------------
// geometria e peças
// ---------------------------------------------------------------------------

test("geometria: localToLngLat/lngLatToLocal são inversas; rotDeg; boxPts", () => {
  const d = sanitizeObject({ type: "rect", cx: -46.62, cy: -23.65, hx: 5, hy: 4, rot: Math.PI / 4 }, 0);
  const [lng, lat] = localToLngLat(d, 3, -2);
  const [u, v] = lngLatToLocal(d, lng, lat);
  assert.ok(Math.abs(u - 3) < 1e-9 && Math.abs(v + 2) < 1e-9);
  assert.equal(rotDeg({ rot: Math.PI }), 180);
  assert.equal(boxPts(0, 0, 1, 2).length, 4);
  assert.equal(ellipsePts(1, 1, 4).length, 4);
  assert.equal(placeRing(d, [[0, 0], [1, 0], [1, 1]]).length, 4); // fecha o anel
  assert.equal(localRing(d).length, 4);
  assert.equal(localRing({ type: "triangle", hx: 2, hy: 2, fx: 1, fy: 1 }).length, 3);
});

test("objectParts: poste tem 2 peças; árvore/prédio/rocha determinísticos por seed", () => {
  const pole = sanitizeObject({ type: "pole", cx: -46.62, cy: -23.65, height: 9 }, 0);
  assert.equal(objectParts(pole).length, 2);
  const tree = sanitizeObject({ type: "tree", cx: -46.62, cy: -23.65, hx: 5, hy: 5, height: 18, seed: 42 }, 0);
  assert.deepEqual(objectParts(tree), objectParts(tree));
  assert.ok(objectParts(tree).length >= 3);
  const b1 = sanitizeObject({ type: "building", cx: -46.62, cy: -23.65, hx: 10, hy: 8, height: 24, seed: 7 }, 0);
  assert.deepEqual(objectParts(b1), objectParts(b1));
  const rock = sanitizeObject({ type: "rock", cx: -46.62, cy: -23.65, hx: 4, hy: 3, height: 5, seed: 9 }, 0);
  assert.equal(objectParts(rock).length, 3);
});

test("vehicleParts: carro 11 peças, ônibus 13, metrô 30, bicicleta 9; faróis mudam a cor", () => {
  assert.equal(vehicleParts(carObj()).length, 11);
  assert.equal(vehicleParts(sanitizeObject({ type: "bus", cx: -46.62, cy: -23.65 }, 0)).length, 13);
  assert.equal(vehicleParts(sanitizeObject({ type: "metro", cx: -46.62, cy: -23.65 }, 0)).length, 30);
  assert.equal(vehicleParts(sanitizeObject({ type: "bike", cx: -46.62, cy: -23.65 }, 0)).length, 9);
  const off = vehicleParts(carObj({ lights: false }));
  const on = vehicleParts(carObj({ lights: true }));
  assert.ok(off.some((p) => p.color === HL_OFF));
  assert.ok(on.some((p) => p.color === HL_ON));
  assert.ok(off.some((p) => p.color === TL_OFF));
  assert.ok(on.some((p) => p.color === TL_ON));
  assert.equal(vehicleBeams(carObj({ lights: false })), null);
  assert.equal(vehicleBeams(carObj({ lights: true })).length, 2);
});

test("wall/hut/campfire/palm/grass: contagens e determinismo", () => {
  const wall = sanitizeObject({ type: "wall", cx: -46.62, cy: -23.65, pts: [[0, 0], [10, 0], [10, 5]] }, 0);
  assert.equal(wallParts(wall).length, 2);
  const hut = sanitizeObject({ type: "hut", cx: -46.62, cy: -23.65, hx: 4, hy: 3, height: 4.5 }, 0);
  assert.equal(hutParts(hut).length, 1 + 3 + 4);
  const fire = sanitizeObject({ type: "campfire", cx: -46.62, cy: -23.65, hx: 1.3, hy: 1.3, height: 0.5, seed: 3 }, 0);
  assert.equal(campfireParts(fire).length, 1 + 8 + 4);
  assert.deepEqual(campfireParts(fire), campfireParts(fire));
  assert.equal(fireFeatures(fire, 1.5).length, 9); // PR 20: 3 camadas × 3 degraus (antes: 3 cilindros)
  const palm = sanitizeObject({ type: "palm", cx: -46.62, cy: -23.65, hx: 3, hy: 3, height: 9, seed: 5 }, 0);
  assert.deepEqual(palmParts(palm), palmParts(palm));
  const grass = sanitizeObject({ type: "grassH", cx: -46.62, cy: -23.65, hx: 3, hy: 3, height: 2.6, seed: 5 }, 0);
  assert.equal(grassParts(grass).length, 15); // PR 28: só pontinhas verticais (antes, PR 20: 1 + 14 tufos × 5 lâminas)
});

test("objectFeatures: preview achata; sway de árvore; outline", () => {
  const d = sanitizeObject({ type: "rect", cx: -46.62, cy: -23.65, hx: 2, hy: 2 }, 0);
  const feats = objectFeatures(d);
  assert.equal(feats[0].properties.tier, 0);
  const preview = objectFeatures({ ...d, id: "preview" });
  assert.equal(preview[0].properties.base, 0);
  assert.equal(preview[0].properties.height, 1);
  assert.equal(preview[0].properties.sway, 0);
  const pole = sanitizeObject({ type: "pole", cx: -46.62, cy: -23.65, height: 9 }, 0);
  assert.equal(outlinePts(pole).length, 16);
  assert.equal(outlineRing(pole).length, 17);
  assert.equal(outlinePts(sanitizeObject({ type: "wall", cx: -46.62, cy: -23.65, pts: [[0, 0], [1, 0], [1, 1]] }, 0)).length, 5);
});

test("vehicleLit/poleIsOn: com defeito usa o poleRuntime; sem defeito usa lights", () => {
  const rt = new Map([["obj-x", { on: false, next: 999 }]]);
  assert.equal(vehicleLit({ id: "obj-x", faulty: true, lights: false }, rt), false);
  assert.equal(vehicleLit({ id: "obj-x", faulty: true, lights: false }, new Map()), true);
  assert.equal(vehicleLit({ id: "obj-y", faulty: false, lights: true }, rt), true);
  assert.equal(poleIsOn({ id: "obj-x", faulty: true }, rt), false);
  assert.equal(poleIsOn({ id: "obj-x", faulty: false }, rt), true);
  assert.equal(poleLightRadius({ height: 9 }), 9 * 3.3);
  assert.equal(poleRadius({ height: 9 }), 0.36);
});

// ---------------------------------------------------------------------------
// postes
// ---------------------------------------------------------------------------

test("poles: updatePoleLighting só ilumina com jogador perto; sem jogador não muda nada", () => {
  const { state, geo, runtime, poles } = makeCtx();
  const pole = sanitizeObject({ type: "pole", cx: -46.62, cy: -23.6575, height: 9 }, 0);
  state.drawings.push(pole);
  assert.equal(poles.updatePoleLighting(), false);
  assert.ok(runtime.poleLit.every((v) => v === 0));
  const cell = geo.lngLatToCell(-46.62, -23.6575);
  state.tokens.push(token({ col: cell.col, row: cell.row }));
  assert.equal(poles.updatePoleLighting(), true);
  assert.ok(runtime.poleLit.some((v) => v === 1));
  assert.equal(poles.updatePoleLighting(), false); // segunda vez: nada mudou
  // jogador longe (>100 m) apaga a luz de novo
  state.tokens[0].col = 0;
  state.tokens[0].row = 0;
  assert.equal(poles.updatePoleLighting(), true);
  assert.ok(runtime.poleLit.every((v) => v === 0));
});

test("poles: tickPoleFlicker com relógio e aleatório injetados", () => {
  let now = 1000;
  const { state, runtime, poles } = makeCtx({
    poleHooks: { now: () => now, random: () => 0.5 },
  });
  runtime.mapLoaded = true;
  const pole = sanitizeObject({ type: "pole", cx: -46.62, cy: -23.65, height: 9, faulty: true }, 0);
  state.drawings.push(pole);
  poles.tickPoleFlicker(); // cria rt { on: true, next: 1000 + 500 + 0.5*3000 = 3000 }
  assert.equal(poles.poleRuntime.get(pole.id).on, true);
  now = 2999;
  poles.tickPoleFlicker();
  assert.equal(poles.poleRuntime.get(pole.id).on, true); // ainda não chegou
  now = 3000;
  poles.tickPoleFlicker();
  assert.equal(poles.poleRuntime.get(pole.id).on, false); // apagou
  // sem mapa carregado, não faz nada
  runtime.mapLoaded = false;
  const before = poles.poleRuntime.get(pole.id).on;
  now = 99999;
  poles.tickPoleFlicker();
  assert.equal(poles.poleRuntime.get(pole.id).on, before);
});

test("poles: refreshPoleVisuals escreve lamps/glow nas fontes falsas", () => {
  const lamps = fakeSource(), glow = fakeSource();
  const { state, runtime, poles } = makeCtx();
  runtime.mapLoaded = true;
  runtime.map = fakeMap({ "lamps-source": lamps, "glow-source": glow });
  state.drawings.push(sanitizeObject({ type: "pole", cx: -46.62, cy: -23.65, height: 9 }, 0));
  state.drawings.push(sanitizeObject({ type: "campfire", cx: -46.62, cy: -23.65, hx: 1.3, hy: 1.3, seed: 1 }, 1));
  poles.refreshPoleVisuals();
  assert.equal(lamps.data.features.length, 1);
  assert.equal(lamps.data.features[0].properties.color, LAMP_ON);
  assert.equal(glow.data.features.length, 2); // PR 48: 1 feição de luz por fonte (poste + fogueira), sem os 3 discos
});

// ---------------------------------------------------------------------------
// drawings
// ---------------------------------------------------------------------------

test("drawings: objSig/cache — igual reusa, mudou recalcula; limpeza do cache", () => {
  const { state, drawings } = makeCtx();
  const d = sanitizeObject({ type: "rect", cx: -46.62, cy: -23.65, hx: 2, hy: 2 }, 0);
  state.drawings.push(d);
  const f1 = drawings.cachedFeatures(d);
  const f2 = drawings.cachedFeatures(d);
  assert.equal(f1, f2); // mesma referência: veio do cache
  d.color = "#ff0000";
  const f3 = drawings.cachedFeatures(d);
  assert.notEqual(f3, f1);
  assert.equal(f3[0].properties.color, "#ff0000");
  assert.notEqual(objSig(d), objSig({ ...d, color: "#00ff00" }));
});

test("drawings: refreshDrawingsNow separa shapes/props/ghost/sway nas fontes falsas", () => {
  const sources = {
    "drawings-source": fakeSource(), "props-source": fakeSource(),
    "ghost-source": fakeSource(), "sway-source": fakeSource(),
  };
  const { state, runtime, drawings } = makeCtx();
  runtime.mapLoaded = true;
  runtime.map = fakeMap(sources);
  state.drawings.push(
    sanitizeObject({ type: "rect", id: "rect-1", cx: -46.62, cy: -23.65, hx: 2, hy: 2 }, 0),
    sanitizeObject({ type: "tree", id: "tree-1", cx: -46.621, cy: -23.651, hx: 5, hy: 5, height: 18, seed: 1 }, 1),
    sanitizeObject({ type: "rect", id: "rect-ghost", cx: -46.622, cy: -23.652, hx: 2, hy: 2, alpha: 40 }, 2),
    carObj({ id: "car-1" }),
  );
  drawings.refreshDrawingsNow();
  assert.equal(sources["drawings-source"].data.features.length, 1); // só o rect sólido
  assert.ok(sources["props-source"].data.features.length >= 1); // tronco da árvore
  assert.ok(sources["ghost-source"].data.features.length >= 1); // rect fantasma
  assert.ok(sources["sway-source"].data.features.length >= 1); // copas da árvore
  // veículo não vai para drawings-source (vai por refreshCars)
  assert.ok(!sources["drawings-source"].data.features.some((f) => f.properties.id === state.drawings[3].id));
});

test("drawings: refreshDrawings coalesce 16 ms; sem mapa não faz nada", () => {
  const timers = [];
  const { state, runtime, drawings } = makeCtx({
    drawHooks: { setTimeout: (fn) => { timers.push(fn); return 1; } },
  });
  drawings.refreshDrawings(); // mapLoaded false → nada
  assert.equal(timers.length, 0);
  runtime.mapLoaded = true;
  state.drawings.push(sanitizeObject({ type: "rect", cx: -46.62, cy: -23.65 }, 0));
  drawings.refreshDrawings();
  drawings.refreshDrawings();
  drawings.refreshDrawings();
  assert.equal(timers.length, 1); // 3 chamadas → 1 timer
  timers[0](); // dispara o refresh
});

test("drawings: afterPayloadBuild limpa poleRuntime e chama syncCarBadges", () => {
  let badges = 0;
  const { state, poles, drawings } = makeCtx({
    drawHooks: { syncCarBadges: () => { badges++; } },
  });
  poles.poleRuntime.set("obj-x", { on: false, next: 1 });
  state.selectedObjectId = "obj-x";
  state.selectedObjectIds = ["obj-x"];
  drawings.afterPayloadBuild();
  assert.equal(poles.poleRuntime.size, 0);
  assert.equal(state.selectedObjectId, null);
  assert.deepEqual(state.selectedObjectIds, []);
  assert.equal(badges, 1);
});

// ---------------------------------------------------------------------------
// veículos
// ---------------------------------------------------------------------------

test("vehicles: boardCar respeita a lotação; exitCar usa a espiral; releasePassengers", () => {
  const { state, vehicles } = makeCtx();
  const car = carObj();
  state.drawings.push(car);
  const t1 = token({ id: "tok-1" }), t2 = token({ id: "tok-2" }), t3 = token({ id: "tok-3" });
  state.tokens.push(t1, t2, t3);
  const bike = sanitizeObject({ type: "bike", cx: -46.62, cy: -23.6575 }, 1);
  state.drawings.push(bike);
  vehicles.boardCar([t1, t2, t3], bike);
  assert.equal(t1.inCar, bike.id);
  assert.equal(t2.inCar, bike.id);
  assert.equal(t3.inCar, null); // cap 2
  vehicles.boardCar([t3], bike);
  assert.equal(t3.inCar, null); // lotação máxima
  assert.ok(vehicles._debug.puffs !== undefined);
  vehicles.releasePassengers(bike);
  assert.equal(t1.inCar, null);
  assert.equal(t2.inCar, null);
  // sair do carro: células diferentes (espiral) e sem sobreposição
  vehicles.boardCar([t1, t2], car);
  const cell = vehicles._debug; // (só para documentar o acesso ao debug)
  assert.ok(cell);
  vehicles.exitCar([t1, t2], { col: 100, row: 100 }, { lng: -46.62, lat: -23.6575 });
  assert.equal(t1.inCar, null);
  assert.notEqual(`${t1.col},${t1.row}`, `${t2.col},${t2.row}`);
});

test("vehicles: driveStep move o carro para frente com WASD e relógio falso", () => {
  let now = 1000;
  const { state, vehicles } = makeCtx({
    vehicleHooks: {
      now: () => now,
      requestAnimationFrame: () => 0,
      refreshCars: () => {},
    },
  });
  const car = carObj({ rot: Math.PI / 2 }); // virado para +y, a direção do "w"
  state.drawings.push(car);
  state.selectedObjectId = car.id;
  state.selectedObjectIds = [car.id];
  const y0 = car.cy;
  assert.equal(vehicles.driveKey({ key: "w", preventDefault() {} }), true);
  assert.ok(vehicles._debug.driveKeys.has("w"));
  now = 1016; // dt = 0.016 s → 18 m/s * 0.016 ≈ 0.29 m para frente (+y)
  assert.equal(vehicles.driveStep(now), true);
  assert.ok(car.cy > y0);
  assert.equal(car.cx, -46.62); // reto, sem girar
  assert.equal(vehicles._debug.driveDirty, true);
  vehicles.stopDrive();
  assert.equal(vehicles._debug.driveDirty, false);
  // sem teclas, o passo para
  vehicles._debug.driveKeys.clear();
  assert.equal(vehicles.driveStep(now + 16), false);
});

test("vehicles: carro com defeito não anda e avisa (throttle 2500 ms)", () => {
  let now = 10000; // faultyWarn começa em 0: o 1º aviso só sai se now - 0 > 2500
  const { state, vehicles, notes } = makeCtx({
    vehicleHooks: { now: () => now, requestAnimationFrame: () => 0 },
  });
  const car = carObj({ faulty: true });
  state.drawings.push(car);
  state.selectedObjectId = car.id;
  state.selectedObjectIds = [car.id];
  assert.equal(vehicles.driveKey({ key: "w", preventDefault() {} }), true);
  assert.equal(vehicles._debug.driveKeys.size, 0);
  assert.ok(notes.some(([m]) => m.includes("com defeito")));
  now = 11000;
  vehicles.driveKey({ key: "w", preventDefault() {} });
  assert.equal(notes.filter(([m]) => m.includes("com defeito")).length, 1); // throttle
});

test("vehicles: emitSmoke — bicicleta não solta; limite SMOKE_MAX; mixHex", () => {
  const puffs = [];
  const bike = sanitizeObject({ type: "bike", cx: -46.62, cy: -23.65 }, 0);
  assert.equal(emitSmoke(bike, 1000, puffs), false);
  assert.equal(puffs.length, 0);
  const car = carObj();
  assert.equal(emitSmoke(car, 1000, puffs, "rear", () => 0.5), true);
  assert.equal(puffs.length, 1);
  for (let i = 0; i < 50; i++) emitSmoke(car, 1000 + i, puffs, "rear", () => 0.5);
  assert.equal(puffs.length, SMOKE_MAX);
  assert.equal(SMOKE_LIFE, 1700);
  assert.equal(mixHex([0, 0, 0], [255, 255, 255], 0.5), "rgb(128,128,128)");
  assert.equal(mixHex([38, 38, 44], [175, 175, 185], 0), "rgb(38,38,44)");
});

test("vehicles: tickSmoke expira partículas e escreve na fonte falsa", () => {
  let now = 1000;
  const smoke = fakeSource();
  const { state, runtime, vehicles } = makeCtx({
    vehicleHooks: { now: () => now },
  });
  runtime.mapLoaded = true;
  runtime.map = fakeMap({ "smoke-source": smoke, "fire-source": fakeSource() });
  state.drawings.push(sanitizeObject({ type: "campfire", cx: -46.62, cy: -23.6575, hx: 1.3, hy: 1.3, seed: 1 }, 0));
  vehicles.tickSmoke(); // fogueira solta fumaça (zoom 16, dentro dos bounds)
  assert.ok(vehicles._debug.puffs.length >= 1);
  assert.ok(smoke.data.features.length >= 1);
  // sem a fogueira, o próximo tick não emite nada novo e a partícula velha expira
  state.drawings = [];
  now = 1000 + SMOKE_LIFE + 1;
  vehicles.tickSmoke();
  assert.equal(vehicles._debug.puffs.length, 0);
  // sem mapa carregado, não faz nada
  runtime.mapLoaded = false;
  vehicles.tickSmoke();
});

test("vehicles: pickCar pelo mapa falso e pelo hitFootprint; seleção de tokens", () => {
  const car = carObj();
  const { state, runtime, vehicles } = makeCtx({
    vehicleHooks: {
      hitFootprint: (d) => d.id === car.id,
    },
  });
  state.drawings.push(car);
  runtime.map = {
    getLayer: () => true,
    queryRenderedFeatures: () => [{ properties: { id: car.id } }],
  };
  assert.equal(vehicles.pickCar({ x: 10, y: 10 }, { lng: -46.62, lat: -23.65 }), car);
  runtime.map = { getLayer: () => null };
  assert.equal(vehicles.pickCar({ x: 10, y: 10 }, { lng: -46.62, lat: -23.65 }), car);
  runtime.map = { getLayer: () => null };
  const { vehicles: v2 } = makeCtx({ vehicleHooks: { hitFootprint: () => false } });
  v2._debug; // (setup)
  state.tokens.push(token({ id: "tok-1" }), token({ id: "tok-2" }));
  vehicles.setTokenSelection(["tok-1", "tok-2"]);
  assert.deepEqual(vehicles.getSelectedTokens().map((t) => t.id), ["tok-1", "tok-2"]);
  assert.equal(vehicles.isTokenSelected("tok-1"), true);
  assert.equal(vehicles.isTokenSelected("tok-9"), false);
  assert.equal(carBadgeSig([token({ id: "tok-1" })], (id) => id === "tok-1", false), "tok-1:#8f63d9:Jotaro::1:0");
});

test("vehicles: groupMoveBy usa moveTokenToCell e pushHistory em grupo", () => {
  const moved = [], history = [];
  const { state, vehicles } = makeCtx({
    vehicleHooks: {
      moveTokenToCell: (t, col, row, opts) => {
        moved.push([t.id, col, row, opts]);
        return { token: t.id, col, row };
      },
      pushHistory: (a) => history.push(a),
    },
  });
  const t1 = token({ id: "tok-1", col: 10, row: 10 });
  const t2 = token({ id: "tok-2", col: 11, row: 10 });
  state.tokens.push(t1, t2);
  vehicles.groupMoveBy([t1], 1, 0);
  assert.deepEqual(moved[0].slice(0, 3), ["tok-1", 11, 10]);
  vehicles.groupMoveBy([t1, t2], 0, 2);
  assert.equal(history.length, 1);
  assert.equal(history[0].group.length, 2);
});

// ---------------------------------------------------------------------------
// integração com o store do PR 1
// ---------------------------------------------------------------------------

test("integração: createStore com as deps reais do PR 3 salva e recarrega desenhos", () => {
  const geo = createGeo(region);
  const state = createState(region);
  const storage = createMemoryStorage();
  const env = resolveEnv({ search: "" });
  const store = createStore({
    state, geo, region, storage, env,
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  state.drawings = [
    sanitizeObject({ type: "rect", cx: -46.62, cy: -23.65, hx: 4, hy: 3 }, 0),
    carObj(),
    sanitizeObject({ type: "wall", cx: -46.62, cy: -23.65, pts: [[0, 0], [5, 0]] }, 2),
    { type: "nave", cx: 0, cy: 0 }, // inválido: some no applyPayload
  ];
  state.tokens = [token({ id: "tok-1", inCar: "obj-inexistente" })];
  const payload = store.buildSavePayload();
  assert.equal(payload.version, 3);
  assert.equal(payload.drawings.length, 4);

  const state2 = createState(region);
  const store2 = createStore({
    state: state2, geo, region, storage, env,
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  store2.applyPayload(payload);
  assert.equal(state2.drawings.length, 3); // a "nave" foi descartada
  assert.equal(state2.drawings[1].type, "car");
  assert.equal(state2.drawings[1].hx, 2.3); // spec do veículo, não o hx do save
  assert.equal(state2.drawings[2].type, "wall");
  // passageiro cujo carro não existe mais volta para o mapa
  assert.equal(state2.tokens[0].inCar, null);
  // e com o carro presente, o passageiro fica
  const payload2 = JSON.parse(JSON.stringify(payload));
  payload2.tokens = [token({ id: "tok-1", inCar: state2.drawings[1].id })];
  const state3 = createState(region);
  const store3 = createStore({
    state: state3, geo, region, storage, env,
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  store3.applyPayload(payload2);
  assert.equal(state3.tokens[0].inCar, state3.drawings[1].id);
});

test("integração: MAX_OBJECTS limita os desenhos no applyPayload", () => {
  const geo = createGeo(region);
  const state = createState(region);
  const store = createStore({
    state, geo, region,
    storage: createMemoryStorage(), env: resolveEnv({ search: "" }),
    deps: { sanitizeObject, isVehicle, maxObjects: 2 },
  });
  store.applyPayload({
    version: 3,
    tokens: [], pins: [],
    drawings: [0, 1, 2, 3].map((i) => ({ type: "rect", cx: -46.62, cy: -23.65, hx: 2, hy: 2 })),
    exploredRLE: [],
    settings: {},
  });
  assert.equal(state.drawings.length, 2);
});

test("newObjId gera ids únicos no formato obj-<base36>", () => {
  const a = newObjId(), b = newObjId();
  assert.ok(a.startsWith("obj-"));
  assert.notEqual(a, b);
  assert.equal(getObject({ drawings: [{ id: "x" }] }, "x").id, "x");
  assert.equal(getObject({ drawings: [] }, "x"), null);
});
