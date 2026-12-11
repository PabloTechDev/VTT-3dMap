/**
 * Xandre — tests/cloud.test.mjs
 * PR 10 (Online/Firebase — seção 12e de `mapa3d.js`, linhas 6460–7336)
 *
 * Testes Node sem dependências (`node --test`). Cobre
 * `createCloud` com Firebase e WebRTC FALSOS (nunca o
 * Firebase real): login, sala do mestre, entrada do jogador,
 * estado/câmera/carros, chat, pedidos de contato, ligações
 * e o boot do jogador — mais o seam de planos `canUse`.
 *
 * Os fakes vivem aqui (não em `fakes.mjs`): `FakeDatabase`
 * (árvore em memória com listeners `value`/`child_added`/
 * `child_changed`, `once`/`set`/`update`/`remove`/`push`/
 * `limitToLast`/`onDisconnect`), `FakeAuth` (login por
 * e-mail/senha, Google, reset, logout, `onAuthStateChanged`)
 * e `FakeRTCPeerConnection` (oferta/resposta, ICE).
 * Valores de config falsos e óbvios (`"test-api-key"`) —
 * nenhum valor real do `firebase-config.js` aparece aqui.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/main.js";
import { createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { createSync } from "../src/camera/sync.js";
import { createPhone } from "../src/phone/phone.js";
import {
  createCloud,
  ONLINE_KEY,
  ROOM_KEY,
  RTC_CFG,
  AUTH_ERR,
  authMsg,
  chatId,
  safeKey,
  randomCode,
  CLOUD_THROTTLE_STATE_MS,
  CLOUD_THROTTLE_CAM_MS,
  CLOUD_THROTTLE_CARS_MS,
  CALL_RING_TIMEOUT_MS,
} from "../src/online/cloud.js";
import { canUse, planOf, PLANS } from "../src/online/plans.js";
import { makeCtx, FakeDocument, FakeWindow, FakeEl, token } from "./fakes.mjs";

// ---------------------------------------------------------------------------
// Fakes do Firebase
// ---------------------------------------------------------------------------

class FakeSnap {
  constructor(key, value) {
    this.key = key;
    this._value = value;
  }
  exists() { return this._value !== undefined && this._value !== null; }
  val() { return this._value === undefined ? null : this._value; }
}

function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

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
  // O `push()` do Firebase devolve uma referência "thenable";
  // aqui basta o `.catch()` que o `cloudSendChat` usa.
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
    this.listeners = new Map(); // "path|ev" -> [fn]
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
    // listeners "value" no caminho e em cada ancestral
    const parts = path.split("/").filter(Boolean);
    for (let i = parts.length; i >= 0; i--) {
      const p = parts.slice(0, i).join("/");
      for (const fn of this.listeners.get(`${p}|value`) || []) {
        const node = new FakeRef(this, p)._node();
        fn(new FakeSnap(p.split("/").pop() || null, clone(node)));
      }
    }
    // listeners de filho no pai
    if (parts.length) {
      const parent = parts.slice(0, -1).join("/");
      const key = parts[parts.length - 1];
      const node = new FakeRef(this, path)._node();
      for (const fn of this.listeners.get(`${parent}|${childKind}`) || []) {
        fn(new FakeSnap(key, clone(node)));
      }
    }
  }
  // Leitura direta para os testes (fora da API do Firebase).
  read(path) {
    return clone(new FakeRef(this, path)._node());
  }
}

class FakeAuth {
  constructor() {
    this.currentUser = null;
    this.listeners = [];
    this.resetEmails = [];
    this.signIns = [];
  }
  onAuthStateChanged(fn) {
    this.listeners.push(fn);
    // Como o Firebase real, a primeira chamada é assíncrona
    // (o `cloudSetup` chama `off()` dentro do callback).
    queueMicrotask(() => fn(this.currentUser));
    return () => { this.listeners = this.listeners.filter((f) => f !== fn); };
  }
  async setPersistence() { return undefined; }
  async signInWithEmailAndPassword(email, pass) {
    const u = { uid: "uid-test", email, displayName: null, isAnonymous: false };
    this.signIns.push(["email", email, pass]);
    this._setUser(u);
    return { user: u };
  }
  async createUserWithEmailAndPassword(email, pass) {
    const u = { uid: "uid-new", email, displayName: null, isAnonymous: false };
    this.signIns.push(["signup", email, pass]);
    this._setUser(u);
    return { user: u };
  }
  async signInWithPopup() {
    const u = { uid: "uid-google", email: "g@test.com", displayName: "Google User", isAnonymous: false };
    this.signIns.push(["google"]);
    this._setUser(u);
    return { user: u };
  }
  async sendPasswordResetEmail(email) { this.resetEmails.push(email); }
  async signOut() { this._setUser(null); }
  _setUser(u) {
    this.currentUser = u;
    for (const fn of [...this.listeners]) fn(u);
  }
}

class FakeFirebase {
  constructor() {
    this.apps = [];
    this._auth = new FakeAuth();
    this._db = new FakeDatabase();
    const authFn = () => this._auth;
    authFn.Auth = { Persistence: { LOCAL: "local" } };
    authFn.GoogleAuthProvider = class FakeGoogleAuthProvider {};
    this.auth = authFn;
    this.database = () => this._db;
  }
  initializeApp(cfg) {
    const app = { name: "[DEFAULT]", options: cfg };
    this.apps.push(app);
    return app;
  }
}

class FakeTrack {
  constructor() { this.stopped = false; }
  stop() { this.stopped = true; }
}

class FakeRTCPeerConnection {
  constructor(cfg) {
    this.cfg = cfg;
    this.tracks = [];
    this.localDesc = null;
    this.remoteDesc = null;
    this.iceCandidates = [];
    this.closed = false;
    this.ontrack = null;
    this.onicecandidate = null;
  }
  addTrack(t, stream) { this.tracks.push([t, stream]); }
  async createOffer() { return { type: "offer", sdp: "fake-offer" }; }
  async createAnswer() { return { type: "answer", sdp: "fake-answer" }; }
  async setLocalDescription(d) { this.localDesc = d; }
  async setRemoteDescription(d) { this.remoteDesc = d; }
  async addIceCandidate(c) { this.iceCandidates.push(c); }
  close() { this.closed = true; }
}

/** Host falso para o `mountAuthForm`: devolve form/erro/botões. */
class FakeAuthHost extends FakeEl {
  constructor() {
    super("div");
    this.form = new FakeEl("form");
    this.form.elements = {
      email: new FakeEl("input"),
      password: new FakeEl("input"),
    };
    this.err = new FakeEl("p");
    this.buttons = {
      signup: new FakeEl("button"),
      google: new FakeEl("button"),
      reset: new FakeEl("button"),
    };
    this._queryAll = [new FakeEl("button"), new FakeEl("button"), new FakeEl("button"), new FakeEl("button")];
  }
  querySelector(sel) {
    if (sel === "form") return this.form;
    if (sel === ".auth-err") return this.err;
    if (sel === '[data-a="signup"]') return this.buttons.signup;
    if (sel === '[data-a="google"]') return this.buttons.google;
    if (sel === '[data-a="reset"]') return this.buttons.reset;
    return null;
  }
  querySelectorAll(sel) {
    if (sel === "button") return this._queryAll;
    return [];
  }
}

