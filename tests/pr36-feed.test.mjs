/**
 * Xandre — tests/pr36-feed.test.mjs
 * PR 36 (frente 4 — aplicativos do celular): InstaGrão (feed de
 * memes), galeria com importação do aparelho e Ajustes (brilho,
 * papel de parede, Sobre).
 *
 * O feed online NÃO cria nó novo no Firebase: cada jogador
 * publica/curte/comenta no próprio `chats/feed_{uid}` (a regra
 * atual `chats/$c: $c.contains(auth.uid)` já libera o autor e a
 * leitura da sala é liberada para autenticados). Os testes usam
 * Firebase falso (cópia mínima do `FakeDatabase` de
 * `tests/cloud.test.mjs`, que não é exportado) e o app real
 * montado pelo `createApp` (fiação phone → hooks.cloud → cloud),
 * sem fakes injetando a ligação sob teste.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage, resolveEnv } from "../src/core/store.js";
import * as phoneModule from "../src/phone/phone.js";
import { createCloud } from "../src/online/cloud.js";
import { makeCtx, FakeCanvas, FakeDocument, FakeWindow, FakeEl, FakeMapLibre, FakeMarker, FakeBroadcastChannel } from "./fakes.mjs";

const { createPhone, PHONE_KEY, PHONE_APPS } = phoneModule;

// ---------------------------------------------------------------------------
// Fakes locais (timer, canvas que grava tamanho/qualidade, Image, FileReader)
// ---------------------------------------------------------------------------

class FakeTimer {
  constructor() { this.pending = []; this.n = 0; }
  setTimeout(fn, ms) { const id = ++this.n; this.pending.push({ id, fn, ms }); return id; }
  clearTimeout(id) { this.pending = this.pending.filter((t) => t.id !== id); }
  setInterval(fn, ms) { return this.setTimeout(fn, ms); }
  clearInterval(id) { this.clearTimeout(id); }
  run(ms) {
    const due = this.pending.filter((t) => t.ms === ms);
    this.pending = this.pending.filter((t) => t.ms !== ms);
    for (const t of due) t.fn();
    return due.length;
  }
}

class RecordingCanvas extends FakeCanvas {
  toDataURL(type, quality) {
    this.lastType = type;
    this.lastQuality = quality;
    return `data:image/jpeg;base64,${this.width}x${this.height}q${quality}`;
  }
}

class FakeImage {
  static w = 2000;
  static h = 1000;
  constructor() { this.width = FakeImage.w; this.height = FakeImage.h; this.naturalWidth = this.width; this.naturalHeight = this.height; }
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

const flush = async (n = 12) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

function makePhone(over = {}) {
  const base = makeCtx();
  const timer = new FakeTimer();
  const storage = over.storage || createMemoryStorage();
  const canvases = [];
  const hooks = {
    ...base.hooks,
    setTimeout: (fn, ms) => timer.setTimeout(fn, ms),
    clearTimeout: (id) => timer.clearTimeout(id),
    setInterval: (fn, ms) => timer.setInterval(fn, ms),
    clearInterval: (id) => timer.clearInterval(id),
    createCanvas: () => { const c = new RecordingCanvas(800, 600); canvases.push(c); return c; },
    FileReader: FakeFileReader,
    Image: FakeImage,
    ...(over.hooks || {}),
  };
  if (over.cloud !== undefined) hooks.cloud = over.cloud;
  const phone = createPhone({ state: base.state, runtime: base.runtime, env: over.env || null, hooks, storage });
  return { ...base, phone, timer, storage, canvases, hooks };
}

/** Alvo de clique delegado: só `[data-act]` responde. */
function actTarget(act, dataset = {}) {
  const el = { dataset: { act, ...dataset }, closest: () => null, classList: { contains: () => false } };
  return { closest: (sel) => (sel === "[data-act]" ? el : null), classList: { contains: () => false } };
}

