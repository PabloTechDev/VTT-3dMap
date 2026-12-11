/**
 * Xandre — tests/pr36-groups.test.mjs
 * PR 36 (expansão dos aplicativos dos celulares — frente 1:
 * grupos do Lilzap + preservação dos dados existentes)
 *
 * Cobre:
 * - preservação: save ANTIGO (contatos com status variados,
 *   galeria, notas, número, chats falsos) sobrevive a
 *   `phoneFill` + save local e online; campos desconhecidos
 *   de topo (e `groups`/`settings`) fazem round-trip;
 * - grupos: criar selecionando contatos aceitos, convite pelo
 *   `inbox/{uid}/groups`, mensagem compartilhada entre os
 *   membros, participante desconhecido mostrando o NÚMERO,
 *   salvar com nome personalizado valendo só para quem salvou
 *   (fluxo de pedido existente), notificação e rerender;
 * - fiação no app real (`createApp` sem hooks injetados):
 *   `hooks.cloud` é o cloud real e os adaptadores de grupo do
 *   celular chegam nele.
 *
 * Firebase falso mínimo copiado de `tests/cloud.test.mjs`
 * (ele não é exportado), com uid por jogador.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { createSync } from "../src/camera/sync.js";
import { createPhone, PHONE_KEY } from "../src/phone/phone.js";
import { createCloud, groupChatId } from "../src/online/cloud.js";
import { makeCtx, FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeEl } from "./fakes.mjs";

// ---------------------------------------------------------------------------
// Firebase falso (mínimo de tests/cloud.test.mjs, uid por jogador)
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
async function flush(times = 12) {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

/** Celular + cloud de um jogador, no padrão de tests/cloud.test.mjs. */
function makePlayer(shared, uid, code) {
  const base = makeCtx();
  const { state, geo, region, runtime, hooks, storage } = base;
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

/** Mestre com sala + jogadores já dentro (Ana, Bia e Caio). */
async function makeTable() {
  const shared = makeSharedFirebase();
  const master = makePlayer(shared, "uid-mestre", null);
  await master.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await master.cloud.cloudCreateRoom();
  await flush();
  const code = master.cloud.room;
  const players = {};
  for (const [key, uid, name] of [["ana", "uid-ana", "Ana"], ["bia", "uid-bia", "Bia"], ["caio", "uid-caio", "Caio"]]) {
    const p = makePlayer(shared, uid, code);
    p.phone.initPhone(); // load local antes do join, como no app real
    await p.cloud.authLogin(`${key}@test.com`, "123456");
    await flush();
    await p.cloud.cloudJoin(code, name);
    await flush();
    p.name = name;
    players[key] = p;
  }
  // Agendas: Bia conhece Ana e Caio; Ana só conhece Bia (Caio é
  // desconhecido para ela); Caio conhece Ana e Bia.
  const num = (p) => p.cloud.number;
  players.ana.phone.phone.data.contacts = { [num(players.bia)]: { name: "Bia", uid: "uid-bia", status: "accepted" } };
  players.bia.phone.phone.data.contacts = {
    [num(players.ana)]: { name: "Ana", uid: "uid-ana", status: "accepted" },
    [num(players.caio)]: { name: "Caio", uid: "uid-caio", status: "accepted" },
  };
  players.caio.phone.phone.data.contacts = {
    [num(players.ana)]: { name: "Ana", uid: "uid-ana", status: "accepted" },
    [num(players.bia)]: { name: "Bia", uid: "uid-bia", status: "accepted" },
  };
  return { shared, master, code, ...players };
}

const clickTarget = (map = {}) => ({
  closest: (sel) => map[sel] || null,
  classList: { contains: () => false },
});

// ---------------------------------------------------------------------------
// Preservação de dados (crítico)
// ---------------------------------------------------------------------------

const OLD_SAVE = {
  gallery: ["data:image/jpeg;base64,foto1", "data:image/png;base64,foto2"],
  chats: { mae: [["out", "oi, mãe"]], firma: [["out", "chegando"]] },
  notes: "anotação antiga do jogador",
  contacts: {
    "11911112222": { name: "Aceito", uid: "uid-a", status: "accepted" },
    "11933334444": { name: "Pendente", uid: "uid-p", status: "pending" },
    "11955556666": { name: "Recusado", uid: "uid-r", status: "declined" },
    "11977778888": { name: "Antigo sem status", uid: "uid-old" },
  },
  number: "11999990000",
};

test("preservação local: save antigo sobrevive a phoneFill + phoneSave idêntico", () => {
  const base = makeCtx();
  const storage = createMemoryStorage();
  const phone = createPhone({ state: base.state, runtime: base.runtime, env: null, hooks: base.hooks, storage });
  phone.phoneFill(clone(OLD_SAVE));
  phone.phoneSave();
  const saved = JSON.parse(storage.getItem(PHONE_KEY));
  for (const k of ["gallery", "chats", "notes", "contacts", "number"]) {
    assert.deepEqual(saved[k], OLD_SAVE[k], `campo ${k} mudou no round-trip local`);
  }
  // Campos novos nascem com padrão, sem apagar nada do antigo
  // (ajustes são normalizados: brilho 1, papel preto).
  assert.deepEqual(saved.groups, {});
  assert.deepEqual(saved.settings, { brightness: 1, wallpaper: "preto" });
  assert.deepEqual(saved.feedLocal, []);
});

test("preservação: groups/settings e campo desconhecido fazem round-trip local", () => {
  const base = makeCtx();
  const storage = createMemoryStorage();
  const raw = {
    ...clone(OLD_SAVE),
    groups: {
      "g_uid-a_uid-b": {
        name: "Turma",
        members: [{ uid: "uid-a", number: "11911112222" }, { uid: "uid-b", number: "11933334444" }],
        createdBy: "uid-a",
        t: 123,
        corDoGrupo: "verde", // extra dentro do grupo: preserva
      },
    },
    // Papel inválido é normalizado para o padrão; brilho e
    // chave desconhecida de ajustes sobrevivem ao saneamento.
    settings: { brightness: 0.7, wallpaper: "stand", ajusteFuturo: "x" },
    appDoFuturo: { posts: [{ id: 1, texto: "oi" }], nivel: 3 },
    apelido: "JoJo",
  };
  const phone = createPhone({ state: base.state, runtime: base.runtime, env: null, hooks: base.hooks, storage });
  phone.phoneFill(clone(raw));
  phone.phoneSave();
  const saved = JSON.parse(storage.getItem(PHONE_KEY));
  assert.deepEqual(saved.groups, raw.groups);
  assert.deepEqual(saved.settings, { brightness: 0.7, wallpaper: "preto", ajusteFuturo: "x" });
  assert.deepEqual(saved.appDoFuturo, raw.appDoFuturo);
  assert.equal(saved.apelido, "JoJo");
  assert.deepEqual(saved.contacts, OLD_SAVE.contacts);
  // E um celular novo lendo esse save mantém tudo.
  const phone2 = createPhone({ state: base.state, runtime: base.runtime, env: null, hooks: base.hooks, storage });
  phone2.phoneLoad();
  assert.deepEqual(phone2.phone.data.appDoFuturo, raw.appDoFuturo);
  assert.deepEqual(phone2.phone.data.groups, raw.groups);
  assert.deepEqual(phone2.phone.data.settings, { brightness: 0.7, wallpaper: "preto", ajusteFuturo: "x" });
  // Campo desconhecido hostil não vira protótipo do objeto.
  const hostile = JSON.parse('{"gallery":[],"chats":{},"notes":"","contacts":{},"__proto__":{"poluido":true}}');
  phone2.phoneFill(hostile);
  assert.equal({}.poluido, undefined);
  assert.equal(Object.getPrototypeOf(phone2.phone.data), Object.prototype);
  assert.deepEqual(phone2.phone.data["__proto__"], { poluido: true });
});

test("preservação: phoneFill sem groups/settings não apaga os que já estavam na memória", () => {
  const base = makeCtx();
  const phone = createPhone({ state: base.state, runtime: base.runtime, env: null, hooks: base.hooks, storage: createMemoryStorage() });
  phone.phone.data.groups = { "g_uid-a_uid-b": { name: "Turma", members: [], createdBy: "uid-a", t: 1 } };
  phone.phone.data.settings = { brightness: 0.5 };
  phone.phone.data.appDoFuturo = { nivel: 2 };
  // Save online antigo (sem os campos novos) chegando por cima:
  phone.phoneFill(clone(OLD_SAVE));
  assert.equal(phone.phone.data.groups["g_uid-a_uid-b"].name, "Turma");
  // Brilho da memória preservado (papel ganha o padrão).
  assert.deepEqual(phone.phone.data.settings, { brightness: 0.5, wallpaper: "preto" });
  assert.deepEqual(phone.phone.data.appDoFuturo, { nivel: 2 });
  assert.deepEqual(phone.phone.data.contacts, OLD_SAVE.contacts);
  // Tipos inválidos também não zeram o que existe.
  phone.phoneFill({ gallery: [], chats: {}, notes: "", contacts: {}, groups: "lixo", settings: 42 });
  assert.equal(phone.phone.data.groups["g_uid-a_uid-b"].name, "Turma");
  assert.deepEqual(phone.phone.data.settings, { brightness: 0.5, wallpaper: "preto" });
});

test("preservação online: cloudSavePhone escreve tudo (groups/settings/desconhecidos/chats)", async () => {
  const { shared, code, ana } = await makeTable();
  ana.phone.phone.data.gallery = Array.from({ length: 8 }, (_, i) => `data:image/jpeg;base64,foto${i}`);
  ana.phone.phone.data.notes = OLD_SAVE.notes;
  ana.phone.phone.data.contacts = clone(OLD_SAVE.contacts);
  ana.phone.phone.data.chats = clone(OLD_SAVE.chats);
  ana.phone.phone.data.groups = {
    "g_uid-ana_uid-bia": { name: "Dupla", members: [{ uid: "uid-ana", number: ana.cloud.number }, { uid: "uid-bia", number: "11911112222" }], createdBy: "uid-ana", t: 9 },
  };
  ana.phone.phone.data.settings = { brightness: 0.8 };
  ana.phone.phone.data.appDoFuturo = { posts: [1, 2] };
  ana.cloud.cloudSavePhone();
  await flush();
  const pd = shared.db.read(`rooms/${code}/phoneData/uid-ana`);
  assert.equal(pd.gallery.length, 6); // teto online existente
  assert.equal(pd.notes, OLD_SAVE.notes);
  assert.deepEqual(pd.contacts, OLD_SAVE.contacts);
  assert.deepEqual(pd.chats, OLD_SAVE.chats);
  assert.deepEqual(pd.groups, ana.phone.phone.data.groups);
  assert.deepEqual(pd.settings, { brightness: 0.8 });
  assert.deepEqual(pd.appDoFuturo, { posts: [1, 2] });
  // Sessão nova lendo esse phoneData: tudo continua lá.
  const base = makeCtx();
  const phone2 = createPhone({
    state: base.state, runtime: base.runtime,
    env: { playersMode: true, playersOnline: true }, hooks: base.hooks, storage: createMemoryStorage(),
  });
  phone2.phoneFill(clone(pd));
  assert.deepEqual(phone2.phone.data.contacts, OLD_SAVE.contacts);
  assert.deepEqual(phone2.phone.data.groups, pd.groups);
  assert.deepEqual(phone2.phone.data.settings, { brightness: 0.8, wallpaper: "preto" });
  assert.deepEqual(phone2.phone.data.appDoFuturo, { posts: [1, 2] });
  assert.deepEqual(phone2.phone.data.chats, OLD_SAVE.chats);
});

// ---------------------------------------------------------------------------
// Grupos: criação, convite, mensagens, agenda própria
// ---------------------------------------------------------------------------

test("groupChatId: g_ + uids ordenados, sem duplicar", () => {
  assert.equal(groupChatId(["uid-bia", "uid-ana", "uid-caio"]), "g_uid-ana_uid-bia_uid-caio");
  assert.equal(groupChatId(["uid-ana", "uid-ana", "uid-bia"]), "g_uid-ana_uid-bia");
});

test("grupo: Bia cria selecionando contatos; convite chega no inbox e o grupo aparece para todos", async () => {
  const { shared, code, ana, bia, caio } = await makeTable();
  // Tela de seleção: só contatos aceitos com uid, com checkboxes.
  bia.phone.phone.open = true;
  bia.phone.phoneGo("zap");
  let html = bia.doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes("+ Novo grupo"), "botão de novo grupo no LilZap online");
  bia.doc.getElementById("ph-view").fire("click", {
    target: clickTarget({ "[data-act]": { dataset: { act: "new-group" } } }),
  });
  assert.equal(bia.phone.phone.view, "newgroup");
  html = bia.doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes("Novo grupo"));
  assert.ok(html.includes('data-uid="uid-ana"'));
  assert.ok(html.includes('data-uid="uid-caio"'));
  assert.ok(html.includes("ph-group-check"));
  // Marca os dois checkboxes (evento input, como no navegador).
  const view = bia.doc.getElementById("ph-view");
  for (const [uid, number] of [["uid-ana", ana.cloud.number], ["uid-caio", caio.cloud.number]]) {
    view.fire("input", {
      target: {
        id: "", checked: true, dataset: { uid, number },
        classList: { contains: (c) => c === "ph-group-check" },
        closest: () => null,
      },
    });
  }
  bia.doc.getElementById("ph-group-name").value = "Turma do Stand";
  view.fire("submit", { target: { id: "ph-group-form" }, preventDefault: () => {} });
  await flush();

  const gid = "g_uid-ana_uid-bia_uid-caio";
  assert.equal(bia.phone.phone.view, "groupchat");
  assert.equal(bia.phone.phone.arg, gid);
  const meta = bia.phone.phone.data.groups[gid];
  assert.equal(meta.name, "Turma do Stand");
  assert.equal(meta.createdBy, "uid-bia");
  assert.deepEqual(meta.members.map((m) => m.uid).sort(), ["uid-ana", "uid-bia", "uid-caio"]);
  assert.equal(meta.members.find((m) => m.uid === "uid-caio").number, caio.cloud.number);
  // Convites no inbox dos outros membros (nunca para quem criou).
  for (const uid of ["uid-ana", "uid-caio"]) {
    const invite = shared.db.read(`rooms/${code}/inbox/${uid}/groups/${gid}`);
    assert.equal(invite.name, "Turma do Stand");
    assert.equal(invite.createdBy, "uid-bia");
    assert.equal(invite.members.length, 3);
  }
  assert.equal(shared.db.read(`rooms/${code}/inbox/uid-bia/groups/${gid}`), undefined);
  // Quem já estava online recebeu, mesclou e já escuta a conversa.
  for (const p of [ana, caio]) {
    assert.equal(p.phone.phone.data.groups[gid].name, "Turma do Stand");
    assert.ok(Array.isArray(p.phone.phone.groupChats[gid]), "escutando a conversa do grupo");
    p.phone.phone.open = true;
    p.phone.phoneGo("zap");
    assert.ok(p.doc.getElementById("ph-view").innerHTML.includes("Turma do Stand"), "grupo na lista do LilZap");
  }
  // E o save online de quem recebeu guardou o grupo sem apagar o resto.
  await flush();
  const pdAna = shared.db.read(`rooms/${code}/phoneData/uid-ana`);
  assert.equal(pdAna.groups[gid].name, "Turma do Stand");
  assert.ok(pdAna.contacts[bia.cloud.number], "contatos da Ana preservados no save do convite");
});