/** Avança microtasks (o `cloudSetup` espera o `onAuthStateChanged`). */
async function flush(times = 10) {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

// ---------------------------------------------------------------------------
// Montagem
// ---------------------------------------------------------------------------

const FAKE_CFG = { apiKey: "test-api-key", databaseURL: "https://test-project.firebaseio.com" };

function makeTimer() {
  const queue = [];
  let seq = 0;
  return {
    queue,
    setTimeout: (fn, ms) => { const id = ++seq; queue.push({ id, fn, ms }); return id; },
    clearTimeout: (id) => { const i = queue.findIndex((t) => t.id === id); if (i >= 0) queue.splice(i, 1); },
    runAll: () => { while (queue.length) queue.shift().fn(); },
  };
}

function makeCloudCtx({ search = "?view=players&room=ABC123", firebase = null } = {}) {
  const base = makeCtx();
  const { state, geo, region, runtime, hooks, store, storage } = base;
  const timer = makeTimer();
  hooks.setTimeout = timer.setTimeout;
  hooks.clearTimeout = timer.clearTimeout;
  hooks.BroadcastChannel = null;
  hooks.location = { href: `http://localhost/mapa3d.html${search}`, search };
  hooks.firebaseConfig = FAKE_CFG;
  // Mestre e jogador compartilham o MESMO Firebase (como no
  // mundo real); sem ele, o jogador não veria a sala do mestre.
  const sharedFirebase = firebase || new FakeFirebase();
  hooks.firebaseGlobal = sharedFirebase;
  hooks.RTCPeerConnection = FakeRTCPeerConnection;
  hooks.navigator = {
    clipboard: { writes: [], writeText: async (t) => { hooks.navigator.clipboard.writes.push(t); } },
    mediaDevices: {
      getUserMedia: async () => ({ getTracks: () => [new FakeTrack()] }),
    },
  };
  const fakeWindow = base.fakeWindow;
  fakeWindow.prompt = () => null;
  // O `renderOnlineUI` monta o formulário de login no
  // `#auth-host` quando há Firebase mas ninguém logado — o
  // host precisa responder a `querySelector("form")` etc.
  base.doc.els.set("auth-host", new FakeAuthHost());
  const env = resolveEnv({ search, firebaseConfig: FAKE_CFG, firebaseGlobal: sharedFirebase });
  const phone = createPhone({ state, runtime, env, hooks, storage });
  const camRuntime = { chaseOn: false, playersGotFirst: false, lastRemoteSmoke: 0 };
  const deps = {
    chrome: base.chrome, fog: base.fog, tokens: base.tokens, pins: base.pins,
    drawings: base.drawings, wind: base.wind, vehicles: base.vehicles,
    // PR 33: em produção o cloud recebe a caixa `boxes` inteira
    // (store/tokenList/build/initiative incluídos) — o fake
    // espelha isso para a restauração da campanha rodar aqui.
    store: base.store, tokenList: base.tokenList, build: base.build,
    initiative: base.initiative,
  };
  const sync = createSync({
    state, geo, region, runtime, env, hooks, deps,
    getStore: () => store, camRuntime,
  });
  deps.sync = sync;
  deps.phone = phone;
  const cloud = createCloud({ state, geo, region, runtime, env, hooks, deps, storage });
  // O celular e o sync leem `hooks.cloud` a cada chamada.
  hooks.cloud = cloud;
  hooks.cloudSend = (msg) => cloud.cloudSend(msg);
  return { ...base, timer, firebase: sharedFirebase, env, phone, sync, cloud, camRuntime, fakeWindow };
}

/** Mestre logado, com sala criada. */
async function makeMasterCtx(code = null) {
  const ctx = makeCloudCtx({ search: "" });
  await ctx.cloud.authLogin("mestre@test.com", "123456");
  await flush();
  const created = await ctx.cloud.cloudCreateRoom();
  assert.ok(ctx.cloud.room);
  await flush();
  ctx.timer.runAll(); // throttles (state/cam) do cloudStartMaster
  return { ...ctx, code: ctx.cloud.room };
}

/** Jogador logado, dentro da sala do mestre dado. */
async function makePlayerCtx(masterCtx, name = "Jotaro") {
  const ctx = makeCloudCtx({ search: "?view=players&room=" + masterCtx.code, firebase: masterCtx.firebase });
  await ctx.cloud.authLogin("jogador@test.com", "123456");
  await flush();
  await ctx.cloud.cloudJoin(masterCtx.code, name);
  await flush();
  return ctx;
}

// ---------------------------------------------------------------------------
// Constantes e puros
// ---------------------------------------------------------------------------

test("constantes: chaves, RTC, tempos e AUTH_ERR idênticos ao original", () => {
  assert.equal(ONLINE_KEY, "jojo_vtt_online_v1");
  assert.equal(ROOM_KEY, "jojo_vtt_room_v1");
  assert.deepEqual(RTC_CFG, { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] });
  assert.equal(CLOUD_THROTTLE_STATE_MS, 250);
  assert.equal(CLOUD_THROTTLE_CAM_MS, 100);
  assert.equal(CLOUD_THROTTLE_CARS_MS, 120);
  assert.equal(CALL_RING_TIMEOUT_MS, 45000);
  assert.equal(AUTH_ERR["auth/invalid-email"], "E-mail inválido.");
  assert.equal(AUTH_ERR["auth/too-many-requests"], "Muitas tentativas. Espere um pouco e tente de novo.");
  assert.equal(authMsg({ code: "auth/user-not-found" }), "E-mail ou senha incorretos.");
  assert.equal(authMsg({ code: "auth/xyz", message: "boom" }), "boom");
  assert.equal(authMsg(null), "Não foi possível entrar.");
  assert.equal(chatId("b", "a"), "a_b");
  assert.equal(chatId("a", "a"), "a_a");
  assert.equal(safeKey("a.b#c$d[e]f/g"), "a_b_c_d_e_f_g");
  assert.match(randomCode(), /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(randomCode().length, 6);
});

test("plans: canUse libera tudo por enquanto; planOf devolve o gratuito", () => {
  assert.deepEqual(PLANS, ["iniciado", "aventureiro", "mestre-dos-magos"]);
  for (const plan of [...PLANS, null, "inexistente"]) {
    assert.equal(canUse("vision-radius-extended", plan), true);
    assert.equal(canUse("ai-assistant", plan), true);
    assert.equal(canUse("dynamic-actions", plan), true);
  }
  assert.equal(planOf(null), "iniciado");
  assert.equal(planOf({ uid: "uid-test" }), "iniciado");
});

// ---------------------------------------------------------------------------
// Setup e conta
// ---------------------------------------------------------------------------

test("cloudSetup sem Firebase lança; a promessa única é reutilizada e renova após o erro", async () => {
  const base = makeCtx();
  const cloud = createCloud({
    state: base.state, geo: base.geo, region: base.region,
    runtime: base.runtime, env: resolveEnv({ search: "" }),
    hooks: base.hooks, deps: {}, storage: base.storage,
  });
  const p1 = cloud.cloudSetup();
  const p2 = cloud.cloudSetup();
  assert.equal(p1, p2);
  await assert.rejects(p1, /Firebase não configurado/);
  // após o erro, cloudSetupP volta a null: nova tentativa, nova promessa
  const p3 = cloud.cloudSetup();
  assert.notEqual(p3, p1);
  await assert.rejects(p3, /Firebase não configurado/);
});

test("cloudSetup com fake: ready, db e auth; login anônimo da versão antiga é descartado", async () => {
  const ctx = makeCloudCtx();
  ctx.firebase._auth.currentUser = { uid: "uid-anon", isAnonymous: true };
  await ctx.cloud.cloudSetup();
  await flush();
  assert.equal(ctx.cloud.ready, true);
  assert.equal(ctx.cloud.uid, null); // anônimo não vale: signOut + null
  assert.equal(ctx.firebase._auth.currentUser, null);
  assert.equal(ctx.cloud.db, ctx.firebase._db);
});

test("authLogin/authSignup/authGoogle/authReset/authLogout", async () => {
  const ctx = makeCloudCtx();
  await ctx.cloud.authLogin("a@test.com", "123456");
  await flush();
  assert.equal(ctx.cloud.uid, "uid-test");
  assert.equal(ctx.cloud.user.email, "a@test.com");
  await ctx.cloud.authSignup("b@test.com", "123456");
  assert.equal(ctx.cloud.uid, "uid-new");
  await ctx.cloud.authGoogle();
  assert.equal(ctx.cloud.uid, "uid-google");
  assert.equal(ctx.cloud.user.displayName, "Google User");
  await ctx.cloud.authReset("c@test.com");
  assert.deepEqual(ctx.firebase._auth.resetEmails, ["c@test.com"]);
  await ctx.cloud.authLogout();
  assert.equal(ctx.cloud.uid, null);
  assert.equal(ctx.cloud.user, null);
  assert.equal(ctx.firebase._auth.currentUser, null);
});

test("cloudInit exige login", async () => {
  const ctx = makeCloudCtx();
  await assert.rejects(ctx.cloud.cloudInit(), /Faça login para continuar/);
  await ctx.cloud.authLogin("a@test.com", "123456");
  await ctx.cloud.cloudInit(); // não lança
});

// ---------------------------------------------------------------------------
// Mestre: sala, envio e UI
// ---------------------------------------------------------------------------

test("cloudCreateRoom: cria a sala, vira mestre, grava meta e ROOM_KEY, escuta players/phones", async () => {
  const ctx = makeCloudCtx({ search: "" });
  await ctx.cloud.authLogin("mestre@test.com", "123456");
  await ctx.cloud.cloudCreateRoom();
  await flush();
  const code = ctx.cloud.room;
  assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(ctx.cloud.master, true);
  const meta = ctx.firebase._db.read(`rooms/${code}/meta`);
  assert.equal(meta.master, "uid-test");
  assert.equal(typeof meta.created, "number");
  assert.equal(ctx.storage.getItem(ROOM_KEY), code);
  assert.deepEqual(ctx.firebase._db.read(`userRooms/uid-test/${code}`).role, "master");
  assert.ok(ctx.cloud.unsubs.length >= 2); // players + phones
  ctx.timer.runAll(); // throttles do cloudStartMaster
  const state = ctx.firebase._db.read(`rooms/${code}/state`);
  assert.ok(state && typeof state.json === "string");
  const cam = ctx.firebase._db.read(`rooms/${code}/cam`);
  assert.ok(cam && typeof cam.cam === "string");
});

test("cloudSend sem sala ou sem ser mestre não escreve nada", async () => {
  const ctx = makeCloudCtx({ search: "" });
  await ctx.cloud.authLogin("mestre@test.com", "123456");
  ctx.cloud.cloudSend({ t: "state", payload: ctx.store.buildSavePayload(), camMode: "free" });
  ctx.timer.runAll();
  assert.equal(ctx.firebase._db.read("rooms"), undefined);
});

test("cloudSend state: imagem data: vai para images/ e vira @img: no payload (uma vez por assinatura)", async () => {
  const ctx = await makeMasterCtx();
  const img = "data:image/png;base64," + "x".repeat(100);
  ctx.state.tokens.push(token("tok-img", { name: "ComFoto", image: img }));
  ctx.sync.broadcastStateNow();
  ctx.timer.runAll();
  const state = ctx.firebase._db.read(`rooms/${ctx.code}/state`);
  const payload = JSON.parse(state.json);
  const t = payload.tokens.find((x) => x.id === "tok-img");
  assert.equal(t.image, "@img:tok-img");
  assert.equal(ctx.firebase._db.read(`rooms/${ctx.code}/images/tok-img`), img);
  // segunda vez, mesma assinatura: não reescreve images/
  const sigBefore = ctx.cloud.imgSig["tok-img"];
  ctx.sync.broadcastStateNow();
  ctx.timer.runAll();
  assert.equal(ctx.cloud.imgSig["tok-img"], sigBefore);
});

test("cloudSend cam e cars: cam com live/mode, cars só o primeiro carro", async () => {
  const ctx = await makeMasterCtx();
  ctx.sync.sendCam(true);
  ctx.sync.sendCars({ id: "car-1", cx: -46.62, cy: -23.6575, rot: 90 });
  ctx.timer.runAll();
  const cam = ctx.firebase._db.read(`rooms/${ctx.code}/cam`);
  assert.equal(cam.mode, "free");
  assert.equal(cam.live, 1);
  assert.ok(JSON.parse(cam.cam));
  const cars = ctx.firebase._db.read(`rooms/${ctx.code}/cars`);
  assert.equal(cars.id, "car-1");
  assert.equal(cars.rot, 90);
});

test("renderOnlineUI e renderGmPhones: lista jogadores e controles de bateria", async () => {
  const ctx = await makeMasterCtx();
  ctx.cloud.players = {
    "uid-a": { name: "Jotaro", number: "11987654321", online: true },
    "uid-b": { name: "Dio", number: "11911112222", online: false },
  };
  ctx.cloud.phones = { "uid-a": { battery: 42, broken: true } };
  ctx.cloud.renderOnlineUI();
  const playersHtml = ctx.doc.getElementById("room-players").innerHTML;
  assert.match(playersHtml, /Jotaro/);
  assert.match(playersHtml, /\(11\) 98765-4321/);
  assert.match(playersHtml, /Dio/);
  assert.equal(ctx.doc.getElementById("room-code").textContent, ctx.code);
  ctx.cloud.renderGmPhones();
  const gmHtml = ctx.doc.getElementById("gm-phones").innerHTML;
  assert.match(gmHtml, /Jotaro/);
  assert.match(gmHtml, /42%/);
  assert.match(gmHtml, /checked/);
});

test("gmSetPhone: clamp 0–100, grava no cloud e atualiza o cache local", async () => {
  const ctx = await makeMasterCtx();
  ctx.cloud.players = { "uid-a": { name: "Jotaro", number: "11987654321", online: true } };
  ctx.cloud.gmSetPhone("uid-a", { battery: 250 });
  assert.equal(ctx.cloud.phones["uid-a"].battery, 100);
  assert.equal(ctx.firebase._db.read(`rooms/${ctx.code}/phones/uid-a`).battery, 100);
  ctx.cloud.gmSetPhone("uid-a", { battery: -5, broken: true });
  assert.equal(ctx.cloud.phones["uid-a"].battery, 0);
  assert.equal(ctx.cloud.phones["uid-a"].broken, true);
  // sem sala: no-op
  ctx.cloud.room = null;
  ctx.cloud.gmSetPhone("uid-a", { battery: 50 });
  assert.equal(ctx.cloud.phones["uid-a"].battery, 0);
});

test("cloudResumeRoom: retoma a sala salva quando o mestre é o dono", async () => {
  const ctx = makeCloudCtx({ search: "" });
  ctx.storage.setItem(ROOM_KEY, "ABC123");
  ctx.firebase._db.ref("rooms/ABC123/meta").set({ master: "uid-test", created: 1 });
  await ctx.cloud.authLogin("mestre@test.com", "123456");
  await ctx.cloud.cloudResumeRoom();
  await flush();
  assert.equal(ctx.cloud.room, "ABC123");
  assert.equal(ctx.cloud.master, true);
});

test("cloudResumeRoom: não retoma sala de outro mestre nem sem login", async () => {
  const ctx = makeCloudCtx({ search: "" });
  ctx.storage.setItem(ROOM_KEY, "ABC123");
  ctx.firebase._db.ref("rooms/ABC123/meta").set({ master: "uid-outro", created: 1 });
  await ctx.cloud.authLogin("mestre@test.com", "123456");
  await ctx.cloud.cloudResumeRoom();
  assert.equal(ctx.cloud.room, null);
  const ctx2 = makeCloudCtx({ search: "" });
  ctx2.storage.setItem(ROOM_KEY, "ABC123");
  await ctx2.cloud.cloudResumeRoom(); // sem login: sai sem lançar
  assert.equal(ctx2.cloud.room, null);
});

test("cloudCloseRoom: apaga a sala, limpa ROOM_KEY e o índice", async () => {
  const ctx = await makeMasterCtx();
  const code = ctx.code;
  await ctx.cloud.cloudCloseRoom();
  assert.equal(ctx.cloud.room, null);
  assert.equal(ctx.cloud.master, false);
  assert.equal(ctx.firebase._db.read(`rooms/${code}`), undefined);
  assert.equal(ctx.storage.getItem(ROOM_KEY), null);
  assert.equal(ctx.firebase._db.read(`userRooms/uid-test/${code}`), undefined);
});

test("cloudStop: desinscreve listeners e limpa chatRefs", async () => {
  const ctx = await makeMasterCtx();
  assert.ok(ctx.cloud.unsubs.length > 0);
  ctx.cloud.cloudStop();
  assert.deepEqual(ctx.cloud.unsubs, []);
  assert.deepEqual(ctx.cloud.chatRefs, {});
});

// ---------------------------------------------------------------------------
// Jogador: entrada, estado remoto e celular
// ---------------------------------------------------------------------------

test("cloudJoin: entra na sala, ganha número 119..., registra presença e salva a sessão", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  assert.equal(ctx.cloud.room, master.code);
  assert.equal(ctx.cloud.master, false);
  assert.equal(ctx.cloud.name, "Jotaro");
  assert.match(ctx.cloud.number, /^119\d{8}$/);
  const player = ctx.firebase._db.read(`rooms/${master.code}/players/uid-test`);
  assert.equal(player.name, "Jotaro");
  assert.equal(player.number, ctx.cloud.number);
  assert.equal(player.online, true);
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/numbers/${ctx.cloud.number}`), "uid-test");
  assert.deepEqual(ctx.firebase._db.read(`rooms/${master.code}/phones/uid-test`), { battery: 100, broken: false });
  const saved = JSON.parse(ctx.storage.getItem(ONLINE_KEY));
  assert.equal(saved.room, master.code);
  assert.equal(saved.name, "Jotaro");
  assert.equal(saved.uid, "uid-test");
});

test("cloudJoin: segunda entrada reaproveita o número", async () => {
  const master = await makeMasterCtx();
  const ctx1 = await makePlayerCtx(master, "Jotaro");
  const number = ctx1.cloud.number;
  const ctx2 = makeCloudCtx({ search: "?view=players&room=" + master.code, firebase: master.firebase });
  await ctx2.cloud.authLogin("jogador@test.com", "123456");
  await ctx2.cloud.cloudJoin(master.code, "Jotaro");
  assert.equal(ctx2.cloud.number, number);
});

test("cloudJoin: erros — sem nome, código curto, sala inexistente", async () => {
  const master = await makeMasterCtx();
  const ctx = makeCloudCtx({ search: "?view=players&room=" + master.code, firebase: master.firebase });
  await ctx.cloud.authLogin("jogador@test.com", "123456");
  await assert.rejects(ctx.cloud.cloudJoin(master.code, ""), /Digite seu nome/);
  await assert.rejects(ctx.cloud.cloudJoin("AB", "Jotaro"), /código da sala/);
  await assert.rejects(ctx.cloud.cloudJoin("ZZZZZZ", "Jotaro"), /Sala não encontrada/);
});

test("onCloudState/applyCloudState: estado do mestre vira estado local; @img: resolve pela galeria", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  // o mestre publica um estado com um token com imagem @img:
  const payload = master.store.buildSavePayload();
  payload.tokens.push({ id: "tok-foto", name: "Foto", type: "player", color: "#fff", size: 1, image: "@img:tok-foto", initiative: 0, freeCoords: null, range: 15, vision: 3, col: 10, row: 10, inCar: null });
  master.firebase._db.ref(`rooms/${master.code}/state`).set({ json: JSON.stringify(payload), camMode: "free", n: 1 });
  await flush();
  // a imagem ainda não chegou: token fica sem imagem
  assert.equal(ctx.state.tokens.find((t) => t.id === "tok-foto").image, "");
  master.firebase._db.ref(`rooms/${master.code}/images/tok-foto`).set("data:image/png;base64,foto");
  ctx.timer.runAll(); // throttle de imagens (200 ms) do onImg
  await flush();
  assert.equal(ctx.state.tokens.find((t) => t.id === "tok-foto").image, "data:image/png;base64,foto");
  assert.equal(ctx.state.viewMode, "player");
});

test("cloudSavePhone: grava galeria (máx. 6), notas e contatos em phoneData/", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  ctx.phone.phone.data.gallery = Array.from({ length: 8 }, (_, i) => `data:image/jpeg;base64,foto${i}`);
  ctx.phone.phone.data.notes = "anotação";
  ctx.phone.phone.data.contacts = { "11911112222": { name: "Dio", uid: "uid-dio", status: "accepted" } };
  ctx.cloud.cloudSavePhone();
  const pd = ctx.firebase._db.read(`rooms/${master.code}/phoneData/uid-test`);
  assert.equal(pd.gallery.length, 6);
  assert.equal(pd.notes, "anotação");
  assert.equal(pd.contacts["11911112222"].name, "Dio");
  // sem sala: no-op
  ctx.cloud.room = null;
  ctx.cloud.cloudSavePhone(); // não lança
});

test("cloudLookupNumber e cloudPlayerName", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  assert.equal(await ctx.cloud.cloudLookupNumber(ctx.cloud.number), "uid-test");
  assert.equal(await ctx.cloud.cloudLookupNumber("11900000000"), null);
  assert.equal(await ctx.cloud.cloudPlayerName("uid-test"), "Jotaro");
  assert.equal(await ctx.cloud.cloudPlayerName("uid-ninguem"), "");
});

test("chat: cloudSendChat grava e cloudListenChat entrega; contato recusado bloqueia o envio", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  ctx.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio", status: "accepted" } };
  ctx.cloud.cloudListenChat("11922223333", "uid-dio");
  ctx.cloud.cloudSendChat("uid-dio", "olá");
  await flush();
  const msgs = ctx.phone.phone.cloudChats["11922223333"];
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].text, "olá");
  assert.equal(msgs[0].from, "uid-test");
  // recusado: não envia
  ctx.phone.phone.data.contacts["11922223333"].status = "declined";
  const before = ctx.firebase._db.read(`rooms/${master.code}/chats/${chatId("uid-test", "uid-dio")}`);
  ctx.cloud.cloudSendChat("uid-dio", "não deve chegar");
  assert.deepEqual(ctx.firebase._db.read(`rooms/${master.code}/chats/${chatId("uid-test", "uid-dio")}`), before);
});

test("requests: cloudSendRequest uma vez só; aceitar grava accepted e abre o chat", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  // Jotaro pede contato ao Dio (uid-dio)
  assert.equal(await ctx.cloud.cloudSendRequest("uid-dio"), "pending");
  assert.equal(await ctx.cloud.cloudSendRequest("uid-dio"), "pending"); // segunda vez: devolve o status
  assert.deepEqual(ctx.firebase._db.read(`rooms/${master.code}/requests/uid-dio/uid-test`), { status: "pending", number: ctx.cloud.number, t: ctx.firebase._db.read(`rooms/${master.code}/requests/uid-dio/uid-test`).t });
  // o Dio recebe o pedido e aceita
  ctx.phone.phone.requests = { "uid-dio": { status: "pending", number: "11922223333" } };
  ctx.phone.phone.data.contacts = {};
  ctx.cloud.phoneAcceptRequest("uid-dio", "Dio");
  assert.equal(ctx.phone.phone.data.contacts["11922223333"].status, "accepted");
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/requests/uid-test/uid-dio`).status, "accepted");
  assert.ok(ctx.cloud.chatRefs["11922223333"]); // chat aberto
  // recusar
  ctx.phone.phone.requests = { "uid-evil": { status: "pending", number: "11933334444" } };
  ctx.cloud.phoneDeclineRequest("uid-evil");
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/requests/uid-test/uid-evil`).status, "declined");
});

test("onRequests: pedido novo notifica; os dois se adicionaram aceita sozinho", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  // pedido de um desconhecido
  ctx.cloud.onRequests({ "uid-dio": { status: "pending", number: "11922223333" } });
  assert.equal(ctx.phone.phone.requests["uid-dio"].status, "pending");
  // os dois se adicionaram: aceita sozinho
  ctx.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio", status: "pending" } };
  ctx.cloud.onRequests({ "uid-dio": { status: "pending", number: "11922223333" } });
  assert.equal(ctx.phone.phone.data.contacts["11922223333"].status, "accepted");
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/requests/uid-test/uid-dio`).status, "accepted");
});