// ---------------------------------------------------------------------------
// Firebase falso (mínimo do tests/cloud.test.mjs)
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
      if (node[p] === undefined) { if (!create) return undefined; node[p] = {}; }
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
        for (const [k, v] of this._limit ? entries.slice(-this._limit) : entries) fn(new FakeSnap(k, clone(v)));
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
  }
  async update(obj) { Object.assign(this._node(true), clone(obj)); this.db._emit(this.path, "child_changed"); }
  async remove() {
    const parts = this._parts(); const key = parts.pop();
    let node = this.db.data;
    for (const p of parts) node = node && node[p];
    if (node && key) delete node[key];
    this.db._emit(this.path, "child_removed");
  }
  push(v) {
    const key = `push_${++this.db._pushSeq}`;
    const child = new FakeRef(this.db, this.path ? `${this.path}/${key}` : key);
    child.key = key;
    if (v !== undefined) child.set(v);
    return child;
  }
  catch() { return Promise.resolve(); }
  limitToLast(n) { const r = new FakeRef(this.db, this.path); r._limit = n; return r; }
  onDisconnect() { return { set: async () => {} }; }
}

class FakeDatabase {
  constructor() { this.data = {}; this.listeners = new Map(); this._pushSeq = 0; }
  ref(path) { return new FakeRef(this, path); }
  _addListener(path, ev, fn) {
    const k = `${path}|${ev}`;
    if (!this.listeners.has(k)) this.listeners.set(k, []);
    this.listeners.get(k).push(fn);
  }
  _removeListener(path, ev, fn) {
    const k = `${path}|${ev}`;
    this.listeners.set(k, (this.listeners.get(k) || []).filter((f) => f !== fn));
  }
  _emit(path, childKind) {
    const parts = path.split("/").filter(Boolean);
    for (let i = parts.length; i >= 0; i--) {
      const p = parts.slice(0, i).join("/");
      for (const fn of this.listeners.get(`${p}|value`) || [])
        fn(new FakeSnap(p.split("/").pop() || null, clone(new FakeRef(this, p)._node())));
    }
    if (parts.length) {
      const parent = parts.slice(0, -1).join("/");
      const key = parts[parts.length - 1];
      const node = new FakeRef(this, path)._node();
      for (const fn of this.listeners.get(`${parent}|${childKind}`) || []) fn(new FakeSnap(key, clone(node)));
    }
  }
  read(path) { return clone(new FakeRef(this, path)._node()); }
}

class FakeAuth {
  constructor() { this.currentUser = null; this.listeners = []; }
  onAuthStateChanged(fn) {
    this.listeners.push(fn);
    queueMicrotask(() => fn(this.currentUser));
    return () => { this.listeners = this.listeners.filter((f) => f !== fn); };
  }
  async setPersistence() {}
  async signInWithEmailAndPassword(email) {
    const u = { uid: "uid-me", email, displayName: null, isAnonymous: false };
    this.currentUser = u;
    for (const fn of [...this.listeners]) fn(u);
    return { user: u };
  }
  async signOut() { this.currentUser = null; for (const fn of [...this.listeners]) fn(null); }
}

