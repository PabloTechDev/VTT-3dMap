/**
 * Xandre — tests/pr53-icones-e-trava-mestre.test.mjs
 * PR 53 (ícones SVG na landing + trava do link de mestre)
 *
 * Item 1: os cards da landing usavam glifos (▦ ☁ ♟ ⌂ ☎ ⚑)
 * que o celular renderiza como emoji colorido. Agora são
 * SVG inline currentColor; a varredura abaixo prova que
 * nenhum caractere pictográfico sobrou na superfície
 * pública deslogada (index.html + shell do painel).
 *
 * Item 2 (segurança): o papel era decidido só pela URL —
 * sem `view=players`, qualquer aba nascia mestre. Os testes
 * de fiação montam o app REAL (`createApp` + `bootstrap()`,
 * o caminho do DOMContentLoaded) com Firebase falso e
 * provam: dono entra como mestre (com restauração PR 33),
 * outra conta/deslogado/URL manipulada NÃO monta a mesa do
 * mestre, convite de jogador continua, campanha sem dono
 * não é reivindicável pelo link vazado e erro de leitura
 * falha fechado.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { decideMasterAccess } from "../src/online/master-gate.js";
import { FakeDocument, FakeWindow, FakeEl, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// Item 1 — ícones SVG, zero emoji/glifo pictográfico
// ---------------------------------------------------------------------------

// Faixas pictográficas/emoji (setas, dingbats, símbolos
// diversos, apresentação emoji) + os glifos específicos que
// estavam na landing/painel.
const PICTOGRAPHIC =
  /[\u2190-\u21FF\u2300-\u23FF\u2460-\u24FF\u2500-\u257F\u25A0-\u25FF\u2600-\u27BF\u2900-\u297F\u2B00-\u2BFF\uFE0F\uFF0B]|\p{Extended_Pictographic}/u;

test("landing pública: nenhum emoji/glifo pictográfico no index.html", () => {
  const html = read("index.html");
  // ©/®/™ são tipográficos (renderizam como texto, não emoji).
  const bad = [...html].filter((c) => PICTOGRAPHIC.test(c) && !"©®™".includes(c));
  assert.deepEqual([...new Set(bad)], [], `sobraram glifos: ${[...new Set(bad)].join(" ")}`);
});

test("landing: os 6 cards de recursos usam SVG inline currentColor decorativo", () => {
  const html = read("index.html");
  const cards = html.match(/<article class="card"[\s\S]*?<\/article>/g) || [];
  assert.equal(cards.length, 6);
  for (const card of cards) {
    assert.match(card, /<svg class="glyph-icon"[^>]*stroke="currentColor"[^>]*aria-hidden="true"/);
    assert.doesNotMatch(card, /class="glyph"/);
  }
  // Rodapé: seta também virou SVG.
  assert.match(html, /Voltar ao topo <svg class="foot-icon"[^>]*aria-hidden="true"/);
  // CSS dimensiona o SVG (antes era font-size do glifo) e o
  // check dos planos é desenhado, não é mais o caractere ✓.
  const css = read("styles/portal.css");
  assert.match(css, /\.card-art \.glyph-icon \{ width: 96px; height: 96px;/);
  assert.doesNotMatch(css, /content: "✓"/);
});

test("painel (shell.js): mesmos glifos trocados por SVG", () => {
  const shell = read("src/portal/shell.js");
  for (const g of ["＋", "⚑", "♟"]) assert.ok(!shell.includes(g), `glifo ${g} sobrou no shell`);
  assert.equal((shell.match(/class="card-ico-svg"/g) || []).length, 3);
});

// ---------------------------------------------------------------------------
// Item 2 — decisão pura
// ---------------------------------------------------------------------------

test("decideMasterAccess: matriz de papel", () => {
  assert.equal(decideMasterAccess({ uid: null, meta: { master: "a" } }), "login");
  assert.equal(decideMasterAccess({ uid: "", meta: null }), "login");
  assert.equal(decideMasterAccess({ uid: "a", meta: { master: "a" } }), "owner");
  assert.equal(decideMasterAccess({ uid: "b", meta: { master: "a" } }), "other");
  assert.equal(decideMasterAccess({ uid: "a", meta: { created: 1 } }), "no-owner");
  assert.equal(decideMasterAccess({ uid: "a", meta: null }), "no-owner");
  // Reivindicação: precisa das DUAS evidências existentes.
  assert.equal(decideMasterAccess({ uid: "a", meta: null, indexRole: "master", localEvidence: true }), "claim");
  assert.equal(decideMasterAccess({ uid: "a", meta: null, indexRole: "master", localEvidence: false }), "no-owner");
  assert.equal(decideMasterAccess({ uid: "a", meta: null, indexRole: null, localEvidence: true }), "no-owner");
  assert.equal(decideMasterAccess({ uid: "a", meta: null, indexRole: "player", localEvidence: true }), "no-owner");
});

// ---------------------------------------------------------------------------
// Item 2 — fiação real (createApp + bootstrap, como no navegador)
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
        let n = db.data;
        for (const p of parts.slice(0, -1)) n = n[p] || (n[p] = {});
        n[parts[parts.length - 1]] = clone(v);
      },
      async update(obj) {
        db.writes.push(path);
        Object.assign(node(true), clone(obj));
      },
      async remove() {
        let n = db.data;
        for (const p of parts.slice(0, -1)) n = n && n[p];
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
        if (v !== undefined) db.ref(`${path}/push1`).set(v);
        return { key: "push1" };
      },
    };
  }
}

function makeFakeFirebase(db, uid) {
  const user = uid ? { uid, email: `${uid}@test.com`, displayName: uid, isAnonymous: false } : null;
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


/** Host falso para o mountAuthForm (mesmo padrão de cloud.test.mjs). */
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
  querySelectorAll() { return []; }
}