test("cloudWatchRequest: aceitar do outro lado avisa com toast", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  ctx.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio", status: "pending" } };
  ctx.cloud.cloudWatchRequest("11922223333", "uid-dio");
  master.firebase._db.ref(`rooms/${master.code}/requests/uid-dio/uid-test`).set({ status: "accepted", number: ctx.cloud.number, t: 1 });
  await flush();
  assert.equal(ctx.phone.phone.data.contacts["11922223333"].status, "accepted");
  assert.ok(ctx.calls.notify.some(([m, v]) => m === "Dio aceitou o seu contato." && v === "ok"));
});

test("phoneMigrateContacts: contatos antigos sem status viram pedidos", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  ctx.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio" } };
  await ctx.cloud.phoneMigrateContacts();
  assert.equal(ctx.phone.phone.data.contacts["11922223333"].status, "pending");
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/requests/uid-dio/uid-test`).status, "pending");
});

// ---------------------------------------------------------------------------
// Ligações (WebRTC)
// ---------------------------------------------------------------------------

test("cloudCallStart: cria a ligação, avisa o outro e toca; sem resposta encerra em 45 s", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  ctx.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio", status: "accepted" } };
  ctx.cloud.cloudCallStart("uid-dio", "Dio");
  const call = ctx.phone.phone.call;
  assert.ok(call);
  assert.equal(call.role, "caller");
  assert.equal(call.status, "calling");
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/calls/${call.id}`).status, "ringing");
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/inbox/uid-dio/call`).from, "uid-test");
  // o timeout de 45 s foi agendado
  assert.ok(ctx.timer.queue.some((t) => t.ms === CALL_RING_TIMEOUT_MS));
  ctx.timer.runAll(); // dispara o timeout: sem resposta, encerra
  assert.equal(ctx.phone.phone.call, null);
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/calls/${call.id}/status`), "ended");
});

