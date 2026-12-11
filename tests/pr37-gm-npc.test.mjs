/**
 * Xandre — tests/pr37-gm-npc.test.mjs
 * PR 37 (administração dos celulares pelo mestre — frente 5)
 *
 * O mestre seleciona o celular de um jogador, adiciona um
 * número (manual ou aleatório, sem colidir), cria um contato
 * naquele celular e conversa como NPC: a mensagem aparece no
 * LilZap do jogador como mensagem normal daquele número, a
 * resposta volta para a interface do mestre e o histórico
 * fica preservado.
 *
 * Desenho (sem nó novo no Firebase, sem passo no console):
 * o NPC tem uid derivado `npc~{uidDoMestre}~{número}` — a
 * conversa vive em `chats/{chatId(jogador, npc)}` e a regra
 * atual (`chats/$c.contains(auth.uid)`) libera os dois lados;
 * o contato chega pelo `inbox/{jogador}/npcs` (mesmo caminho
 * dos convites de grupo da PR 36) e o registro do mestre vive
 * em `inbox/{mestre}/npcAdmin`.
 *
 * Firebase falso mínimo copiado de `tests/pr36-groups.test.mjs`
 * (ele não é exportado), com uid por jogador.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { createSync } from "../src/camera/sync.js";
import { createPhone } from "../src/phone/phone.js";
import { createCloud, chatId, npcUidFor, isNpcUid } from "../src/online/cloud.js";
import { makeCtx, FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeEl } from "./fakes.mjs";

// ---------------------------------------------------------------------------
// Firebase falso (mínimo de tests/pr36-groups.test.mjs, uid por jogador)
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

/** Host falso do mountAuthForm (mínimo de tests/cloud.test.mjs). */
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

/** Timer controlável (mesmo padrão de phone.test.mjs). */
function makeTimer() {
  const pending = [];
  return {
    pending,
    setTimeout: (fn, ms) => {
      pending.push({ fn, ms });
      return pending.length;
    },
    clearTimeout: () => {},
    run: (ms) => {
      const due = pending.filter((t) => t.ms === ms);
      for (const t of due) t.fn();
      return due.length;
    },
  };
}

/** Celular + cloud de um jogador/mestre, no padrão da PR 36. */
function makePlayer(shared, uid, code, opts = {}) {
  const base = makeCtx();
  const { state, geo, region, runtime, hooks, storage } = base;
  if (opts.timer) {
    hooks.setTimeout = opts.timer.setTimeout;
    hooks.clearTimeout = opts.timer.clearTimeout;
  }
  const search = code ? `?view=players&room=${code}` : "";
  hooks.BroadcastChannel = null; // como em tests/cloud.test.mjs (senão o Node não sai)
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
  return { ...base, env, phone, sync, cloud, firebase, uid };
}

