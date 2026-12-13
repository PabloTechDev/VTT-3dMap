/**
 * Xandre — tests/pr55-direcao-gradual-veiculos-interior.test.mjs
 * PR 55: direção gradual (toque gira pouco, segurar acelera
 * até o teto, soltar para, ré como volante) + veículos
 * guardados em interiores (colocar, persistir, renderizar,
 * embarcar/desembarcar dentro, não dirigir dentro, sem
 * órfão em excluir/substituir/undo).
 *
 * Apps montados de verdade via createApp (mestre e jogador),
 * sem fakes injetando as conexões sob teste.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { sanitizeObject, getObject } from "../src/entities/objects.js";
import {
  steerAngleDeg,
  steerRateDegPerSec,
  STEER_MAX_DEG_S,
} from "../src/entities/vehicles.js";
import { interiorHiddenLayers, syncAfterMove, snapshotChildrenLocal, scaleChildrenFromSnapshot } from "../src/entities/interiors.js";
import { FakeDocument, FakeWindow, FakeMap, FakeMapLibre, FakeMarker, FakeEl, token } from "./fakes.mjs";

const flush = async (n = 24) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
const deg = (rad) => (rad * 180) / Math.PI;
const clone = (v) => JSON.parse(JSON.stringify(v));

function makeApp({ players = false } = {}) {
  const doc = new FakeDocument();
  const joy = new FakeEl("div");
  joy.hidden = true;
  const joyBtns = ["up", "left", "right", "down"].map((dir) => {
    const b = new FakeEl("button");
    b.dataset.moveDir = dir;
    return b;
  });
  joy.querySelectorAll = (sel) => (sel === "[data-move-dir]" ? joyBtns : []);
  doc.els.set("move-joystick", joy);
  const win = new FakeWindow();
  let now = 100000;
  const rafQueue = [];
  const intervals = [];
  const search = players ? "?view=players" : "";
  const app = createApp({
    document: doc,
    window: win,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    search,
    storage: createMemoryStorage(),
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    now: () => now,
    registerDomContentLoaded: false,
    hooks: {},
  });
  if (players) app.bootstrapPlayers();
  else app.bootstrapMaster();
  app.runtime.mapLoaded = true;
  app.runtime.map = new FakeMap();
  return {
    app, doc, win, joyBtns, rafQueue, intervals,
    advance: (ms) => { now += ms; },
    get now() { return now; },
    frames(n, stepMs = 50) {
      for (let i = 0; i < n; i++) {
        now += stepMs;
        app.vehicles.driveStep(now);
      }
    },
  };
}

const CX = -46.62, CY = -23.6575;
function garageWithBike(app, over = {}) {
  const parent = sanitizeObject({
    id: "galpao", type: "galpao-industrial", cx: CX, cy: CY,
    hx: 15, hy: 12, rot: 0, height: 8, color: "#666666",
    children: [{
      id: "bike-dentro", type: "bike", cx: CX + 0.00003, cy: CY,
      rot: 0.4, color: "#2f7fd0", ...over,
    }],
  }, 0);
  app.state.drawings.push(parent);
  return { parent, bike: parent.children[0] };
}
function cityCar(app, { type = "car", rot = 0, id = "carro-rua" } = {}) {
  const center = app.geo.cellToCenter(142, 164);
  const car = sanitizeObject({ id, type, cx: center[0], cy: center[1], rot }, 0);
  app.state.drawings.push(car);
  return car;
}
function select(app, d) {
  app.state.selectedObjectId = d.id;
  app.state.selectedObjectIds = [d.id];
}

// ---------------------------------------------------------------------------
// Parte 1 — direção gradual
// ---------------------------------------------------------------------------

test("PR55 curva: toque 100–150 ms gira 3–8°, teto 150°/s, 90° em ~0,86 s", () => {
  assert.ok(steerAngleDeg(0, 100) > 3 && steerAngleDeg(0, 100) < 8, `100ms=${steerAngleDeg(0, 100)}`);
  assert.ok(steerAngleDeg(0, 125) > 3 && steerAngleDeg(0, 125) < 8, `125ms=${steerAngleDeg(0, 125)}`);
  assert.ok(steerAngleDeg(0, 150) > 3 && steerAngleDeg(0, 150) < 8, `150ms=${steerAngleDeg(0, 150)}`);
  assert.equal(STEER_MAX_DEG_S, 150);
  assert.equal(steerRateDegPerSec(0), 20, "começa devagar");
  assert.ok(steerRateDegPerSec(300) > steerRateDegPerSec(100), "acelera segurando");
  assert.equal(steerRateDegPerSec(2000), 150, "trava no teto");
  assert.ok(Math.abs(steerAngleDeg(0, 856) - 90) < 1.5, `90° em ~856ms: ${steerAngleDeg(0, 856)}`);
  assert.ok(steerAngleDeg(0, 1000) > 105, "segurar além de 1 s continua a curva (sem alvo de 90°)");
});

test("PR55 mestre: segurar acelera, soltar para, reapertar recomeça do devagar", () => {
  const ctx = makeApp();
  const car = cityCar(ctx.app);
  select(ctx.app, car);
  assert.ok(ctx.app.vehicles.driveKey({ key: "a", preventDefault() {} }));
  ctx.frames(4); // 200 ms
  const first = deg(car.rot);
  ctx.frames(4); // +200 ms, já acelerado
  const second = deg(car.rot) - first;
  assert.ok(second > first * 1.5, `acelerou: primeiros 200ms=${first}°, próximos=${second}°`);
  ctx.app.vehicles.releaseDriveKey("a");
  const stopped = car.rot;
  ctx.frames(6);
  assert.ok(Math.abs(car.rot - stopped) < 1e-9, "soltar para de girar (não completa 90°)");
  // Reapertar: toque de 100 ms gira poucos graus de novo.
  assert.ok(ctx.app.vehicles.driveKey({ key: "a", preventDefault() {} }));
  ctx.frames(2);
  ctx.app.vehicles.releaseDriveKey("a");
  const tap = deg(car.rot - stopped);
  assert.ok(tap > 2 && tap < 6, `reaperto recomeça devagar: ${tap}° em 100 ms`);
});

test("PR55 ré como carro: S não vira a frente; S+A/S+D arco ao contrário (volante)", () => {
  for (const [key, rotSign, cySign] of [["a", -1, 1], ["d", 1, -1]]) {
    const ctx = makeApp();
    const car = cityCar(ctx.app, { rot: 0 }); // frente leste
    select(ctx.app, car);
    const x0 = car.cx, y0 = car.cy;
    ctx.app.vehicles.driveKey({ key: "s", preventDefault() {} });
    ctx.frames(2);
    assert.equal(car.rot, 0, "S sozinho recua sem virar a frente");
    assert.ok(car.cx < x0, "recuou para oeste");
    ctx.app.vehicles.driveKey({ key, preventDefault() {} });
    ctx.frames(6); // S+volante em ré
    assert.equal(Math.sign(car.rot), rotSign,
      `S+${key}: frente balança para o lado oposto ao pedido`);
    assert.equal(Math.sign(car.cy - y0), cySign,
      `S+${key}: traseira descreve o arco para o lado pedido`);
    assert.ok(car.cx < x0, "continua recuando");
  }
});

test("PR55 mesma lógica: bicicleta e carro giram igual; piloto e mestre também", async () => {
  const angles = [];
  for (const type of ["bike", "car", "caminhao"]) {
    const ctx = makeApp();
    const car = cityCar(ctx.app, { type });
    select(ctx.app, car);
    ctx.app.vehicles.driveKey({ key: "a", preventDefault() {} });
    ctx.frames(8); // 400 ms
    angles.push(deg(car.rot));
  }
  assert.ok(Math.abs(angles[0] - angles[1]) < 1e-9 && Math.abs(angles[1] - angles[2]) < 1e-9,
    `mesmo ângulo para todos: ${angles}`);

  // Piloto pelo joystick virtual, heartbeat não reinicia a curva.
  const ctx = makeApp({ players: true });
  const car = cityCar(ctx.app, { type: "bike" });
  const tok = { ...token("tok-ana", { name: "Ana" }), col: 140, row: 160, ownerUid: "uid-ana", boardedAt: null, moveSeq: 0 };
  ctx.app.state.tokens.push(tok);
  ctx.app.cloud.uid = "uid-ana";
  ctx.app.cloud.sendMoveIntent = () => Promise.resolve();
  assert.ok(ctx.app.movement.sendIntent("board", { carId: car.id }));
  const left = ctx.joyBtns.find((b) => b.dataset.moveDir === "left");
  left.fire("pointerdown", { preventDefault() {} });
  await flush();
  ctx.frames(4);
  const first = deg(car.rot);
  // Heartbeat do piloto (mesmas teclas) não pode zerar a aceleração.
  assert.ok(ctx.app.movement.sendIntent("drive", { keys: ["a"] }));
  ctx.frames(4);
  assert.ok(deg(car.rot) - first > first * 1.5, "heartbeat mantém a aceleração");
  left.fire("pointerup", {});
  await flush();
  const stopped = car.rot;
  ctx.frames(4);
  assert.ok(Math.abs(car.rot - stopped) < 1e-9, "soltar o joystick para o giro");
});

test("PR55 fiação: driveLoop chamado como o navegador chama (RAF com/sem argumento)", () => {
  const ctx = makeApp();
  const car = cityCar(ctx.app);
  select(ctx.app, car);
  assert.ok(ctx.app.vehicles.driveKey({ key: "a", preventDefault() {} }));
  assert.ok(ctx.rafQueue.length >= 1, "driveLoop agendado via RAF do app montado");
  const x0 = car.cx;
  ctx.advance(50);
  ctx.rafQueue.shift()(); // navegador pode chamar sem argumento útil
  ctx.advance(50);
  const next = ctx.rafQueue.shift();
  if (next) next(999999999); // timestamp do RAF não casa com hooks.now: não pode virar NaN/salto
  assert.ok(Number.isFinite(car.rot) && car.rot > 0, `girou sem NaN: rot=${car.rot}`);
  assert.ok(Number.isFinite(car.cx) && car.cx !== x0, "avançou em arco");
  ctx.advance(50);
  ctx.app.vehicles.driveStep(); // sem argumento também é seguro
  assert.ok(Number.isFinite(car.rot));
  ctx.app.vehicles.releaseDriveKey("a");
});

// ---------------------------------------------------------------------------
// Parte 2 — veículos no interior
// ---------------------------------------------------------------------------

test("PR55 colocar: mestre guarda bicicleta no galpão; pai move/gira/redimensiona e ela acompanha", () => {
  const ctx = makeApp();
  const parent = sanitizeObject({
    id: "galpao", type: "galpao-industrial", cx: CX, cy: CY,
    hx: 15, hy: 12, rot: 0, height: 8, color: "#666666",
  }, 0);
  ctx.app.state.drawings.push(parent);
  ctx.app.interiors.enterEditInterior("galpao");
  ctx.app.build.placePointObject("bike", { lng: CX + 0.00004, lat: CY + 0.00002 });
  assert.equal(parent.children.length, 1);
  const bike = parent.children[0];
  assert.equal(bike.type, "bike");
  assert.ok(Number.isFinite(bike.lx) && Number.isFinite(bike.ly) && Number.isFinite(bike.lrot),
    "posição/rotação relativas ao pai");
  const lx = bike.lx, ly = bike.ly;
  // Mover o pai: filho acompanha mantendo a local.
  parent.cx += 0.0002;
  syncAfterMove(ctx.app.state, [parent]);
  assert.ok(Math.abs(bike.lx - lx) < 1e-9 && Math.abs(bike.ly - ly) < 1e-9, "local preservada");
  assert.ok(bike.cx > CX + 0.0002, "absoluta acompanhou o pai");
  // Girar o pai: frente da bicicleta gira junto (lrot preservado).
  const lrot = bike.lrot;
  parent.rot = Math.PI / 2;
  syncAfterMove(ctx.app.state, [parent]);
  assert.ok(Math.abs(bike.lrot - lrot) < 1e-9);
  assert.ok(Math.abs(bike.rot - (Math.PI / 2 + lrot)) < 1e-6, "rot = pai + lrot");
  // Redimensionar o pai: a local escala proporcionalmente.
  const snap = snapshotChildrenLocal(parent);
  const oldHx = parent.hx, oldHy = parent.hy;
  parent.hx *= 2;
  scaleChildrenFromSnapshot(parent, snap, oldHx, oldHy);
  assert.ok(Math.abs(bike.lx - snap[0].lx * 2) < 1e-6, "local acompanhou o tamanho do pai");
  // Arrastar o filho direto atualiza a local.
  const beforeDrag = { lx: bike.lx, ly: bike.ly };
  bike.cx += 0.00005;
  syncAfterMove(ctx.app.state, [bike]);
  assert.ok(
    Math.abs(bike.lx - beforeDrag.lx) > 0.1 || Math.abs(bike.ly - beforeDrag.ly) > 0.1,
    "arrasto do filho vira local nova",
  );
});

test("PR55 persistência: save/export/import/nuvem (mesmo payload) preservam veículo filho e ocupante; save antigo carrega", () => {
  const payload = {
    version: 3,
    tokens: [{ ...token("tok-ana", { name: "Ana" }), col: 140, row: 160, inCar: "bike-dentro", ownerUid: "uid-ana", boardedAt: 5 }],
    pins: [],
    drawings: [{
      id: "galpao", type: "galpao-industrial", cx: CX, cy: CY, hx: 15, hy: 12,
      rot: 0.2, height: 8, color: "#666666",
      children: [{ id: "bike-dentro", type: "bike", cx: CX + 0.00003, cy: CY, rot: 0.6, color: "#2f7fd0", scale: 1.5 }],
    }],
    exploredRLE: [],
    settings: {},
  };
  const a = makeApp();
  a.app.store.applyPayload(clone(payload));
  const bikeA = getObject(a.app.state, "bike-dentro");
  assert.ok(bikeA && bikeA.type === "bike", "veículo filho carregou");
  assert.equal(bikeA.scale, 1.5, "escala do PR 46 preservada no filho");
  assert.ok(Number.isFinite(bikeA.lx), "local derivada na leitura");
  assert.equal(a.app.state.tokens[0].inCar, "bike-dentro", "ocupante continua embarcado");
  // Round-trip pelo payload de save (local/export/cloud PR 33/sync usam o mesmo).
  const saved = clone(a.app.store.buildSavePayload());
  assert.equal(saved.drawings[0].children[0].id, "bike-dentro");
  const b = makeApp();
  b.app.store.applyPayload(saved);
  assert.ok(getObject(b.app.state, "bike-dentro"), "round-trip preserva o filho");
  assert.equal(b.app.state.tokens[0].inCar, "bike-dentro");
  // Fixture de campanha antiga, sem veículo filho: carrega igual.
  const old = clone(payload);
  delete old.drawings[0].children;
  old.tokens[0].inCar = null;
  const c = makeApp();
  c.app.store.applyPayload(old);
  assert.equal(c.app.state.drawings.length, 1);
  assert.ok(!("children" in c.app.state.drawings[0]));
  // Profundidade: veículo não tem interior; neto veículo (prof. 2) entra.
  const deep = sanitizeObject({
    id: "p", type: "sobrado", cx: CX, cy: CY, hx: 10, hy: 10, height: 9, color: "#777777",
    children: [{
      id: "quarto", type: "rect", cx: CX, cy: CY, hx: 5, hy: 5, height: 3, color: "#888888",
      children: [{ id: "bike-neta", type: "bike", cx: CX, cy: CY, color: "#2f7fd0", children: [{ id: "x", type: "mesa", cx: CX, cy: CY }] }],
    }],
  }, 0);
  assert.equal(deep.children[0].children[0].type, "bike", "veículo neto (profundidade 2) preservado");
  assert.ok(!("children" in deep.children[0].children[0]), "veículo não ganha interior");
});

test("PR55 render: fora só cidade, dentro só filhos; badge e pick acompanham a vista", () => {
  const ctx = makeApp();
  const { parent, bike } = garageWithBike(ctx.app);
  const car = cityCar(ctx.app);
  const tok = { ...token("tok-ana", { name: "Ana" }), inCar: bike.id, ownerUid: "uid-ana", boardedAt: 1 };
  ctx.app.state.tokens.push(tok);
  const carIds = () => new Set(
    (ctx.app.runtime.map.getSource("cars-source").data?.features || []).map((f) => f.properties.id),
  );
  ctx.app.vehicles.refreshCars();
  ctx.app.vehicles.syncCarBadges();
  assert.ok(carIds().has(car.id) && !carIds().has(bike.id), "fora: carro da rua sim, bicicleta guardada não");
  assert.ok(!ctx.app.vehicles._debug.carBadges.has(bike.id), "fora: sem fichinha flutuando sobre o galpão");
  assert.equal(ctx.app.vehicles.pickCar({ x: 0, y: 0 }, { lng: bike.cx, lat: bike.cy }), null,
    "fora: não clica na bicicleta através da parede");
  ctx.app.interiors.enterInterior(parent.id);
  ctx.app.vehicles.refreshCars();
  ctx.app.vehicles.syncCarBadges();
  assert.ok(carIds().has(bike.id) && !carIds().has(car.id), "dentro: bicicleta sim, carro da rua não (sem duplicar)");
  assert.ok(ctx.app.vehicles._debug.carBadges.has(bike.id), "dentro: fichinha do ocupante aparece");
  assert.equal(ctx.app.vehicles.pickCar({ x: 0, y: 0 }, { lng: bike.cx, lat: bike.cy })?.id, bike.id,
    "dentro: clica na bicicleta guardada");
  assert.ok(!interiorHiddenLayers().includes("cars-3d"), "camada de carros visível no interior");
  assert.ok(!interiorHiddenLayers().includes("beam-glow"), "farol do veículo guardado aparece");
  ctx.app.interiors.exitInterior();
  ctx.app.vehicles.refreshCars();
  assert.ok(carIds().has(car.id) && !carIds().has(bike.id), "ao sair, volta a cidade");
});

test("PR55 embarque no interior: jogador embarca/desembarca dentro; dirigir e andar recusados com aviso", async () => {
  const ctx = makeApp({ players: true });
  const { parent, bike } = garageWithBike(ctx.app);
  const cell = ctx.app.geo.lngLatToCell(parent.cx, parent.cy);
  const tok = { ...token("tok-ana", { name: "Ana" }), col: cell.col, row: cell.row, ownerUid: "uid-ana", boardedAt: null, moveSeq: 0 };
  ctx.app.state.tokens.push(tok);
  ctx.app.cloud.uid = "uid-ana";
  const sent = [];
  ctx.app.cloud.sendMoveIntent = (intent) => { sent.push(intent); return Promise.resolve(); };
  // Fora do interior não embarca no veículo guardado.
  assert.equal(ctx.app.movement.sendIntent("board", { carId: bike.id }), false);
  assert.match(ctx.doc.getElementById("move-status").textContent, /interior/);
  // Dentro: embarca e vira piloto.
  ctx.app.interiors.enterInterior(parent.id);
  assert.ok(ctx.app.movement.sendIntent("board", { carId: bike.id }), "embarcou lá dentro");
  assert.equal(tok.inCar, bike.id);
  assert.equal(ctx.app.movement.roleOf(tok), "driver");
  assert.equal(sent.at(-1).interior, parent.id, "intenção carrega o interior para o mestre validar");
  // Dirigir lá dentro: recusado com aviso, bicicleta não sai do lugar.
  const bx = bike.cx, by = bike.cy;
  assert.equal(ctx.app.movement.sendIntent("drive", { keys: ["a"] }), false);
  assert.match(ctx.doc.getElementById("move-status").textContent, /interior/);
  ctx.frames(4);
  assert.equal(bike.cx, bx); assert.equal(bike.cy, by);
  // Andar a pé lá dentro também continua recusado.
  assert.equal(ctx.app.movement.sendIntent("step", { dx: 1, dy: 0 }), false);
  // Desembarcar dentro: destino dentro da pegada do pai.
  const dest = ctx.app.geo.lngLatToCell(parent.cx + 0.00005, parent.cy);
  assert.ok(ctx.app.movement.sendIntent("exit", {
    col: dest.col, row: dest.row, lng: parent.cx + 0.00005, lat: parent.cy,
  }), "desembarcou lá dentro");
  assert.equal(tok.inCar, null);
  // Desembarcar clicando fora do galpão não teleporta.
  assert.ok(ctx.app.movement.sendIntent("board", { carId: bike.id }));
  const far = ctx.app.geo.lngLatToCell(parent.cx + 0.01, parent.cy);
  assert.equal(ctx.app.movement.sendIntent("exit", {
    col: far.col, row: far.row, lng: parent.cx + 0.01, lat: parent.cy,
  }), false);
  assert.equal(tok.inCar, bike.id, "continua embarcada");
  await flush();
});

test("PR55 mestre valida intenção do interior: embarca, recusa dirigir, desembarca", () => {
  const ctx = makeApp();
  const { parent, bike } = garageWithBike(ctx.app);
  const cell = ctx.app.geo.lngLatToCell(parent.cx, parent.cy);
  const tok = { ...token("tok-ana", { name: "Ana" }), col: cell.col, row: cell.row, ownerUid: "uid-ana", boardedAt: null, moveSeq: 0 };
  ctx.app.state.tokens.push(tok);
  const board = ctx.app.movement.applyRemoteIntent("uid-ana",
    { kind: "board", seq: 1, carId: bike.id, interior: parent.id });
  assert.equal(board.ok, true, "mestre aceita embarque no interior");
  assert.equal(tok.inCar, bike.id);
  const drive = ctx.app.movement.applyRemoteIntent("uid-ana",
    { kind: "drive", seq: 2, keys: ["w"], interior: parent.id });
  assert.equal(drive.ok, false);
  assert.match(drive.reason, /interior/);
  const dest = ctx.app.geo.lngLatToCell(parent.cx + 0.00005, parent.cy);
  const exit = ctx.app.movement.applyRemoteIntent("uid-ana",
    { kind: "exit", seq: 3, col: dest.col, row: dest.row, lng: parent.cx + 0.00005, lat: parent.cy, interior: parent.id });
  assert.equal(exit.ok, true, "mestre aceita desembarque no interior");
  assert.equal(tok.inCar, null);
  // Sem o campo interior (cliente antigo/fora), embarque no guardado é recusado.
  const outside = ctx.app.movement.applyRemoteIntent("uid-ana",
    { kind: "board", seq: 4, carId: bike.id });
  assert.equal(outside.ok, false);
});

test("PR55 mestre não dirige veículo guardado (aviso, sem soltar o acoplamento)", () => {
  const ctx = makeApp();
  const { bike } = garageWithBike(ctx.app);
  select(ctx.app, bike);
  const bx = bike.cx, lx = bike.lx;
  assert.ok(ctx.app.vehicles.driveKey({ key: "w", preventDefault() {} }), "tecla consumida");
  ctx.frames(6);
  assert.equal(bike.cx, bx, "não andou");
  assert.equal(bike.lx, lx, "local intacta");
  assert.equal(ctx.app.vehicles.setDriveKeys(bike.id, ["w"], { source: "uid-ana" }), false);
});

test("PR55 sem órfão: excluir pai/filho (individual e massa) solta ocupantes; pai travado recusado", () => {
  // Individual: excluir o pai com ocupante na bicicleta guardada.
  let ctx = makeApp();
  let { parent, bike } = garageWithBike(ctx.app);
  let tok = { ...token("tok-ana"), col: 10, row: 10 };
  ctx.app.state.tokens.push(tok);
  ctx.app.vehicles.boardCar([tok], bike, { quiet: true });
  assert.equal(tok.inCar, bike.id);
  ctx.app.build.deleteObject(parent.id, true);
  assert.equal(ctx.app.state.drawings.length, 0);
  assert.equal(tok.inCar, null, "ocupante solto no mapa, não preso");
  // Massa: excluir pai + filho selecionados.
  ctx = makeApp();
  ({ parent, bike } = garageWithBike(ctx.app));
  tok = { ...token("tok-ana"), col: 10, row: 10 };
  ctx.app.state.tokens.push(tok);
  ctx.app.vehicles.boardCar([tok], bike, { quiet: true });
  ctx.app.state.selectedObjectIds = [parent.id, bike.id];
  ctx.app.hooks.confirm = () => true;
  const res = ctx.app.build.bulkDelete();
  assert.equal(res.removed, 2);
  assert.equal(tok.inCar, null);
  // Pai travado em edição: nem individual nem massa apaga.
  ctx = makeApp();
  ({ parent, bike } = garageWithBike(ctx.app));
  ctx.app.interiors.enterEditInterior(parent.id);
  ctx.app.build.deleteObject(parent.id, true);
  assert.ok(getObject(ctx.app.state, parent.id), "pai travado intacto");
  ctx.app.state.selectedObjectIds = [parent.id];
  ctx.app.hooks.confirm = () => true;
  assert.equal(ctx.app.build.bulkDelete().removed, 0, "massa não conta o travado como removido");
  assert.ok(getObject(ctx.app.state, parent.id));
  // Filho veículo ocupado apagado em edição: ocupante solto.
  tok = { ...token("tok-ana"), col: 10, row: 10 };
  ctx.app.state.tokens.push(tok);
  ctx.app.vehicles.boardCar([tok], bike, { quiet: true });
  ctx.app.build.deleteObject(bike.id, true);
  assert.equal(tok.inCar, null);
  assert.ok(getObject(ctx.app.state, parent.id), "pai continua");
});

test("PR55 substituir: filho vira veículo; veículo ocupado e pai com interior bloqueados", () => {
  const ctx = makeApp();
  const parent = sanitizeObject({
    id: "galpao", type: "galpao-industrial", cx: CX, cy: CY, hx: 15, hy: 12,
    height: 8, color: "#666666",
    children: [{ id: "mesa1", type: "mesa", cx: CX, cy: CY, hx: 0.9, hy: 0.6, height: 1, color: "#6b4a2f" }],
  }, 0);
  ctx.app.state.drawings.push(parent);
  ctx.app.hooks.confirm = () => true;
  ctx.app.state.selectedObjectIds = ["mesa1"];
  assert.equal(ctx.app.build.replaceSelected("bike").replaced, 1, "mesa guardada vira bicicleta guardada");
  const bike = parent.children[0];
  assert.equal(bike.type, "bike");
  assert.ok(Number.isFinite(bike.lx), "continua filha, com local");
  // Ocupada: substituir é bloqueado com aviso.
  const tok = { ...token("tok-ana"), col: 10, row: 10 };
  ctx.app.state.tokens.push(tok);
  ctx.app.vehicles.boardCar([tok], bike, { quiet: true });
  ctx.app.state.selectedObjectIds = ["mesa1"];
  const blocked = ctx.app.build.replaceSelected("car");
  assert.equal(blocked.replaced, 0);
  assert.equal(blocked.blocked[0].reason, "veículo com ocupantes");
  // Pai com interior ocupado: bloqueado (não deixa filho órfão).
  ctx.app.state.selectedObjectIds = ["galpao"];
  const blockedParent = ctx.app.build.replaceSelected("sobrado");
  assert.equal(blockedParent.replaced, 0);
  assert.match(blockedParent.blocked[0].reason, /interior/);
  assert.equal(tok.inCar, bike.id, "ocupante intacto");
});

test("PR55 undo/redo: desfazer colocação com ocupante solta o token; refazer não prende", () => {
  const ctx = makeApp();
  const parent = sanitizeObject({
    id: "galpao", type: "galpao-industrial", cx: CX, cy: CY,
    hx: 15, hy: 12, height: 8, color: "#666666",
  }, 0);
  ctx.app.state.drawings.push(parent);
  ctx.app.interiors.enterEditInterior("galpao");
  ctx.app.build.placePointObject("bike", { lng: CX, lat: CY });
  const bike = parent.children[0];
  const tok = { ...token("tok-ana"), col: 10, row: 10 };
  ctx.app.state.tokens.push(tok);
  ctx.app.vehicles.boardCar([tok], bike, { quiet: true });
  assert.equal(tok.inCar, bike.id);
  ctx.app.tokens.undoMove(); // desfaz a colocação da bicicleta
  assert.ok(!getObject(ctx.app.state, bike.id), "bicicleta desfeita");
  assert.equal(tok.inCar, null, "ocupante solto, visível no mapa");
  ctx.app.tokens.redoMove();
  assert.ok(getObject(ctx.app.state, bike.id), "bicicleta refeita");
  assert.equal(tok.inCar, null, "refazer não prende o token de volta");
});

test("PR55 sync: cars da rua não move veículo guardado; payload leva o filho", () => {
  const ctx = makeApp();
  const { bike } = garageWithBike(ctx.app);
  const bx = bike.cx, lx = bike.lx;
  ctx.app.sync.applyRemoteCars({ cars: [{ id: bike.id, cx: bx + 0.01, cy: CY + 0.01, rot: 2 }] });
  assert.equal(bike.cx, bx, "posição relativa ao pai não é sobrescrita");
  assert.equal(bike.lx, lx);
  const payload = ctx.app.store.buildSavePayload();
  assert.equal(payload.drawings[0].children[0].id, bike.id, "broadcast/save levam o filho");
});

test("PR55 extras: A+D avança reto; duplicar pai/filho e massa no veículo guardado", () => {
  // A+D juntos: giros se cancelam, avança reto na frente.
  let ctx = makeApp();
  const car = cityCar(ctx.app);
  select(ctx.app, car);
  ctx.app.vehicles.driveKey({ key: "a", preventDefault() {} });
  ctx.app.vehicles.driveKey({ key: "d", preventDefault() {} });
  const x0 = car.cx, y0 = car.cy;
  ctx.frames(4);
  assert.equal(car.rot, 0, "A+D não gira");
  assert.ok(car.cx > x0 && Math.abs(car.cy - y0) < 1e-12, "avança reto");
  // Soltar D: A passa a mandar, do devagar.
  ctx.app.vehicles.releaseDriveKey("d");
  ctx.frames(2);
  assert.ok(deg(car.rot) > 2 && deg(car.rot) < 6, "A recomeça devagar ao soltar D");

  // Duplicar o pai leva a bicicleta junto (id novo, local igual).
  ctx = makeApp();
  const { parent, bike } = garageWithBike(ctx.app);
  select(ctx.app, parent);
  ctx.app.build.duplicateSelected();
  assert.equal(ctx.app.state.drawings.length, 2);
  const copy = ctx.app.state.drawings[1];
  assert.equal(copy.children[0].type, "bike");
  assert.notEqual(copy.children[0].id, bike.id);
  assert.ok(Math.abs(copy.children[0].lx - bike.lx) < 1e-9, "cópia mantém a posição relativa");
  // Massa no filho: cor e tamanho (escala PR 46) sem soltar do pai.
  ctx.app.state.selectedObjectIds = [bike.id];
  assert.equal(ctx.app.build.bulkColor("#ff0000").changed, 1);
  assert.equal(bike.color, "#ff0000");
  assert.equal(ctx.app.build.bulkScale(2).changed, 1);
  assert.equal(bike.scale, 2);
  assert.ok(Number.isFinite(bike.lx), "continua filha depois da massa");
});