class FakeFirebase {
  constructor() {
    this.apps = [];
    this._auth = new FakeAuth();
    this._db = new FakeDatabase();
    const authFn = () => this._auth;
    authFn.Auth = { Persistence: { LOCAL: "local" } };
    authFn.GoogleAuthProvider = class {};
    this.auth = authFn;
    this.database = () => this._db;
  }
  initializeApp(cfg) { const app = { name: "[DEFAULT]", options: cfg }; this.apps.push(app); return app; }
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

/** Sala semeada: mestre + outro jogador com um post no feed dele. */
function seedRoom(db, code = "ABC123") {
  db.data = {
    rooms: {
      [code]: {
        meta: { master: "uid-master", created: 1 },
        players: {
          "uid-other": { name: "Josuke", number: "11977776666", online: true },
          "uid-third": { name: "", number: "11966665555", online: false },
        },
        chats: {
          "feed_uid-other": {
            p1: { from: "uid-other", t: 3000, kind: "post", text: "O Stand do vizinho comeu meu pastel 🥟" },
            l1: { from: "uid-other", t: 3100, kind: "like", on: true, post: "uid-third/p9" },
          },
          "feed_uid-third": {
            p9: { from: "uid-third", t: 2000, kind: "post", text: "<b>Diadema</b> ou Morioh?", img: "https://evil.example/x.png" },
            c1: { from: "uid-third", t: 3200, kind: "comment", post: "uid-other/p1", text: "era de queijo?" },
            x1: { from: "uid-third", t: 3300, kind: "bogus", text: "ignora" },
          },
        },
      },
    },
  };
}

/** Celular + cloud reais (mesma fiação do main.js), jogador na sala. */
async function makeOnlineCtx() {
  const base = makeCtx();
  const timer = new FakeTimer();
  const firebase = new FakeFirebase();
  seedRoom(firebase._db);
  const search = "?view=players&room=ABC123";
  const hooks = {
    ...base.hooks,
    setTimeout: (fn, ms) => timer.setTimeout(fn, ms),
    clearTimeout: (id) => timer.clearTimeout(id),
    setInterval: (fn, ms) => timer.setInterval(fn, ms),
    clearInterval: (id) => timer.clearInterval(id),
    createCanvas: () => new RecordingCanvas(800, 600),
    FileReader: FakeFileReader,
    Image: FakeImage,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    firebaseConfig: FAKE_CFG,
    firebaseGlobal: firebase,
    navigator: {},
  };
  base.doc.els.set("auth-host", new FakeAuthHost());
  const env = resolveEnv({ search, firebaseConfig: FAKE_CFG, firebaseGlobal: firebase });
  const phone = createPhone({ state: base.state, runtime: base.runtime, env, hooks, storage: base.storage });
  const cloud = createCloud({ state: base.state, geo: base.geo, region: base.region, runtime: base.runtime, env, hooks, deps: { phone }, storage: base.storage });
  hooks.cloud = cloud;
  await cloud.authLogin("jogador@test.com", "123456");
  await flush();
  await cloud.cloudJoin("ABC123", "Jotaro");
  await flush();
  return { ...base, phone, cloud, firebase, timer, hooks, env };
}

// ---------------------------------------------------------------------------
// Apps liberados
// ---------------------------------------------------------------------------

test("PR36: InstaGrão, Ajustes e Mapinha saem do 'em breve'", () => {
  assert.equal(PHONE_APPS.find((a) => a.id === "insta").soon, undefined);
  assert.equal(PHONE_APPS.find((a) => a.id === "set").soon, undefined);
  assert.equal(PHONE_APPS.find((a) => a.id === "maps").soon, undefined);
  assert.ok(Array.isArray(phoneModule.FEED_SEEDS) && phoneModule.FEED_SEEDS.length >= 2);
  assert.equal(typeof phoneModule.aggregateFeed, "function");
});

// ---------------------------------------------------------------------------
// Feed online
// ---------------------------------------------------------------------------

test("feed online: cloudJoin escuta players + chats/feed_{uid} de cada jogador e agrega ordenado", async () => {
  const { phone, cloud } = await makeOnlineCtx();
  assert.equal(cloud.players["uid-other"].name, "Josuke");
  const posts = phone.feedPosts();
  const real = posts.filter((p) => !p.seed);
  assert.deepEqual(real.map((p) => p.id), ["uid-other/p1", "uid-third/p9"]); // t desc
  assert.equal(real[0].authorName, "Josuke");
  assert.equal(real[1].authorName, "(11) 96666-5555"); // sem nome: número do jogador
  assert.equal(real[1].img, undefined); // img externa é descartada (só data:image/)
  assert.equal(real[0].comments.length, 1);
  assert.equal(real[0].comments[0].text, "era de queijo?");
  assert.equal(real[1].likes, 1);
  // Sementes de NPC aparecem também online, sem gravar nada.
  assert.ok(posts.some((p) => p.seed && p.authorName === "Delivery do Seu Zé")); // PR 40: Marcelinho saiu
  assert.ok(!posts.some((p) => p.authorName === "Marcelinho Mete Bala"));
  assert.ok(!posts.some((p) => p.seed && p.authorName === "Mãe"));
  assert.ok(posts.some((p) => p.seed && p.authorName === "Tio do Pavê"));
  assert.ok(posts.some((p) => p.seed && p.authorName === "Delivery do Seu Zé"));
});

test("feed online: autor conhecido na agenda vence o nome do jogador; texto é escapado", async () => {
  const { phone, doc } = await makeOnlineCtx();
  phone.phone.data.contacts["11977776666"] = { name: "Josuke do Pastel", uid: "uid-other", status: "accepted" };
  const post = phone.feedPosts().find((p) => p.id === "uid-other/p1");
  assert.equal(post.authorName, "Josuke do Pastel");
  phone.phone.open = true;
  phone.phoneGo("insta");
  const html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /InstaGrão/);
  assert.match(html, /Josuke do Pastel/);
  assert.match(html, /&lt;b&gt;Diadema&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>Diadema<\/b>/);
  assert.doesNotMatch(html, /evil\.example/);
});

