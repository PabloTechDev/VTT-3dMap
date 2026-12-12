/**
 * Xandre — tests/pr45-banco.test.mjs
 * PR 45 (banco do celular + administração do mestre +
 * correção do "Entrar"/logo da navbar do portal).
 *
 * Banco sem nó novo no Firebase: livro-razão em
 * `chats/bank_{uidDoMestre}/ledger` (só o mestre escreve,
 * pela regra atual `chats/$c.contains(auth.uid)`),
 * transferência por intenção do jogador em
 * `chats/bank_{uid}/intent` validada pelo mestre (padrão da
 * movimentação, PR 40) e resultado em `.../results/{id}`.
 * Saldo/extrato derivados do livro-razão, começando em R$ 0.
 * Firebase falso mínimo copiado de tests/pr39-gm-gazeta.test.mjs.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { createSync } from "../src/camera/sync.js";
import { createPhone, PHONE_APPS } from "../src/phone/phone.js";
import {
  bankBalanceOf, bankStatement, formatBRL, gmAdjustDelta,
  npcBankAccounts, parseAmountToCents, resolveBankAccount,
  sanitizeLedger, validateTransfer,
} from "../src/phone/bank.js";
import { createCloud } from "../src/online/cloud.js";
import { makeCtx, FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeEl } from "./fakes.mjs";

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
async function flush(times = 16) {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

/** Celular + cloud de um jogador/mestre, no padrão das PRs 36–38. */
function makePlayer(shared, uid, code, opts = {}) {
  const base = makeCtx();
  const { state, geo, region, runtime, hooks, storage } = base;
  const search = code ? `?view=players&room=${code}` : "";
  hooks.BroadcastChannel = null;
  base.doc.els.set("auth-host", new FakeAuthHost());
  base.doc.els.set("join-auth", new FakeAuthHost());
  hooks.location = { href: `http://localhost/mapa3d.html${search}`, search };
  hooks.firebaseConfig = FAKE_CFG;
  const firebase = shared.forUid(uid);
  hooks.firebaseGlobal = firebase;
  hooks.navigator = { clipboard: { writeText: async () => {} }, mediaDevices: null };
  if (opts.openConfirm) hooks.openConfirm = opts.openConfirm;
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
  return { ...base, env, phone, sync, cloud, firebase, uid };
}