test("grupo: mensagem compartilhada, desconhecido mostra número, salvar com nome vale só para quem salvou", async () => {
  const { shared, code, ana, bia, caio } = await makeTable();
  const gid = await bia.phone.phoneCreateGroup("Turma do Stand", [
    { uid: "uid-ana", number: ana.cloud.number },
    { uid: "uid-caio", number: caio.cloud.number },
  ]);
  await flush();
  assert.equal(gid, "g_uid-ana_uid-bia_uid-caio");

  // Bia manda pelo compose da tela do grupo (igual ao 1:1).
  bia.phone.phone.open = true;
  bia.phone.phoneGo("groupchat", gid);
  const biaInput = bia.doc.getElementById("ph-msg-input");
  biaInput.value = "oi, turma!";
  bia.doc.getElementById("ph-view").fire("submit", { target: { id: "ph-compose" }, preventDefault: () => {} });
  await flush();
  const stored = Object.values(shared.db.read(`rooms/${code}/chats/${gid}`) || {});
  assert.equal(stored.length, 1);
  assert.deepEqual({ from: stored[0].from, text: stored[0].text }, { from: "uid-bia", text: "oi, turma!" });
  for (const p of [ana, caio]) {
    assert.ok(p.phone.phone.groupChats[gid].some((m) => m.text === "oi, turma!"), "mensagem chegou ao outro membro");
  }
  // Última mensagem aparece na lista do LilZap da Ana.
  ana.phone.phone.open = true;
  ana.phone.phoneGo("zap");
  assert.ok(ana.doc.getElementById("ph-view").innerHTML.includes("oi, turma!"));

  // Caio (desconhecido para a Ana) manda: ela vê o NÚMERO, tocável.
  caio.phone.phone.open = true;
  caio.phone.phoneGo("groupchat", gid);
  caio.phone.phoneSendMessage("cheguei!");
  await flush();
  ana.phone.phoneGo("groupchat", gid);
  let html = ana.doc.getElementById("ph-view").innerHTML;
  const caioFmt = ana.phone.fmtNumber(caio.cloud.number);
  assert.ok(html.includes("cheguei!"));
  assert.ok(html.includes(caioFmt), "desconhecido aparece pelo número formatado");
  assert.ok(html.includes('data-act="save-unknown"'), "número desconhecido é tocável");
  assert.ok(html.includes(`data-number="${caio.cloud.number}"`));
  assert.ok(!html.includes(">Caio<"), "nome do Caio não vaza para quem não o salvou");
  // Bia, que tem o Caio salvo, vê o nome que ELA salvou.
  bia.phone.phoneGo("groupchat", gid);
  assert.ok(bia.doc.getElementById("ph-view").innerHTML.includes("Caio"));

  // Ana toca no número: fluxo de salvar contato com número preenchido.
  ana.doc.getElementById("ph-view").fire("click", {
    target: clickTarget({ "[data-act]": { dataset: { act: "save-unknown", number: caio.cloud.number } } }),
  });
  assert.equal(ana.phone.phone.view, "addcontact");
  html = ana.doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes(caioFmt), "número preenchido na tela de salvar");
  assert.ok(html.includes("só para você"), "aviso de que o nome vale só para ela");
  ana.doc.getElementById("ph-add-name").value = "Caio do Stand";
  ana.doc.getElementById("ph-add-num").value = caio.cloud.number;
  ana.doc.getElementById("ph-view").fire("submit", { target: { id: "ph-add-form" }, preventDefault: () => {} });
  await flush();
  // Contato salvo com o nome personalizado dela (pedido pelo fluxo existente).
  assert.equal(ana.phone.phone.data.contacts[caio.cloud.number].name, "Caio do Stand");
  assert.equal(ana.phone.phone.data.contacts[caio.cloud.number].uid, "uid-caio");
  const req = shared.db.read(`rooms/${code}/requests/uid-caio/uid-ana`);
  assert.ok(req && ["pending", "accepted"].includes(req.status), "pedido de contato enviado ao Caio");
  // Volta para o grupo já mostrando o nome dela para ele.
  assert.equal(ana.phone.phone.view, "groupchat");
  html = ana.doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes("Caio do Stand"));
  assert.ok(!html.includes('data-act="save-unknown"'), "não é mais desconhecido para a Ana");
  // Para os outros, nada mudou: Bia continua vendo "Caio".
  bia.phone.phoneGo("groupchat", gid);
  const biaHtml = bia.doc.getElementById("ph-view").innerHTML;
  assert.ok(biaHtml.includes("Caio"));
  assert.ok(!biaHtml.includes("Caio do Stand"));
  assert.equal(bia.phone.phone.data.contacts[caio.cloud.number].name, "Caio");
});