test("feed online: publicar grava só no meu chats/feed_{uid}, sem nó novo", async () => {
  const { phone, firebase, cloud } = await makeOnlineCtx();
  const before = Object.keys(firebase._db.read("rooms/ABC123")).sort();
  const ok = await phone.feedPublish("Pose de JoJo no ponto de ônibus 🚌", "data:image/jpeg;base64,abc");
  assert.equal(ok, true);
  const mine = firebase._db.read(`rooms/ABC123/chats/feed_${cloud.uid}`);
  const entries = Object.values(mine);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].kind, "post");
  assert.equal(entries[0].from, cloud.uid);
  assert.equal(entries[0].text, "Pose de JoJo no ponto de ônibus 🚌");
  assert.equal(entries[0].img, "data:image/jpeg;base64,abc");
  assert.equal(typeof entries[0].t, "number");
  assert.deepEqual(Object.keys(firebase._db.read("rooms/ABC123")).sort(), before);
  // O próprio post volta pelo listener e entra no feed como "Você".
  const mine2 = phone.feedPosts().find((p) => p.text.includes("Pose de JoJo"));
  assert.ok(mine2);
  assert.equal(mine2.authorName, "Você");
});

test("feed online: curtir/comentar grava no MEU nó; último like vale; toggle desfaz", async () => {
  const { phone, firebase, cloud } = await makeOnlineCtx();
  await phone.feedToggleLike("uid-other/p1");
  await phone.feedComment("uid-other/p1", "pastel de vento, clássico");
  let entries = Object.values(firebase._db.read(`rooms/ABC123/chats/feed_${cloud.uid}`));
  assert.deepEqual(entries.map((e) => e.kind).sort(), ["comment", "like"]);
  assert.ok(entries.every((e) => e.post === "uid-other/p1" && e.from === cloud.uid));
  let post = phone.feedPosts().find((p) => p.id === "uid-other/p1");
  assert.equal(post.likes, 1);
  assert.equal(post.likedByMe, true);
  assert.equal(post.comments.length, 2);
  await phone.feedToggleLike("uid-other/p1"); // descurte: novo registro on:false
  entries = Object.values(firebase._db.read(`rooms/ABC123/chats/feed_${cloud.uid}`));
  assert.equal(entries.filter((e) => e.kind === "like").length, 2);
  post = phone.feedPosts().find((p) => p.id === "uid-other/p1");
  assert.equal(post.likes, 0);
  assert.equal(post.likedByMe, false);
});

test("feed online: curtir/comentar post-semente não escreve no Firebase (fica no aparelho)", async () => {
  const { phone, firebase, timer } = await makeOnlineCtx();
  const seed = phone.feedPosts().find((p) => p.seed && p.authorName === "Delivery do Seu Zé"); // PR 40: Marcelinho removido
  await phone.feedToggleLike(seed.id);
  await phone.feedComment(seed.id, "é hit! 🎸");
  timer.run(400); // debounce do save online
  await flush();
  assert.equal(firebase._db.read("rooms/ABC123/chats/feed_uid-me"), undefined);
  const after = phone.feedPosts().find((p) => p.id === seed.id);
  assert.equal(after.likes, 1);
  assert.equal(after.likedByMe, true);
  assert.equal(after.comments.at(-1).text, "é hit! 🎸");
  // Persistiu no phoneData (round-trip dos campos novos).
  const pd = firebase._db.read("rooms/ABC123/phoneData/uid-me");
  assert.ok(Array.isArray(pd.feedLocal) && pd.feedLocal.length >= 2);
});

test("feed: agregação pura — vários jogadores, like repetido, entradas inválidas fora", () => {
  const posts = phoneModule.aggregateFeed({
    entriesByUid: {
      a: {
        p1: { from: "a", t: 100, kind: "post", text: "um" },
        l1: { from: "a", t: 110, kind: "like", on: true, post: "b/p2" },
        l2: { from: "a", t: 120, kind: "like", on: false, post: "b/p2" },
        l3: { from: "a", t: 130, kind: "like", on: true, post: "b/p2" },
      },
      b: {
        p2: { from: "b", t: 200, kind: "post", text: "dois", img: "data:image/png;base64,x" },
        c1: { from: "b", t: 210, kind: "comment", post: "a/p1", text: "oi" },
        bad: { from: "b", t: "x", kind: "post", text: "sem tempo" },
        bad2: { from: "b", t: 220, kind: "post", text: 42 },
      },
    },
    players: { a: { name: "Ana", number: "11911112222" }, b: { name: "Beto", number: "11933334444" } },
    contacts: {},
    myUid: "a",
    localEntries: [],
    seeds: [],
  });
  assert.deepEqual(posts.map((p) => p.id), ["b/p2", "a/p1"]);
  assert.equal(posts[0].likes, 1); // último like de "a" é on:true
  assert.equal(posts[0].likedByMe, true);
  assert.equal(posts[0].img, "data:image/png;base64,x");
  assert.equal(posts[1].authorName, "Você");
  assert.equal(posts[1].comments[0].authorName, "Beto");
});

