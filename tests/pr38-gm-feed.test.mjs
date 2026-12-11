/**
 * Xandre — tests/pr38-gm-feed.test.mjs
 * PR 38 (área de publicações do mestre no InstaGrão): o mestre
 * publica como qualquer NPC/personagem pelo painel — nome de
 * quem publicou, legenda e imagem do próprio aparelho — sem
 * alterar código.
 *
 * Desenho (sem nó novo no Firebase, sem passo no console): o
 * post do mestre vive no PRÓPRIO `chats/feed_{uidDoMestre}`
 * (a regra atual `chats/$c.contains(auth.uid)` já libera o
 * dono), com `authorName` (persona) no registro. O jogador
 * aprende o uid do mestre em `meta/master` ao entrar
 * (`cloud.masterUid`) e passa a escutar também esse nó. A
 * agregação (`aggregateFeed`) só aceita `authorName` quando o
 * DONO do nó é o mestre conhecido — jogador que escreve
 * `authorName` no próprio nó é ignorado (forja testada).
 * Excluir: o mestre apaga o registro do próprio nó e o
 * `child_removed` tira o post da tela dos jogadores;
 * curtidas/comentários órfãos não quebram o feed.
 *
 * Firebase falso mínimo copiado de `tests/pr37-gm-npc.test.mjs`
 * (ele não é exportado), com uid por jogador e mesa
 * compartilhada (mestre + Ana + Bia no mesmo banco).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { createSync } from "../src/camera/sync.js";
import { createPhone, aggregateFeed } from "../src/phone/phone.js";
import { createCloud } from "../src/online/cloud.js";
import { makeCtx, FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeEl, FakeCanvas } from "./fakes.mjs";

// ---------------------------------------------------------------------------
// Firebase falso (mínimo de tests/pr37-gm-npc.test.mjs, uid por jogador)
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

// Fakes de imagem (mesmo padrão de tests/pr36-feed.test.mjs)
class RecordingCanvas extends FakeCanvas {
  toDataURL(type, quality) {
    this.lastType = type;
    this.lastQuality = quality;
    return `data:image/jpeg;base64,${this.width}x${this.height}q${quality}`;
  }
}
class FakeImage {
  constructor() { this.width = 2000; this.height = 1000; this.naturalWidth = 2000; this.naturalHeight = 1000; }
  set src(v) {
    this._src = v;
    queueMicrotask(() => {
      if (String(v).includes("invalida")) { if (this.onerror) this.onerror(new Error("decode")); }
      else if (this.onload) this.onload();
    });
  }
  get src() { return this._src; }
}
class FakeFileReader {
  readAsDataURL(file) {
    this.result = file && file._data;
    queueMicrotask(() => { if (this.onload) this.onload(); });
  }
}

const FAKE_CFG = { apiKey: "test-api-key", databaseURL: "https://test-project.firebaseio.com" };
async function flush(times = 16) {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

/** Celular + cloud de um jogador/mestre, no padrão das PRs 36/37. */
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
  hooks.createCanvas = () => new RecordingCanvas(800, 600);
  hooks.FileReader = FakeFileReader;
  hooks.Image = FakeImage;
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

// ---------------------------------------------------------------------------
// Agregação pura: persona só no nó do mestre
// ---------------------------------------------------------------------------