test("grupo: notificação em mensagem nova de outro membro e rerender na tela aberta", async () => {
  const { ana, bia, caio } = await makeTable();
  const gid = await bia.phone.phoneCreateGroup("Turma", [
    { uid: "uid-ana", number: ana.cloud.number },
    { uid: "uid-caio", number: caio.cloud.number },
  ]);
  await flush();
  let notified = 0;
  ana.phone.phoneNotify = () => { notified++; };
  ana.phone.phone.open = false;
  caio.phone.phone.open = true;
  caio.phone.phoneGo("groupchat", gid);
  caio.phone.phoneSendMessage("alguém aí?");
  await flush();
  assert.ok(notified >= 1, "phoneNotify em mensagem de grupo de outro membro");
  // A própria mensagem não notifica quem mandou.
  let caioNotified = 0;
  caio.phone.phoneNotify = () => { caioNotified++; };
  caio.phone.phoneSendMessage("eu de novo");
  await flush();
  assert.equal(caioNotified, 0);
  // Com a tela do grupo aberta, a mensagem nova rerenderiza sozinha.
  ana.phone.phone.open = true;
  ana.phone.phoneGo("groupchat", gid);
  caio.phone.phoneSendMessage("chegou outra");
  await flush();
  assert.ok(ana.doc.getElementById("ph-view").innerHTML.includes("chegou outra"));
});

