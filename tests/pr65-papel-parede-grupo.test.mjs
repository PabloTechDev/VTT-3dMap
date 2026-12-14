/**
 * Xandre — tests/pr65-papel-parede-grupo.test.mjs
 * PR 65: papel de parede com foto do próprio aparelho +
 * adicionar pessoa a grupo existente do LilZap.
 *
 * Grupo: app montado com celular+cloud reais de 4 jogadores
 * sobre um Firebase falso compartilhado (mesmo padrão do
 * PR 36, copiado porque ele não é exportado), dirigindo as
 * telas pelos eventos delegados como o navegador faz.
 * Papel de parede: celular real com FileReader/Image/canvas
 * falsos que gravam tamanho/qualidade (padrão do PR 36).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { createSync } from "../src/camera/sync.js";
import {
  createPhone,
  PHONE_KEY,
  PHONE_WALLPAPER_IMG_MAX,
  sanitizePhoneSettings,
} from "../src/phone/phone.js";
import { createCloud, groupChatId } from "../src/online/cloud.js";
import { makeCtx, FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeCanvas, FakeEl } from "./fakes.mjs";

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
  for (const [key, uid, name] of [["ana", "uid-ana", "Ana"], ["bia", "uid-bia", "Bia"], ["caio", "uid-caio", "Caio"], ["duda", "uid-duda", "Duda"]]) {
    const p = makePlayer(shared, uid, code);
    p.phone.initPhone(); // load local antes do join, como no app real
    await p.cloud.authLogin(`${key}@test.com`, "123456");
    await flush();
    await p.cloud.cloudJoin(code, name);
    await flush();
    p.name = name;
    players[key] = p;
  }
  // Agendas: Bia conhece Ana, Caio e Duda (Duda pendente);
  // Ana e Caio só conhecem Bia; Duda conhece Bia.
  const num = (p) => p.cloud.number;
  players.ana.phone.phone.data.contacts = { [num(players.bia)]: { name: "Bia", uid: "uid-bia", status: "accepted" } };
  players.bia.phone.phone.data.contacts = {
    [num(players.ana)]: { name: "Ana", uid: "uid-ana", status: "accepted" },
    [num(players.caio)]: { name: "Caio", uid: "uid-caio", status: "accepted" },
    [num(players.duda)]: { name: "Duda", uid: "uid-duda", status: "pending" },
  };
  players.caio.phone.phone.data.contacts = {
    [num(players.bia)]: { name: "Bia", uid: "uid-bia", status: "accepted" },
  };
  players.duda.phone.phone.data.contacts = {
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


// ---------------------------------------------------------------------------
// Papel de parede próprio
// ---------------------------------------------------------------------------

class RecordingCanvas extends FakeCanvas {
  toDataURL(type, quality) {
    this.lastType = type;
    this.lastQuality = quality;
    return `data:image/jpeg;base64,${this.width}x${this.height}`;
  }
}
class HugeCanvas extends FakeCanvas {
  toDataURL() {
    return `data:image/jpeg;base64,${"A".repeat(this.width * 600)}`;
  }
}
class FakeImage {
  static w = 1440;
  static h = 2560;
  constructor() {
    this.width = FakeImage.w;
    this.height = FakeImage.h;
    this.naturalWidth = this.width;
    this.naturalHeight = this.height;
  }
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

function makeWallpaperPhone({ canvasClass = RecordingCanvas } = {}) {
  const base = makeCtx();
  const storage = createMemoryStorage();
  const canvases = [];
  const hooks = {
    ...base.hooks,
    createCanvas: () => { const c = new canvasClass(800, 600); canvases.push(c); return c; },
    FileReader: FakeFileReader,
    Image: FakeImage,
  };
  const phone = createPhone({ state: base.state, runtime: base.runtime, env: null, hooks, storage });
  return { ...base, phone, storage, canvases, hooks };
}
const actTarget = (act, dataset = {}) => {
  const el = { dataset: { act, ...dataset }, closest: () => null, classList: { contains: () => false } };
  return { closest: (sel) => (sel === "[data-act]" ? el : null), classList: { contains: () => false } };
};

test("papel próprio: sanitize só aceita foto bem-formada dentro do teto", () => {
  const img = "data:image/jpeg;base64,QUJD";
  assert.deepEqual(sanitizePhoneSettings({ brightness: 1, wallpaper: "preto" }),
    { brightness: 1, wallpaper: "preto" }, "save antigo idêntico, sem campo novo");
  assert.equal(sanitizePhoneSettings({ wallpaper: "proprio", wallpaperImage: img }).wallpaper, "proprio");
  assert.equal(sanitizePhoneSettings({ wallpaper: "proprio" }).wallpaper, "preto", "sem foto volta ao preto");
  assert.equal(sanitizePhoneSettings({ wallpaper: "proprio", wallpaperImage: "https://x/y.jpg" }).wallpaper, "preto");
  const huge = `data:image/jpeg;base64,${"A".repeat(PHONE_WALLPAPER_IMG_MAX)}`;
  const s = sanitizePhoneSettings({ wallpaper: "proprio", wallpaperImage: huge, ajusteFuturo: 1 });
  assert.equal(s.wallpaper, "preto");
  assert.equal(s.wallpaperImage, undefined, "foto acima do teto sai");
  assert.equal(s.ajusteFuturo, 1, "chave desconhecida preservada");
  // Cor escolhida guarda a foto para reselecionar depois.
  const cor = sanitizePhoneSettings({ wallpaper: "branco", wallpaperImage: img });
  assert.equal(cor.wallpaper, "branco");
  assert.equal(cor.wallpaperImage, img);
});

test("papel próprio: importar mostra prévia, confirmar aplica e persiste sem tocar nos dados", async () => {
  FakeImage.w = 1440; FakeImage.h = 2560;
  const { phone, doc, storage, canvases } = makeWallpaperPhone();
  phone.phoneLoad();
  phone.phone.open = true;
  phone.initPhone();
  phone.phone.data.contacts = { "11911112222": { name: "Bia", uid: "uid-bia", status: "accepted" } };
  phone.phone.data.gallery = ["data:image/jpeg;base64,foto-antiga"];
  phone.phone.data.notes = "não apagar";
  phone.phoneGo("set");
  let html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /Usar foto do meu aparelho/);
  assert.match(html, /id="ph-wallpaper-file"/);
  assert.match(html, /accept="image\/\*"/);
  // Escolhe o arquivo como o navegador: evento change no input.
  const input = { id: "ph-wallpaper-file", value: "x", files: [{ type: "image/jpeg", size: 999, _data: "data:image/jpeg;base64,grande" }] };
  doc.getElementById("ph-view").fire("change", { target: input });
  await flush();
  assert.equal(input.value, "", "input limpo para reimportar o mesmo arquivo");
  assert.equal(canvases.at(-1).height, 720, "maior lado reduzido para 720");
  assert.equal(canvases.at(-1).lastQuality, 0.72);
  html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /Prévia do papel de parede/);
  assert.match(html, /Usar esta foto/);
  assert.equal(phone.phone.data.settings.wallpaper, "preto", "prévia ainda não aplica");
  // Confirma.
  doc.getElementById("ph-view").fire("click", { target: actTarget("wallpaper-apply") });
  assert.equal(phone.phone.data.settings.wallpaper, "proprio");
  assert.match(phone.phone.data.settings.wallpaperImage, /^data:image\/jpeg;base64,405x720/);
  assert.equal(doc.getElementById("ph-screen").dataset.wallpaper, "proprio");
  assert.match(doc.getElementById("ph-screen").style["--ph-wall-img"], /^url\("data:image\/jpeg/);
  const saved = JSON.parse(storage.getItem(PHONE_KEY));
  assert.equal(saved.settings.wallpaper, "proprio");
  assert.deepEqual(saved.contacts, { "11911112222": { name: "Bia", uid: "uid-bia", status: "accepted" } });
  assert.deepEqual(saved.gallery, ["data:image/jpeg;base64,foto-antiga"]);
  assert.equal(saved.notes, "não apagar");
  // Home marca a vista; voltar ao preto guarda a foto; reseleciona.
  phone.phoneGo("home");
  assert.equal(doc.getElementById("ph-screen").dataset.view, "home");
  phone.phoneGo("set");
  assert.match(doc.getElementById("ph-view").innerHTML, /Minha foto/);
  assert.match(doc.getElementById("ph-view").innerHTML, /Remover foto própria/);
  doc.getElementById("ph-view").fire("click", { target: actTarget("set-wallpaper", { wallpaper: "preto" }) });
  assert.equal(phone.phone.data.settings.wallpaper, "preto");
  assert.ok(phone.phone.data.settings.wallpaperImage, "foto guardada ao voltar à cor");
  assert.equal(doc.getElementById("ph-screen").style["--ph-wall-img"], "none");
  doc.getElementById("ph-view").fire("click", { target: actTarget("set-wallpaper", { wallpaper: "proprio" }) });
  assert.equal(phone.phone.data.settings.wallpaper, "proprio");
  // Remover apaga a foto e volta ao preto.
  doc.getElementById("ph-view").fire("click", { target: actTarget("wallpaper-remove") });
  assert.equal(phone.phone.data.settings.wallpaper, "preto");
  assert.equal(phone.phone.data.settings.wallpaperImage, undefined);
  assert.doesNotMatch(doc.getElementById("ph-view").innerHTML, /Minha foto/);
  // Reload lê o save e reaplica.
  const again = makeWallpaperPhone();
  again.storage.setItem(PHONE_KEY, storage.getItem(PHONE_KEY));
  again.phone.phoneLoad();
  assert.equal(again.phone.phone.data.settings.wallpaper, "preto");
  assert.deepEqual(again.phone.phone.data.contacts, saved.contacts);
});

test("papel próprio: foto enorme desce em degraus até caber no teto; inválida avisa e não muda nada", async () => {
  FakeImage.w = 2000; FakeImage.h = 1000;
  const { phone, canvases, calls } = makeWallpaperPhone({ canvasClass: HugeCanvas });
  phone.phoneLoad();
  const ok = await phone.phoneImportWallpaper({ type: "image/png", size: 10, _data: "data:image/png;base64,grande" });
  assert.equal(ok, true);
  assert.deepEqual(canvases.map((c) => c.width), [720, 600, 480], "degraus até caber");
  assert.ok(phone.phone.wallpaperPreview.length <= PHONE_WALLPAPER_IMG_MAX);
  phone.phoneCancelWallpaperPreview();
  assert.equal(phone.phone.wallpaperPreview, null);
  assert.equal(phone.phone.data.settings.wallpaper, "preto");
  assert.equal(await phone.phoneImportWallpaper({ type: "application/pdf", size: 10, _data: "data:application/pdf;base64,x" }), false);
  assert.equal(await phone.phoneImportWallpaper({ type: "image/png", size: 10, _data: "data:image/png;base64,invalida" }), false);
  assert.equal(phone.phone.wallpaperPreview, null);
  assert.equal(phone.phone.data.settings.wallpaper, "preto");
  assert.ok(calls.notify.length >= 2, "erro real avisado");
});

// ---------------------------------------------------------------------------
// Adicionar pessoa ao grupo (app montado, 4 jogadores)
// ---------------------------------------------------------------------------

test("grupo: adicionar terceiro preserva histórico de quem já estava e não vaza para quem entra", async () => {
  const { shared, code, ana, bia, caio, duda } = await makeTable();
  const gid2 = await bia.phone.phoneCreateGroup("Turma", [{ uid: "uid-ana", number: ana.cloud.number }]);
  await flush();
  assert.equal(gid2, "g_uid-ana_uid-bia");
  bia.phone.phone.open = true;
  bia.phone.phoneGo("groupchat", gid2);
  bia.phone.phoneSendMessage("segredo antes do Caio");
  ana.phone.phone.open = true;
  ana.phone.phoneGo("groupchat", gid2);
  ana.phone.phoneSendMessage("só nós duas por enquanto");
  await flush();
  assert.ok(ana.phone.groupMessages(gid2).some((m) => m.text === "segredo antes do Caio"));

  // Ana (não é a criadora, mas é membro) tenta adicionar o Caio,
  // que NÃO é contato aceito dela: recusado, grupo intacto.
  assert.equal(await ana.phone.phoneAddToGroup(gid2, { uid: "uid-caio", number: caio.cloud.number }), null);
  assert.ok(ana.phone.phone.data.groups[gid2]);
  assert.equal(ana.phone.phone.data.groups["g_uid-ana_uid-bia_uid-caio"], undefined);

  // Bia adiciona pela tela: botão no grupo -> lista -> tocar no Caio.
  bia.phone.phoneGo("groupchat", gid2);
  assert.match(bia.doc.getElementById("ph-view").innerHTML, /data-act="add-to-group"/);
  assert.match(bia.doc.getElementById("ph-view").innerHTML, /Adicionar pessoa/);
  bia.doc.getElementById("ph-view").fire("click", { target: clickTarget({ "[data-act]": { dataset: { act: "add-to-group" } } }) });
  assert.equal(bia.phone.phone.view, "groupadd");
  let html = bia.doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes('data-uid="uid-caio"'), "contato aceito fora do grupo aparece");
  assert.ok(!html.includes('data-uid="uid-duda"'), "contato pendente não aparece");
  assert.ok(!html.includes('data-uid="uid-ana"'), "quem já está no grupo não aparece");
  assert.match(html, /sem ver as mensagens anteriores/);
  bia.doc.getElementById("ph-view").fire("click", {
    target: clickTarget({ "[data-act]": { dataset: { act: "add-person", uid: "uid-caio", number: caio.cloud.number } } }),
  });
  await flush();
  const gid3 = "g_uid-ana_uid-bia_uid-caio";
  assert.equal(bia.phone.phone.view, "groupchat");
  assert.equal(bia.phone.phone.arg, gid3);
  assert.equal(bia.phone.phone.data.groups[gid2], undefined, "entrada antiga trocada, sem duplicar");
  assert.deepEqual(bia.phone.phone.data.groups[gid3].prevGids, [gid2]);
  assert.equal(bia.phone.phone.data.groups[gid3].createdBy, "uid-bia");
  assert.equal(bia.phone.phone.data.groups[gid3].members.length, 3);
  const biaTexts = bia.phone.groupMessages(gid3).map((m) => m.text);
  assert.ok(biaTexts.includes("segredo antes do Caio"), "histórico preservado para quem adicionou");
  assert.ok(biaTexts.includes("Uma pessoa foi adicionada ao grupo."));

  // Ana: entrada trocada (sem duplicar), histórico inteiro, tela levada ao gid novo.
  assert.equal(ana.phone.phone.data.groups[gid2], undefined);
  assert.ok(ana.phone.phone.data.groups[gid3]);
  assert.equal(ana.phone.phone.arg, gid3, "tela aberta acompanhou a migração");
  assert.ok(ana.phone.groupMessages(gid3).some((m) => m.text === "segredo antes do Caio"));
  const anaInvite = shared.db.read(`rooms/${code}/inbox/uid-ana/groups/${gid3}`);
  assert.equal(anaInvite.replaces, gid2);
  assert.deepEqual(anaInvite.prevGids, [gid2]);

  // Caio: grupo aparece, sem histórico anterior e sem prevGids no convite.
  assert.ok(caio.phone.phone.data.groups[gid3], "grupo aparece no celular de quem entrou");
  assert.equal(caio.phone.phone.data.groups[gid3].prevGids, undefined);
  const caioTexts = caio.phone.groupMessages(gid3).map((m) => m.text);
  assert.deepEqual(caioTexts, ["Uma pessoa foi adicionada ao grupo."], "não vê conversa anterior");
  const caioInvite = shared.db.read(`rooms/${code}/inbox/uid-caio/groups/${gid3}`);
  assert.equal(caioInvite.prevGids, undefined);
  assert.equal(caioInvite.replaces, undefined);
  // Mensagens antigas continuam no nó antigo, intactas.
  const oldStored = Object.values(shared.db.read(`rooms/${code}/chats/${gid2}`) || {});
  assert.equal(oldStored.length, 2);

  // Quem entrou conversa com todos; todos recebem no gid novo.
  caio.phone.phone.open = true;
  caio.phone.phoneGo("groupchat", gid3);
  caio.phone.phoneSendMessage("cheguei agora!");
  await flush();
  for (const p of [ana, bia]) {
    assert.ok(p.phone.groupMessages(gid3).some((m) => m.text === "cheguei agora!"));
  }
  ana.phone.phoneSendMessage("bem-vindo, Caio");
  await flush();
  assert.ok(caio.phone.groupMessages(gid3).some((m) => m.text === "bem-vindo, Caio"));
  caio.phone.phoneGo("zap");
  assert.ok(caio.doc.getElementById("ph-view").innerHTML.includes("Turma"), "grupo na lista do LilZap dele");

  // Duplicado não duplica; pendente e NPC são recusados.
  assert.equal(await bia.phone.phoneAddToGroup(gid3, { uid: "uid-caio", number: caio.cloud.number }), null);
  assert.equal(await bia.phone.phoneAddToGroup(gid3, { uid: "uid-duda", number: duda.cloud.number }), null,
    "contato pendente não entra");
  const npcNumber = "11955550101";
  const npcUid = `npc~uid-mestre~${npcNumber}`;
  bia.phone.phone.data.contacts[npcNumber] = { name: "NPC do mestre", uid: npcUid, status: "accepted" };
  bia.phone.phoneGo("groupadd", gid3);
  assert.ok(!bia.doc.getElementById("ph-view").innerHTML.includes(npcUid), "NPC fora da lista");
  assert.equal(await bia.phone.phoneAddToGroup(gid3, { uid: npcUid, number: npcNumber }), null, "NPC recusado");
  assert.equal(await bia.cloud.cloudAddToGroup(gid3, { uid: npcUid, number: npcNumber }), null,
    "cloud também recusa NPC");
  assert.equal(bia.phone.phone.data.groups[gid3].members.length, 3, "nada mudou nas recusas");

  // Segunda adição (Duda aceita): cadeia de históricos por pessoa.
  bia.phone.phone.data.contacts[duda.cloud.number].status = "accepted";
  const gid4 = await bia.phone.phoneAddToGroup(gid3, { uid: "uid-duda", number: duda.cloud.number });
  await flush();
  assert.equal(gid4, "g_uid-ana_uid-bia_uid-caio_uid-duda");
  assert.deepEqual(bia.phone.phone.data.groups[gid4].prevGids, [gid2, gid3]);
  assert.ok(bia.phone.groupMessages(gid4).some((m) => m.text === "segredo antes do Caio"));
  assert.ok(ana.phone.groupMessages(gid4).some((m) => m.text === "segredo antes do Caio"));
  assert.equal(ana.phone.phone.data.groups[gid3], undefined, "sem duplicar na segunda migração");
  const caioTexts4 = caio.phone.groupMessages(gid4).map((m) => m.text);
  assert.ok(caioTexts4.includes("cheguei agora!"), "Caio mantém o que viveu");
  assert.ok(!caioTexts4.includes("segredo antes do Caio"), "Caio continua sem ver o anterior a ele");
  const dudaTexts = duda.phone.groupMessages(gid4).map((m) => m.text);
  assert.deepEqual(dudaTexts, ["Uma pessoa foi adicionada ao grupo."]);
  duda.phone.phone.open = true;
  duda.phone.phoneGo("groupchat", gid4);
  duda.phone.phoneSendMessage("oi, turma toda!");
  await flush();
  for (const p of [ana, bia, caio]) {
    assert.ok(p.phone.groupMessages(gid4).some((m) => m.text === "oi, turma toda!"));
  }

  // Convite forjado com prevGids de conversa alheia é filtrado.
  await shared.db.ref(`rooms/${code}/inbox/uid-duda/groups/${gid4}`).set({
    name: "Turma",
    members: duda.phone.phone.data.groups[gid4].members,
    createdBy: "uid-bia",
    t: Date.now() + 100000,
    prevGids: [gid2],
    replaces: gid2,
  });
  await flush();
  assert.equal(duda.phone.phone.data.groups[gid4].prevGids, undefined, "prev alheio não entra");
  assert.ok(!duda.phone.groupMessages(gid4).some((m) => m.text === "segredo antes do Caio"));

  // Papel de parede online: só no phoneData da dona.
  ana.phone.phone.wallpaperPreview = "data:image/jpeg;base64,QUJD";
  assert.equal(ana.phone.phoneApplyWallpaperPreview(), true);
  await flush();
  const pdAna = shared.db.read(`rooms/${code}/phoneData/uid-ana`);
  assert.equal(pdAna.settings.wallpaper, "proprio");
  assert.equal(pdAna.settings.wallpaperImage, "data:image/jpeg;base64,QUJD");
  assert.ok(pdAna.contacts[bia.cloud.number], "contatos preservados no save");
  assert.ok(pdAna.groups[gid4], "grupos preservados no save");
  const pdBia = shared.db.read(`rooms/${code}/phoneData/uid-bia`);
  assert.notEqual(pdBia && pdBia.settings && pdBia.settings.wallpaper, "proprio",
    "papel de parede alheio não vaza para outro celular");

  // Reload da Ana (sessão nova, mesmo uid): grupo, histórico e
  // papel de parede voltam do phoneData, sem duplicar grupo.
  const ana2 = makePlayer(shared, "uid-ana", code);
  ana2.phone.initPhone();
  await ana2.cloud.authLogin("ana@test.com", "123456");
  await flush();
  await ana2.cloud.cloudJoin(code, "Ana");
  await flush();
  assert.ok(ana2.phone.phone.data.groups[gid4], "grupo restaurado");
  assert.equal(ana2.phone.phone.data.groups[gid3], undefined);
  assert.equal(ana2.phone.phone.data.groups[gid2], undefined);
  assert.ok(ana2.phone.groupMessages(gid4).some((m) => m.text === "segredo antes do Caio"),
    "histórico antigo volta ao reentrar");
  assert.ok(ana2.phone.groupMessages(gid4).some((m) => m.text === "oi, turma toda!"));
  assert.equal(ana2.phone.phone.data.settings.wallpaper, "proprio");
  assert.equal(ana2.phone.phone.data.settings.wallpaperImage, "data:image/jpeg;base64,QUJD");
});

test("fiação: app real (createApp) liga addToGroup do celular no cloud real", async () => {
  FakeBroadcastChannel.reset();
  const shared = makeSharedFirebase();
  const firebase = shared.forUid("uid-ana");
  await shared.db.ref("rooms/ABC123/meta").set({ master: "uid-mestre", created: 1 });
  const doc = new FakeDocument();
  doc.els.set("auth-host", new FakeAuthHost());
  doc.els.set("join-auth", new FakeAuthHost());
  const app = createApp({
    document: doc,
    window: new FakeWindow(),
    location: { href: "http://localhost/mapa3d.html?view=players&room=ABC123", search: "?view=players&room=ABC123" },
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
  assert.equal(app.hooks.cloud, app.cloud);
  for (const fn of ["createGroup", "listenGroup", "sendGroupChat", "addToGroup"]) {
    assert.equal(typeof app.cloud[fn], "function", `cloud.${fn} sem provedor`);
  }
  for (const fn of ["phoneAddToGroup", "phoneImportWallpaper", "phoneApplyWallpaperPreview", "phoneRemoveWallpaperImage"]) {
    assert.equal(typeof app.phone[fn], "function", `phone.${fn} sem provedor`);
  }
});

test("CSS PR65: papel próprio só na home e alvos de 44px", () => {
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(css, /\[data-wallpaper="proprio"\]\[data-view="home"\][^{]*\{[^}]*var\(--ph-wall-img/);
  assert.match(css, /\[data-wallpaper="proprio"\]\[data-view="home"\][^{]*\{[^}]*background-size:\s*cover/);
  assert.match(css, /\.ph-group-add-btn\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.ph-group-add-row\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.ph-wall-preview \.ph-btn\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.ph-wall-remove\s*\{[^}]*min-height:\s*44px/);
});