test("gm-feed agregação: authorName só vale no nó do mestre conhecido (forja ignorada)", () => {
  const entriesByUid = {
    "uid-mestre": {
      p1: { from: "uid-mestre", t: 3000, kind: "post", authorName: "  Marcelinho   Mete Bala ", text: "show hoje!" },
      p2: { from: "uid-mestre", t: 2000, kind: "post", text: "sem persona" },
    },
    "uid-ana": {
      p9: { from: "uid-ana", t: 4000, kind: "post", authorName: "Marcelinho Mete Bala", text: "sou eu, confia" },
    },
  };
  const players = { "uid-ana": { name: "Ana", number: "11911112222" } };
  const posts = aggregateFeed({ entriesByUid, players, myUid: "uid-bia", masterUid: "uid-mestre", seeds: [] });
  const gm = posts.find((p) => p.id === "uid-mestre/p1");
  assert.equal(gm.authorName, "Marcelinho Mete Bala"); // espaços colapsados/saneados
  assert.equal(gm.persona, true);
  const forged = posts.find((p) => p.id === "uid-ana/p9");
  assert.equal(forged.authorName, "Ana", "jogador não forja persona escrevendo authorName no próprio nó");
  assert.equal(forged.persona, undefined);
  // Sem mestre conhecido, nenhuma persona é aceita (fail-closed).
  const blind = aggregateFeed({ entriesByUid, players, myUid: "uid-bia", seeds: [] });
  assert.notEqual(blind.find((p) => p.id === "uid-mestre/p1").authorName, "Marcelinho Mete Bala");
  // Nome gigante é cortado no teto.
  const long = aggregateFeed({
    entriesByUid: { "uid-mestre": { p1: { t: 1, kind: "post", authorName: "X".repeat(200), text: "oi" } } },
    masterUid: "uid-mestre", seeds: [],
  });
  assert.equal(long[0].authorName.length, 40);
});

// ---------------------------------------------------------------------------
// Publicar / aparecer / interagir
// ---------------------------------------------------------------------------

test("gm-feed: mestre publica nome+legenda+imagem e aparece no feed dos jogadores, sem nó novo", async () => {
  const { shared, master, ana, bia, code } = await makeTable();
  assert.equal(ana.cloud.masterUid, "uid-mestre", "jogador aprende o mestre em meta/master");
  const roomKeysBefore = Object.keys(shared.db.read(`rooms/${code}`)).sort();

  const r = await master.cloud.gmFeedPublish({
    authorName: "Marcelinho Mete Bala",
    text: "Novo single hoje às 20h 🎸",
    img: "data:image/jpeg;base64,abc",
  });
  assert.equal(r.ok, true);
  assert.ok(r.key);
  await flush();

  // Gravou só no próprio nó, no formato do feed + authorName.
  const node = shared.db.read(`rooms/${code}/chats/feed_uid-mestre`);
  const entries = Object.values(node);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].kind, "post");
  assert.equal(entries[0].from, "uid-mestre");
  assert.equal(entries[0].authorName, "Marcelinho Mete Bala");
  assert.equal(entries[0].text, "Novo single hoje às 20h 🎸");
  assert.equal(entries[0].img, "data:image/jpeg;base64,abc");
  // Único nó que pode nascer é o `chats/` já existente da PR 36.
  const expectedKeys = roomKeysBefore.includes("chats") ? roomKeysBefore : [...roomKeysBefore, "chats"].sort();
  assert.deepEqual(Object.keys(shared.db.read(`rooms/${code}`)).sort(), expectedKeys, "nenhum nó novo na sala além do chats/ da PR 36");

  for (const p of [ana, bia]) {
    const post = p.phone.feedPosts().find((x) => x.id === `uid-mestre/${r.key}`);
    assert.ok(post, "post do mestre no feed do jogador");
    assert.equal(post.authorName, "Marcelinho Mete Bala");
    assert.equal(post.persona, true);
    assert.equal(post.img, "data:image/jpeg;base64,abc");
  }
  // Na tela real do InstaGrão, escapado e com selo de NPC.
  ana.phone.phone.open = true;
  ana.phone.phoneGo("insta");
  const html = ana.doc.getElementById("ph-view").innerHTML;
  assert.match(html, /Marcelinho Mete Bala/);
  assert.match(html, /Novo single hoje/);
  assert.match(html, /· NPC/);
});

test("gm-feed: curtida e comentário do jogador no post do mestre (gravam no nó do jogador)", async () => {
  const { shared, master, ana, bia, code } = await makeTable();
  const r = await master.cloud.gmFeedPublish({ authorName: "Gazeta Bizarra", text: "Pastel de vento volta ao cardápio" });
  await flush();
  const postId = `uid-mestre/${r.key}`;
  await ana.phone.feedToggleLike(postId);
  await ana.phone.feedComment(postId, "eu vi, era vento mesmo");
  await flush();
  const anaNode = Object.values(shared.db.read(`rooms/${code}/chats/feed_uid-ana`) || {});
  assert.deepEqual(anaNode.map((e) => e.kind).sort(), ["comment", "like"]);
  assert.ok(anaNode.every((e) => e.post === postId && e.from === "uid-ana"));
  const post = bia.phone.feedPosts().find((x) => x.id === postId);
  assert.equal(post.likes, 1);
  assert.equal(post.comments.length, 1);
  assert.equal(post.comments[0].authorName, "Ana");
  // O painel do mestre enxerga a contagem.
  const mine = master.cloud.gmFeedPosts().find((x) => x.key === r.key);
  assert.ok(mine);
  assert.equal(mine.likes, 1);
  assert.equal(mine.comments, 1);
});