test("grupo: convite esperando no inbox é mesclado ao entrar, com histórico e sem apagar dados antigos", async () => {
  const shared = makeSharedFirebase();
  const master = makePlayer(shared, "uid-mestre", null);
  await master.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await master.cloud.cloudCreateRoom();
  await flush();
  const code = master.cloud.room;
  const bia = makePlayer(shared, "uid-bia", code);
  bia.phone.initPhone();
  await bia.cloud.authLogin("bia@test.com", "123456");
  await flush();
  await bia.cloud.cloudJoin(code, "Bia");
  await flush();
  // Caio ainda não entrou nesta sessão, mas já tem número e
  // dados antigos do celular guardados na sala.
  const caioNumber = "11977776666";
  await shared.db.ref(`rooms/${code}/players/uid-caio`).set({ name: "Caio", number: caioNumber, online: false });
  await shared.db.ref(`rooms/${code}/numbers/${caioNumber}`).set("uid-caio");
  await shared.db.ref(`rooms/${code}/phoneData/uid-caio`).set(clone(OLD_SAVE));
  const gid = await bia.phone.phoneCreateGroup("Turma", [{ uid: "uid-caio", number: caioNumber }]);
  await flush();
  bia.phone.phone.open = true;
  bia.phone.phoneGo("groupchat", gid);
  bia.phone.phoneSendMessage("antes de você entrar");
  await flush();

  const caio = makePlayer(shared, "uid-caio", code);
  caio.phone.initPhone();
  await caio.cloud.authLogin("caio@test.com", "123456");
  await flush();
  await caio.cloud.cloudJoin(code, "Caio");
  await flush();
  assert.equal(caio.cloud.number, caioNumber, "número reaproveitado");
  assert.equal(caio.phone.phone.data.groups[gid].name, "Turma", "grupo do convite apareceu");
  assert.ok(
    caio.phone.phone.groupChats[gid].some((m) => m.text === "antes de você entrar"),
    "histórico do grupo chegou ao entrar",
  );
  // Dados antigos intactos depois do merge + save. (O contato
  // sem status ganha status pela migração pré-existente
  // `phoneMigrateContacts` ao entrar — nome/uid não mudam.)
  const expectedContacts = clone(OLD_SAVE.contacts);
  expectedContacts["11977778888"].status = "pending";
  assert.deepEqual(caio.phone.phone.data.contacts, expectedContacts);
  assert.equal(caio.phone.phone.data.notes, OLD_SAVE.notes);
  assert.deepEqual(caio.phone.phone.data.chats, OLD_SAVE.chats);
  const pd = shared.db.read(`rooms/${code}/phoneData/uid-caio`);
  assert.deepEqual(pd.contacts, expectedContacts);
  assert.equal(pd.groups[gid].name, "Turma");
});

