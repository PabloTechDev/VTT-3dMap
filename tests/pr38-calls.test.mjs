/**
 * Xandre — tests/pr38-calls.test.mjs
 * PR 38 (frente chamadas) — assimetria solicitação→aceite.
 *
 * Bug relatado em teste real: A envia solicitação de contato
 * para B, B aceita (contato aparece com o nome definido por
 * B). B ligando para A: a chamada inicia, toca uma fração de
 * segundo e encerra sozinha. A ligando para B funciona.
 *
 * Causa: quem aceita grava o contato local como `accepted`
 * na hora; quem solicitou nasce `pending` e depende do
 * listener `requests/{B}/{A}` (`cloudWatchRequest`) para
 * virar `accepted`. `onIncomingCall` recusava na hora se o
 * contato LOCAL não estivesse `accepted` — então, se B liga
 * antes de o aceite chegar ao aparelho de A (aceite ainda em
 * trânsito, aba suspensa/offline, reentrada com save antigo
 * `pending`), A recusa instantaneamente mesmo com o aceite
 * já gravado no Firebase. E quem solicitou também não
 * conseguia ligar nesse estado: o botão nem aparecia e
 * `phoneCallStart` era no-op silencioso para `pending`.
 *
 * Correção: reconciliar o status a partir de `requests`
 * (os dois sentidos) ao entrar na sala, ao ligar e ao
 * receber — reparando o contato local sem apagar nome nem
 * agenda — antes de recusar/ignorar. Desconhecido, recusado,
 * ocupado, celular morto e NPC continuam como antes. Erro de
 * escrita ao iniciar a chamada (ou ao gravar o aceite) vira
 * aviso com o erro real, não encerramento misterioso.
 *
 * O Firebase falso é o mínimo da PR 37 (uid por jogador),
 * com três controles fiéis à rede real: segurar a entrega de
 * um listener (aceite gravado no servidor, notificação ainda
 * em trânsito), falhar escritas num caminho (PERMISSION_
 * DENIED) e segurar leituras `once` (verificação lenta, para
 * a corrida de cancelamento). As escritas exercitadas estão
 * dentro das regras documentadas (GUIA_FIREBASE.md: leitura
 * da sala para autenticados; `requests/$to/$from` só o $to
 * aceita/recusa; `calls/$id` e `inbox/$uid` qualquer
 * autenticado) — nenhum nó novo, nenhuma regra nova.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/main.js";
import { createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { createSync } from "../src/camera/sync.js";
import { createPhone } from "../src/phone/phone.js";
import { createCloud } from "../src/online/cloud.js";
import { makeCtx, FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeEl } from "./fakes.mjs";

// ---------------------------------------------------------------------------
// Firebase falso (mínimo da PR 37 + controles de rede)
// ---------------------------------------------------------------------------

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
  _failIfRuled() {
    for (const rule of this.db.failRules)
      if (this.path.includes(rule.prefix)) throw rule.error;
  }
  on(ev, fn) {
    this.db._addListener(this.path, ev, fn);
    if (ev === "value") this.db._deliver(`${this.path}|value`, fn, new FakeSnap(this.key, clone(this._node())));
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
  async once() {
    for (const gate of this.db.onceGates)
      if (this.path.includes(gate.prefix)) await gate.promise;
    return new FakeSnap(this.key, clone(this._node()));
  }
  async set(v) {
    this._failIfRuled();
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
    this._failIfRuled();
    const node = this._node(true);
    Object.assign(node, clone(obj));
    this.db._emit(this.path, "child_changed");
    return undefined;
  }
  async remove() {
    this._failIfRuled();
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
    this.holdKeys = new Set(); // "path|value" com entrega segurada
    this.held = []; // [key, fn, snap] aguardando release()
    this.failRules = []; // [{prefix, error}] escritas que falham
    this.onceGates = []; // [{prefix, promise}] leituras seguradas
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
  _deliver(key, fn, snap) {
    if (this.holdKeys.has(key)) this.held.push([key, fn, snap]);
    else fn(snap);
  }
  releaseHeld() {
    const held = this.held.splice(0);
    this.holdKeys.clear();
    for (const [, fn, snap] of held) fn(snap);
  }
  _emit(path, childKind) {
    const parts = path.split("/").filter(Boolean);
    for (let i = parts.length; i >= 0; i--) {
      const p = parts.slice(0, i).join("/");
      for (const fn of this.listeners.get(`${p}|value`) || []) {
        const node = new FakeRef(this, p)._node();
        this._deliver(`${p}|value`, fn, new FakeSnap(p.split("/").pop() || null, clone(node)));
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

/** Timer controlável: nada dispara sozinho (timeout de 45 s incluso). */
function makeTimer() {
  const pending = [];
  let seq = 0;
  return {
    pending,
    setTimeout: (fn, ms) => { const id = ++seq; pending.push({ id, fn, ms }); return id; },
    clearTimeout: (id) => { const i = pending.findIndex((t) => t.id === id); if (i >= 0) pending.splice(i, 1); },
    setInterval: (fn, ms) => { const id = ++seq; pending.push({ id, fn, ms, interval: true }); return id; },
    clearInterval: (id) => { const i = pending.findIndex((t) => t.id === id); if (i >= 0) pending.splice(i, 1); },
    run: (ms) => {
      const due = pending.filter((t) => t.ms === ms && !t.interval);
      for (const t of due) { pending.splice(pending.indexOf(t), 1); t.fn(); }
      return due.length;
    },
  };
}