test("onIncomingCall: só toca para contato aceito; desconhecido ou celular morto recusa", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  // desconhecido: recusa
  ctx.cloud.onIncomingCall({ id: "call-1", from: "uid-estranho", fromName: "Estranho" });
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/calls/call-1/status`), "rejected");
  assert.equal(ctx.phone.phone.call, null);
  // contato aceito: toca
  ctx.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio", status: "accepted" } };
  ctx.cloud.onIncomingCall({ id: "call-2", from: "uid-dio", fromName: "Dio" });
  assert.equal(ctx.phone.phone.call.id, "call-2");
  assert.equal(ctx.phone.phone.call.role, "callee");
  assert.equal(ctx.phone.phone.call.status, "ringing");
  // segunda ligação enquanto há uma ativa: ignorada
  ctx.cloud.onIncomingCall({ id: "call-3", from: "uid-dio", fromName: "Dio" });
  assert.equal(ctx.phone.phone.call.id, "call-2");
});

test("onIncomingCall ocupado: responde busy sem derrubar a ligação atual", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  ctx.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio", status: "accepted" } };
  ctx.cloud.onIncomingCall({ id: "call-atual", from: "uid-dio", fromName: "Dio" });
  master.firebase._db.ref(`rooms/${master.code}/inbox/uid-test/call`).set({ id: "call-nova", from: "uid-dio", fromName: "Dio" });
  ctx.cloud.onIncomingCall({ id: "call-nova", from: "uid-dio", fromName: "Dio" });
  assert.equal(ctx.phone.phone.call.id, "call-atual");
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/calls/call-nova/status`), "busy");
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/inbox/uid-test/call`), undefined);
});

test("watchCall busy: quem ligou para de tocar, vê ocupado e limpa", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  let ringStops = 0;
  ctx.phone.ringStop = () => { ringStops++; };
  ctx.cloud.cloudCallStart("uid-dio", "Dio");
  const id = ctx.phone.phone.call.id;
  master.firebase._db.ref(`rooms/${master.code}/calls/${id}/status`).set("busy");
  await flush();
  assert.equal(ctx.phone.phone.call.status, "busy");
  assert.equal(ringStops, 1);
  assert.ok(ctx.calls.notify.some(([m]) => m === "Celular ocupado."));
  ctx.timer.runAll();
  assert.equal(ctx.phone.phone.call, null);
});

test("onIncomingCall: receptor também tem timeout de 45 s se quem ligou sumir", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  ctx.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio", status: "accepted" } };
  ctx.cloud.onIncomingCall({ id: "call-sem-caller", from: "uid-dio", fromName: "Dio" });
  assert.ok(ctx.timer.queue.some((t) => t.ms === CALL_RING_TIMEOUT_MS));
  ctx.timer.runAll();
  assert.equal(ctx.phone.phone.call, null);
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/calls/call-sem-caller/status`), "ended");
});