test("grupo: seleção só aceita contatos aceitos com uid; validações e offline sem quebrar", async () => {
  const base = makeCtx();
  const created = [];
  const cloud = {
    number: "11900001111", uid: "uid-me",
    createGroup: async (name, members) => {
      created.push([name, members]);
      return { gid: "g_uid-a_uid-me", name, members: [{ uid: "uid-me", number: "11900001111" }, ...members], createdBy: "uid-me", t: 1 };
    },
    listenGroup: () => {},
  };
  const phone = createPhone({
    state: base.state, runtime: base.runtime,
    env: { playersMode: true, playersOnline: true },
    hooks: { ...base.hooks, cloud }, storage: createMemoryStorage(),
  });
  phone.phone.data.contacts = {
    "11911112222": { name: "Aceito", uid: "uid-a", status: "accepted" },
    "11933334444": { name: "Pendente", uid: "uid-p", status: "pending" },
    "11955556666": { name: "Recusado", uid: "uid-r", status: "declined" },
    "11977778888": { name: "SemUid", status: "accepted" },
    "11999990000": { name: "Antigo", uid: "uid-old" }, // sem status = aceito
  };
  phone.phoneGo("newgroup");
  const html = base.doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes('data-uid="uid-a"'));
  assert.ok(html.includes('data-uid="uid-old"'));
  assert.ok(!html.includes('data-uid="uid-p"'), "pendente fora da seleção");
  assert.ok(!html.includes('data-uid="uid-r"'), "recusado fora da seleção");
  assert.ok(!html.includes("SemUid"), "sem uid fora da seleção");
  // Validações: sem nome / sem ninguém selecionado não cria.
  assert.equal(await phone.phoneCreateGroup("", [{ uid: "uid-a", number: "11911112222" }]), null);
  assert.equal(await phone.phoneCreateGroup("Turma", []), null);
  assert.equal(created.length, 0);
  const gid = await phone.phoneCreateGroup("Turma", [{ uid: "uid-a", number: "11911112222" }]);
  assert.equal(gid, "g_uid-a_uid-me");
  assert.equal(phone.phone.data.groups[gid].name, "Turma");
  assert.equal(phone.phone.view, "groupchat");

  // Offline/local: sem botão de grupo, contatos falsos iguais, nada quebra.
  const offBase = makeCtx();
  const off = createPhone({ state: offBase.state, runtime: offBase.runtime, env: null, hooks: offBase.hooks, storage: createMemoryStorage() });
  off.phoneGo("zap");
  const offHtml = offBase.doc.getElementById("ph-view").innerHTML;
  assert.ok(!offHtml.includes("+ Novo grupo"));
  assert.ok(offHtml.includes("Grupo da Firma"));
  assert.ok(offHtml.includes("Mãe"));
  off.phoneGo("groupchat", "g_inexistente");
  assert.equal(off.phone.view, "zap", "grupo inexistente volta para o LilZap");
  assert.equal(await off.phoneCreateGroup("Turma", [{ uid: "uid-a", number: "1" }]), null);
});

