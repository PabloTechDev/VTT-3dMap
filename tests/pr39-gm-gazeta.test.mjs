/**
 * Xandre — tests/pr39-gm-gazeta.test.mjs
 * PR 39 (área administrativa da Gazeta Bizarra): o mestre cria
 * a notícia do dia (título + conteúdo) pelo painel, ela aparece
 * destacada no topo da Gazeta do celular dos jogadores,
 * convivendo com a edição automática de 1–2 notícias (PR 38),
 * e pode ser editada/substituída ou excluída quando ele quiser.
 *
 * Desenho (sem nó novo no Firebase, sem passo no console,
 * padrão da PR 38): a notícia vive em
 * `chats/gazeta_{uidDoMestre}/atual` — dentro do `chats/` já
 * existente, e a regra atual `chats/$c.contains(auth.uid)` só
 * libera a escrita para o dono do nome (o mestre). O jogador
 * aprende o uid do mestre em `meta/master` (`cloud.masterUid`)
 * e escuta SÓ esse nó: notícia forjada no nó do próprio
 * jogador nunca vira notícia do dia, e sem mestre conhecido
 * nada é aceito (fail-closed). Excluir apaga o registro e o
 * listener `value` tira a notícia da tela de quem está com a
 * Gazeta aberta. Sem notícia do mestre, a Gazeta é exatamente
 * a da PR 38.
 *
 * Firebase falso mínimo copiado de `tests/pr38-gm-feed.test.mjs`
 * (ele não é exportado), mesa compartilhada mestre + Ana + Bia.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { createSync } from "../src/camera/sync.js";
import { createPhone } from "../src/phone/phone.js";
import { gazetaDoDia, renderGazeta, sanitizeGmNews, GM_NEWS_TITLE_MAX, GM_NEWS_BODY_MAX } from "../src/phone/extras.js";
import { createCloud } from "../src/online/cloud.js";
import { makeCtx, FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeEl } from "./fakes.mjs";

// ---------------------------------------------------------------------------
// Firebase falso (mínimo de tests/pr38-gm-feed.test.mjs, uid por jogador)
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

/** Abre a Gazeta no celular do jogador e devolve o HTML da tela. */
function gazetaHtml(p) {
  p.phone.phone.open = true;
  p.phone.phoneGo("gazeta");
  return p.doc.getElementById("ph-view").innerHTML;
}

// ---------------------------------------------------------------------------
// Puro: saneamento + composição da edição
// ---------------------------------------------------------------------------

test("gm-gazeta puro: sanitizeGmNews corta tetos, exige título+conteúdo, preserva parágrafos", () => {
  assert.equal(sanitizeGmNews(null), null);
  assert.equal(sanitizeGmNews("texto"), null);
  assert.equal(sanitizeGmNews({ title: "  ", body: "corpo" }), null);
  assert.equal(sanitizeGmNews({ title: "Título", body: "   " }), null);
  const ok = sanitizeGmNews({ title: "  Ponte   some\nde madrugada ", body: "Primeiro parágrafo.\n\nSegundo parágrafo.", t: 123 });
  assert.equal(ok.title, "Ponte some de madrugada");
  assert.equal(ok.body, "Primeiro parágrafo.\n\nSegundo parágrafo.");
  assert.equal(ok.t, 123);
  const long = sanitizeGmNews({ title: "T".repeat(500), body: "B".repeat(5000) });
  assert.equal(long.title.length, GM_NEWS_TITLE_MAX);
  assert.equal(long.body.length, GM_NEWS_BODY_MAX);
});

test("gm-gazeta puro: notícia do mestre no topo + edição automática abaixo; sem ela, edição da PR 38 intacta", () => {
  const dia = new Date(2026, 11, 11, 12, 0, 0);
  const automatica = gazetaDoDia(dia);
  assert.ok(automatica.manchetes.length >= 1 && automatica.manchetes.length <= 2);

  const semMestre = renderGazeta(dia);
  assert.equal((semMestre.match(/ph-news/g) || []).length >= automatica.manchetes.length, true);
  assert.doesNotMatch(semMestre, /ph-news-gm/);
  for (const m of automatica.manchetes) assert.ok(semMestre.includes(m.titulo));

  const comMestre = renderGazeta(dia, { title: "Ponte some de madrugada", body: "Moradores acordaram sem ponte.\n\nA prefeitura investiga.", t: 1 });
  assert.match(comMestre, /ph-news ph-news-gm/);
  assert.match(comMestre, /Notícia do dia/);
  assert.ok(comMestre.indexOf("Ponte some de madrugada") < comMestre.indexOf(automatica.manchetes[0].titulo),
    "notícia do mestre é a manchete principal (antes das automáticas)");
  for (const m of automatica.manchetes) assert.ok(comMestre.includes(m.titulo), "edição automática continua");
  assert.match(comMestre, /<p>Moradores acordaram sem ponte\.<\/p>/);
  assert.match(comMestre, /<p>A prefeitura investiga\.<\/p>/);

  // Título/conteúdo escapados (sem HTML injetado).
  const xss = renderGazeta(dia, { title: "<script>alert(1)</script>", body: "<b>oi</b>" });
  assert.doesNotMatch(xss, /<script>alert/);
  assert.match(xss, /&lt;script&gt;/);
  assert.match(xss, /&lt;b&gt;oi&lt;\/b&gt;/);
  // Notícia inválida não quebra nem aparece.
  assert.doesNotMatch(renderGazeta(dia, { title: "", body: "" }), /ph-news-gm/);
});