/** Mestre com sala + Ana e Bia dentro. */
async function makeTable(opts = {}) {
  const shared = makeSharedFirebase();
  const master = makePlayer(shared, "uid-mestre", null);
  await master.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await master.cloud.cloudCreateRoom();
  await flush();
  const code = master.cloud.room;
  const players = {};
  for (const [key, uid, name] of [["ana", "uid-ana", "Ana"], ["bia", "uid-bia", "Bia"]]) {
    const p = makePlayer(shared, uid, code, key === "ana" ? opts : {});
    p.phone.initPhone(); // load local antes do join, como no app real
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

// ---------------------------------------------------------------------------
// Identidade do NPC (pura)
// ---------------------------------------------------------------------------

test("npc: uid derivado contém o uid do mestre e o número, e é determinístico", () => {
  const uid = npcUidFor("uid-mestre", "11987654321");
  assert.equal(uid, "npc~uid-mestre~11987654321");
  assert.ok(uid.includes("uid-mestre"), "a regra chats/$c.contains(auth.uid) libera o mestre");
  assert.equal(npcUidFor("uid-mestre", "11987654321"), uid, "mesmo número = mesma conversa (histórico reconecta)");
  assert.ok(isNpcUid(uid));
  assert.ok(!isNpcUid("uid-ana"));
  assert.ok(!isNpcUid(""));
  assert.ok(!isNpcUid(null));
  // A chave da conversa contém os dois uids (regra atual libera os dois lados).
  const key = chatId("uid-ana", uid);
  assert.ok(key.includes("uid-ana") && key.includes("uid-mestre"));
});

// ---------------------------------------------------------------------------
// Fluxo principal: criar contato, conversar, responder
// ---------------------------------------------------------------------------

test("npc: mestre cria contato no celular da Ana e a conversa flui dos dois lados", async () => {
  const { shared, master, code, ana } = await makeTable();
  const res = await master.cloud.gmCreateNpcContact("uid-ana", "Doutor Misterioso", "11987654321");
  await flush();
  assert.equal(res.ok, true, res.error || "");
  assert.equal(res.number, "11987654321");
  assert.equal(res.uid, npcUidFor("uid-mestre", "11987654321"));

  // Registro do mestre + convite no inbox da Ana + número reservado.
  const reg = shared.db.read(`rooms/${code}/inbox/uid-mestre/npcAdmin`);
  assert.ok(reg && Object.values(reg).some((e) => e.number === "11987654321" && e.playerUid === "uid-ana"));
  const invite = shared.db.read(`rooms/${code}/inbox/uid-ana/npcs/11987654321`);
  assert.equal(invite.name, "Doutor Misterioso");
  assert.equal(invite.uid, res.uid);
  assert.equal(shared.db.read(`rooms/${code}/numbers/11987654321`), res.uid);

  // No celular da Ana: contato normal, aceito, sem selo de mestre.
  const contact = ana.phone.phone.data.contacts["11987654321"];
  assert.ok(contact, "contato aparece na agenda da Ana");
  assert.equal(contact.name, "Doutor Misterioso");
  assert.equal(contact.uid, res.uid);
  assert.equal(contact.status, "accepted");
  assert.deepEqual(Object.keys(contact).sort(), ["name", "status", "uid"], "nenhuma marca de mestre no contato");

  // Mestre manda como NPC → aparece no LilZap da Ana.
  const key = master.cloud.gmNpcKey("uid-ana", "11987654321");
  master.cloud.gmSendNpcChat(key, "Você não me conhece. Ainda.");
  await flush();
  const anaMsgs = ana.phone.phone.cloudChats["11987654321"] || [];
  assert.equal(anaMsgs.length, 1);
  assert.equal(anaMsgs[0].from, res.uid);
  assert.equal(anaMsgs[0].text, "Você não me conhece. Ainda.");

  // Ana responde pelo caminho normal do celular → mestre vê na conversa.
  ana.phone.phone.view = "chat";
  ana.phone.phone.arg = "11987654321";
  ana.phone.phoneSendMessage("Quem é você?!");
  await flush();
  const gmMsgs = master.cloud.npcChats[key] || [];
  assert.deepEqual(gmMsgs.map((m) => [m.from, m.text]), [
    [res.uid, "Você não me conhece. Ainda."],
    ["uid-ana", "Quem é você?!"],
  ]);
  // E a conversa vive no nó de sempre, no formato de sempre.
  const node = shared.db.read(`rooms/${code}/chats/${chatId("uid-ana", res.uid)}`);
  assert.equal(Object.keys(node).length, 2);
});

test("npc: número aleatório não colide com jogadores nem com NPCs existentes", async () => {
  const { master, ana, bia } = await makeTable();
  await master.cloud.gmCreateNpcContact("uid-ana", "NPC Um", "11911110000");
  await flush();
  const taken = new Set([ana.cloud.number, bia.cloud.number, "11911110000"]);
  for (let i = 0; i < 8; i++) {
    const n = await master.cloud.gmGenNpcNumber();
    assert.match(n, /^119\d{8}$/);
    assert.ok(!taken.has(n), `número gerado ${n} colidiu`);
    taken.add(n);
    const r = await master.cloud.gmCreateNpcContact("uid-bia", `NPC ${i}`, n);
    assert.equal(r.ok, true, r.error || "");
    await flush();
  }
});

test("npc: validações — número inválido, colisão com jogador, nome vazio, duplicado no mesmo celular", async () => {
  const { shared, master, code, ana } = await makeTable();
  assert.equal((await master.cloud.gmCreateNpcContact("uid-ana", "X", "123")).ok, false, "curto demais");
  assert.equal((await master.cloud.gmCreateNpcContact("uid-ana", "X", "119876543210")).ok, false, "longo demais");
  assert.equal((await master.cloud.gmCreateNpcContact("uid-ana", "  ", "11987654321")).ok, false, "sem nome");
  assert.equal((await master.cloud.gmCreateNpcContact("uid-ana", "X", ana.cloud.number)).ok, false, "número de jogador");
  assert.equal((await master.cloud.gmCreateNpcContact("uid-fantasma", "X", "11987654321")).ok, false, "jogador fora da sala");
  const ok = await master.cloud.gmCreateNpcContact("uid-ana", "Doutor", "(11) 98765-4321");
  assert.equal(ok.ok, true, ok.error || "");
  assert.equal(ok.number, "11987654321", "aceita formatado e guarda só dígitos");
  await flush();
  assert.equal((await master.cloud.gmCreateNpcContact("uid-ana", "Outro", "11987654321")).ok, false, "já existe neste celular");
  // Nada das tentativas inválidas foi gravado.
  const reg = shared.db.read(`rooms/${code}/inbox/uid-mestre/npcAdmin`) || {};
  assert.equal(Object.keys(reg).length, 1);
});

test("npc: mesmo número em outro celular é o mesmo NPC, conversa separada", async () => {
  const { master, ana, bia } = await makeTable();
  const a = await master.cloud.gmCreateNpcContact("uid-ana", "Doutor", "11987654321");
  const b = await master.cloud.gmCreateNpcContact("uid-bia", "Doutor", "11987654321");
  await flush();
  assert.equal(a.ok && b.ok, true);
  assert.equal(a.uid, b.uid, "mesma persona");
  master.cloud.gmSendNpcChat(master.cloud.gmNpcKey("uid-ana", "11987654321"), "só para a Ana");
  master.cloud.gmSendNpcChat(master.cloud.gmNpcKey("uid-bia", "11987654321"), "só para a Bia");
  await flush();
  assert.deepEqual((ana.phone.phone.cloudChats["11987654321"] || []).map((m) => m.text), ["só para a Ana"]);
  assert.deepEqual((bia.phone.phone.cloudChats["11987654321"] || []).map((m) => m.text), ["só para a Bia"]);
});

test("npc: jogador offline recebe contato e histórico ao entrar depois", async () => {
  const shared = makeSharedFirebase();
  const master = makePlayer(shared, "uid-mestre", null);
  await master.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await master.cloud.cloudCreateRoom();
  await flush();
  const code = master.cloud.room;
  // Ana entra uma vez (ganha número), sai; mestre cria o NPC e manda mensagens.
  const ana1 = makePlayer(shared, "uid-ana", code);
  ana1.phone.initPhone();
  await ana1.cloud.authLogin("ana@test.com", "123456");
  await flush();
  await ana1.cloud.cloudJoin(code, "Ana");
  await flush();
  const r = await master.cloud.gmCreateNpcContact("uid-ana", "Voz do Além", "11977776666");
  assert.equal(r.ok, true, r.error || "");
  const key = master.cloud.gmNpcKey("uid-ana", "11977776666");
  master.cloud.gmSendNpcChat(key, "primeira");
  master.cloud.gmSendNpcChat(key, "segunda");
  await flush();
  // Sessão nova da Ana (outro aparelho): contato + histórico esperando.
  const ana2 = makePlayer(shared, "uid-ana", code);
  ana2.phone.initPhone();
  await ana2.cloud.authLogin("ana@test.com", "123456");
  await flush();
  await ana2.cloud.cloudJoin(code, "Ana");
  await flush();
  assert.equal(ana2.phone.phone.data.contacts["11977776666"].name, "Voz do Além");
  assert.deepEqual((ana2.phone.phone.cloudChats["11977776666"] || []).map((m) => m.text), ["primeira", "segunda"]);
});

test("npc: remover não apaga contato nem histórico do jogador; recriar reconecta", async () => {
  const { master, ana } = await makeTable();
  await master.cloud.gmCreateNpcContact("uid-ana", "Doutor", "11987654321");
  await flush();
  const key = master.cloud.gmNpcKey("uid-ana", "11987654321");
  master.cloud.gmSendNpcChat(key, "antes de sumir");
  await flush();
  await master.cloud.gmRemoveNpcContact(key);
  await flush();
  assert.equal(master.cloud.npcAdmin[key], undefined, "registro do mestre removido");
  // Lado da Ana intacto: contato e histórico continuam.
  assert.equal(ana.phone.phone.data.contacts["11987654321"].name, "Doutor");
  assert.deepEqual((ana.phone.phone.cloudChats["11987654321"] || []).map((m) => m.text), ["antes de sumir"]);
  // Recriar o mesmo número reconecta na mesma conversa.
  const r2 = await master.cloud.gmCreateNpcContact("uid-ana", "Doutor", "11987654321");
  assert.equal(r2.ok, true, r2.error || "");
  await flush();
  master.cloud.gmSendNpcChat(key, "voltei");
  await flush();
  assert.deepEqual(
    (master.cloud.npcChats[key] || []).map((m) => m.text),
    ["antes de sumir", "voltei"],
    "histórico antigo continua na conversa do mestre",
  );
  assert.deepEqual(
    (ana.phone.phone.cloudChats["11987654321"] || []).map((m) => m.text),
    ["antes de sumir", "voltei"],
  );
});

test("npc: dados antigos do jogador intactos ao receber o contato do NPC", async () => {
  const { master, ana } = await makeTable();
  // Agenda/histórico pré-existentes da Ana (save antigo).
  ana.phone.phone.data.contacts["11911112222"] = { name: "Aceito", uid: "uid-a", status: "accepted" };
  ana.phone.phone.data.contacts["11933334444"] = { name: "Pendente", uid: "uid-p", status: "pending" };
  ana.phone.phone.data.chats = { mae: [["out", "oi, mãe"]] };
  ana.phone.phone.data.notes = "anotação antiga";
  const before = JSON.parse(JSON.stringify(ana.phone.phone.data.contacts));
  await master.cloud.gmCreateNpcContact("uid-ana", "Doutor", "11987654321");
  await flush();
  assert.deepEqual(ana.phone.phone.data.contacts["11911112222"], before["11911112222"]);
  assert.deepEqual(ana.phone.phone.data.contacts["11933334444"], before["11933334444"]);
  assert.deepEqual(ana.phone.phone.data.chats, { mae: [["out", "oi, mãe"]] });
  assert.equal(ana.phone.phone.data.notes, "anotação antiga");
  assert.equal(ana.phone.phone.data.contacts["11987654321"].name, "Doutor");
  // Round-trip pelo save online: contato do NPC sobrevive a phoneFill.
  const saved = JSON.parse(JSON.stringify(ana.phone.phone.data));
  const fresh = makeCtx();
  const phone2 = createPhone({ state: fresh.state, runtime: fresh.runtime, env: ana.env, hooks: fresh.hooks, storage: fresh.storage });
  phone2.phoneFill(saved);
  assert.equal(phone2.phone.data.contacts["11987654321"].uid, npcUidFor("uid-mestre", "11987654321"));
  assert.deepEqual(phone2.phone.data.contacts["11911112222"], before["11911112222"]);
});

test("npc: jogador adiciona o número do NPC manualmente e o mestre aceita sozinho", async () => {
  const { master, bia } = await makeTable();
  // NPC criado só no celular da Ana; Bia descobre o número em cena.
  await master.cloud.gmCreateNpcContact("uid-ana", "Doutor", "11987654321");
  await flush();
  await bia.phone.phoneAddContact("Número estranho", "11987654321");
  await flush();
  const c = bia.phone.phone.data.contacts["11987654321"];
  assert.ok(c, "contato criado pelo fluxo normal");
  assert.equal(c.status, "accepted", "mestre aceitou o pedido pelo NPC");
  // E a conversa aparece na administração do mestre.
  const key = master.cloud.gmNpcKey("uid-bia", "11987654321");
  assert.ok(master.cloud.npcAdmin[key], "registro criado para a Bia também");
  master.cloud.gmSendNpcChat(key, "Você me achou.");
  await flush();
  assert.deepEqual((bia.phone.phone.cloudChats["11987654321"] || []).map((m) => m.text), ["Você me achou."]);
});

test("npc: ligar para o NPC não atende (como contato falso) e não grava chamada", async () => {
  const timer = makeTimer();
  const { shared, master, code, ana } = await makeTable({ timer });
  await master.cloud.gmCreateNpcContact("uid-ana", "Doutor", "11987654321");
  await flush();
  ana.phone.phone.view = "chat";
  ana.phone.phone.arg = "11987654321";
  ana.phone.phoneCallStart();
  assert.equal(ana.phone.phone.call.name, "Doutor");
  assert.equal(ana.phone.phone.call.fake, true, "fluxo de não-atende dos contatos falsos");
  assert.equal(ana.phone.phone.call.status, "calling");
  timer.run(3500);
  assert.equal(ana.phone.phone.call.status, "nope", "não atende, como contato falso");
  timer.run(2500);
  assert.equal(ana.phone.phone.call, null);
  assert.equal(shared.db.read(`rooms/${code}/calls`), undefined, "nenhuma chamada gravada");
  assert.equal(shared.db.read(`rooms/${code}/inbox/${npcUidFor("uid-mestre", "11987654321")}`), undefined);
});

test("npc: contato do NPC não entra na seleção de grupo", async () => {
  const { master, ana, bia } = await makeTable();
  ana.phone.phone.data.contacts[bia.cloud.number] = { name: "Bia", uid: "uid-bia", status: "accepted" };
  await master.cloud.gmCreateNpcContact("uid-ana", "Doutor", "11987654321");
  await flush();
  ana.phone.phone.open = true;
  ana.phone.phoneGo("newgroup");
  const html = ana.doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes("Bia"), "contato real continua selecionável");
  assert.ok(!html.includes("Doutor"), "NPC fora da seleção de grupo");
  assert.ok(!html.includes(npcUidFor("uid-mestre", "11987654321")));
});

test("npc ui: jogador que entra aparece nos cartões sem depender de phones", async () => {
  // Inconsistência corrigida na PR 37: o listener de `players`
  // não redesenhava #gm-phones; jogador que volta à sala (nó
  // phones já existia) não aparecia até alguma bateria mudar.
  const { shared, master, code } = await makeTable();
  master.cloud.bindOnlineEvents();
  master.cloud.renderGmPhones();
  const box = master.doc.getElementById("gm-phones");
  assert.ok(!box.innerHTML.includes("Caio"));
  await shared.db.ref(`rooms/${code}/players/uid-caio`).set({ name: "Caio", number: "11933334444", t: Date.now() });
  await flush();
  assert.ok(box.innerHTML.includes("Caio"), "cartão do jogador novo sem escrita em phones");
  assert.ok(box.innerHTML.includes('data-npc-add="uid-caio"'), "formulário de NPC do jogador novo");
});

// ---------------------------------------------------------------------------
// Interface do mestre (render + eventos no #gm-phones)
// ---------------------------------------------------------------------------

test("npc ui: painel do mestre lista NPCs, abre conversa e envia pela interface", async () => {
  const { master, ana } = await makeTable();
  master.cloud.bindOnlineEvents();
  await master.cloud.gmCreateNpcContact("uid-ana", "Doutor Misterioso", "11987654321");
  await flush();
  master.cloud.renderGmPhones();
  const box = master.doc.getElementById("gm-phones");
  let html = box.innerHTML;
  assert.ok(html.includes("Doutor Misterioso"), "NPC listado no celular da Ana");
  assert.ok(html.includes("(11) 98765-4321"), "número formatado");
  assert.ok(html.includes("Adicionar número"), "formulário de novo número presente");

  // Abrir a conversa pelo clique (delegação no #gm-phones).
  const key = master.cloud.gmNpcKey("uid-ana", "11987654321");
  const btn = new FakeEl("button");
  btn.dataset = { npcOpen: key };
  const card = new FakeEl("div");
  card.dataset = { uid: "uid-ana" };
  box.fire("click", { target: clickTarget({ "[data-npc-open]": btn, "[data-uid]": card }) });
  html = box.innerHTML;
  assert.ok(html.includes("data-npc-compose"), "conversa aberta com compose");

  // Digitar (input guarda o rascunho) e enviar (submit do form).
  const input = new FakeEl("input");
  input.dataset = { npcDraft: key };
  input.value = "mensagem pela interface";
  box.fire("input", { target: input });
  const form = new FakeEl("form");
  form.dataset = { npcCompose: key };
  box.fire("submit", { target: form, preventDefault() {} });
  await flush();
  assert.deepEqual((ana.phone.phone.cloudChats["11987654321"] || []).map((m) => m.text), ["mensagem pela interface"]);
  html = box.innerHTML;
  assert.ok(html.includes("mensagem pela interface"), "histórico visível na conversa do mestre");
});

test("npc ui: criar contato pelo formulário (manual e aleatório) sem colisão", async () => {
  const { master, ana } = await makeTable();
  master.cloud.bindOnlineEvents();
  master.cloud.renderGmPhones();
  const box = master.doc.getElementById("gm-phones");
  // Nome + número manual digitados (input guarda o rascunho).
  const nameIn = new FakeEl("input");
  nameIn.dataset = { npcName: "uid-ana" };
  nameIn.value = "Voz do Além";
  box.fire("input", { target: nameIn });
  const numIn = new FakeEl("input");
  numIn.dataset = { npcNumber: "uid-ana" };
  numIn.value = "11977776666";
  box.fire("input", { target: numIn });
  const form = new FakeEl("form");
  form.dataset = { npcAdd: "uid-ana" };
  box.fire("submit", { target: form, preventDefault() {} });
  await flush();
  assert.equal(ana.phone.phone.data.contacts["11977776666"].name, "Voz do Além");
  // Gerar aleatório preenche um número livre no formulário.
  const btn = new FakeEl("button");
  btn.dataset = { npcGen: "uid-ana" };
  const card = new FakeEl("div");
  card.dataset = { uid: "uid-ana" };
  box.fire("click", { target: clickTarget({ "[data-npc-gen]": btn, "[data-uid]": card }) });
  await flush();
  const m = /data-npc-number="uid-ana"[^>]*value="(\d{11})"/.exec(box.innerHTML);
  assert.ok(m, "número gerado aparece no campo");
  assert.match(m[1], /^119\d{8}$/);
  assert.notEqual(m[1], ana.cloud.number);
  assert.notEqual(m[1], "11977776666");
});

// ---------------------------------------------------------------------------
// Fiação no app real (createApp, sem hooks injetados)
// ---------------------------------------------------------------------------

test("npc fiação: createApp real expõe a administração no cloud e renderiza a seção", async () => {
  const doc = new FakeDocument();
  doc.els.set("auth-host", new FakeAuthHost());
  const win = new FakeWindow();
  const app = createApp({
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html", search: "" },
    localStorage: createMemoryStorage(),
    maplibregl: FakeMapLibre,
    BroadcastChannel: FakeBroadcastChannel,
  });
  assert.equal(typeof app.cloud.gmCreateNpcContact, "function");
  assert.equal(typeof app.cloud.gmSendNpcChat, "function");
  assert.equal(typeof app.cloud.gmRemoveNpcContact, "function");
  assert.equal(typeof app.cloud.isNpcUid, "function");
  assert.equal(app.hooks.cloud, app.cloud, "celular lê o cloud real (isNpcUid chega por ele)");
  app.cloud.renderGmPhones();
  const html = doc.getElementById("gm-phones").innerHTML;
  assert.ok(html.includes("Crie uma sala online"), "sem sala, a seção explica o caminho");
});

test("npc css: controles da administração com alvo de toque ~44px e identidade P&B", () => {
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(css, /\.gm-npc[^{]*\{[^}]*min-height:\s*44px/s, "botões/inputs do NPC com 44px");
  const block = css.slice(css.indexOf(".gm-npc"));
  assert.ok(!/#5b3a9c|#8f63d9|purple|violet/i.test(block.slice(0, 4000)), "sem roxo antigo na seção nova");
});