test("grupo: convite forjado (gid não bate com os membros / não sou membro) é ignorado", async () => {
  const { shared, code, ana } = await makeTable();
  // Alguém escreve um convite apontando para conversa alheia.
  await shared.db.ref(`rooms/${code}/inbox/uid-ana/groups/g_uid-bia_uid-caio`).set({
    name: "Espião",
    members: [{ uid: "uid-bia", number: "1" }, { uid: "uid-caio", number: "2" }],
    createdBy: "uid-bia",
    t: Date.now(),
  });
  await shared.db.ref(`rooms/${code}/inbox/uid-ana/groups/g_uid-ana_uid-bia`).set({
    name: "Falso",
    members: [{ uid: "uid-ana", number: ana.cloud.number }, { uid: "uid-caio", number: "2" }],
    createdBy: "uid-caio",
    t: Date.now(),
  });
  await flush();
  assert.equal(ana.phone.phone.data.groups["g_uid-bia_uid-caio"], undefined);
  assert.equal(ana.phone.phone.data.groups["g_uid-ana_uid-bia"], undefined);
});

// ---------------------------------------------------------------------------
// Fiação no app real (createApp, sem hooks injetados)
// ---------------------------------------------------------------------------

test("fiação: app real liga os adaptadores de grupo do celular no cloud real", async () => {
  FakeBroadcastChannel.reset();
  const shared = makeSharedFirebase();
  const firebase = shared.forUid("uid-ana");
  await shared.db.ref("rooms/ABC123/meta").set({ master: "uid-mestre", created: 1 });
  await shared.db.ref("rooms/ABC123/numbers/11911112222").set("uid-bia");
  const doc = new FakeDocument();
  doc.els.set("auth-host", new FakeAuthHost());
  doc.els.set("join-auth", new FakeAuthHost());
  const win = new FakeWindow();
  const search = "?view=players&room=ABC123";
  const app = createApp({
    document: doc,
    window: win,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    storage: createMemoryStorage(),
    mapLib: FakeMapLibre,
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: () => 0,
    firebaseConfig: FAKE_CFG,
    firebaseGlobal: firebase,
    registerDomContentLoaded: false,
    hooks: {},
  });
  assert.equal(app.hooks.cloud, app.cloud, "hooks.cloud é o cloud real do main.js");
  for (const fn of ["createGroup", "listenGroup", "sendGroupChat"]) {
    assert.equal(typeof app.cloud[fn], "function", `cloud.${fn} sem provedor`);
  }
  app.hooks.initPhone();
  await app.cloud.authLogin("ana@test.com", "123456");
  await flush();
  await app.cloud.cloudJoin("ABC123", "Ana");
  await flush();
  app.phone.phone.data.contacts = { "11911112222": { name: "Bia", uid: "uid-bia", status: "accepted" } };
  const gid = await app.phone.phoneCreateGroup("Turma", [{ uid: "uid-bia", number: "11911112222" }]);
  await flush();
  assert.equal(gid, "g_uid-ana_uid-bia");
  assert.equal(app.phone.phone.data.groups[gid].name, "Turma");
  const invite = shared.db.read(`rooms/ABC123/inbox/uid-bia/groups/${gid}`);
  assert.equal(invite.name, "Turma", "convite escrito pelo app montado de verdade");
  // Enviar pelo celular chega na conversa e volta pelo listener real.
  app.phone.phoneSendMessage("oi do app real");
  await flush();
  assert.ok(app.phone.phone.groupChats[gid].some((m) => m.text === "oi do app real"));
});

test("CSS: classes novas do grupo com alvo ~44px e sem overflow", () => {
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  for (const cls of [".ph-group-item", ".ph-group-check-row", ".ph-group-sender", ".ph-group-members", ".ph-new-group-btn"]) {
    assert.ok(css.includes(cls), `falta ${cls} em mapa3d.css`);
  }
  assert.match(css, /\.ph-group-check-row\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.ph-group-sender\.is-unknown\s*\{[^}]*min-height:\s*44px/);
});