function makePlayer(shared, uid, code) {
  const base = makeCtx();
  const { state, geo, region, runtime, hooks, storage } = base;
  const timer = makeTimer();
  hooks.setTimeout = timer.setTimeout;
  hooks.clearTimeout = timer.clearTimeout;
  hooks.setInterval = timer.setInterval;
  hooks.clearInterval = timer.clearInterval;
  const warnings = [];
  hooks.warn = (...args) => warnings.push(args.map(String).join(" "));
  const search = code ? `?view=players&room=${code}` : "";
  hooks.BroadcastChannel = null;
  base.doc.els.set("auth-host", new FakeAuthHost());
  base.doc.els.set("join-auth", new FakeAuthHost());
  hooks.location = { href: `http://localhost/mapa3d.html${search}`, search };
  hooks.firebaseConfig = FAKE_CFG;
  const firebase = shared.forUid(uid);
  hooks.firebaseGlobal = firebase;
  hooks.navigator = { clipboard: { writeText: async () => {} }, mediaDevices: null };
  const env = resolveEnv({ search, firebaseConfig: FAKE_CFG, firebaseGlobal: firebase });
  const phone = createPhone({ state, runtime, env, hooks, storage });
  const camRuntime = { chaseOn: false, playersGotFirst: false, lastRemoteSmoke: 0 };
  const deps = {
    chrome: base.chrome, fog: base.fog, tokens: base.tokens, pins: base.pins,
    drawings: base.drawings, wind: base.wind, vehicles: base.vehicles,
    store: base.store, tokenList: base.tokenList, build: base.build,
    initiative: base.initiative,
  };
  const sync = createSync({ state, geo, region, runtime, env, hooks, deps, getStore: () => base.store, camRuntime });
  deps.sync = sync;
  deps.phone = phone;
  const cloud = createCloud({ state, geo, region, runtime, env, hooks, deps, storage });
  hooks.cloud = cloud;
  return { ...base, env, phone, sync, cloud, firebase, uid, timer, warnings };
}

/** Mestre com sala + Ana e Bia dentro (celulares reais, join real). */
async function makeTable() {
  const shared = makeSharedFirebase();
  const master = makePlayer(shared, "uid-mestre", null);
  await master.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await master.cloud.cloudCreateRoom();
  await flush();
  const code = master.cloud.room;
  const players = {};
  for (const [key, uid, name] of [["ana", "uid-ana", "Ana"], ["bia", "uid-bia", "Bia"]]) {
    const p = makePlayer(shared, uid, code);
    p.phone.initPhone();
    await p.cloud.authLogin(`${key}@test.com`, "123456");
    await flush();
    await p.cloud.cloudJoin(code, name);
    await flush();
    p.name = name;
    players[key] = p;
  }
  return { shared, master, code, ...players };
}