test("chamada nos dois sentidos: ringStart é disparado em quem recebe", async () => {
  const master = await makeMasterCtx();
  const a = await makePlayerCtx(master, "Jotaro");
  const b = await makePlayerCtx(master, "Dio");
  b.cloud.uid = "uid-dio";
  a.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio", status: "accepted" } };
  b.phone.phone.data.contacts = { "11911112222": { name: "Jotaro", uid: "uid-test", status: "accepted" } };
  const rings = { a: [], b: [] };
  a.phone.ringStart = (opts) => rings.a.push(opts);
  b.phone.ringStart = (opts) => rings.b.push(opts);

  a.cloud.cloudCallStart("uid-dio", "Dio");
  const first = master.firebase._db.read(`rooms/${master.code}/inbox/uid-dio/call`);
  b.cloud.onIncomingCall(first);
  assert.equal(b.phone.phone.call.role, "callee");
  assert.deepEqual(rings.b, [{ vibrate: true }]);
  b.cloud.cloudCallEnd("rejected");
  await flush();
  assert.equal(a.phone.phone.call, null);

  b.cloud.cloudCallStart("uid-test", "Jotaro");
  const second = master.firebase._db.read(`rooms/${master.code}/inbox/uid-test/call`);
  a.cloud.onIncomingCall(second);
  assert.equal(a.phone.phone.call.role, "callee");
  assert.deepEqual(rings.a.slice(-1), [{ vibrate: true }]);
});