// ---------------------------------------------------------------------------
// Feed local/offline
// ---------------------------------------------------------------------------

test("feed local: publicar/curtir/comentar persiste no PHONE_KEY e sobrevive ao reload", async () => {
  const storage = createMemoryStorage();
  const { phone } = makePhone({ storage });
  phone.phoneLoad();
  phone.phone.data.gallery = ["data:image/jpeg;base64,foto"];
  phone.phone.data.contacts = { "11999990000": { name: "Fulano", uid: "u1", status: "accepted" } };
  phone.phone.data.chats = { mae: [["out", "oi mãe"]] };
  await phone.feedPublish("Meme local de Diadema 😂");
  const mine = phone.feedPosts().find((p) => !p.seed);
  assert.ok(mine && mine.local);
  await phone.feedToggleLike(mine.id);
  await phone.feedComment(mine.id, "eu mesmo comento");
  const seed = phone.feedPosts().find((p) => p.seed);
  await phone.feedToggleLike(seed.id);

  const again = makePhone({ storage });
  again.phone.phoneLoad();
  const posts = again.phone.feedPosts();
  const reloaded = posts.find((p) => p.id === mine.id);
  assert.ok(reloaded, "post local sumiu no reload");
  assert.equal(reloaded.likes, 1);
  assert.equal(reloaded.comments[0].text, "eu mesmo comento");
  assert.equal(posts.find((p) => p.id === seed.id).likedByMe, true);
  // Regra dura: nada do que já existia foi prejudicado.
  assert.deepEqual(again.phone.phone.data.gallery, ["data:image/jpeg;base64,foto"]);
  assert.equal(again.phone.phone.data.contacts["11999990000"].name, "Fulano");
  assert.deepEqual(again.phone.phone.data.chats, { mae: [["out", "oi mãe"]] });
  assert.match(again.phone.phone.data.number, /^119\d{8}$/);
});

test("feed local: tela mostra sementes + convite quando ninguém da mesa postou", () => {
  const { phone, doc } = makePhone();
  phone.phone.open = true;
  phone.phoneGo("insta");
  const html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /Delivery do Seu Zé/); // PR 40: sem Marcelinho
  assert.doesNotMatch(html, /Marcelinho Mete Bala/);
  assert.match(html, /Tio do Pavê/);
  assert.match(html, /primeiro|ninguém|ainda/i);
  assert.match(html, /data-act="feed-new"/);
});

// ---------------------------------------------------------------------------
// Galeria: importação + postar
// ---------------------------------------------------------------------------

test("galeria local: importar reduz p/ maior lado 960 q0.78, entra no topo e respeita o teto 12", async () => {
  FakeImage.w = 4000; FakeImage.h = 2000;
  const { phone, canvases } = makePhone();
  phone.phone.data.gallery = Array.from({ length: 12 }, (_, i) => `data:image/jpeg;base64,old${i}`);
  const ok = await phone.phoneImportPhoto({ type: "image/png", size: 1234, _data: "data:image/png;base64,grande" });
  assert.equal(ok, true);
  assert.equal(canvases.at(-1).width, 960);
  assert.equal(canvases.at(-1).height, 480);
  assert.equal(canvases.at(-1).lastQuality, 0.78);
  assert.equal(phone.phone.data.gallery.length, 12);
  assert.match(phone.phone.data.gallery[0], /^data:image\/jpeg;base64,960x480/);
  assert.equal(phone.phone.data.gallery[1], "data:image/jpeg;base64,old0");
  assert.ok(!phone.phone.data.gallery.includes("data:image/jpeg;base64,old11")); // mais antiga sai pelo teto
});