const contactOf = (p, number) => p.phone.phone.data.contacts[number];

/** Liga pelo caminho real do celular, atende, confere ativa, desliga. */
async function callBothWays(caller, callee, callerArgNumber) {
  caller.phone.phone.view = "chat";
  caller.phone.phone.arg = callerArgNumber;
  caller.phone.phoneCallStart();
  await flush();
  assert.ok(caller.phone.phone.call, "quem ligou vê a tela de chamada");
  assert.equal(caller.phone.phone.call.status, "calling");
  assert.ok(callee.phone.phone.call, "quem recebe toca (não é recusado na hora)");
  assert.equal(callee.phone.phone.call.status, "ringing");
  assert.equal(callee.phone.phone.call.role, "callee");
  callee.cloud.cloudCallAccept();
  await flush();
  assert.equal(caller.phone.phone.call.status, "active", "ligação ativa para quem ligou");
  assert.equal(callee.phone.phone.call.status, "active", "ligação ativa para quem atendeu");
  caller.cloud.cloudCallEnd("ended");
  await flush();
  assert.equal(caller.phone.phone.call, null);
  assert.equal(callee.phone.phone.call, null);
}

// ---------------------------------------------------------------------------
// Fluxo real solicitação → aceite, chamadas nos dois sentidos
// ---------------------------------------------------------------------------

test("pr38: Ana solicita, Bia aceita com nome dela, e os dois ligam um para o outro", async () => {
  const { shared, code, ana, bia } = await makeTable();
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  assert.equal(contactOf(ana, bia.cloud.number).status, "pending", "quem solicitou nasce pending");
  assert.equal(shared.db.read(`rooms/${code}/requests/uid-bia/uid-ana`).status, "pending");

  bia.phone.phoneAcceptRequest("uid-ana", "Aninha");
  await flush();
  assert.equal(contactOf(bia, ana.cloud.number).name, "Aninha", "nome definido por quem aceitou");
  assert.equal(contactOf(bia, ana.cloud.number).status, "accepted");
  assert.equal(shared.db.read(`rooms/${code}/requests/uid-bia/uid-ana`).status, "accepted");

  await callBothWays(ana, bia, bia.cloud.number); // A → B
  await callBothWays(bia, ana, ana.cloud.number); // B → A (o sentido do bug)
});

test("pr38: caminho inverso — Bia solicita, Ana aceita, e os dois ligam um para o outro", async () => {
  const { ana, bia } = await makeTable();
  await bia.phone.phoneAddContact("Ana", ana.cloud.number);
  await flush();
  assert.equal(contactOf(bia, ana.cloud.number).status, "pending");
  ana.phone.phoneAcceptRequest("uid-bia", "Bia do rolê");
  await flush();
  assert.equal(contactOf(ana, bia.cloud.number).name, "Bia do rolê");

  await callBothWays(bia, ana, ana.cloud.number); // quem solicitou liga
  await callBothWays(ana, bia, bia.cloud.number); // quem aceitou liga
});

// ---------------------------------------------------------------------------
// O furo: aceite já gravado, mas ainda não chegou ao aparelho de quem pediu
// ---------------------------------------------------------------------------