test("onIncomingCall: celular com bateria zerada recusa sozinho", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  ctx.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio", status: "accepted" } };
  ctx.phone.phone.health.battery = 0;
  ctx.cloud.onIncomingCall({ id: "call-9", from: "uid-dio", fromName: "Dio" });
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/calls/call-9/status`), "rejected");
  assert.equal(ctx.phone.phone.call, null);
});

test("cloudCallAccept/cloudCallEnd: aceitar ativa a ligação; encerrar limpa inbox e RTC", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  ctx.phone.phone.data.contacts = { "11922223333": { name: "Dio", uid: "uid-dio", status: "accepted" } };
  ctx.cloud.onIncomingCall({ id: "call-5", from: "uid-dio", fromName: "Dio" });
  ctx.cloud.cloudCallAccept();
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/calls/call-5/status`), "active");
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/inbox/uid-test/call`), undefined);
  // o mestre ativa a ligação: o watchCall dispara o rtcStart
  // (callee) — e a outra ponta precisa ter escrito a oferta.
  master.firebase._db.ref(`rooms/${master.code}/calls/call-5/status`).set("active");
  await flush();
  master.firebase._db.ref(`rooms/${master.code}/calls/call-5/offer`).set(JSON.stringify({ type: "offer", sdp: "fake-offer" }));
  await flush();
  assert.ok(ctx.cloud.getRtc());
  assert.ok(ctx.cloud.getRtc().pc);
  assert.equal(ctx.cloud.getRtc().pc.localDesc.type, "answer");
  assert.equal(JSON.parse(ctx.firebase._db.read(`rooms/${master.code}/calls/call-5/answer`)).type, "answer");
  ctx.cloud.cloudCallEnd("ended");
  assert.equal(ctx.phone.phone.call, null);
  assert.equal(ctx.cloud.getRtc(), null);
  assert.equal(ctx.firebase._db.read(`rooms/${master.code}/calls/call-5/status`), "ended");
});

test("rtcStart (caller): cria oferta, escreve no Firebase e responde à resposta", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  await ctx.cloud.rtcStart("caller", "call-7");
  const rtc = ctx.cloud.getRtc();
  assert.ok(rtc.pc);
  assert.equal(rtc.pc.localDesc.type, "offer");
  const offer = JSON.parse(ctx.firebase._db.read(`rooms/${master.code}/calls/call-7/offer`));
  assert.equal(offer.type, "offer");
  // a outra ponta responde: o caller aplica a resposta e libera o ICE pendente
  master.firebase._db.ref(`rooms/${master.code}/calls/call-7/answer`).set(JSON.stringify({ type: "answer", sdp: "fake-answer" }));
  await flush();
  assert.equal(rtc.pc.remoteDesc.type, "answer");
  assert.equal(rtc.haveRemote, true);
  ctx.cloud.rtcCleanup();
  assert.equal(ctx.cloud.getRtc(), null);
  assert.equal(rtc.pc.closed, true);
});

test("rtcStart sem WebRTC lança; rtcCleanup fecha o peer e para as trilhas", async () => {
  const base = makeCtx();
  const cloud = createCloud({
    state: base.state, geo: base.geo, region: base.region,
    runtime: base.runtime, env: resolveEnv({ search: "" }),
    hooks: { ...base.hooks, RTCPeerConnection: null, navigator: null },
    deps: {}, storage: base.storage,
  });
  await assert.rejects(cloud.rtcStart("caller", "call-x"), /WebRTC indisponível/);
  cloud.rtcCleanup(); // sem rtc: no-op
});

test("watchCall: ligação recusada avisa e limpa; encerrada avisa e limpa", async () => {
  const master = await makeMasterCtx();
  const ctx = await makePlayerCtx(master, "Jotaro");
  ctx.cloud.cloudCallStart("uid-dio", "Dio");
  const id = ctx.phone.phone.call.id;
  master.firebase._db.ref(`rooms/${master.code}/calls/${id}/status`).set("rejected");
  await flush();
  assert.equal(ctx.phone.phone.call, null);
  assert.ok(ctx.calls.notify.some(([m]) => m === "Ligação recusada."));
});

// ---------------------------------------------------------------------------
// Eventos, formulário e boot
// ---------------------------------------------------------------------------

test("bindOnlineEvents: liga os botões da sala; criar sala pelo clique", async () => {
  const ctx = makeCloudCtx({ search: "" });
  await ctx.cloud.authLogin("mestre@test.com", "123456");
  ctx.cloud.bindOnlineEvents();
  ctx.doc.getElementById("btn-room-create").click();
  await flush();
  assert.ok(ctx.cloud.room);
  assert.equal(ctx.cloud.master, true);
  ctx.timer.runAll();
});

test("bindOnlineEvents: copiar link escreve no clipboard e avisa", async () => {
  const ctx = await makeMasterCtx();
  ctx.cloud.bindOnlineEvents();
  ctx.doc.getElementById("btn-room-copy").click();
  await flush();
  assert.equal(ctx.hooks.navigator.clipboard.writes.length, 1);
  assert.match(ctx.hooks.navigator.clipboard.writes[0], new RegExp(`room=${ctx.code}`));
  assert.ok(ctx.calls.notify.some(([m, v]) => m === "Link da sala copiado." && v === "ok"));
});

test("roomLink: link da sala do jogador com o código", async () => {
  const ctx = await makeMasterCtx();
  assert.equal(ctx.cloud.roomLink(), `http://localhost/mapa3d.html?view=players&room=${ctx.code}`);
});