// ---------------------------------------------------------------------------
// Publicar / aparecer / editar / excluir
// ---------------------------------------------------------------------------

test("gm-gazeta: mestre publica título+conteúdo e aparece destacada na Gazeta dos jogadores, sem nó novo", async () => {
  const { shared, master, ana, bia, code } = await makeTable();
  const roomKeysBefore = Object.keys(shared.db.read(`rooms/${code}`)).sort();

  const r = await master.cloud.gmNewsPublish({
    title: "Ponte do Taboão amanhece do outro lado do rio",
    body: "Moradores juram que a ponte trocou de margem durante a noite.\n\nA prefeitura promete medir de novo amanhã.",
  });
  assert.equal(r.ok, true);
  await flush();

  const rec = shared.db.read(`rooms/${code}/chats/gazeta_uid-mestre/atual`);
  assert.equal(rec.from, "uid-mestre");
  assert.equal(rec.title, "Ponte do Taboão amanhece do outro lado do rio");
  assert.match(rec.body, /trocou de margem/);
  assert.equal(typeof rec.t, "number");
  const expectedKeys = roomKeysBefore.includes("chats") ? roomKeysBefore : [...roomKeysBefore, "chats"].sort();
  assert.deepEqual(Object.keys(shared.db.read(`rooms/${code}`)).sort(), expectedKeys,
    "nenhum nó novo na sala além do chats/ já existente");

  for (const p of [ana, bia]) {
    const html = gazetaHtml(p);
    assert.match(html, /ph-news-gm/, "notícia destacada na Gazeta do jogador");
    assert.match(html, /Ponte do Taboão amanhece/);
    assert.match(html, /Notícia do dia/);
    // Edição automática do dia continua abaixo.
    const auto = gazetaDoDia(new Date());
    for (const m of auto.manchetes) assert.ok(html.includes(m.titulo));
  }
  // O painel do mestre enxerga a notícia atual.
  const cur = master.cloud.gmNewsCurrent();
  assert.equal(cur.title, "Ponte do Taboão amanhece do outro lado do rio");
});

test("gm-gazeta: publicar de novo substitui (editar), excluir some da tela dos jogadores", async () => {
  const { shared, master, ana, code } = await makeTable();
  await master.cloud.gmNewsPublish({ title: "Versão um", body: "Texto um." });
  await flush();
  assert.match(gazetaHtml(ana), /Versão um/);

  const r2 = await master.cloud.gmNewsPublish({ title: "Versão dois corrigida", body: "Texto dois." });
  assert.equal(r2.ok, true);
  await flush();
  const html = gazetaHtml(ana);
  assert.match(html, /Versão dois corrigida/);
  assert.doesNotMatch(html, /Versão um/);
  assert.equal(Object.keys(shared.db.read(`rooms/${code}/chats/gazeta_uid-mestre`)).length, 1,
    "um único registro: substituir não acumula notícias");

  // Jogador não exclui nem publica como mestre.
  assert.equal((await ana.cloud.gmNewsDelete()).ok, false);
  assert.equal((await ana.cloud.gmNewsPublish({ title: "Forjada", body: "oi" })).ok, false);

  const del = await master.cloud.gmNewsDelete();
  assert.equal(del.ok, true);
  await flush();
  assert.equal(shared.db.read(`rooms/${code}/chats/gazeta_uid-mestre/atual`), undefined);
  const depois = gazetaHtml(ana);
  assert.doesNotMatch(depois, /ph-news-gm/);
  assert.doesNotMatch(depois, /Versão dois/);
  // Sem notícia do mestre, a edição automática segue sozinha.
  for (const m of gazetaDoDia(new Date()).manchetes) assert.ok(depois.includes(m.titulo));
  assert.equal(master.cloud.gmNewsCurrent(), null);
});