test("pr38 reprodução: Bia aceita e liga antes de o aceite chegar à Ana — Ana toca, não recusa", async () => {
  const { shared, code, ana, bia } = await makeTable();
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  // A notificação do aceite para a Ana fica em trânsito (aba
  // suspensa/offline/rede lenta); o aceite em si grava normal.
  shared.db.holdKeys.add(`rooms/${code}/requests/uid-bia/uid-ana|value`);
  bia.phone.phoneAcceptRequest("uid-ana", "Aninha");
  await flush();
  assert.equal(shared.db.read(`rooms/${code}/requests/uid-bia/uid-ana`).status, "accepted", "aceite gravado no servidor");
  assert.equal(contactOf(ana, bia.cloud.number).status, "pending", "mas ainda não chegou ao aparelho da Ana");

  // Bia liga nesse instante: era aqui que a chamada tocava uma
  // fração de segundo e encerrava (recusa instantânea da Ana).
  bia.phone.phone.view = "chat";
  bia.phone.phone.arg = ana.cloud.number;
  bia.phone.phoneCallStart();
  await flush();
  assert.ok(ana.phone.phone.call, "Ana recebe a chamada em vez de recusar pelo status local velho");
  assert.equal(ana.phone.phone.call.status, "ringing");
  assert.equal(contactOf(ana, bia.cloud.number).status, "accepted", "contato local reparado a partir de requests");
  assert.equal(contactOf(ana, bia.cloud.number).name, "Biazinha", "nome que a Ana deu é preservado");
  ana.cloud.cloudCallAccept();
  await flush();
  assert.equal(bia.phone.phone.call.status, "active");
  bia.cloud.cloudCallEnd("ended");
  await flush();
  shared.db.releaseHeld();

  // E a Ana também liga de volta normalmente.
  await callBothWays(ana, bia, bia.cloud.number);
});

test("pr38: quem solicitou liga com status local pending mas aceite já no servidor", async () => {
  const { shared, code, ana, bia } = await makeTable();
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  shared.db.holdKeys.add(`rooms/${code}/requests/uid-bia/uid-ana|value`);
  bia.phone.phoneAcceptRequest("uid-ana", "Aninha");
  await flush();
  assert.equal(contactOf(ana, bia.cloud.number).status, "pending");

  // O botão de ligar existe mesmo pending (tocar reconcilia);
  // antes ele nem aparecia e phoneCallStart era no-op mudo.
  ana.phone.phone.open = true;
  ana.phone.phoneGo("chat", bia.cloud.number);
  const html = ana.doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes('data-act="call"'), "botão de ligar visível para contato pending");

  await callBothWays(ana, bia, bia.cloud.number);
  assert.equal(contactOf(ana, bia.cloud.number).status, "accepted", "status reparado ao ligar");
  shared.db.releaseHeld();
});

test("pr38: reentrada com save pending e aceite já gravado reconcilia ao entrar", async () => {
  const { shared, code, ana, bia } = await makeTable();
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  bia.phone.phoneAcceptRequest("uid-ana", "Aninha");
  await flush();
  // Save online da Ana ficou com pending (reload antes do
  // debounce gravar o accepted) e a notificação do watcher
  // da nova sessão também está em trânsito.
  const saved = shared.db.read(`rooms/${code}/phoneData/uid-ana`) || {};
  saved.contacts = { [bia.cloud.number]: { name: "Biazinha", uid: "uid-bia", status: "pending" } };
  saved.notes = "não apagar";
  await shared.db.ref(`rooms/${code}/phoneData/uid-ana`).set(saved);
  shared.db.holdKeys.add(`rooms/${code}/requests/uid-bia/uid-ana|value`);

  const ana2 = makePlayer(shared, "uid-ana", code);
  ana2.phone.initPhone();
  await ana2.cloud.authLogin("ana@test.com", "123456");
  await flush();
  await ana2.cloud.cloudJoin(code, "Ana");
  await flush();
  assert.equal(contactOf(ana2, bia.cloud.number).status, "accepted", "reconciliado na entrada, sem esperar o watcher");
  assert.equal(contactOf(ana2, bia.cloud.number).name, "Biazinha");
  assert.equal(ana2.phone.phone.data.notes, "não apagar", "agenda/dados preservados");
  shared.db.releaseHeld();
});

// ---------------------------------------------------------------------------
// Proteções que continuam: desconhecido, recusado, morto, ocupado
// ---------------------------------------------------------------------------

