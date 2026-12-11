/**
 * Xandre — tests/pr40-player-move.test.mjs
 * PR 40 (movimentação individual dos personagens)
 *
 * Mestre vincula token a jogador (um por jogador, revincular
 * substitui); jogador anda só com o dele (WASD/setas,
 * joystick, arrastar, clicar), respeitando grid e visão;
 * primeiro a entrar no veículo pilota, passageiro que tenta
 * andar sai, piloto sai arrastando/clicando fora e o controle
 * passa adiante; direção do veículo é relativa a ele (W
 * frente, S ré, A esquerda, D direita) para jogador e mestre.
 * Transporte: intenção em `chats/move_{uid}/intent`, mestre
 * valida e aplica, broadcast de sempre sincroniza.
 *
 * Firebase falso copiado de tests/pr37-gm-npc.test.mjs e apps
 * montados de verdade via createApp (mestre + Ana + Bia).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { sanitizeObject } from "../src/entities/objects.js";
import {
  assignTokenOwner, linkedTokenFor, vehicleDriver, isVehicleDriver,
  relativeDriveVector, sanitizeMoveIntent, canPlayerSeeCell,
} from "../src/entities/player-move.js";
import { FakeDocument, FakeWindow, FakeMapLibre, FakeMarker, FakeEl, token } from "./fakes.mjs";

class FakeSnap {
  constructor(key, value) { this.key = key; this._value = value; }
  exists() { return this._value !== undefined && this._value !== null; }
  val() { return this._value === undefined ? null : this._value; }
}
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

class FakeRef {
  constructor(db, path) {
    this.db = db;
    this.path = path.replace(/^\/+|\/+$/g, "");
    this.key = this.path.split("/").filter(Boolean).pop() || null;
    this._limit = null;
  }
  _parts() { return this.path.split("/").filter(Boolean); }
  _node(create = false) {
    let node = this.db.data;
    for (const p of this._parts()) {
      if (node[p] === undefined) {
        if (!create) return undefined;
        node[p] = {};
      }
      node = node[p];
    }
    return node;
  }
  _parent() {
    const parts = this._parts();
    parts.pop();
    let node = this.db.data;
    for (const p of parts) {
      if (node[p] === undefined) return undefined;
      node = node[p];
    }
    return node;
  }
  on(ev, fn) {
    this.db._addListener(this.path, ev, fn);
    if (ev === "value") fn(new FakeSnap(this.key, clone(this._node())));
    if (ev === "child_added") {
      const node = this._node();
      if (node && typeof node === "object") {
        const entries = Object.entries(node);
        const slice = this._limit ? entries.slice(-this._limit) : entries;
        for (const [k, v] of slice) fn(new FakeSnap(k, clone(v)));
      }
    }
    return fn;
  }
  off(ev, fn) { this.db._removeListener(this.path, ev, fn); }
  async once() { return new FakeSnap(this.key, clone(this._node())); }
  async set(v) {
    const parts = this._parts();
    const key = parts.pop();
    let node = this.db.data;
    for (const p of parts) {
      if (node[p] === undefined || typeof node[p] !== "object" || node[p] === null) node[p] = {};
      node = node[p];
    }
    const existed = node[key] !== undefined;
    node[key] = clone(v);
    this.db._emit(this.path, existed ? "child_changed" : "child_added");
    return undefined;
  }
  async update(obj) {
    const node = this._node(true);
    Object.assign(node, clone(obj));
    this.db._emit(this.path, "child_changed");
    return undefined;
  }
  async remove() {
    const parent = this._parent();
    if (parent && this.key) delete parent[this.key];
    this.db._emit(this.path, "child_removed");
    return undefined;
  }
  push(v) {
    const key = `push_${++this.db._pushSeq}`;
    const child = new FakeRef(this.db, this.path ? `${this.path}/${key}` : key);
    child.key = key;
    if (v !== undefined) child.set(v);
    return child;
  }
  catch() { return Promise.resolve(); }
  limitToLast(n) {
    const r = new FakeRef(this.db, this.path);
    r._limit = n;
    return r;
  }
  onDisconnect() { return { set: async () => {} }; }
}

class FakeDatabase {
  constructor() {
    this.data = {};
    this.listeners = new Map();
    this._pushSeq = 0;
  }
  ref(path) { return new FakeRef(this, path); }
  _addListener(path, ev, fn) {
    const k = `${path}|${ev}`;
    if (!this.listeners.has(k)) this.listeners.set(k, []);
    this.listeners.get(k).push(fn);
  }
  _removeListener(path, ev, fn) {
    const k = `${path}|${ev}`;
    const list = this.listeners.get(k) || [];
    this.listeners.set(k, list.filter((f) => f !== fn));
  }
  _emit(path, childKind) {
    const parts = path.split("/").filter(Boolean);
    for (let i = parts.length; i >= 0; i--) {
      const p = parts.slice(0, i).join("/");
      for (const fn of this.listeners.get(`${p}|value`) || []) {
        const node = new FakeRef(this, p)._node();
        fn(new FakeSnap(p.split("/").pop() || null, clone(node)));
      }
    }
    if (parts.length) {
      const parent = parts.slice(0, -1).join("/");
      const key = parts[parts.length - 1];
      const node = new FakeRef(this, path)._node();
      for (const fn of this.listeners.get(`${parent}|${childKind}`) || []) {
        fn(new FakeSnap(key, clone(node)));
      }
    }
  }
  read(path) { return clone(new FakeRef(this, path)._node()); }
}

class FakeAuth {
  constructor(uid) {
    this.uid = uid;
    this.currentUser = null;
    this.listeners = [];
  }
  onAuthStateChanged(fn) {
    this.listeners.push(fn);
    queueMicrotask(() => fn(this.currentUser));
    return () => { this.listeners = this.listeners.filter((f) => f !== fn); };
  }
  async setPersistence() { return undefined; }
  async signInWithEmailAndPassword(email) {
    const u = { uid: this.uid, email, displayName: null, isAnonymous: false };
    this._setUser(u);
    return { user: u };
  }
  async signOut() { this._setUser(null); }
  _setUser(u) {
    this.currentUser = u;
    for (const fn of [...this.listeners]) fn(u);
  }
}

/** Um Firebase compartilhado; cada jogador tem o próprio Auth (uid). */
function makeSharedFirebase() {
  const db = new FakeDatabase();
  return {
    db,
    forUid(uid) {
      const auth = new FakeAuth(uid);
      const authFn = () => auth;
      authFn.Auth = { Persistence: { LOCAL: "local" } };
      authFn.GoogleAuthProvider = class {};
      return {
        apps: [{ name: "[DEFAULT]" }],
        initializeApp() { return this.apps[0]; },
        auth: authFn,
        database: () => db,
        _db: db,
        _auth: auth,
      };
    },
  };
}


