/**
 * Xandre — tests/pr33-persistence.test.mjs
 * PR 33 (persistência das campanhas por conta — Firebase)
 *
 * O estado da campanha já subia para `rooms/{código}/state`
 * a cada salvamento do mestre na sala, mas ninguém o
 * restaurava: abrir num navegador novo transmitia o estado
 * local (vazio/herdado) por cima da nuvem. Estes testes
 * cobrem a regra de conflito, o rastreio de origem/idade do
 * save local e o caminho real de restauração pelo
 * `createApp` (entrypoint de produção, sem fake injetando a
 * fiação sob teste) com um Firebase falso mínimo.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/main.js";
import { createStore, createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { decideCampaignRestore } from "../src/online/cloud.js";
import { createCampaigns } from "../src/portal/campaigns.js";
import { makeCtx, FakeDocument, FakeWindow, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

// ---------------------------------------------------------------------------
// Firebase falso mínimo (auth já logado + árvore em memória)
// ---------------------------------------------------------------------------

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

class FakeDb {
  constructor(data = {}) {
    this.data = data;
    this.failOncePaths = new Set();
    this.writes = [];
  }
  ref(path) {
    const db = this;
    const parts = path.split("/").filter(Boolean);
    const node = (create = false) => {
      let n = db.data;
      for (const p of parts) {
        if (n[p] === undefined) {
          if (!create) return undefined;
          n[p] = {};
        }
        n = n[p];
      }
      return n;
    };
    return {
      key: parts[parts.length - 1] || null,
      async once() {
        if (db.failOncePaths.has(path)) throw new Error("rede caiu (fake)");
        const v = clone(node());
        return { exists: () => v !== undefined && v !== null, val: () => (v === undefined ? null : v) };
      },
      async set(v) {
        db.writes.push(path);
        const parentParts = parts.slice(0, -1);
        let n = db.data;
        for (const p of parentParts) n = n[p] || (n[p] = {});
        n[parts[parts.length - 1]] = clone(v);
      },
      async update(obj) {
        db.writes.push(path);
        Object.assign(node(true), clone(obj));
      },
      async remove() {
        const parentParts = parts.slice(0, -1);
        let n = db.data;
        for (const p of parentParts) n = n && n[p];
        if (n) delete n[parts[parts.length - 1]];
      },
      on(ev, fn) {
        if (ev === "value") {
          const v = clone(node());
          fn({ key: parts[parts.length - 1], exists: () => v != null, val: () => (v === undefined ? null : v) });
        }
        return fn;
      },
      off() {},
      onDisconnect() { return { set: async () => {} }; },
      push(v) {
        const key = "push1";
        if (v !== undefined) db.ref(`${path}/${key}`).set(v);
        return { key };
      },
    };
  }
}

function makeFakeFirebase(db, uid = "uid-mestre") {
  const user = { uid, email: "mestre@test.com", displayName: "Mestre", isAnonymous: false };
  const auth = {
    currentUser: user,
    async setPersistence() {},
    onAuthStateChanged(cb) {
      queueMicrotask(() => cb(user));
      return () => {};
    },
    async signOut() {},
  };
  const authFn = () => auth;
  authFn.Auth = { Persistence: { LOCAL: "local" } };
  authFn.GoogleAuthProvider = class {};
  return {
    apps: [],
    initializeApp() { this.apps.push({}); },
    auth: authFn,
    database: () => db,
  };
}

const FAKE_CFG = { apiKey: "test-api-key", databaseURL: "https://test-project.firebaseio.com" };
const CODE = "ABC123";
const IMG = "data:image/png;base64,iVBORw0KGgo=";

function campaignPayload({ savedAt, tokenName = "Jotaro", image = "@img:tok-1" } = {}) {
  return {
    version: 3,
    savedAt,
    grid: { cols: 285, rows: 335, cellMeters: 15 },
    tokens: [token("tok-1", { name: tokenName, image })],
    pins: [],
    drawings: [
      { id: "obj-casa", type: "hut", cx: -46.62, cy: -23.65, hx: 4, hy: 3, rot: 0, height: 4.5, color: "#8a5a33" },
    ],
    exploredRLE: [[0, 10]],
    settings: { viewMode: "player", lightPreset: "night", playerCam: null },
  };
}

function makeApp({ search = `?room=${CODE}`, storage = createMemoryStorage(), db = new FakeDb() } = {}) {
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const timers = [];
  const app = createApp({
    document: doc,
    window: win,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    storage,
    search,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null,
    setInterval: () => 1,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    requestAnimationFrame: () => 1,
    now: () => 1000,
    registerDomContentLoaded: false,
    firebaseConfig: FAKE_CFG,
    firebaseGlobal: makeFakeFirebase(db),
    hooks: { warn: () => {} },
  });
  const runTimers = () => { while (timers.length) timers.shift().fn(); };
  return { app, storage, db, runTimers };
}

function seedCloud(db, payload, { images = { "tok-1": IMG } } = {}) {
  db.data.rooms = {
    [CODE]: {
      meta: { master: "uid-mestre", created: 1, name: "Campanha teste" },
      state: { json: JSON.stringify(payload), camMode: "free", n: Date.parse(payload.savedAt) },
      images,
      players: {},
      phones: {},
    },
  };
}

// ---------------------------------------------------------------------------
// Regra de conflito (pura)
// ---------------------------------------------------------------------------

test("decideCampaignRestore: matriz da regra de conflito", () => {
  const T = 1_000_000;
  assert.equal(decideCampaignRestore({ hasCloudState: false }), "seed");
  assert.equal(decideCampaignRestore({ hasCloudState: true, cloudSavedAt: T, localSavedAt: 0, loadedFrom: "empty" }), "cloud");
  assert.equal(decideCampaignRestore({ hasCloudState: true, cloudSavedAt: T, localSavedAt: T + 999, loadedFrom: "base" }), "cloud");
  assert.equal(decideCampaignRestore({ hasCloudState: true, cloudSavedAt: T, localSavedAt: T + 999, loadedFrom: "local" }), "cloud");
  assert.equal(decideCampaignRestore({ hasCloudState: true, cloudSavedAt: T, localSavedAt: T + 1, loadedFrom: "room" }), "local");
  assert.equal(decideCampaignRestore({ hasCloudState: true, cloudSavedAt: T, localSavedAt: T, loadedFrom: "room" }), "cloud");
  assert.equal(decideCampaignRestore({ hasCloudState: true, cloudSavedAt: T, localSavedAt: T - 1, loadedFrom: "room" }), "cloud");
  assert.equal(
    decideCampaignRestore({ hasCloudState: true, cloudSavedAt: T, localSavedAt: T - 1, loadedFrom: "empty", localEditedAfterBlock: true }),
    "local",
  );
});

// ---------------------------------------------------------------------------
// Store: origem e idade do save local
// ---------------------------------------------------------------------------

function makeStore({ search = `?room=${CODE}`, storage = createMemoryStorage() } = {}) {
  const base = makeCtx();
  const env = resolveEnv({ search, firebaseConfig: FAKE_CFG, firebaseGlobal: {} });
  const store = createStore({
    state: base.state, geo: base.geo, region: base.region,
    deps: { sanitizeObject: (d) => d, isVehicle: () => false, maxObjects: 800 },
    storage, env, hooks: { notify: () => {}, onBroadcast: () => {}, saveInfoEl: null },
  });
  return { store, storage, env, state: base.state };
}

test("store: loadedFrom/lastSavedAt distinguem save da campanha, fallback e vazio", () => {
  const savedAt = "2026-12-10T20:00:00.000Z";
  const payload = JSON.stringify(campaignPayload({ savedAt, image: "" }));

  const room = makeStore();
  room.storage.setItem(room.env.storageKey, payload);
  room.store.loadInitialState();
  assert.equal(room.store.loadedFrom, "room");
  assert.equal(room.store.lastSavedAt, Date.parse(savedAt));

  const base = makeStore();
  base.storage.setItem(base.env.baseStorageKey, payload);
  base.store.loadInitialState();
  assert.equal(base.store.loadedFrom, "base");

  const empty = makeStore();
  empty.store.loadInitialState();
  assert.equal(empty.store.loadedFrom, "empty");
  assert.equal(empty.store.lastSavedAt, 0);
  empty.store.persistState();
  assert.ok(empty.store.lastSavedAt > 0);
});

// ---------------------------------------------------------------------------
// Integração pelo app real (createApp)
// ---------------------------------------------------------------------------

test("restaura a campanha da nuvem num navegador sem nada salvo (estruturas, token, retrato, configurações)", async () => {
  const db = new FakeDb();
  seedCloud(db, campaignPayload({ savedAt: "2026-12-10T20:00:00.000Z" }));
  const { app, storage, runTimers } = makeApp({ db });
  app.store.loadInitialState();
  assert.equal(app.store.loadedFrom, "empty");
  assert.equal(app.state.drawings.length, 0);

  await app.cloud.cloudResumeRoom();
  runTimers();

  assert.equal(app.cloud.room, CODE);
  assert.equal(app.cloud.master, true);
  assert.equal(app.cloud.restoredFromCloud, true);
  assert.equal(app.state.drawings.length, 1);
  assert.equal(app.state.drawings[0].id, "obj-casa");
  assert.equal(app.state.tokens[0].name, "Jotaro");
  assert.equal(app.state.tokens[0].image, IMG); // @img: reidratado
  assert.equal(app.state.lightPreset, "night");
  assert.equal(app.state.viewMode, "gm"); // abre como mestre, não na prévia
  assert.equal(app.store.loadedFrom, "cloud");
  // Cache local gravado: próximo boot já nasce com a campanha.
  const cache = JSON.parse(storage.getItem(app.store.storageKey));
  assert.equal(cache.drawings.length, 1);
  // E a nuvem NÃO foi sobrescrita com estado vazio.
  const cloudState = JSON.parse(db.data.rooms[CODE].state.json);
  assert.equal(cloudState.drawings.length, 1);
  assert.equal(cloudState.tokens[0].image, "@img:tok-1");
});

test("edições locais mais novas no save da campanha vencem a nuvem (offline)", async () => {
  const db = new FakeDb();
  seedCloud(db, campaignPayload({ savedAt: "2026-12-10T20:00:00.000Z", tokenName: "Nuvem" }));
  const storage = createMemoryStorage();
  const local = campaignPayload({ savedAt: "2026-12-11T09:00:00.000Z", tokenName: "Local", image: "" });
  storage.setItem(`jojo_vtt_fontes_ipiranga_v2_${CODE}`, JSON.stringify(local));
  const { app, runTimers } = makeApp({ db, storage });
  app.store.loadInitialState();
  assert.equal(app.store.loadedFrom, "room");

  await app.cloud.cloudResumeRoom();
  runTimers();

  assert.equal(app.cloud.restoredFromCloud, false);
  assert.equal(app.state.tokens[0].name, "Local");
  const cloudState = JSON.parse(db.data.rooms[CODE].state.json);
  assert.equal(cloudState.tokens[0].name, "Local"); // local subiu
});

test("nuvem mais nova que o save local da campanha restaura por cima", async () => {
  const db = new FakeDb();
  seedCloud(db, campaignPayload({ savedAt: "2026-12-11T09:00:00.000Z", tokenName: "Nuvem" }));
  const storage = createMemoryStorage();
  const local = campaignPayload({ savedAt: "2026-12-10T20:00:00.000Z", tokenName: "Local", image: "" });
  storage.setItem(`jojo_vtt_fontes_ipiranga_v2_${CODE}`, JSON.stringify(local));
  const { app, runTimers } = makeApp({ db, storage });
  app.store.loadInitialState();

  await app.cloud.cloudResumeRoom();
  runTimers();

  assert.equal(app.cloud.restoredFromCloud, true);
  assert.equal(app.state.tokens[0].name, "Nuvem");
});

test("campanha sem estado na nuvem semeia a nuvem com o estado local (comportamento atual)", async () => {
  const db = new FakeDb({ rooms: { [CODE]: { meta: { master: "uid-mestre", created: 1 }, players: {}, phones: {} } } });
  const storage = createMemoryStorage();
  const local = campaignPayload({ savedAt: "2026-12-11T09:00:00.000Z", tokenName: "Local", image: "" });
  storage.setItem(`jojo_vtt_fontes_ipiranga_v2_${CODE}`, JSON.stringify(local));
  const { app, runTimers } = makeApp({ db, storage });
  app.store.loadInitialState();

  await app.cloud.cloudResumeRoom();
  runTimers();

  assert.equal(app.cloud.stateBlocked, false);
  const cloudState = JSON.parse(db.data.rooms[CODE].state.json);
  assert.equal(cloudState.tokens[0].name, "Local");
  assert.equal(cloudState.drawings.length, 1);
});

test("falha ao restaurar pausa o envio e nunca sobrescreve a nuvem; retentativa destrava", async () => {
  const db = new FakeDb();
  seedCloud(db, campaignPayload({ savedAt: "2026-12-10T20:00:00.000Z" }));
  const before = db.data.rooms[CODE].state.json;
  db.failOncePaths.add(`rooms/${CODE}/state`);
  const { app, runTimers } = makeApp({ db });
  app.store.loadInitialState();

  await app.cloud.cloudResumeRoom();
  runTimers();
  assert.equal(app.cloud.room, CODE);
  assert.equal(app.cloud.stateBlocked, true);
  // Tentar enviar durante o bloqueio não escreve na nuvem.
  app.cloud.cloudSend({ t: "state", payload: app.store.buildSavePayload(), camMode: "free" });
  runTimers();
  assert.equal(db.data.rooms[CODE].state.json, before);

  // Rede voltou: retentar restaura e destrava.
  db.failOncePaths.clear();
  await app.cloud.cloudResumeRoom();
  runTimers();
  assert.equal(app.cloud.stateBlocked, false);
  assert.equal(app.cloud.restoredFromCloud, true);
  assert.equal(app.state.drawings.length, 1);
});

test("estado corrompido na nuvem também bloqueia o envio (não apaga a campanha)", async () => {
  const db = new FakeDb({
    rooms: {
      [CODE]: {
        meta: { master: "uid-mestre", created: 1 },
        state: { json: "{quebrado", camMode: "free", n: 1 },
        players: {}, phones: {},
      },
    },
  });
  const { app, runTimers } = makeApp({ db });
  app.store.loadInitialState();
  await app.cloud.cloudResumeRoom();
  runTimers();
  assert.equal(app.cloud.stateBlocked, true);
  assert.equal(db.data.rooms[CODE].state.json, "{quebrado");
});

test("campanha de outra conta não é retomada nem sobrescrita", async () => {
  const db = new FakeDb();
  seedCloud(db, campaignPayload({ savedAt: "2026-12-10T20:00:00.000Z" }));
  db.data.rooms[CODE].meta.master = "uid-outro";
  const before = db.data.rooms[CODE].state.json;
  const { app, runTimers } = makeApp({ db });
  app.store.loadInitialState();
  await app.cloud.cloudResumeRoom();
  runTimers();
  assert.equal(app.cloud.room, null);
  assert.equal(app.cloud.master, false);
  assert.equal(db.data.rooms[CODE].state.json, before);
});

test("aba do jogador nunca grava o save nem envia estado", async () => {
  const db = new FakeDb();
  seedCloud(db, campaignPayload({ savedAt: "2026-12-10T20:00:00.000Z" }));
  const storage = createMemoryStorage();
  const { app } = makeApp({ search: `?view=players&room=${CODE}`, db, storage });
  app.store.persistState();
  assert.equal(storage.getItem(app.store.storageKey), null);
  app.cloud.cloudSend({ t: "state", payload: app.store.buildSavePayload(), camMode: "free" });
  assert.deepEqual(db.writes, []);
});

test("excluir campanha no portal apaga também o cache local do mapa dela", async () => {
  const storage = createMemoryStorage();
  storage.setItem(`jojo_vtt_fontes_ipiranga_v2_${CODE}`, "{}");
  storage.setItem("jojo_vtt_room_v1", CODE);
  const db = new FakeDb({ rooms: { [CODE]: { meta: { master: "uid-mestre" } } } });
  const state = { user: { uid: "uid-mestre" }, rooms: [{ code: CODE, name: "Teste" }], tab: "campanhas", db };
  const campaigns = createCampaigns({
    state,
    document: new FakeDocument(),
    window: new FakeWindow(),
    storage,
    hooks: { warn: () => {}, toast: () => {}, openForm: async () => ({ c: CODE }), renderShell: () => {}, renderTab: () => {} },
  });
  await campaigns.deleteCampaign(CODE);
  assert.equal(storage.getItem(`jojo_vtt_fontes_ipiranga_v2_${CODE}`), null);
  assert.equal(storage.getItem("jojo_vtt_room_v1"), null);
  assert.equal(db.data.rooms[CODE], undefined);
});

test("editar durante o bloqueio e retentar mantém o local (última escrita vence, mestre presente)", async () => {
  const db = new FakeDb();
  seedCloud(db, campaignPayload({ savedAt: "2026-12-10T20:00:00.000Z", tokenName: "Nuvem" }));
  db.failOncePaths.add(`rooms/${CODE}/state`);
  const { app, runTimers } = makeApp({ db });
  app.store.loadInitialState();
  await app.cloud.cloudResumeRoom();
  runTimers();
  assert.equal(app.cloud.stateBlocked, true);

  // Mestre continua trabalhando localmente durante a falha.
  app.state.tokens = [token("tok-9", { name: "Editado offline" })];
  app.store.persistState();
  runTimers();
  assert.equal(JSON.parse(db.data.rooms[CODE].state.json).tokens[0].name, "Nuvem");

  db.failOncePaths.clear();
  await app.cloud.cloudResumeRoom();
  runTimers();
  assert.equal(app.cloud.stateBlocked, false);
  assert.equal(app.state.tokens[0].name, "Editado offline");
  assert.equal(JSON.parse(db.data.rooms[CODE].state.json).tokens[0].name, "Editado offline");
});