test("pr38: desconhecido e recusado continuam sendo recusados; recusado não liga", async () => {
  const { shared, code, ana, bia } = await makeTable();
  // Desconhecido (sem contato, sem request): recusa.
  ana.cloud.onIncomingCall({ id: "call-x", from: "uid-estranho", fromName: "Estranho" });
  await flush();
  assert.equal(ana.phone.phone.call, null);
  assert.equal(shared.db.read(`rooms/${code}/calls/call-x/status`), "rejected");

  // Ana solicita, Bia recusa.
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  bia.phone.phoneDeclineRequest("uid-ana");
  await flush();
  assert.equal(shared.db.read(`rooms/${code}/requests/uid-bia/uid-ana`).status, "declined");
  assert.equal(contactOf(ana, bia.cloud.number).status, "declined");

  // Bia (que recusou) ligando para a Ana: Ana recusa.
  bia.cloud.cloudCallStart("uid-ana", "Ana");
  await flush();
  assert.equal(ana.phone.phone.call, null, "quem foi recusado não toca");
  assert.equal(bia.phone.phone.call, null, "quem ligou vê a recusa e a tela limpa");

  // Ana tentando ligar para quem a recusou: nenhuma chamada gravada.
  const callsBefore = shared.db.read(`rooms/${code}/calls`);
  ana.phone.phone.view = "chat";
  ana.phone.phone.arg = bia.cloud.number;
  ana.phone.phoneCallStart();
  await flush();
  assert.equal(ana.phone.phone.call, null);
  assert.deepEqual(shared.db.read(`rooms/${code}/calls`), callsBefore, "nenhuma chamada nova gravada");
});

test("pr38: celular morto recusa mesmo com aceite gravado; ocupado responde busy", async () => {
  const { shared, code, ana, bia } = await makeTable();
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  shared.db.holdKeys.add(`rooms/${code}/requests/uid-bia/uid-ana|value`);
  bia.phone.phoneAcceptRequest("uid-ana", "Aninha");
  await flush();
  shared.db.releaseHeld();
  await flush();
  assert.equal(contactOf(ana, bia.cloud.number).status, "accepted");

  // Morto: recusa sem tocar.
  ana.phone.phone.health = { battery: 0, broken: false };
  bia.phone.phone.view = "chat";
  bia.phone.phone.arg = ana.cloud.number;
  bia.phone.phoneCallStart();
  await flush();
  assert.equal(ana.phone.phone.call, null, "celular morto não toca");
  assert.equal(bia.phone.phone.call, null, "quem ligou é recusado");
  ana.phone.phone.health = { battery: 100, broken: false };

  // Ocupado: Ana já está numa ligação; a nova recebe busy e a
  // atual não é derrubada.
  ana.phone.phone.view = "chat";
  ana.phone.phone.arg = bia.cloud.number;
  ana.phone.phoneCallStart();
  await flush();
  assert.equal(bia.phone.phone.call.status, "ringing");
  const currentId = ana.phone.phone.call.id;
  ana.cloud.onIncomingCall({ id: "call-nova", from: "uid-bia", fromName: "Bia" });
  await flush();
  assert.equal(shared.db.read(`rooms/${code}/calls/call-nova/status`), "busy");
  assert.equal(ana.phone.phone.call.id, currentId, "ligação atual intacta");
  ana.cloud.cloudCallEnd("ended");
  await flush();
});

// ---------------------------------------------------------------------------
// Corridas da verificação assíncrona
// ---------------------------------------------------------------------------