test("gm-gazeta validações: título e conteúdo obrigatórios, tetos cortados, nada inválido gravado", async () => {
  const { shared, master, ana, code } = await makeTable();
  assert.equal((await master.cloud.gmNewsPublish({ title: "  ", body: "corpo" })).ok, false);
  assert.match((await master.cloud.gmNewsPublish({ title: "", body: "corpo" })).error, /título/i);
  assert.equal((await master.cloud.gmNewsPublish({ title: "Título", body: "   " })).ok, false);
  assert.match((await master.cloud.gmNewsPublish({ title: "Título", body: "" })).error, /conteúdo|texto/i);
  assert.equal(shared.db.read(`rooms/${code}/chats/gazeta_uid-mestre`), undefined, "nada gravado nas validações");

  const r = await master.cloud.gmNewsPublish({ title: "T".repeat(500), body: "B".repeat(5000) });
  assert.equal(r.ok, true);
  await flush();
  const cur = ana.cloud.gmNews;
  assert.equal(cur.title.length, GM_NEWS_TITLE_MAX);
  assert.equal(cur.body.length, GM_NEWS_BODY_MAX);
});

// ---------------------------------------------------------------------------
// Anti-forja
// ---------------------------------------------------------------------------

test("gm-gazeta anti-forja: notícia no nó do jogador não vira notícia do dia; sem mestre conhecido, nada entra", async () => {
  const { shared, master, ana, bia, code } = await makeTable();
  // Ana escreve direto no PRÓPRIO nó tentando virar manchete.
  await shared.db.ref(`rooms/${code}/chats/gazeta_uid-ana/atual`).set({
    from: "uid-ana", t: Date.now(), title: "Ana vira prefeita, confia", body: "fonte: eu mesma",
  });
  await flush();
  assert.doesNotMatch(gazetaHtml(bia), /Ana vira prefeita/);
  assert.equal(bia.cloud.gmNews, null);

  // A notícia de verdade (nó do mestre) entra normalmente.
  await master.cloud.gmNewsPublish({ title: "Notícia de verdade", body: "Assinada pela redação." });
  await flush();
  assert.match(gazetaHtml(bia), /Notícia de verdade/);
  assert.doesNotMatch(gazetaHtml(bia), /Ana vira prefeita/);

  // Fail-closed: sem saber quem é o mestre, o listener nem liga.
  const cego = makePlayer(shared, "uid-cego", code);
  cego.cloud.db = shared.db;
  cego.cloud.room = code;
  cego.cloud.uid = "uid-cego";
  cego.cloud.masterUid = "";
  cego.cloud.cloudListenGazeta();
  await flush();
  assert.equal(cego.cloud.gmNews, null, "sem meta/master conhecido, nenhuma notícia é aceita");
  void ana;
});

// ---------------------------------------------------------------------------
// Persistência: quem entra depois / reentrada
// ---------------------------------------------------------------------------

test("gm-gazeta persistência: jogador que entra depois vê; reentrada de jogador e mestre preserva", async () => {
  const shared = makeSharedFirebase();
  const master = makePlayer(shared, "uid-mestre", null);
  await master.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await master.cloud.cloudCreateRoom();
  await flush();
  const code = master.cloud.room;
  const r = await master.cloud.gmNewsPublish({ title: "Feira vende tempo engarrafado", body: "Esgotou em uma hora." });
  assert.equal(r.ok, true);
  await flush();

  const ana = makePlayer(shared, "uid-ana", code);
  ana.phone.initPhone();
  await ana.cloud.authLogin("ana@test.com", "123456");
  await flush();
  await ana.cloud.cloudJoin(code, "Ana");
  await flush();
  assert.match(gazetaHtml(ana), /Feira vende tempo engarrafado/);

  // Reentrada do jogador (nova instância, mesmo uid).
  const ana2 = makePlayer(shared, "uid-ana", code);
  ana2.phone.initPhone();
  await ana2.cloud.authLogin("ana@test.com", "123456");
  await flush();
  await ana2.cloud.cloudJoin(code, "Ana");
  await flush();
  assert.match(gazetaHtml(ana2), /Feira vende tempo engarrafado/);

  // Reentrada do mestre: o painel mostra a notícia atual e exclui.
  const master2 = makePlayer(shared, "uid-mestre", null);
  master2.storage.setItem("jojo_vtt_room_v1", code);
  await master2.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await master2.cloud.cloudResumeRoom();
  await flush();
  assert.equal(master2.cloud.master, true);
  assert.equal(master2.cloud.gmNewsCurrent().title, "Feira vende tempo engarrafado");
  assert.equal((await master2.cloud.gmNewsDelete()).ok, true);
  await flush();
  assert.doesNotMatch(gazetaHtml(ana2), /Feira vende tempo/);
});

// ---------------------------------------------------------------------------
// UI do painel pelos eventos reais
// ---------------------------------------------------------------------------