class FakeAuthHost extends FakeEl {
  constructor() {
    super("div");
    this.form = new FakeEl("form");
    this.form.elements = { email: new FakeEl("input"), password: new FakeEl("input") };
    this.err = new FakeEl("p");
    this.buttons = { signup: new FakeEl("button"), google: new FakeEl("button"), reset: new FakeEl("button") };
  }
  querySelector(sel) {
    if (sel === "form") return this.form;
    if (sel === ".auth-err") return this.err;
    if (sel === '[data-a="signup"]') return this.buttons.signup;
    if (sel === '[data-a="google"]') return this.buttons.google;
    if (sel === '[data-a="reset"]') return this.buttons.reset;
    return null;
  }
  querySelectorAll(sel) { return sel === "button" ? [new FakeEl("button")] : []; }
}

const FAKE_CFG = { apiKey: "test-api-key", databaseURL: "https://test-project.firebaseio.com" };
async function flush(times = 24) {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

function makeApp(shared, uid, search) {
  const doc = new FakeDocument();
  doc.els.set("auth-host", new FakeAuthHost());
  doc.els.set("join-auth", new FakeAuthHost());
  // Joystick falso com os 4 botões (o HTML real tem os mesmos).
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
  const intervals = [];
  let now = 100000;
  const app = createApp({
    document: doc,
    window: win,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    search,
    storage: createMemoryStorage(),
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null,
    firebaseConfig: FAKE_CFG,
    firebaseGlobal: shared.forUid(uid),
    // Timers imediatos: debounce/throttle de sync não seguram o teste.
    setTimeout: (fn) => { queueMicrotask(fn); return 1; },
    clearTimeout: () => {},
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    now: () => now,
    registerDomContentLoaded: false,
    hooks: {},
  });
  return { app, doc, win, joy, joyBtns, intervals, advance: (ms) => { now += ms; }, uid };
}

/** Mesa: mestre + Ana + Bia, tokens vinculados, carro no mapa. */
async function makeTable() {
  const shared = makeSharedFirebase();
  const master = makeApp(shared, "uid-mestre", "");
  master.app.bootstrap();
  await master.app.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await master.app.cloud.cloudCreateRoom();
  await flush();
  const code = master.app.cloud.room;

  const st = master.app.state;
  const anaTok = { ...token("tok-ana", { name: "Ana" }), col: 140, row: 160, ownerUid: null, boardedAt: null, moveSeq: 0 };
  const biaTok = { ...token("tok-bia", { name: "Bia" }), col: 144, row: 160, ownerUid: null, boardedAt: null, moveSeq: 0 };
  const npcTok = { ...token("tok-npc", { name: "NPC" }), col: 148, row: 160, ownerUid: null, boardedAt: null, moveSeq: 0 };
  st.tokens.push(anaTok, biaTok, npcTok);
  const carCenter = master.app.geo.cellToCenter(142, 164);
  const car = sanitizeObject({ type: "car", cx: carCenter[0], cy: carCenter[1], rot: 0 }, 0);
  st.drawings.push(car);
  assignTokenOwner(st, "tok-ana", "uid-ana");
  assignTokenOwner(st, "tok-bia", "uid-bia");
  master.app.store.persistState();
  await flush();

  const players = {};
  for (const [key, uid, name] of [["ana", "uid-ana", "Ana"], ["bia", "uid-bia", "Bia"]]) {
    const p = makeApp(shared, uid, `?view=players&room=${code}`);
    p.app.bootstrapPlayers();
    await p.app.cloud.authLogin(`${key}@test.com`, "123456");
    await flush();
    await p.app.cloud.cloudJoin(code, name);
    await flush();
    p.name = name;
    players[key] = p;
  }
  await flush();
  return { shared, master, code, car, ...players };
}

const tokOf = (app, id) => app.state.tokens.find((t) => t.id === id);

// ---------------------------------------------------------------------------
// Puro: vínculo, piloto, vetor relativo, intenção
// ---------------------------------------------------------------------------

test("vínculo: um token por jogador, revincular substitui, desvincular limpa", () => {
  const state = { tokens: [{ id: "a", ownerUid: null }, { id: "b", ownerUid: null }] };
  assignTokenOwner(state, "a", "uid-ana");
  assert.equal(linkedTokenFor(state, "uid-ana").id, "a");
  assignTokenOwner(state, "b", "uid-ana");
  assert.equal(state.tokens[0].ownerUid, null, "vínculo anterior substituído");
  assert.equal(linkedTokenFor(state, "uid-ana").id, "b");
  assignTokenOwner(state, "b", null);
  assert.equal(linkedTokenFor(state, "uid-ana"), null);
  assert.equal(assignTokenOwner(state, "sumiu", "uid-ana"), null);
});

test("piloto: primeiro vinculado a entrar; sem vinculado, ninguém pilota", () => {
  const car = { id: "car1" };
  const state = { drawings: [car], tokens: [
    { id: "npc", inCar: "car1", ownerUid: null, boardedAt: 1 },
    { id: "bia", inCar: "car1", ownerUid: "uid-bia", boardedAt: 30 },
    { id: "ana", inCar: "car1", ownerUid: "uid-ana", boardedAt: 20 },
  ] };
  assert.equal(vehicleDriver(state, car).id, "ana");
  assert.ok(isVehicleDriver(state, state.tokens[2]));
  assert.ok(!isVehicleDriver(state, state.tokens[1]));
  state.tokens[2].inCar = null; // piloto saiu: controle passa adiante
  assert.equal(vehicleDriver(state, car).id, "bia");
  const semVinculo = { drawings: [car], tokens: [{ id: "npc", inCar: "car1", ownerUid: null, boardedAt: 1 }] };
  assert.equal(vehicleDriver(semVinculo, car), null);
});

test("direção relativa: W frente, S ré, A esquerda, D direita em qualquer orientação", () => {
  const near = (v, x, y) => Math.abs(v[0] - x) < 1e-9 && Math.abs(v[1] - y) < 1e-9;
  // Frente para leste (rot 0): W leste, A norte, D sul.
  assert.ok(near(relativeDriveVector(0, ["w"]), 1, 0));
  assert.ok(near(relativeDriveVector(0, ["s"]), -1, 0));
  assert.ok(near(relativeDriveVector(0, ["a"]), 0, 1));
  assert.ok(near(relativeDriveVector(0, ["d"]), 0, -1));
  // Frente para norte (rot 90°): W norte, A oeste, D leste.
  assert.ok(near(relativeDriveVector(Math.PI / 2, ["w"]), 0, 1));
  assert.ok(near(relativeDriveVector(Math.PI / 2, ["a"]), -1, 0));
  assert.ok(near(relativeDriveVector(Math.PI / 2, ["d"]), 1, 0));
  // Frente para oeste (180°) e sul (270°).
  assert.ok(near(relativeDriveVector(Math.PI, ["w"]), -1, 0));
  assert.ok(near(relativeDriveVector(Math.PI, ["a"]), 0, -1));
  assert.ok(near(relativeDriveVector((3 * Math.PI) / 2, ["w"]), 0, -1));
  assert.ok(near(relativeDriveVector((3 * Math.PI) / 2, ["d"]), -1, 0));
  // 45°: W é nordeste normalizado; W+A cancela o leste.
  const d45 = relativeDriveVector(Math.PI / 4, ["w"]);
  assert.ok(near(d45, Math.SQRT1_2, Math.SQRT1_2));
  assert.ok(near(relativeDriveVector(Math.PI / 4, ["w", "a"]), 0, 1));
  assert.deepEqual(relativeDriveVector(0, ["w", "s"]), [0, 0]);
  assert.deepEqual(relativeDriveVector(0, []), [0, 0]);
});

test("intenção saneada: lixo da rede não vira movimento", () => {
  assert.equal(sanitizeMoveIntent(null), null);
  assert.equal(sanitizeMoveIntent({ kind: "teleport", seq: 1 }), null);
  assert.equal(sanitizeMoveIntent({ kind: "step", seq: 1, dx: 1, dy: 1 }), null, "diagonal não é passo");
  assert.equal(sanitizeMoveIntent({ kind: "step", seq: 0, dx: 1, dy: 0 }), null);
  assert.deepEqual(sanitizeMoveIntent({ kind: "step", seq: 3, dx: 5, dy: 0 }), { kind: "step", seq: 3, dx: 1, dy: 0 });
  assert.deepEqual(sanitizeMoveIntent({ kind: "drive", seq: 2, keys: ["w", "x", "w"] }), { kind: "drive", seq: 2, keys: ["w"] });
});

// ---------------------------------------------------------------------------
// Mesa montada: andar, sincronizar, permissões
// ---------------------------------------------------------------------------

test("mesa: Ana anda com WASD/setas, só o token dela, e sincroniza para mestre e Bia", async () => {
  const { master, ana, bia } = await makeTable();
  assert.equal(ana.app.movement.myToken().id, "tok-ana");
  assert.equal(ana.joy.hidden, false, "joystick aparece para quem tem token");
  const before = { ...tokOf(master.app, "tok-ana") };
  ana.win.fire("keydown", { key: "w", preventDefault() {} });
  ana.win.fire("keyup", { key: "w" });
  await flush();
  assert.equal(tokOf(master.app, "tok-ana").row, before.row + 1, "mestre aplicou o passo");
  assert.equal(tokOf(bia.app, "tok-ana").row, before.row + 1, "Bia viu o movimento");
  assert.equal(tokOf(master.app, "tok-bia").row, 160, "token da Bia não mexeu");
  // Seta também anda; token alheio não é movível por intenção forjada.
  ana.win.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  ana.win.fire("keyup", { key: "ArrowRight" });
  await flush();
  assert.equal(tokOf(master.app, "tok-ana").col, before.col + 1);
  const forged = master.app.movement.applyRemoteIntent("uid-ana", { kind: "step", seq: 999, dx: 1, dy: 0 });
  assert.ok(forged.ok, "intenção da Ana move o token da Ana");
  const semVinculo = master.app.movement.applyRemoteIntent("uid-estranho", { kind: "step", seq: 1, dx: 1, dy: 0 });
  assert.equal(semVinculo.ok, false, "quem não tem token não move nada");
});

test("mesa: joystick anda ao tocar e segurar repete; status mostra o papel", async () => {
  const { master, ana } = await makeTable();
  const up = ana.joyBtns.find((b) => b.dataset.moveDir === "up");
  up.fire("pointerdown", { preventDefault() {} });
  await flush();
  assert.equal(tokOf(master.app, "tok-ana").row, 161);
  // Segurar: o intervalo de repetição anda de novo.
  const repeat = ana.intervals.find((i) => i.ms === 280);
  assert.ok(repeat, "intervalo de repetição do joystick");
  repeat.fn();
  await flush();
  assert.equal(tokOf(master.app, "tok-ana").row, 162);
  up.fire("pointerup", {});
  assert.match(ana.doc.getElementById("move-status").textContent, /Ana/);
});

test("mesa: arrastar/clicar move o próprio token; fora da visão não move", async () => {
  const { master, ana } = await makeTable();
  const cell = { col: 141, row: 161 };
  const [lng, lat] = ana.app.geo.cellToCenter(cell.col, cell.row);
  assert.ok(ana.app.movement.handlePlayerMapClick({ point: { x: 0, y: 0 }, lngLat: { lng, lat } }));
  await flush();
  assert.deepEqual([tokOf(master.app, "tok-ana").col, tokOf(master.app, "tok-ana").row], [141, 161]);
  // Longe demais (fora do FOV): recusado nos dois lados, token fica.
  const far = ana.app.geo.cellToCenter(10, 10);
  const okLocal = ana.app.movement.sendIntent("drag", { col: 10, row: 10, lng: far[0], lat: far[1] });
  assert.equal(okLocal, false);
  const okRemote = master.app.movement.applyRemoteIntent("uid-ana", { kind: "drag", seq: 500, col: 10, row: 10 });
  assert.equal(okRemote.ok, false, "mestre também recusa destino fora da visão");
  await flush();
  assert.deepEqual([tokOf(master.app, "tok-ana").col, tokOf(master.app, "tok-ana").row], [141, 161]);
  assert.ok(canPlayerSeeCell(master.app.state, master.app.geo, 141, 162, null));
  assert.ok(!canPlayerSeeCell(master.app.state, master.app.geo, 10, 10, null));
});

test("mesa: vínculo persiste no save e revincular pelo diálogo substitui", async () => {
  const { master } = await makeTable();
  const payload = master.app.store.buildSavePayload();
  assert.equal(payload.tokens.find((t) => t.id === "tok-ana").ownerUid, "uid-ana");
  // Diálogo do token lista os jogadores da sala.
  master.app.tokens.openTokenDialog(tokOf(master.app, "tok-npc"));
  const sel = master.doc.getElementById("tk-owner");
  const values = sel.children.map((o) => o.value);
  assert.ok(values.includes("uid-ana") && values.includes("uid-bia"), `opções: ${values}`);
  master.doc.getElementById("tk-name").value = "NPC";
  sel.value = "uid-ana"; // revincula a Ana para o NPC
  master.app.tokens.saveTokenFromForm();
  assert.equal(tokOf(master.app, "tok-npc").ownerUid, "uid-ana");
  assert.equal(tokOf(master.app, "tok-ana").ownerUid, null, "um token por jogador");
  await flush();
});

// ---------------------------------------------------------------------------
// Veículos: piloto, passageiro, direção relativa, liberar controle
// ---------------------------------------------------------------------------

test("veículo: primeira a entrar pilota, passageiro não dirige e sai ao andar, controle passa adiante", async () => {
  const { master, ana, bia, car } = await makeTable();
  // Ana entra primeiro (clique no veículo), Bia depois.
  assert.ok(ana.app.movement.sendIntent("board", { carId: car.id }));
  await flush();
  assert.ok(bia.app.movement.sendIntent("board", { carId: car.id }));
  await flush();
  const mCar = master.app.state.drawings.find((d) => d.id === car.id);
  assert.equal(vehicleDriver(master.app.state, mCar).id, "tok-ana", "primeira a entrar é a piloto");
  assert.equal(bia.app.movement.roleOf(bia.app.movement.myToken()), "passenger");
  assert.equal(ana.app.movement.roleOf(ana.app.movement.myToken()), "driver");

  // Passageira tenta dirigir: recusado no mestre.
  const driveTry = master.app.movement.applyRemoteIntent("uid-bia", { kind: "drive", seq: 700, keys: ["w"] });
  assert.equal(driveTry.ok, false);
  // Passageira tenta andar: sai do veículo na direção pedida.
  bia.win.fire("keydown", { key: "s", preventDefault() {} });
  bia.win.fire("keyup", { key: "s" });
  await flush();
  assert.equal(tokOf(master.app, "tok-bia").inCar, null, "passageira saiu ao tentar andar");
  assert.equal(vehicleDriver(master.app.state, mCar).id, "tok-ana");

  // Bia entra de novo (passageira), Ana sai clicando fora:
  // Bia vira piloto na hora.
  assert.ok(bia.app.movement.sendIntent("board", { carId: car.id }));
  await flush();
  const out = ana.app.geo.cellToCenter(140, 162);
  assert.ok(ana.app.movement.handlePlayerMapClick({ point: { x: 0, y: 0 }, lngLat: { lng: out[0], lat: out[1] } }));
  await flush();
  assert.equal(tokOf(master.app, "tok-ana").inCar, null, "piloto saiu");
  assert.equal(vehicleDriver(master.app.state, mCar).id, "tok-bia", "controle liberado para a próxima");
});

test("veículo: piloto dirige relativo ao veículo (frente leste: W leste, A norte) e sincroniza", async () => {
  const { master, ana, bia, car } = await makeTable();
  assert.ok(ana.app.movement.sendIntent("board", { carId: car.id }));
  await flush();
  const mCar = master.app.state.drawings.find((d) => d.id === car.id);
  assert.equal(mCar.rot, 0, "frente para leste");
  const x0 = mCar.cx, y0 = mCar.cy;
  ana.win.fire("keydown", { key: "w", preventDefault() {} });
  await flush();
  // Mestre simula os frames da sessão do piloto.
  master.advance(50);
  assert.ok(master.app.vehicles.driveStep(100050));
  master.advance(50);
  master.app.vehicles.driveStep(100100);
  assert.ok(mCar.cx > x0, "W avançou para leste (frente do veículo)");
  assert.equal(mCar.cy, y0, "sem desvio lateral");
  assert.equal(mCar.rot, 0, "orientação não muda ao dirigir");
  ana.win.fire("keyup", { key: "w" });
  await flush();
  // A = esquerda do veículo = norte, mesmo com o mapa "para cima".
  const y1 = mCar.cy;
  ana.win.fire("keydown", { key: "a", preventDefault() {} });
  await flush();
  master.advance(50);
  master.app.vehicles.driveStep(100150);
  assert.ok(mCar.cy > y1, "A deslocou para a esquerda do veículo (norte)");
  ana.win.fire("keyup", { key: "a" });
  await flush();
  master.app.store.persistState();
  await flush();
  const biaCar = bia.app.state.drawings.find((d) => d.id === car.id);
  assert.ok(biaCar.cx > x0, "Bia viu o veículo andar");
});

test("veículo: mestre dirige relativo também e vence o piloto no mesmo veículo", async () => {
  const { master, ana, car } = await makeTable();
  assert.ok(ana.app.movement.sendIntent("board", { carId: car.id }));
  await flush();
  const mCar = master.app.state.drawings.find((d) => d.id === car.id);
  mCar.rot = Math.PI; // frente para oeste
  master.app.state.selectedObjectId = car.id;
  master.app.state.selectedObjectIds = [car.id];
  const x0 = mCar.cx;
  assert.ok(master.app.vehicles.driveKey({ key: "w", preventDefault() {} }));
  master.advance(50);
  master.app.vehicles.driveStep(100050);
  assert.ok(mCar.cx < x0, "W do mestre avança para oeste (frente do veículo), não para o norte do mapa");
  // Com o mestre dirigindo, intenção do piloto é recusada.
  const res = master.app.movement.applyRemoteIntent("uid-ana", { kind: "drive", seq: 800, keys: ["w"] });
  assert.equal(res.ok, false);
  master.app.vehicles._debug.driveKeys.clear();
  master.app.vehicles.driveStep(100100);
});

test("HTML/CSS PR40: joystick, campo de vínculo e toque só no próprio token", () => {
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(html, /id="move-joystick"/);
  assert.match(html, /data-move-dir="up"/);
  assert.match(html, /id="tk-owner"/);
  assert.match(css, /body\.players-only \.tk\.mine/);
  assert.match(css, /\.move-btn \{[^}]*width: 56px/);
  assert.doesNotMatch(readFileSync(new URL("../src/phone/phone.js", import.meta.url), "utf8"), /seed:marcelinho/);
});