/** Mestre com sala + Ana e Bia dentro. */
async function makeTable(opts = {}) {
  const shared = makeSharedFirebase();
  const master = makePlayer(shared, "uid-mestre", null, opts.master || {});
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

const clickTarget = (map = {}) => ({
  closest: (sel) => map[sel] || null,
  classList: { contains: () => false },
});

/** Abre o Banco no celular do jogador e devolve o HTML da tela. */
function bancoHtml(p) {
  p.phone.phone.open = true;
  p.phone.phoneGo("banco");
  return p.doc.getElementById("ph-view").innerHTML;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Puro: valores, saldo, extrato, validação
// ---------------------------------------------------------------------------

test("banco puro: parseAmountToCents aceita formatos BR e recusa inválidos", () => {
  assert.equal(parseAmountToCents("50"), 5000);
  assert.equal(parseAmountToCents("50,00"), 5000);
  assert.equal(parseAmountToCents("50.5"), 5050);
  assert.equal(parseAmountToCents("1.234,56"), 123456);
  assert.equal(parseAmountToCents("R$ 12,34"), 1234);
  assert.equal(parseAmountToCents(7.5), 750);
  for (const bad of ["", "abc", "0", "0,00", "-10", "1,234", "12,345", NaN, Infinity, -5, 0, null, undefined, "999999999"])
    assert.equal(parseAmountToCents(bad), null, `deveria recusar ${String(bad)}`);
  assert.equal(formatBRL(0), "R$ 0,00");
  assert.equal(formatBRL(123456), "R$ 1.234,56");
  assert.equal(formatBRL(-500), "-R$ 5,00");
});

test("banco puro: saldo começa em zero, extrato dos dois lados, lançamento forjado ignorado", () => {
  const entries = sanitizeLedger({
    a: { id: "g1", kind: "gm", account: "uid-ana", deltaCents: 10000, desc: "Recompensa", t: 1000 },
    b: { id: "t1", kind: "transfer", from: "uid-ana", to: "uid-bia", cents: 3000, fromName: "Ana", toName: "Bia", desc: "pastel", t: 2000 },
    c: { id: "t1", kind: "transfer", from: "uid-ana", to: "uid-bia", cents: 3000, t: 2000 }, // duplicado: conta uma vez
    d: { id: "x1", kind: "transfer", from: "uid-bia", to: "uid-bia", cents: 99900, t: 3000 }, // forjado
    e: { id: "x2", kind: "gm", account: "uid-bia", deltaCents: 1.5, t: 3000 }, // malformado
    f: "lixo",
  });
  assert.equal(entries.length, 2);
  assert.equal(bankBalanceOf(entries, "uid-ana"), 7000);
  assert.equal(bankBalanceOf(entries, "uid-bia"), 3000);
  assert.equal(bankBalanceOf(entries, "uid-novo"), 0);
  const ana = bankStatement(entries, "uid-ana");
  assert.deepEqual(ana.map((r) => r.deltaCents), [-3000, 10000]);
  assert.equal(ana[0].counterparty, "Bia");
  assert.equal(ana[1].counterparty, "Mestre da mesa");
  const bia = bankStatement(entries, "uid-bia");
  assert.equal(bia.length, 1);
  assert.equal(bia[0].deltaCents, 3000);
  assert.equal(bia[0].desc, "pastel");
});

test("banco puro: validateTransfer e gmAdjustDelta recusam sem saldo e valores inválidos", () => {
  const entries = sanitizeLedger({
    a: { id: "g1", kind: "gm", account: "uid-ana", deltaCents: 5000, t: 1000 },
  });
  const bia = { account: "uid-bia", name: "Bia", number: "11988887777" };
  assert.equal(validateTransfer({ entries, from: "uid-ana", to: bia, cents: 5000 }).ok, true);
  assert.match(validateTransfer({ entries, from: "uid-ana", to: bia, cents: 5001 }).error, /Saldo insuficiente/);
  assert.match(validateTransfer({ entries, from: "uid-ana", to: null, cents: 100 }).error, /não encontrado/);
  assert.match(validateTransfer({ entries, from: "uid-ana", to: bia, cents: 0 }).error, /Valor inválido/);
  assert.match(validateTransfer({ entries, from: "uid-ana", to: bia, cents: -100 }).error, /Valor inválido/);
  assert.equal(gmAdjustDelta({ entries, account: "uid-ana", op: "add", cents: 1000 }).deltaCents, 1000);
  assert.equal(gmAdjustDelta({ entries, account: "uid-ana", op: "remove", cents: 5000 }).deltaCents, -5000);
  assert.match(gmAdjustDelta({ entries, account: "uid-ana", op: "remove", cents: 5001 }).error, /Saldo insuficiente/);
  assert.equal(gmAdjustDelta({ entries, account: "uid-ana", op: "set", cents: 0 }).deltaCents, -5000);
  assert.match(gmAdjustDelta({ entries, account: "uid-ana", op: "set", cents: 5000 }).error, /já é/);
  assert.match(gmAdjustDelta({ entries, account: "uid-ana", op: "set", cents: -1 }).error, /Valor inválido/);
});

test("banco puro: resolveBankAccount acha jogador e NPC pelo número; NPC único por número", () => {
  const players = { "uid-ana": { name: "Ana", number: "11911112222" } };
  const npcAdmin = {
    "uid-ana_11933334444": { name: "Seu Zé", number: "11933334444", playerUid: "uid-ana", uid: "npc~uid-mestre~11933334444" },
    "uid-bia_11933334444": { name: "Seu Zé", number: "11933334444", playerUid: "uid-bia", uid: "npc~uid-mestre~11933334444" },
  };
  assert.equal(resolveBankAccount({ players, npcAdmin }, "11911112222").account, "uid-ana");
  const npc = resolveBankAccount({ players, npcAdmin }, "(11) 93333-4444");
  assert.equal(npc.account, "npc~uid-mestre~11933334444");
  assert.equal(npc.npc, true);
  assert.equal(resolveBankAccount({ players, npcAdmin }, "11999990000"), null);
  assert.equal(resolveBankAccount({ players, npcAdmin }, "123"), null);
  assert.equal(npcBankAccounts(npcAdmin).length, 1);
});

// ---------------------------------------------------------------------------
// Mesa real (Firebase falso): mestre + Ana + Bia
// ---------------------------------------------------------------------------

test("banco mesa: saldo inicial zero na tela e no painel do mestre", async () => {
  const { master, ana } = await makeTable();
  const html = bancoHtml(ana);
  assert.match(html, /Saldo atual/);
  assert.match(html, /R\$ 0,00/);
  assert.match(html, /Nenhuma movimentação ainda/);
  master.cloud.renderGmPhones();
  const panel = master.doc.getElementById("gm-phones").innerHTML;
  assert.match(panel, /Saldo no banco/);
  assert.match(panel, /data-bank-op="add"/);
  assert.match(panel, /data-bank-op="remove"/);
  assert.match(panel, /data-bank-op="set"/);
});

test("banco mesa: mestre adiciona/retira/define com descrição e aparece no extrato do jogador", async () => {
  const { master, ana } = await makeTable();
  let r = await master.cloud.gmBankAdjust({ account: "uid-ana", op: "add", amount: "100,00", desc: "Recompensa da prefeitura" });
  assert.equal(r.ok, true);
  assert.equal(r.balance, 10000);
  await flush();
  let html = bancoHtml(ana);
  assert.match(html, /R\$ 100,00/);
  assert.match(html, /Recompensa da prefeitura/);
  assert.match(html, /Mestre da mesa/);
  r = await master.cloud.gmBankAdjust({ account: "uid-ana", op: "remove", amount: "30", desc: "Multa" });
  assert.equal(r.balance, 7000);
  r = await master.cloud.gmBankAdjust({ account: "uid-ana", op: "set", amount: "55,50", desc: "Acerto" });
  assert.equal(r.balance, 5550);
  r = await master.cloud.gmBankAdjust({ account: "uid-ana", op: "remove", amount: "999", desc: "" });
  assert.equal(r.ok, false);
  assert.match(r.error, /Saldo insuficiente/);
  r = await master.cloud.gmBankAdjust({ account: "uid-ana", op: "add", amount: "abc", desc: "" });
  assert.equal(r.ok, false);
  await flush();
  html = bancoHtml(ana);
  assert.match(html, /R\$ 55,50/);
});

test("banco mesa: transferência entre jogadores cai nos dois extratos; recusas não alteram nada", async () => {
  const { master, ana, bia } = await makeTable();
  await master.cloud.gmBankAdjust({ account: "uid-ana", op: "add", amount: "80", desc: "Mesada" });
  await flush();
  const biaNumber = bia.cloud.number;
  // número inexistente: recusa do mestre, saldo intacto
  let r = await ana.cloud.bankTransfer({ number: "11900001111", amount: "10", desc: "" });
  assert.equal(r.ok, true); // intenção enviada; quem recusa é o mestre
  await flush();
  assert.equal(ana.cloud.bankState().results[r.id].ok, false);
  assert.match(ana.cloud.bankState().results[r.id].error, /não encontrado/);
  assert.equal(bankBalanceOf(ana.cloud.bankState().entries, "uid-ana"), 8000);
  // saldo insuficiente: recusa local imediata
  r = await ana.cloud.bankTransfer({ number: biaNumber, amount: "999", desc: "" });
  assert.equal(r.ok, false);
  assert.match(r.error, /Saldo insuficiente/);
  // valor inválido e próprio número
  assert.equal((await ana.cloud.bankTransfer({ number: biaNumber, amount: "-5" })).ok, false);
  assert.equal((await ana.cloud.bankTransfer({ number: ana.cloud.number, amount: "5" })).ok, false);
  // transferência válida
  r = await ana.cloud.bankTransfer({ number: biaNumber, amount: "25,50", desc: "pastel do Seu Zé" });
  assert.equal(r.ok, true);
  await flush();
  assert.equal(ana.cloud.bankState().results[r.id].ok, true);
  assert.equal(bankBalanceOf(ana.cloud.bankState().entries, "uid-ana"), 5450);
  assert.equal(bankBalanceOf(bia.cloud.bankState().entries, "uid-bia"), 2550);
  assert.match(bancoHtml(ana), /pastel do Seu Zé/);
  assert.match(bancoHtml(bia), /Ana/);
  assert.match(bancoHtml(bia), /R\$ 25,50/);
});

test("banco mesa: intenção reentregue não transfere duas vezes (idempotência)", async () => {
  const { master, ana, bia, shared } = await makeTable();
  await master.cloud.gmBankAdjust({ account: "uid-ana", op: "add", amount: "50", desc: "" });
  await flush();
  const r = await ana.cloud.bankTransfer({ number: bia.cloud.number, amount: "20", desc: "" });
  await flush();
  assert.equal(bankBalanceOf(ana.cloud.bankState().entries, "uid-bia"), 2000);
  // Reentrega da mesma intenção (mestre reabre a sala): listener
  // novo lê a intenção antiga, mas o id já tem resultado.
  const intent = shared.db.read(`rooms/${master.cloud.room}/chats/bank_uid-ana/intent`);
  assert.equal(intent.id, r.id);
  await shared.db.ref(`rooms/${master.cloud.room}/chats/bank_uid-ana/intent`).set({ ...intent });
  await flush();
  assert.equal(bankBalanceOf(ana.cloud.bankState().entries, "uid-bia"), 2000);
  assert.equal(ana.cloud.bankState().entries.filter((e) => e.id === r.id).length, 1);
});

test("banco mesa: conta de NPC recebe pagamento e ajuste do mestre", async () => {
  const { master, ana } = await makeTable();
  const created = await master.cloud.gmCreateNpcContact("uid-ana", "Seu Zé", "11933334444");
  assert.equal(created.ok, true);
  await flush();
  await master.cloud.gmBankAdjust({ account: "uid-ana", op: "add", amount: "40", desc: "" });
  await flush();
  const r = await ana.cloud.bankTransfer({ number: "11933334444", amount: "15", desc: "pastel + suco" });
  await flush();
  assert.equal(ana.cloud.bankState().results[r.id].ok, true);
  const npcUid = created.uid;
  assert.equal(bankBalanceOf(master.cloud.bankState().entries, npcUid), 1500);
  // painel do mestre mostra a conta do NPC com saldo e formulário
  master.cloud.renderGmPhones();
  const panel = master.doc.getElementById("gm-phones").innerHTML;
  assert.match(panel, /Banco — contas de NPCs/);
  assert.match(panel, /Seu Zé/);
  assert.match(panel, /R\$ 15,00/);
  // mestre tira do NPC (ele "gastou") e define saldo
  const adj = await master.cloud.gmBankAdjust({ account: npcUid, op: "set", amount: "0", desc: "Fechou o caixa" });
  assert.equal(adj.ok, true);
  assert.equal(adj.balance, 0);
});

test("banco mesa: dados do celular preservados (contatos/mensagens intactos, nada em phone.data)", async () => {
  const { master, ana, bia, shared } = await makeTable();
  ana.phone.phone.data.contacts["11988887777"] = { name: "Bia", uid: "uid-bia", status: "accepted" };
  ana.phone.phone.data.chats["zé"] = [["out", "manda um pastel"]];
  ana.phone.phone.data.campoDesconhecido = { fica: true };
  ana.phone.phoneSave();
  await flush();
  await master.cloud.gmBankAdjust({ account: "uid-ana", op: "add", amount: "10", desc: "" });
  await ana.cloud.bankTransfer({ number: bia.cloud.number, amount: "5", desc: "" });
  await flush();
  assert.equal(ana.phone.phone.data.contacts["11988887777"].name, "Bia");
  assert.deepEqual(ana.phone.phone.data.chats["zé"], [["out", "manda um pastel"]]);
  assert.deepEqual(ana.phone.phone.data.campoDesconhecido, { fica: true });
  assert.equal("bank" in ana.phone.phone.data, false);
  const saved = shared.db.read(`rooms/${master.cloud.room}/phoneData/uid-ana`);
  assert.equal(saved.contacts["11988887777"].name, "Bia");
});

// ---------------------------------------------------------------------------
// Fiação real + Entrar/logo
// ---------------------------------------------------------------------------

test("banco fiação: app na grade, cloud expõe adaptadores e main.js entrega o cloud real ao celular", () => {
  assert.ok(PHONE_APPS.some((a) => a.id === "banco" && a.name === "Banco"));
  const phoneSrc = readFileSync(new URL("../src/phone/phone.js", import.meta.url), "utf8");
  assert.match(phoneSrc, /c\.listenBank/);
  assert.match(phoneSrc, /c\.bankTransfer/);
  assert.match(phoneSrc, /c\.bankState/);
  assert.match(phoneSrc, /phone\.view === "banco"/);
  const cloudSrc = readFileSync(new URL("../src/online/cloud.js", import.meta.url), "utf8");
  assert.match(cloudSrc, /listenBank: cloudListenBank/);
  assert.match(cloudSrc, /cloudListenBank\(\); \/\/ PR 45/);
  assert.match(cloudSrc, /ensureBankListener\(uid\)/);
  const mainSrc = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /get cloud\(\)/);
  assert.match(mainSrc, /boxes\.cloud = cloud/);
});

test("entrar/logo: portal.css inverte botão ghost e logo ao rolar e no mobile", () => {
  const css = readFileSync(new URL("../styles/portal.css", import.meta.url), "utf8");
  assert.match(css, /\.navbar \.btn-ghost \{\s*color: inherit;/);
  assert.match(css, /\.navbar \.btn-ghost:hover \{[^}]*currentColor/);
  assert.match(css, /\.navbar\.scrolled \.logo-slot img \{ filter: invert\(1\); \}/);
  assert.match(css, /body\.dark-mode \.navbar\.scrolled \.logo-slot img \{ filter: none; \}/);
  assert.match(css, /@media \(max-width: 768px\) \{\s*\.navbar \.logo-slot img \{ filter: invert\(1\); \}/);
  assert.match(css, /body\.dark-mode \.navbar \.logo-slot img \{ filter: none; \}/);
});