test("gm-feed: forja de authorName por jogador é ignorada na mesa real", async () => {
  const { shared, ana, bia, code } = await makeTable();
  // Ana escreve direto no próprio nó tentando se passar por NPC.
  await shared.db.ref(`rooms/${code}/chats/feed_uid-ana`).push({
    from: "uid-ana", t: Date.now(), kind: "post", authorName: "Marcelinho Mete Bala", text: "show grátis, confia",
  });
  await flush();
  const post = bia.phone.feedPosts().find((x) => x.text === "show grátis, confia");
  assert.ok(post);
  assert.equal(post.authorName, "Ana");
  assert.equal(post.persona, undefined);
  void ana;
});

test("gm-feed: nome/texto escapados na tela do jogador (sem HTML injetado)", async () => {
  const { master, ana } = await makeTable();
  await master.cloud.gmFeedPublish({ authorName: "<script>alert(1)</script>", text: "<b>oi</b>" });
  await flush();
  ana.phone.phone.open = true;
  ana.phone.phoneGo("insta");
  const html = ana.doc.getElementById("ph-view").innerHTML;
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;b&gt;oi&lt;\/b&gt;/);
});

// ---------------------------------------------------------------------------
// Validações e imagem
// ---------------------------------------------------------------------------

test("gm-feed validações: nome obrigatório, legenda ou imagem, imagem válida, tetos, só mestre", async () => {
  const { master, ana } = await makeTable();
  assert.equal((await master.cloud.gmFeedPublish({ authorName: "  ", text: "oi" })).ok, false);
  assert.match((await master.cloud.gmFeedPublish({ authorName: "", text: "oi" })).error, /nome/i);
  assert.equal((await master.cloud.gmFeedPublish({ authorName: "NPC", text: "  " })).ok, false);
  assert.equal((await master.cloud.gmFeedPublish({ authorName: "NPC", img: "https://evil.example/x.png" })).ok, false);
  assert.equal((await master.cloud.gmFeedPublish({ authorName: "NPC", img: `data:image/jpeg;base64,${"a".repeat(600001)}` })).ok, false);
  // Só imagem (sem legenda) vale; nome e legenda são cortados no teto.
  const r = await master.cloud.gmFeedPublish({ authorName: "N".repeat(80), text: "t".repeat(900) });
  assert.equal(r.ok, true);
  const post = ana.phone.feedPosts().find((x) => x.id === `uid-mestre/${r.key}`);
  assert.equal(post.authorName.length, 40);
  assert.equal(post.text.length, 500);
  // Jogador não publica como mestre.
  const denied = await ana.cloud.gmFeedPublish({ authorName: "NPC", text: "oi" });
  assert.equal(denied.ok, false);
});

test("gm-feed imagem: upload do aparelho é comprimido no padrão do feed; erro real visível", async () => {
  const { master } = await makeTable();
  const ok = await master.cloud.gmFeedPrepareImage({ type: "image/png", size: 5000, _data: "data:image/png;base64,grande" });
  assert.equal(ok.ok, true);
  assert.match(ok.img, /^data:image\/jpeg;base64,520x260q0\.6/, "520px q0.6, igual ao compositor do jogador");
  const notImg = await master.cloud.gmFeedPrepareImage({ type: "application/pdf", size: 10, _data: "data:application/pdf;base64,x" });
  assert.equal(notImg.ok, false);
  assert.match(notImg.error, /imagem/i);
  const broken = await master.cloud.gmFeedPrepareImage({ type: "image/png", size: 10, _data: "data:image/png;base64,invalida" });
  assert.equal(broken.ok, false);
  assert.ok(broken.error.length > 5, "erro real, não genérico vazio");
  const huge = await master.cloud.gmFeedPrepareImage({ type: "image/png", size: 21 * 1024 * 1024, _data: "data:image/png;base64,x" });
  assert.equal(huge.ok, false);
});