test("galeria online: importar reduz p/ maior lado 520 q0.6 e respeita o teto 6", async () => {
  FakeImage.w = 1040; FakeImage.h = 2080;
  const { phone } = await makeOnlineCtx();
  phone.phone.data.gallery = Array.from({ length: 6 }, (_, i) => `data:image/jpeg;base64,old${i}`);
  const ok = await phone.phoneImportPhoto({ type: "image/jpeg", size: 99, _data: "data:image/jpeg;base64,grande" });
  assert.equal(ok, true);
  assert.equal(phone.phone.data.gallery.length, 6);
  assert.match(phone.phone.data.gallery[0], /^data:image\/jpeg;base64,260x520q0\.6/);
});

test("galeria: arquivo que não é imagem ou não decodifica avisa e não mexe na galeria", async () => {
  const { phone, calls } = makePhone();
  phone.phone.data.gallery = ["data:image/jpeg;base64,foto"];
  assert.equal(await phone.phoneImportPhoto({ type: "application/pdf", size: 10, _data: "data:application/pdf;base64,x" }), false);
  assert.equal(await phone.phoneImportPhoto({ type: "image/png", size: 10, _data: "data:image/png;base64,invalida" }), false);
  assert.deepEqual(phone.phone.data.gallery, ["data:image/jpeg;base64,foto"]);
  assert.ok(calls.notify.length >= 2);
});

test("galeria: tela tem importar (accept image/*) e foto tem 'Postar no InstaGrão'", () => {
  const { phone, doc } = makePhone();
  phone.phone.data.gallery = ["data:image/jpeg;base64,foto"];
  phone.phone.open = true;
  phone.phoneGo("gallery");
  let html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /type="file"/);
  assert.match(html, /accept="image\/\*"/);
  assert.match(html, /Importar/);
  phone.phoneGo("photo", 0);
  html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /Postar no InstaGrão/);
  assert.match(html, /Apagar/); // apagar continua
});

test("compositor: foto da galeria vira post com imagem reduzida p/ 520 q0.6", async () => {
  FakeImage.w = 2000; FakeImage.h = 1000;
  const { phone, doc } = makePhone();
  phone.phone.data.gallery = ["data:image/jpeg;base64,foto-grande"];
  phone.phone.open = true;
  phone.initPhone();
  phone.phoneGo("photo", 0);
  doc.getElementById("ph-view").fire("click", { target: actTarget("post-photo") });
  assert.equal(phone.phone.view, "insta-new");
  assert.equal(phone.phone.arg, 0);
  doc.getElementById("ph-post-text").value = "print da cena 🎲";
  doc.getElementById("ph-view").fire("submit", {
    target: { id: "ph-post-form", classList: { contains: () => false }, dataset: {}, querySelector: () => null },
    preventDefault() {},
  });
  await flush();
  const post = phone.feedPosts().find((p) => !p.seed);
  assert.ok(post, "post não foi criado pelo compositor");
  assert.equal(post.text, "print da cena 🎲");
  assert.match(post.img, /^data:image\/jpeg;base64,520x260q0\.6/);
  assert.equal(phone.phone.view, "insta");
});

test("compositor: sem texto e sem foto não publica e avisa", async () => {
  const { phone, calls } = makePhone();
  const ok = await phone.feedPublish("   ");
  assert.equal(ok, false);
  assert.equal(phone.feedPosts().filter((p) => !p.seed).length, 0);
  assert.ok(calls.notify.length >= 1);
});

// ---------------------------------------------------------------------------
// Ajustes
// ---------------------------------------------------------------------------

test("ajustes: brilho tem piso 0.4, aplica filter na tela e persiste (local)", async () => {
  const storage = createMemoryStorage();
  const { phone, doc } = makePhone({ storage });
  phone.phoneLoad();
  phone.phone.open = true;
  phone.initPhone();
  phone.phoneGo("set");
  const html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /Ajustes/);
  assert.match(html, /id="ph-brightness"/);
  assert.match(html, /type="range"/);
  // Arrastar até o mínimo não deixa a tela ilegível.
  doc.getElementById("ph-view").fire("input", {
    target: { id: "ph-brightness", value: "5", classList: { contains: () => false }, closest: () => null },
  });
  assert.equal(phone.phone.data.settings.brightness, 0.4);
  assert.equal(doc.getElementById("ph-screen").style.filter, "brightness(0.4)");
  doc.getElementById("ph-view").fire("change", {
    target: { id: "ph-brightness", value: "55", classList: { contains: () => false }, closest: () => null },
  });
  assert.equal(phone.phone.data.settings.brightness, 0.55);
  const saved = JSON.parse(storage.getItem(PHONE_KEY));
  assert.equal(saved.settings.brightness, 0.55);
  // Reload: reaplica ao renderizar.
  const again = makePhone({ storage });
  again.phone.phoneLoad();
  again.phone.phone.open = true;
  again.phone.phoneRender();
  assert.equal(again.doc.getElementById("ph-screen").style.filter, "brightness(0.55)");
});