test("mountAuthForm: login por e-mail/senha, Google e reset", async () => {
  const ctx = makeCloudCtx();
  const host = new FakeAuthHost();
  let done = 0;
  ctx.cloud.mountAuthForm(host, () => done++);
  assert.equal(host.dataset.mounted, "1");
  // segunda montagem: no-op
  ctx.cloud.mountAuthForm(host, () => done++);
  host.form.elements.email.value = "a@test.com";
  host.form.elements.password.value = "123456";
  host.form.fire("submit", { preventDefault: () => {} });
  await flush();
  assert.equal(ctx.cloud.uid, "uid-test");
  assert.equal(done, 1);
  assert.equal(host.form.elements.password.value, "");
  // Google
  host.buttons.google.click();
  await flush();
  assert.equal(ctx.cloud.uid, "uid-google");
  // reset sem e-mail: pede o e-mail
  host.form.elements.email.value = "";
  host.buttons.reset.click();
  await flush();
  assert.equal(host.err.textContent, "Digite seu e-mail acima e clique de novo.");
  // reset com e-mail: ok
  host.form.elements.email.value = "a@test.com";
  host.buttons.reset.click();
  await flush();
  assert.equal(host.err.textContent, "Enviamos um e-mail para você redefinir a senha.");
  assert.deepEqual(ctx.firebase._auth.resetEmails, ["a@test.com"]);
});