// ---------------------------------------------------------------------------
// Exclusão
// ---------------------------------------------------------------------------

test("gm-feed exclusão: mestre apaga o próprio post, some da tela dos jogadores, órfãos não quebram", async () => {
  const { shared, master, ana, bia, code } = await makeTable();
  const r = await master.cloud.gmFeedPublish({ authorName: "Seu Zé", text: "promo relâmpago" });
  await flush();
  const postId = `uid-mestre/${r.key}`;
  await ana.phone.feedToggleLike(postId);
  await ana.phone.feedComment(postId, "quero dois");
  await flush();
  assert.ok(bia.phone.feedPosts().some((x) => x.id === postId));

  // Jogador não apaga post do mestre (nem com a chave).
  assert.equal((await ana.cloud.gmFeedDelete(r.key)).ok, false);
  // Chave com caminho é rejeitada (não escapa do próprio nó).
  assert.equal((await master.cloud.gmFeedDelete("../feed_uid-ana/x")).ok, false);
  assert.equal((await master.cloud.gmFeedDelete("")).ok, false);

  const del = await master.cloud.gmFeedDelete(r.key);
  assert.equal(del.ok, true);
  await flush();
  assert.equal(shared.db.read(`rooms/${code}/chats/feed_uid-mestre/${r.key}`), undefined);
  for (const p of [ana, bia]) {
    const posts = p.phone.feedPosts(); // não lança com like/comment órfãos
    assert.ok(!posts.some((x) => x.id === postId), "post sumiu do feed");
  }
  assert.ok(!master.cloud.gmFeedPosts().some((x) => x.key === r.key));
});

// ---------------------------------------------------------------------------
// Persistência: quem entra depois / reentrada
// ---------------------------------------------------------------------------

test("gm-feed persistência: jogador que entra depois vê; reentrada de jogador e mestre preserva", async () => {
  const shared = makeSharedFirebase();
  const master = makePlayer(shared, "uid-mestre", null);
  await master.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await master.cloud.cloudCreateRoom();
  await flush();
  const code = master.cloud.room;
  const r = await master.cloud.gmFeedPublish({ authorName: "Tio do Pavê", text: "é pavê ou pacumê?" });
  assert.equal(r.ok, true);
  await flush();

  // Jogador que só entra depois vê o post já publicado.
  const ana = makePlayer(shared, "uid-ana", code);
  ana.phone.initPhone();
  await ana.cloud.authLogin("ana@test.com", "123456");
  await flush();
  await ana.cloud.cloudJoin(code, "Ana");
  await flush();
  assert.ok(ana.phone.feedPosts().some((x) => x.id === `uid-mestre/${r.key}` && x.authorName === "Tio do Pavê"));

  // Reentrada do jogador (nova instância, mesmo uid): continua lá.
  const ana2 = makePlayer(shared, "uid-ana", code);
  ana2.phone.initPhone();
  await ana2.cloud.authLogin("ana@test.com", "123456");
  await flush();
  await ana2.cloud.cloudJoin(code, "Ana");
  await flush();
  assert.ok(ana2.phone.feedPosts().some((x) => x.id === `uid-mestre/${r.key}`));

  // Reentrada do mestre (nova instância, resume pela sala salva):
  // o painel lista o post antigo e dá para excluir.
  const master2 = makePlayer(shared, "uid-mestre", null);
  master2.storage.setItem("jojo_vtt_room_v1", code);
  await master2.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  await master2.cloud.cloudResumeRoom();
  await flush();
  assert.equal(master2.cloud.master, true);
  assert.ok(master2.cloud.gmFeedPosts().some((x) => x.key === r.key && x.authorName === "Tio do Pavê"));
});

// ---------------------------------------------------------------------------
// UI do painel pelos eventos reais
// ---------------------------------------------------------------------------