test("pr38 corrida: quem ligou cancela durante a verificação — não toca depois", async () => {
  const { shared, code, ana, bia } = await makeTable();
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  shared.db.holdKeys.add(`rooms/${code}/requests/uid-bia/uid-ana|value`);
  bia.phone.phoneAcceptRequest("uid-ana", "Aninha");
  await flush();
  assert.equal(contactOf(ana, bia.cloud.number).status, "pending");

  // A leitura de reconciliação da Ana fica lenta; Bia liga e
  // desliga enquanto a Ana ainda está verificando.
  let release;
  shared.db.onceGates.push({ prefix: "/requests/", promise: new Promise((r) => { release = r; }) });
  bia.phone.phone.view = "chat";
  bia.phone.phone.arg = ana.cloud.number;
  bia.phone.phoneCallStart();
  await flush();
  const callId = bia.phone.phone.call.id;
  bia.cloud.cloudCallEnd("ended");
  await flush();
  release();
  shared.db.onceGates.length = 0;
  await flush();
  assert.equal(ana.phone.phone.call, null, "chamada cancelada não toca depois da verificação");
  assert.equal(shared.db.read(`rooms/${code}/calls/${callId}/status`), "ended", "status final é o cancelamento, não uma recusa tardia");
  shared.db.releaseHeld();
});

test("pr38 corrida: cancelar a própria ligação durante a verificação não inicia depois", async () => {
  const { shared, code, ana, bia } = await makeTable();
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  shared.db.holdKeys.add(`rooms/${code}/requests/uid-bia/uid-ana|value`);
  bia.phone.phoneAcceptRequest("uid-ana", "Aninha");
  await flush();

  let release;
  shared.db.onceGates.push({ prefix: "/requests/", promise: new Promise((r) => { release = r; }) });
  ana.phone.phone.view = "chat";
  ana.phone.phone.arg = bia.cloud.number;
  ana.phone.phoneCallStart();
  await flush();
  ana.cloud.cloudCallEnd("ended"); // desiste antes de a verificação voltar
  release();
  shared.db.onceGates.length = 0;
  await flush();
  assert.equal(ana.phone.phone.call, null);
  assert.equal(bia.phone.phone.call, null, "a ligação cancelada nunca tocou do outro lado");
  assert.equal(shared.db.read(`rooms/${code}/calls`), undefined, "nenhuma chamada gravada");
  shared.db.releaseHeld();
});

// ---------------------------------------------------------------------------
// Erros de escrita não são silenciosos
// ---------------------------------------------------------------------------

test("pr38: erro ao gravar a chamada aparece para quem ligou e limpa a tela", async () => {
  const { shared, code, ana, bia } = await makeTable();
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  bia.phone.phoneAcceptRequest("uid-ana", "Aninha");
  await flush();

  shared.db.failRules.push({
    prefix: "/inbox/",
    error: new Error("PERMISSION_DENIED: Permission denied"),
  });
  const before = bia.calls.notify.length;
  bia.phone.phone.view = "chat";
  bia.phone.phone.arg = ana.cloud.number;
  bia.phone.phoneCallStart();
  await flush();
  shared.db.failRules.length = 0;
  assert.equal(bia.phone.phone.call, null, "tela de chamada limpa após o erro");
  const shown = bia.calls.notify.slice(before).map(([m]) => m).join(" ");
  assert.match(shown, /PERMISSION_DENIED/, "erro real é mostrado, não um encerramento misterioso");
  assert.equal(ana.phone.phone.call, null, "o outro lado não fica tocando");
  const calls = shared.db.read(`rooms/${code}/calls`) || {};
  for (const c of Object.values(calls)) assert.notEqual(c.status, "ringing", "nenhuma chamada órfã tocando");
});

test("pr38: erro ao gravar o aceite avisa quem aceitou e se repara na reentrada", async () => {
  const { shared, code, ana, bia } = await makeTable();
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  shared.db.failRules.push({
    prefix: "/requests/",
    error: new Error("PERMISSION_DENIED: Permission denied"),
  });
  const before = bia.calls.notify.length;
  bia.phone.phoneAcceptRequest("uid-ana", "Aninha");
  await flush();
  shared.db.failRules.length = 0;
  assert.equal(shared.db.read(`rooms/${code}/requests/uid-bia/uid-ana`).status, "pending", "aceite não gravou");
  const shown = bia.calls.notify.slice(before).map(([m]) => m).join(" ");
  assert.match(shown, /PERMISSION_DENIED/, "quem aceitou fica sabendo do erro real");

  // Reentrada da Bia: contato local accepted + request ainda
  // pending no servidor → o aceite é regravado sozinho.
  const bia2 = makePlayer(shared, "uid-bia", code);
  bia2.phone.initPhone();
  // Agenda da Bia como estava (contato aceito localmente).
  bia2.phone.phone.data.contacts[ana.cloud.number] = { name: "Aninha", uid: "uid-ana", status: "accepted" };
  await bia2.cloud.authLogin("bia@test.com", "123456");
  await flush();
  await bia2.cloud.cloudJoin(code, "Bia");
  await flush();
  assert.equal(shared.db.read(`rooms/${code}/requests/uid-bia/uid-ana`).status, "accepted", "aceite regravado na reentrada");
});