const FAKE_CFG = { apiKey: "test-api-key", databaseURL: "https://test-project.firebaseio.com" };
const CODE = "DWQZLD";

function makeApp({ search = `?room=${CODE}`, uid = "uid-mestre", db = new FakeDb(), storage = createMemoryStorage() } = {}) {
  const doc = new FakeDocument();
  doc.els.set("gate-auth", new FakeAuthHost());
  doc.els.set("join-auth", new FakeAuthHost());
  doc.els.set("auth-host", new FakeAuthHost());
  const win = new FakeWindow();
  const loc = { href: `http://localhost/mapa3d.html${search}`, search };
  const timers = [];
  const intervals = [];
  const app = createApp({
    document: doc,
    window: win,
    location: loc,
    storage,
    search,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    requestAnimationFrame: () => 1,
    now: () => 1000,
    registerDomContentLoaded: false,
    firebaseConfig: FAKE_CFG,
    firebaseGlobal: makeFakeFirebase(db, uid),
    hooks: { warn: () => {} },
  });
  const flush = async () => {
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setImmediate(r));
      while (timers.length) timers.shift().fn();
    }
  };
  const gmBootstrapped = () =>
    intervals.length === 4 && !!(doc.getElementById("btn-sidebar").listeners.click || []).length;
  return { app, doc, loc, db, storage, intervals, flush, gmBootstrapped };
}

function seedRoom(db, master = "uid-mestre") {
  db.data.rooms = {
    [CODE]: {
      meta: { master, created: 1, name: "Campanha do Pablo" },
      state: {
        json: JSON.stringify({
          version: 3,
          savedAt: "2026-12-13T10:00:00.000Z",
          grid: { cols: 285, rows: 335, cellMeters: 15 },
          tokens: [token("tok-1", { name: "Jotaro", image: "" })],
          pins: [],
          drawings: [],
          exploredRLE: [[0, 10]],
          settings: {},
        }),
        camMode: "free",
        n: Date.parse("2026-12-13T10:00:00.000Z"),
      },
      players: {},
      phones: {},
    },
  };
}