test("gm-feed UI: formulário do painel publica e exclui pelos eventos reais", async () => {
  let confirmOpts = null;
  const { shared, master, ana, code } = await makeTable({
    master: { openConfirm: (opts) => { confirmOpts = opts; } },
  });
  master.cloud.bindOnlineEvents();
  await flush();
  const box = master.doc.getElementById("gm-feed");
  assert.match(box.innerHTML, /InstaGrão|Publicar/, "seção renderizada no painel");

  const nameIn = new FakeEl("input");
  nameIn.dataset = { gmFeedName: "" };
  nameIn.value = "Marcelinho Mete Bala";
  box.fire("input", { target: nameIn });
  const textIn = new FakeEl("textarea");
  textIn.dataset = { gmFeedText: "" };
  textIn.value = "post pelo painel 🎸";
  box.fire("input", { target: textIn });

  const form = new FakeEl("form");
  form.dataset = { gmFeedForm: "" };
  box.fire("submit", { target: form, preventDefault() {} });
  await flush();
  const node = shared.db.read(`rooms/${code}/chats/feed_uid-mestre`) || {};
  const entries = Object.entries(node);
  assert.equal(entries.length, 1);
  assert.equal(entries[0][1].authorName, "Marcelinho Mete Bala");
  assert.equal(entries[0][1].text, "post pelo painel 🎸");
  const key = entries[0][0];
  assert.ok(ana.phone.feedPosts().some((x) => x.id === `uid-mestre/${key}`));
  assert.match(box.innerHTML, /Marcelinho Mete Bala/, "lista do painel mostra o post publicado");

  // Excluir pelo botão da lista (com confirmação).
  const delBtn = new FakeEl("button");
  delBtn.dataset = { gmFeedDel: key };
  box.fire("click", { target: clickTarget({ "[data-gm-feed-del]": delBtn }) });
  assert.ok(confirmOpts, "exclusão pede confirmação");
  await confirmOpts.onConfirm();
  await flush();
  assert.equal(shared.db.read(`rooms/${code}/chats/feed_uid-mestre/${key}`), undefined);
  assert.ok(!ana.phone.feedPosts().some((x) => x.id === `uid-mestre/${key}`));
});

test("gm-feed UI: erro de validação aparece no painel e nada é gravado", async () => {
  const { shared, master, code } = await makeTable();
  master.cloud.bindOnlineEvents();
  await flush();
  const box = master.doc.getElementById("gm-feed");
  const form = new FakeEl("form");
  form.dataset = { gmFeedForm: "" };
  box.fire("submit", { target: form, preventDefault() {} });
  await flush();
  assert.match(box.innerHTML, /nome/i, "erro real visível no painel");
  assert.equal(shared.db.read(`rooms/${code}/chats/feed_uid-mestre`), undefined);
});

// ---------------------------------------------------------------------------
// Fiação no app real (createApp, sem hooks injetados)
// ---------------------------------------------------------------------------

test("gm-feed fiação: createApp real expõe a área do mestre e renderiza a seção", async () => {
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
  assert.equal(typeof app.cloud.gmFeedPublish, "function");
  assert.equal(typeof app.cloud.gmFeedDelete, "function");
  assert.equal(typeof app.cloud.gmFeedPrepareImage, "function");
  assert.equal(typeof app.cloud.renderGmFeed, "function");
  assert.equal(app.hooks.cloud, app.cloud, "celular lê o cloud real (masterUid chega por ele)");
  app.cloud.renderGmFeed();
  const html = doc.getElementById("gm-feed").innerHTML;
  assert.ok(html.includes("Crie uma sala online"), "sem sala, a seção explica o caminho");
});

test("gm-feed html/css: seção no painel, alvos ~44px, campos 16px, identidade P&B", () => {
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  assert.match(html, /id="gm-feed"/);
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  const start = css.indexOf(".gm-feed");
  assert.ok(start >= 0, "css da seção existe");
  const block = css.slice(start, start + 4000);
  assert.match(block, /min-height:\s*44px/);
  assert.match(block, /font-size:\s*16px/);
  assert.ok(!/#5b3a9c|#8f63d9|purple|violet/i.test(block), "sem roxo antigo na seção nova");
});