test("gm-gazeta UI: formulário do painel publica, mostra a atual e exclui com confirmação", async () => {
  let confirmOpts = null;
  const { shared, master, ana, code } = await makeTable({
    master: { openConfirm: (opts) => { confirmOpts = opts; } },
  });
  master.cloud.bindOnlineEvents();
  await flush();
  const box = master.doc.getElementById("gm-gazeta");
  assert.match(box.innerHTML, /Gazeta|notícia/i, "seção renderizada no painel");

  const titleIn = new FakeEl("input");
  titleIn.dataset = { gmGazetaTitle: "" };
  titleIn.value = "Relógio da praça anda para trás";
  box.fire("input", { target: titleIn });
  const bodyIn = new FakeEl("textarea");
  bodyIn.dataset = { gmGazetaBody: "" };
  bodyIn.value = "Quem olha para ele chega 7 minutos mais cedo.";
  box.fire("input", { target: bodyIn });

  const form = new FakeEl("form");
  form.dataset = { gmGazetaForm: "" };
  box.fire("submit", { target: form, preventDefault() {} });
  await flush();
  const rec = shared.db.read(`rooms/${code}/chats/gazeta_uid-mestre/atual`);
  assert.equal(rec.title, "Relógio da praça anda para trás");
  assert.match(box.innerHTML, /Relógio da praça anda para trás/, "painel mostra a notícia atual publicada");
  assert.match(gazetaHtml(ana), /Relógio da praça anda para trás/);

  // Editar: o botão traz a notícia atual de volta ao formulário.
  const editBtn = new FakeEl("button");
  editBtn.dataset = { gmGazetaEdit: "" };
  box.fire("click", { target: clickTarget({ "[data-gm-gazeta-edit]": editBtn }) });
  assert.match(box.innerHTML, /value="Relógio da praça anda para trás"/, "formulário preenchido para editar");
  assert.match(box.innerHTML, /Quem olha para ele chega 7 minutos mais cedo\./);

  const delBtn = new FakeEl("button");
  delBtn.dataset = { gmGazetaDel: "" };
  box.fire("click", { target: clickTarget({ "[data-gm-gazeta-del]": delBtn }) });
  assert.ok(confirmOpts, "exclusão pede confirmação");
  await confirmOpts.onConfirm();
  await flush();
  assert.equal(shared.db.read(`rooms/${code}/chats/gazeta_uid-mestre/atual`), undefined);
  assert.doesNotMatch(gazetaHtml(ana), /Relógio da praça/);
});

test("gm-gazeta UI: erro de validação aparece no painel e nada é gravado", async () => {
  const { shared, master, code } = await makeTable();
  master.cloud.bindOnlineEvents();
  await flush();
  const box = master.doc.getElementById("gm-gazeta");
  const form = new FakeEl("form");
  form.dataset = { gmGazetaForm: "" };
  box.fire("submit", { target: form, preventDefault() {} });
  await flush();
  assert.match(box.innerHTML, /título/i, "erro real visível no painel");
  assert.equal(shared.db.read(`rooms/${code}/chats/gazeta_uid-mestre`), undefined);
});

// ---------------------------------------------------------------------------
// Fiação no app real (createApp, sem hooks injetados)
// ---------------------------------------------------------------------------

test("gm-gazeta fiação: createApp real expõe a área do mestre e renderiza a seção", async () => {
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
  assert.equal(typeof app.cloud.gmNewsPublish, "function");
  assert.equal(typeof app.cloud.gmNewsDelete, "function");
  assert.equal(typeof app.cloud.gmNewsCurrent, "function");
  assert.equal(typeof app.cloud.renderGmGazeta, "function");
  assert.equal(typeof app.cloud.cloudListenGazeta, "function");
  assert.equal(app.hooks.cloud, app.cloud, "celular lê o cloud real (notícia chega por ele)");
  app.cloud.renderGmGazeta();
  const html = doc.getElementById("gm-gazeta").innerHTML;
  assert.ok(html.includes("Crie uma sala online"), "sem sala, a seção explica o caminho");
});

test("gm-gazeta html/css: seção no painel, alvos ~44px, campos 16px, destaque no celular, identidade P&B", () => {
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  assert.match(html, /id="gm-gazeta"/);
  assert.match(html, /Gazeta do mestre/);
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  const start = css.indexOf(".gm-gazeta");
  assert.ok(start >= 0, "css da seção existe");
  const block = css.slice(start, start + 4000);
  assert.match(block, /min-height:\s*44px/);
  assert.match(block, /font-size:\s*16px/);
  assert.ok(!/#5b3a9c|#8f63d9|purple|violet/i.test(block), "sem roxo antigo na seção nova");
  assert.match(css, /\.ph-news-gm/, "destaque da notícia do mestre no celular");
});