test("mountAuthForm: erro de login mostra a mensagem traduzida", async () => {
  const ctx = makeCloudCtx();
  const host = new FakeAuthHost();
  ctx.cloud.mountAuthForm(host, () => {});
  host.form.elements.email.value = "invalido";
  host.form.elements.password.value = "123456";
  // o fake aceita qualquer e-mail; força o erro trocando o login
  const orig = ctx.firebase._auth.signInWithEmailAndPassword.bind(ctx.firebase._auth);
  ctx.firebase._auth.signInWithEmailAndPassword = async () => {
    const e = new Error("x");
    e.code = "auth/invalid-email";
    throw e;
  };
  host.form.fire("submit", { preventDefault: () => {} });
  await flush();
  assert.equal(host.err.textContent, "E-mail inválido.");
  ctx.firebase._auth.signInWithEmailAndPassword = orig;
});

test("cloudPlayerBoot: jogador logado vê o formulário e entra; sessão salva volta sozinha", async () => {
  const master = await makeMasterCtx();
  const ctx = makeCloudCtx({ search: "?view=players&room=" + master.code, firebase: master.firebase });
  ctx.doc.els.set("join-auth", new FakeAuthHost());
  await ctx.cloud.authLogin("jogador@test.com", "123456");
  await flush();
  // sessão salva da mesma conta: entra direto
  ctx.storage.setItem(ONLINE_KEY, JSON.stringify({ room: master.code, name: "Jotaro", uid: "uid-test" }));
  await ctx.cloud.cloudPlayerBoot();
  await flush();
  assert.equal(ctx.cloud.room, master.code);
  assert.equal(ctx.cloud.name, "Jotaro");
  assert.equal(ctx.doc.getElementById("join-screen").hidden, true);
});

test("cloudPlayerBoot: sem Firebase mostra o erro de conexão", async () => {
  const base = makeCtx();
  const cloud = createCloud({
    state: base.state, geo: base.geo, region: base.region,
    runtime: base.runtime, env: resolveEnv({ search: "?view=players&room=ABC123" }),
    hooks: base.hooks, deps: {}, storage: base.storage,
  });
  await cloud.cloudPlayerBoot();
  assert.equal(base.doc.getElementById("join-auth-card").hidden, false);
  assert.match(base.doc.getElementById("join-auth").innerHTML, /Não foi possível conectar ao Firebase/);
});

test("cloudThrottle: mesma chave agrega; chaves diferentes são independentes", async () => {
  const ctx = makeCloudCtx();
  let a = 0, b = 0;
  ctx.cloud.cloudThrottle("a", 1000, () => a++);
  ctx.cloud.cloudThrottle("a", 1000, () => a++);
  ctx.cloud.cloudThrottle("b", 1000, () => b++);
  assert.equal(ctx.timer.queue.length, 2); // só o primeiro de cada chave agenda
  ctx.timer.runAll();
  assert.equal(a, 1); // a segunda chamada só trocou o fn
  assert.equal(b, 1);
});