test("fiação: dono logado abre o link de mestre e entra como mestre (restauração PR 33 intacta)", async () => {
  const db = new FakeDb();
  seedRoom(db);
  const { app, doc, flush, gmBootstrapped } = makeApp({ db, uid: "uid-mestre" });
  app.bootstrap();
  await flush();
  assert.equal(app.cloud.getGateVerdict(), "owner");
  assert.equal(doc.getElementById("master-gate").hidden, true);
  assert.equal(doc.body.classList.contains("master-gate-open"), false);
  assert.ok(gmBootstrapped(), "mesa do mestre deveria ter montado");
  assert.equal(app.cloud.room, CODE);
  assert.equal(app.cloud.master, true);
  assert.equal(app.state.tokens[0].name, "Jotaro"); // restaurado da nuvem
});

test("fiação: outra conta com o link de mestre NÃO monta a mesa; tela clara + caminho de jogador", async () => {
  const db = new FakeDb();
  seedRoom(db);
  const { app, doc, loc, flush, gmBootstrapped } = makeApp({ db, uid: "uid-breno" });
  app.bootstrap();
  await flush();
  assert.equal(app.cloud.getGateVerdict(), "other");
  assert.equal(doc.getElementById("master-gate").hidden, false);
  assert.match(doc.getElementById("gate-title").textContent, /outra conta/);
  assert.equal(doc.getElementById("gate-player").hidden, false);
  assert.equal(doc.getElementById("gate-switch").hidden, false);
  assert.ok(!gmBootstrapped(), "interface de edição não pode montar");
  assert.equal(app.cloud.master, false);
  assert.equal(app.cloud.room, null);
  assert.deepEqual(db.writes, []); // nada gravado na campanha alheia
  // Caminho de jogador pelo convite:
  doc.getElementById("gate-player").click();
  assert.equal(loc.href, `mapa3d.html?view=players&room=${CODE}`);
});

test("fiação: deslogado com o link de mestre vê login, não a mesa", async () => {
  const db = new FakeDb();
  seedRoom(db);
  const { app, doc, flush, gmBootstrapped } = makeApp({ db, uid: null });
  app.bootstrap();
  await flush();
  assert.equal(app.cloud.getGateVerdict(), "login");
  assert.equal(doc.getElementById("master-gate").hidden, false);
  assert.equal(doc.getElementById("gate-auth").hidden, false);
  assert.equal(doc.getElementById("gate-player").hidden, false);
  assert.ok(!gmBootstrapped());
  assert.equal(app.cloud.master, false);
});

test("fiação: URL manipulada não eleva papel (view inventado, master=1, sem view=players)", async () => {
  for (const search of [
    `?room=${CODE}&view=gm&master=1`,
    `?room=${CODE}&view=players2`,
    `?room=${CODE.toLowerCase()}&admin=true`,
  ]) {
    const db = new FakeDb();
    seedRoom(db);
    const { app, flush, gmBootstrapped } = makeApp({ db, uid: "uid-breno", search });
    app.bootstrap();
    await flush();
    assert.equal(app.cloud.getGateVerdict(), "other", search);
    assert.ok(!gmBootstrapped(), search);
    assert.equal(app.cloud.master, false, search);
  }
});

test("fiação: convite de jogador continua abrindo a visão dos jogadores", async () => {
  const db = new FakeDb();
  seedRoom(db);
  const { app, doc, flush, gmBootstrapped } = makeApp({
    db,
    uid: "uid-breno",
    search: `?view=players&room=${CODE}`,
  });
  app.bootstrap();
  await flush();
  assert.equal(app.env.playersMode, true);
  assert.equal(doc.body.classList.contains("players-only"), true);
  assert.equal(doc.getElementById("join-screen").hidden, false); // tela de entrada do jogador
  assert.ok(!gmBootstrapped());
  assert.equal(app.cloud.master, false);
});

test("fiação: campanha antiga sem meta só reivindica com índice + evidência local", async () => {
  const db = new FakeDb();
  db.data.userRooms = { "uid-mestre": { [CODE]: { role: "master", name: "Antiga" } } };
  const storage = createMemoryStorage();
  storage.setItem("jojo_vtt_room_v1", CODE);
  const { app, flush, gmBootstrapped } = makeApp({ db, uid: "uid-mestre", storage });
  storage.setItem(app.env.storageKey, JSON.stringify({ version: 3, tokens: [], pins: [], drawings: [], settings: {} }));
  app.bootstrap();
  await flush();
  assert.equal(app.cloud.getGateVerdict(), "owner");
  assert.equal(db.data.rooms[CODE].meta.master, "uid-mestre"); // meta registrado
  assert.ok(gmBootstrapped());
});