test("ajustes: papel de parede preto/branco persiste e marca a tela", () => {
  const storage = createMemoryStorage();
  const { phone, doc } = makePhone({ storage });
  phone.phoneLoad();
  phone.phone.open = true;
  phone.initPhone();
  phone.phoneGo("set");
  assert.match(doc.getElementById("ph-view").innerHTML, /Preto/);
  assert.match(doc.getElementById("ph-view").innerHTML, /Branco/);
  doc.getElementById("ph-view").fire("click", { target: actTarget("set-wallpaper", { wallpaper: "branco" }) });
  assert.equal(phone.phone.data.settings.wallpaper, "branco");
  assert.equal(doc.getElementById("ph-screen").dataset.wallpaper, "branco");
  assert.equal(JSON.parse(storage.getItem(PHONE_KEY)).settings.wallpaper, "branco");
  // Valor inválido volta para o padrão, sem quebrar.
  phone.phoneSetWallpaper("roxo-neon");
  assert.equal(phone.phone.data.settings.wallpaper, "preto");
});

test("ajustes: Sobre mostra logo do Xandre, meu número e aparelho", () => {
  const { phone, doc } = makePhone();
  phone.phoneLoad();
  phone.phone.open = true;
  phone.phoneGo("set");
  assert.match(doc.getElementById("ph-view").innerHTML, /Sobre/);
  phone.phoneGo("about");
  const html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /src="assets\/logo\.svg"/);
  assert.match(html, /draggable="false"/);
  assert.match(html, /ph-about-logo/);
  assert.ok(html.includes(phone.fmtNumber(phone.phoneNumber())));
  assert.match(html, /Xandre Phone/);
});

test("ajustes/feedLocal: save antigo sem os campos não apaga o que já está no aparelho", () => {
  const { phone } = makePhone();
  phone.phone.data.settings = { brightness: 0.6, wallpaper: "branco" };
  phone.phone.data.feedLocal = [{ id: "local:1", kind: "post", from: "local", t: 1, text: "oi" }];
  phone.phoneFill({ gallery: [], chats: {}, notes: "", contacts: {}, number: "11911112222" });
  assert.equal(phone.phone.data.settings.brightness, 0.6);
  assert.equal(phone.phone.data.settings.wallpaper, "branco");
  assert.equal(phone.phone.data.feedLocal.length, 1);
  // E valores inválidos vindos da nuvem são saneados.
  phone.phoneFill({ settings: { brightness: 0.01, wallpaper: "x" }, feedLocal: [{ kind: "post", text: 1 }, "lixo"] });
  assert.equal(phone.phone.data.settings.brightness, 0.4);
  assert.equal(phone.phone.data.settings.wallpaper, "preto");
  assert.equal(phone.phone.data.feedLocal.length, 0);
});

test("ajustes online: brilho/papel sobrevivem ao save no phoneData e ao fill de volta", async () => {
  const { phone, firebase, timer } = await makeOnlineCtx();
  phone.phoneSetBrightness(0.7);
  phone.phoneSetWallpaper("branco");
  timer.run(400);
  await flush();
  const pd = firebase._db.read("rooms/ABC123/phoneData/uid-me");
  assert.equal(pd.settings.brightness, 0.7);
  assert.equal(pd.settings.wallpaper, "branco");
  const again = makePhone();
  again.phone.phoneFill(pd);
  assert.equal(again.phone.phone.data.settings.brightness, 0.7);
  assert.equal(again.phone.phone.data.settings.wallpaper, "branco");
});

// ---------------------------------------------------------------------------
// CSS das telas novas
// ---------------------------------------------------------------------------