// ---------------------------------------------------------------------------
// Fiação no app real (createApp/bootstrapPlayers, sem fake injetando a conexão)
// ---------------------------------------------------------------------------

test("pr38 fiação: app montado (createApp) solicita, aceita e liga nos dois sentidos", async () => {
  const shared = makeSharedFirebase();
  // Mestre pela via real do app, só para existir a sala.
  const masterDoc = new FakeDocument();
  masterDoc.els.set("auth-host", new FakeAuthHost());
  const masterTimer = makeTimer();
  const masterApp = createApp({
    setTimeout: masterTimer.setTimeout,
    clearTimeout: masterTimer.clearTimeout,
    setInterval: masterTimer.setInterval,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    document: masterDoc,
    window: new FakeWindow(),
    location: { href: "http://localhost/mapa3d.html", search: "" },
    localStorage: createMemoryStorage(),
    maplibregl: FakeMapLibre,
    BroadcastChannel: FakeBroadcastChannel,
    firebaseConfig: FAKE_CFG,
    firebaseGlobal: shared.forUid("uid-mestre"),
    hooks: { warn: () => {} },
  });
  await masterApp.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await masterApp.cloud.cloudCreateRoom();
  await flush();
  const code = masterApp.cloud.room;
  assert.ok(code);

  const makeAppPlayer = async (uid, name) => {
    const doc = new FakeDocument();
    doc.els.set("auth-host", new FakeAuthHost());
    doc.els.set("join-auth", new FakeAuthHost());
    const timer = makeTimer();
    const app = createApp({
      document: doc,
      window: new FakeWindow(),
      location: { href: `http://localhost/mapa3d.html?view=players&room=${code}`, search: `?view=players&room=${code}` },
      localStorage: createMemoryStorage(),
      maplibregl: FakeMapLibre,
      BroadcastChannel: FakeBroadcastChannel,
      firebaseConfig: FAKE_CFG,
      firebaseGlobal: shared.forUid(uid),
      setTimeout: timer.setTimeout,
      clearTimeout: timer.clearTimeout,
      setInterval: timer.setInterval,
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
      hooks: { warn: () => {}, clearInterval: timer.clearInterval },
    });
    assert.equal(app.hooks.cloud, app.cloud, "celular lê o cloud real do app montado");
    app.bootstrapPlayers();
    await app.cloud.authLogin(`${uid}@test.com`, "123456");
    await flush();
    await app.cloud.cloudJoin(code, name);
    await flush();
    return { app, doc, timer, cloud: app.cloud, phone: app.phone, uid };
  };

  const ana = await makeAppPlayer("uid-ana", "Ana");
  const bia = await makeAppPlayer("uid-bia", "Bia");
  await ana.phone.phoneAddContact("Biazinha", bia.cloud.number);
  await flush();
  bia.phone.phoneAcceptRequest("uid-ana", "Aninha");
  await flush();

  // Aceite em trânsito para a Ana + Bia ligando: o cenário do
  // bug, agora no app montado de verdade.
  ana.phone.phone.data.contacts[bia.cloud.number].status = "pending";
  await callBothWays(bia, ana, ana.cloud.number);
  assert.equal(ana.phone.phone.data.contacts[bia.cloud.number].status, "accepted", "reparado no app montado");
  await callBothWays(ana, bia, bia.cloud.number);
});