test("fiação: link vazado de campanha sem dono NÃO reivindica (sem evidências, só índice ou só local)", async () => {
  // Nenhuma evidência:
  {
    const db = new FakeDb();
    const { app, doc, flush, gmBootstrapped } = makeApp({ db, uid: "uid-breno" });
    app.bootstrap();
    await flush();
    assert.equal(app.cloud.getGateVerdict(), "no-owner");
    assert.equal(doc.getElementById("master-gate").hidden, false);
    assert.ok(!gmBootstrapped());
    assert.deepEqual(db.writes, []);
  }
  // Só o índice (auto-gravável pela própria conta) não basta:
  {
    const db = new FakeDb();
    db.data.userRooms = { "uid-breno": { [CODE]: { role: "master" } } };
    const { app, flush, gmBootstrapped } = makeApp({ db, uid: "uid-breno" });
    app.bootstrap();
    await flush();
    assert.equal(app.cloud.getGateVerdict(), "no-owner");
    assert.ok(!gmBootstrapped());
    assert.deepEqual(db.writes, []);
  }
  // Meta existe sem master: bloqueado, sem tentar gravar por cima.
  {
    const db = new FakeDb();
    db.data.rooms = { [CODE]: { meta: { created: 1 } } };
    const { app, flush, gmBootstrapped } = makeApp({ db, uid: "uid-breno" });
    app.bootstrap();
    await flush();
    assert.equal(app.cloud.getGateVerdict(), "no-owner");
    assert.ok(!gmBootstrapped());
    assert.deepEqual(db.writes, []);
  }
});

test("fiação: erro ao verificar falha FECHADO (tela de erro + tentar de novo, sem mesa)", async () => {
  const db = new FakeDb();
  seedRoom(db);
  db.failOncePaths.add(`rooms/${CODE}/meta`);
  const { app, doc, flush, gmBootstrapped } = makeApp({ db, uid: "uid-mestre" });
  app.bootstrap();
  await flush();
  assert.equal(app.cloud.getGateVerdict(), "error");
  assert.equal(doc.getElementById("master-gate").hidden, false);
  assert.equal(doc.getElementById("gate-retry").hidden, false);
  assert.ok(!gmBootstrapped());
  // Tentar de novo com a rede de volta: dono entra.
  db.failOncePaths.clear();
  doc.getElementById("gate-retry").click();
  await flush();
  assert.equal(app.cloud.getGateVerdict(), "owner");
  assert.ok(gmBootstrapped());
});

test("fiação: mapa sem sala na URL continua local (sandbox do mestre, sem trava)", async () => {
  const db = new FakeDb();
  const { app, flush, gmBootstrapped } = makeApp({ db, uid: null, search: "" });
  app.bootstrap();
  await flush();
  assert.ok(gmBootstrapped());
  assert.equal(app.cloud.master, false); // sem sala online: nada transmitido
});

test("estático: mapa3d.html tem a trava e o main.js a chama antes da mesa", () => {
  const html = read("mapa3d.html");
  assert.match(html, /id="master-gate"/);
  assert.match(html, /id="gate-player"[^>]*>Entrar como jogador</);
  const main = read("src/main.js");
  assert.match(main, /env\.roomParam && env\.cloudOk/);
  assert.match(main, /masterGate\(bootstrapMaster\)/);
  const css = read("mapa3d.css");
  assert.match(css, /body\.master-gate-open #sidebar/);
});

test("fiação: deslogar dentro da mesa recarrega para a trava voltar a valer", async () => {
  const db = new FakeDb();
  seedRoom(db);
  const { app, loc, flush, gmBootstrapped } = makeApp({ db, uid: "uid-mestre" });
  app.bootstrap();
  await flush();
  assert.ok(gmBootstrapped());
  let reloads = 0;
  loc.reload = () => { reloads++; };
  await app.cloud.authLogout();
  assert.equal(reloads, 1);
  assert.equal(app.cloud.master, false);
});