test("CSS PR36: feed contido, alvos ~44px, logo do Sobre e papéis de parede", () => {
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(css, /\.ph-post-img\s*\{[^}]*max-height:/);
  assert.match(css, /\.ph-post-img\s*\{[^}]*object-fit:\s*cover/);
  assert.match(css, /\.ph-like[^{]*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.ph-about-logo\s*\{[^}]*height:\s*\d+px/);
  assert.match(css, /\.ph-about-logo\s*\{[^}]*aspect-ratio:\s*375\s*\/\s*212/);
  assert.match(css, /\.ph-about-logo\s*\{[^}]*filter:\s*invert\(1\)/);
  assert.match(css, /\[data-wallpaper="preto"\]/);
  assert.match(css, /\[data-wallpaper="branco"\]/);
});

// ---------------------------------------------------------------------------
// App montado (createApp real, sem fake injetando phone↔cloud)
// ---------------------------------------------------------------------------

test("app montado: jogador publica/curte pelo celular real e grava no chats/feed_{uid}", async () => {
  FakeBroadcastChannel.reset();
  FakeImage.w = 2000; FakeImage.h = 1000;
  const firebase = new FakeFirebase();
  seedRoom(firebase._db);
  const doc = new FakeDocument();
  doc.els.set("join-auth", new FakeAuthHost());
  doc.els.set("auth-host", new FakeAuthHost()); // renderOnlineUI monta o login aqui também
  const canvases = [];
  doc.createElement = (tag) => (tag === "canvas" ? (() => { const c = new RecordingCanvas(800, 600); canvases.push(c); return c; })() : new FakeEl(tag));
  const win = new FakeWindow();
  win.FileReader = FakeFileReader;
  win.Image = FakeImage;
  const timeouts = [];
  const app = createApp({
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html?view=players&room=ABC123", search: "?view=players&room=ABC123" },
    storage: createMemoryStorage(),
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    firebaseConfig: FAKE_CFG,
    firebaseGlobal: firebase,
    setInterval: () => 1,
    setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
    clearTimeout: () => {},
    requestAnimationFrame: () => 1,
    registerDomContentLoaded: false,
  });
  app.bootstrapPlayers();
  await flush();
  await app.cloud.authLogin("jogador@test.com", "123456");
  await flush();
  await app.cloud.cloudJoin("ABC123", "Jotaro");
  await flush();

  // Feed do outro jogador + sementes, pela tela real do celular.
  app.phone.phone.open = true;
  app.phone.phoneGo("insta");
  let html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /Josuke/);
  assert.match(html, /pastel/);
  assert.match(html, /Delivery do Seu Zé/); // PR 40: sem Marcelinho
  assert.doesNotMatch(html, /Marcelinho Mete Bala/);

  // Publicar pelo compositor (delegação de submit do initPhone).
  app.phone.phoneGo("insta-new", null);
  doc.getElementById("ph-post-text").value = "post pelo app montado";
  doc.getElementById("ph-view").fire("submit", {
    target: { id: "ph-post-form", classList: { contains: () => false }, dataset: {}, querySelector: () => null },
    preventDefault() {},
  });
  await flush();
  const mine = Object.values(firebase._db.read(`rooms/ABC123/chats/feed_${app.cloud.uid}`) || {});
  assert.ok(mine.some((e) => e.kind === "post" && e.text === "post pelo app montado"), "post não chegou ao Firebase pelo app montado");

  // Curtir pela delegação de clique.
  app.phone.phoneGo("insta");
  doc.getElementById("ph-view").fire("click", { target: actTarget("feed-like", { post: "uid-other/p1" }) });
  await flush();
  const mine2 = Object.values(firebase._db.read(`rooms/ABC123/chats/feed_${app.cloud.uid}`) || {});
  assert.ok(mine2.some((e) => e.kind === "like" && e.post === "uid-other/p1" && e.on === true));

  // Importar foto pela galeria (change delegado) e ajustar o brilho.
  app.phone.phoneGo("gallery");
  doc.getElementById("ph-view").fire("change", {
    target: { id: "ph-import-file", files: [{ type: "image/png", size: 10, _data: "data:image/png;base64,grande" }] },
  });
  await flush();
  assert.match(app.phone.phone.data.gallery[0], /^data:image\/jpeg;base64,520x260q0\.6/);
  app.phone.phoneGo("set");
  doc.getElementById("ph-view").fire("input", {
    target: { id: "ph-brightness", value: "60", classList: { contains: () => false }, closest: () => null },
  });
  assert.equal(doc.getElementById("ph-screen").style.filter, "brightness(0.6)");
  html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /Ajustes/);
});
