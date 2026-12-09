/**
 * Xandre — tests/portal.test.mjs
 * PR 12 (Painel / portal — index.html + portal.css + portal.js)
 *
 * Testes Node, sem dependências, do painel refatorado:
 * UI (toast/openForm), auth (login/cadastro/Google/reset),
 * campanhas (índice, criar/excluir/copiar/abrir), personagens
 * (entrar/renomear/sair), shell (abas, render, eventos) e o
 * `main.js` do portal (wiring + bootstrap), mais os testes
 * estáticos do `index.html` e dos CSS (marca Xandre, tokens
 * preto e branco, sem roxo/dourado).
 *
 * O Firebase é um fake em memória (`FakeDb`/`FakeAuth`) —
 * nunca o Firebase real. O DOM é o `FakeDocument` dos PRs
 * anteriores (estendido no PR 12 com `elements` e
 * `addEventListener`).
 */

"use strict";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FakeDocument, FakeEl, FakeWindow } from "./fakes.mjs";
import { createMemoryStorage } from "../src/core/store.js";
import { createPortalUI, esc } from "../src/portal/ui.js";
import { createAuth, authMsg, AUTH_ERR } from "../src/portal/auth.js";
import { createCampaigns, randomCode } from "../src/portal/campaigns.js";
import { createCharacters, ONLINE_KEY } from "../src/portal/characters.js";
import { createShell } from "../src/portal/shell.js";
import { createPortalApp } from "../src/portal/main.js";
import * as core from "../src/core/index.js";

const tick = async (n = 6) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

// ---------------------------------------------------------------------------
// Firebase falso (em memória)
// ---------------------------------------------------------------------------
class FakeRef {
  constructor(db, path) {
    this.db = db;
    this.path = path;
  }
  _segs() { return this.path.split("/").filter(Boolean); }
  _node(create = false) {
    let node = this.db.data;
    for (const s of this._segs()) {
      if (node[s] === undefined) {
        if (!create) return undefined;
        node[s] = {};
      }
      node = node[s];
    }
    return node;
  }
  async once() {
    const node = this._node();
    const val = node === undefined ? null : JSON.parse(JSON.stringify(node));
    return { val: () => val, exists: () => node !== undefined && node !== null };
  }
  async set(v) {
    const segs = this._segs();
    const last = segs.pop();
    let node = this.db.data;
    for (const s of segs) node = node[s] ||= {};
    node[last] = JSON.parse(JSON.stringify(v));
  }
  async update(patch) {
    const node = this._node(true);
    Object.assign(node, JSON.parse(JSON.stringify(patch)));
  }
  async remove() {
    const segs = this._segs();
    const last = segs.pop();
    let node = this.db.data;
    for (const s of segs) {
      if (node[s] === undefined) return;
      node = node[s];
    }
    delete node[last];
  }
}

class FakeDb {
  constructor(data = {}) { this.data = data; }
  ref(path) { return new FakeRef(this, path); }
}

class FakeAuth {
  constructor() {
    this.user = null;
    this.listener = null;
    this.calls = [];
    this.signedOut = 0;
  }
  async setPersistence() {}
  onAuthStateChanged(cb) { this.listener = cb; }
  fireUser(u) { return this.listener(u); }
  async signInWithEmailAndPassword(email, pass) {
    this.calls.push(["login", email, pass]);
    if (email === "bad@x.com") throw { code: "auth/invalid-credential" };
    this.user = { uid: "u1", email };
    return { user: this.user };
  }
  async createUserWithEmailAndPassword(email, pass) {
    this.calls.push(["signup", email, pass]);
    this.user = { uid: "u2", email };
    return { user: this.user };
  }
  async signInWithPopup() {
    this.calls.push(["google"]);
    this.user = { uid: "u3", email: "g@x.com", displayName: "Guga" };
    return { user: this.user };
  }
  async sendPasswordResetEmail(email) { this.calls.push(["reset", email]); }
  async signOut() { this.signedOut++; this.user = null; }
}

function makeFakeFirebase(data = {}) {
  const authInstance = new FakeAuth();
  const db = new FakeDb(data);
  const authFn = () => authInstance;
  authFn.Auth = { Persistence: { LOCAL: "local" } };
  authFn.GoogleAuthProvider = class GoogleAuthProvider {};
  const fb = {
    apps: [],
    authInstance,
    db,
    initializeApp(cfg) { this.apps.push(cfg); },
    auth: authFn,
    database: () => db,
  };
  return fb;
}

const FB_CFG = { apiKey: "test-api-key", databaseURL: "https://test.firebaseio.com" };

function seedDb() {
  return {
    rooms: {
      ABC123: { meta: { master: "u1", created: 1000, name: "Fontes do Ipiranga" }, players: { u1: {}, u2: {} } },
      XYZ789: { meta: { master: "u9", created: 2000, name: "Mesa 2" }, players: { u1: { name: "Breno" } } },
    },
    userRooms: {
      u1: {
        ABC123: { role: "master", name: "Fontes do Ipiranga", t: 5 },
        XYZ789: { role: "player", name: "Mesa 2", t: 9 },
      },
    },
  };
}

function makePortal({ data = null, user = { uid: "u1", email: "breno@x.com" } } = {}) {
  const fb = makeFakeFirebase(data ?? seedDb());
  const doc = new FakeDocument();
  const win = new FakeWindow();
  win.location = { href: "http://localhost/" };
  const clipboard = [];
  win.navigator = { clipboard: { writeText: async (t) => { clipboard.push(t); } } };
  const prompts = [];
  win.prompt = (msg, def) => { prompts.push([msg, def]); return def; };
  const storage = createMemoryStorage();
  const app = createPortalApp({
    document: doc,
    window: win,
    location: win.location,
    storage,
    firebaseConfig: FB_CFG,
    firebaseGlobal: fb,
    // Relógio imediato: os toasts/focus dos testes não precisam
    // esperar 3800 ms (o `remove()` do fake só marca `removed`).
    setTimeout: (fn) => { fn(); return 0; },
    registerDomContentLoaded: false,
  });
  // O `openAuth` foca o e-mail: semear os `elements` do form.
  doc.getElementById("auth-form").elements = {
    email: { value: "", focus() {} },
    password: { value: "", focus() {}, autocomplete: "" },
  };
  return { app, fb, doc, win, storage, clipboard, prompts };
}

// O `setup()` escuta o `onAuthStateChanged` do fake; este
// helper dispara o usuário logado e espera o render.
async function loginUser(ctx, user = { uid: "u1", email: "breno@x.com" }) {
  await ctx.fb.authInstance.fireUser(user);
  await tick();
}

// ---------------------------------------------------------------------------
// UI: esc, toast, openForm
// ---------------------------------------------------------------------------
test("esc: escapa & < > \" e '", () => {
  assert.equal(esc("<a href='x'>&\""), "&lt;a href=&#39;x&#39;&gt;&amp;&quot;");
  assert.equal(esc(null), "");
  assert.equal(esc(42), "42");
});

test("toast: cria o aviso e remove após 3800 ms", () => {
  const doc = new FakeDocument();
  const timers = [];
  const ui = createPortalUI({ document: doc, getEl: (id) => doc.getElementById(id), setTimeout: (fn, ms) => { timers.push([fn, ms]); return 0; } });
  ui.toast("Olá.", "ok");
  const box = doc.getElementById("toasts");
  assert.equal(box.children.length, 1);
  assert.equal(box.children[0].className, "toast ok");
  assert.equal(box.children[0].textContent, "Olá.");
  assert.equal(timers.length, 1);
  assert.equal(timers[0][1], 3800);
  timers[0][0]();
  assert.equal(box.children[0].removed, true);
});

test("toast: sem documento sai sem efeito", () => {
  const ui = createPortalUI({});
  ui.toast("Olá.");
});

test("openForm: submit válido resolve com os valores (upper aplicado)", async () => {
  const doc = new FakeDocument();
  const ui = createPortalUI({ document: doc, getEl: (id) => doc.getElementById(id) });
  const form = doc.getElementById("form-box");
  form.elements = { code: { value: "abc123" }, name: { value: "  Breno " } };
  const p = ui.openForm({
    title: "Entrar",
    fields: [
      { name: "code", label: "Código", maxlength: 8, upper: true },
      { name: "name", label: "Nome", maxlength: 24 },
    ],
    confirm: "Entrar",
  });
  assert.equal(doc.getElementById("modal-form").hidden, false);
  assert.equal(doc.getElementById("form-title").textContent, "Entrar");
  form.fire("submit", { preventDefault() {} });
  assert.deepEqual(await p, { code: "ABC123", name: "Breno" });
  assert.equal(doc.getElementById("modal-form").hidden, true);
});

test("openForm: validação mostra o erro e não resolve", async () => {
  const doc = new FakeDocument();
  const ui = createPortalUI({ document: doc, getEl: (id) => doc.getElementById(id) });
  const form = doc.getElementById("form-box");
  form.elements = { name: { value: "" } };
  let resolved = false;
  const p = ui.openForm({
    title: "Nova campanha",
    fields: [{ name: "name", label: "Nome", maxlength: 40 }],
    validate: (o) => (o.name ? "" : "Digite um nome."),
  });
  p.then(() => { resolved = true; });
  form.fire("submit", { preventDefault() {} });
  await tick(2);
  assert.equal(resolved, false);
  assert.equal(doc.getElementById("form-err").textContent, "Digite um nome.");
  form.elements.name.value = "Fontes";
  form.fire("submit", { preventDefault() {} });
  assert.deepEqual(await p, { name: "Fontes" });
});

test("openForm: Escape cancela e resolve null", async () => {
  const doc = new FakeDocument();
  const ui = createPortalUI({ document: doc, getEl: (id) => doc.getElementById(id) });
  const p = ui.openForm({ title: "X", fields: [] });
  doc.fire("keydown", { key: "Escape" });
  assert.equal(await p, null);
  assert.equal(doc.getElementById("modal-form").hidden, true);
});

test("openForm: clique no fundo cancela", async () => {
  const doc = new FakeDocument();
  const ui = createPortalUI({ document: doc, getEl: (id) => doc.getElementById(id) });
  const p = ui.openForm({ title: "X", fields: [] });
  const modal = doc.getElementById("modal-form");
  modal.fire("click", { target: modal });
  assert.equal(await p, null);
});

test("openForm: sem documento resolve null", async () => {
  const ui = createPortalUI({});
  assert.equal(await ui.openForm({ title: "X", fields: [] }), null);
});

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
test("auth: sem Firebase, setup não faz nada e isCloudOk é falso", async () => {
  const state = { auth: null, db: null, user: null };
  const auth = createAuth({ state });
  assert.equal(auth.isCloudOk(), false);
  await auth.setup();
  assert.equal(state.auth, null);
});

test("auth: setup inicializa o app, persiste LOCAL e escuta a sessão", async () => {
  const ctx = makePortal();
  const { app, fb } = ctx;
  let changed = 0;
  // O hook onUserChanged é do main.js; aqui o auth direto:
  const state = { auth: null, db: null, user: null };
  const auth = createAuth({ state, firebaseConfig: FB_CFG, firebaseGlobal: fb, hooks: { onUserChanged: () => changed++ } });
  await auth.setup();
  assert.equal(fb.apps.length, 1);
  assert.ok(state.auth);
  assert.ok(state.db);
  await fb.authInstance.fireUser({ uid: "u1", email: "a@b.c" });
  await tick();
  assert.equal(state.user.uid, "u1");
  assert.equal(changed, 1);
  void app;
});

test("auth: sessão anônima antiga é deslogada", async () => {
  const fb = makeFakeFirebase();
  const state = { auth: null, db: null, user: null };
  const auth = createAuth({ state, firebaseConfig: FB_CFG, firebaseGlobal: fb });
  await auth.setup();
  await fb.authInstance.fireUser({ uid: "u9", isAnonymous: true });
  await tick();
  assert.equal(fb.authInstance.signedOut, 1);
  assert.equal(state.user, null);
});

test("authMsg: mapeia os códigos conhecidos", () => {
  assert.equal(authMsg({ code: "auth/invalid-credential" }), "E-mail ou senha incorretos.");
  assert.equal(authMsg({ code: "auth/weak-password" }), "Senha fraca: use pelo menos 6 caracteres.");
  assert.equal(authMsg({ code: "auth/popup-blocked" }), "O navegador bloqueou o pop-up. Libere pop-ups para este site.");
  assert.equal(authMsg({ code: "auth/desconhecido", message: "x" }), "x");
  assert.equal(authMsg(null), "Não foi possível concluir.");
  assert.equal(AUTH_ERR["auth/invalid-email"], "E-mail inválido.");
});

function authFormDoc(doc, email = "breno@x.com", pass = "123456") {
  const form = doc.getElementById("auth-form");
  form.elements = {
    email: { value: email, focus() {} },
    password: { value: pass, focus() {}, autocomplete: "" },
  };
  return form;
}

test("auth: login por e-mail/senha fecha o modal e limpa a senha", async () => {
  const ctx = makePortal();
  const { app, doc, fb } = ctx;
  await app.auth.setup();
  app.auth.bindAuth();
  const form = authFormDoc(doc);
  form.fire("submit", { preventDefault() {} });
  await tick();
  assert.deepEqual(fb.authInstance.calls[0], ["login", "breno@x.com", "123456"]);
  assert.equal(doc.getElementById("modal-auth").hidden, true);
  assert.equal(form.elements.password.value, "");
});

test("auth: login com credencial inválida mostra a mensagem", async () => {
  const ctx = makePortal();
  const { app, doc } = ctx;
  await app.auth.setup();
  app.auth.bindAuth();
  const form = authFormDoc(doc, "bad@x.com", "errada");
  form.fire("submit", { preventDefault() {} });
  await tick();
  assert.equal(doc.getElementById("auth-err").textContent, "E-mail ou senha incorretos.");
});

test("auth: modo signup cria a conta; switch volta para login", async () => {
  const ctx = makePortal();
  const { app, doc, fb } = ctx;
  await app.auth.setup();
  app.auth.bindAuth();
  app.auth.setAuthMode("signup");
  assert.equal(doc.getElementById("auth-title").textContent, "Criar conta");
  assert.equal(doc.getElementById("auth-submit").textContent, "Criar conta");
  const form = authFormDoc(doc, "novo@x.com", "abcdef");
  form.fire("submit", { preventDefault() {} });
  await tick();
  assert.deepEqual(fb.authInstance.calls[0], ["signup", "novo@x.com", "abcdef"]);
  doc.getElementById("auth-switch").fire("click", {});
  assert.equal(app.auth.getMode(), "login");
  assert.equal(doc.getElementById("auth-title").textContent, "Entrar");
});

test("auth: Google chama signInWithPopup", async () => {
  const ctx = makePortal();
  const { app, doc, fb } = ctx;
  await app.auth.setup();
  app.auth.bindAuth();
  doc.getElementById("auth-google").fire("click", {});
  await tick();
  assert.deepEqual(fb.authInstance.calls[0], ["google"]);
});

test("auth: reset sem e-mail pede o e-mail; com e-mail envia", async () => {
  const ctx = makePortal();
  const { app, doc, fb } = ctx;
  await app.auth.setup();
  app.auth.bindAuth();
  const form = authFormDoc(doc, "", "123456");
  doc.getElementById("auth-reset").fire("click", {});
  await tick();
  assert.equal(doc.getElementById("auth-err").textContent, "Digite seu e-mail acima e clique de novo.");
  form.elements.email.value = "breno@x.com";
  doc.getElementById("auth-reset").fire("click", {});
  await tick();
  assert.deepEqual(fb.authInstance.calls[0], ["reset", "breno@x.com"]);
  assert.equal(doc.getElementById("auth-err").textContent, "Enviamos um e-mail para você redefinir a senha.");
});

test("auth: openAuth mostra o modal; sem Firebase avisa", () => {
  const ctx = makePortal();
  const { app, doc } = ctx;
  app.auth.openAuth("signup");
  assert.equal(doc.getElementById("modal-auth").hidden, false);
  assert.equal(doc.getElementById("auth-title").textContent, "Criar conta");
  assert.equal(doc.getElementById("auth-off").hidden, true); // Firebase configurado
  app.auth.closeAuth();
  assert.equal(doc.getElementById("modal-auth").hidden, true);
  const state = { auth: null, db: null, user: null };
  const authOff = createAuth({ state, document: doc, getEl: (id) => doc.getElementById(id) });
  authOff.openAuth("login");
  assert.equal(doc.getElementById("auth-off").hidden, false);
});

test("auth: displayName usa displayName, senão o prefixo do e-mail", () => {
  const state = { user: { displayName: "Breno", email: "b@x.com" } };
  assert.equal(createAuth({ state }).displayName(), "Breno");
  state.user = { email: "breno@x.com" };
  assert.equal(createAuth({ state }).displayName(), "breno");
  state.user = null;
  assert.equal(createAuth({ state }).displayName(), "");
});

// ---------------------------------------------------------------------------
// Campanhas
// ---------------------------------------------------------------------------
test("campaigns: loadRooms lê meta, conta jogadores e ordena por t", async () => {
  const ctx = makePortal();
  const { app } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  await app.campaigns.loadRooms();
  assert.equal(app.state.rooms.length, 2);
  assert.equal(app.state.rooms[0].code, "XYZ789"); // t 9 > 5
  assert.equal(app.state.rooms[0].master, false);
  assert.equal(app.state.rooms[0].char, "Breno");
  assert.equal(app.state.rooms[1].code, "ABC123");
  assert.equal(app.state.rooms[1].master, true);
  assert.equal(app.state.rooms[1].players, 2);
});

test("campaigns: sala sem meta é removida do índice", async () => {
  const ctx = makePortal();
  const { app, fb, storage } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  await app.campaigns.addIndex("GONE", { role: "master", name: "Sumida" });
  await app.campaigns.loadRooms();
  assert.equal(app.state.rooms.find((r) => r.code === "GONE"), undefined);
  assert.equal(fb.db.data.userRooms.u1.GONE, undefined);
  void storage;
});

test("campaigns: randomCode tem 6 caracteres do alfabeto sem confusão", () => {
  for (let i = 0; i < 20; i++) {
    const c = randomCode();
    assert.match(c, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  }
});

test("campaigns: createCampaign cria a sala, indexa e vai para a aba", async () => {
  const fb = makeFakeFirebase(seedDb());
  const state = { auth: fb.auth(), db: fb.database(), user: { uid: "u1", email: "b@x.com" }, tab: "inicio", rooms: [], loading: false };
  const toasts = [];
  const calls = { shell: 0, tab: 0 };
  const campaigns = createCampaigns({
    state,
    hooks: {
      openForm: async () => ({ name: "Nova Mesa" }),
      toast: (m, k) => toasts.push([m, k]),
      renderShell: () => calls.shell++,
      renderTab: () => calls.tab++,
    },
    storage: createMemoryStorage(),
  });
  await campaigns.createCampaign();
  const codes = Object.keys(fb.db.data.rooms).filter((c) => c !== "ABC123" && c !== "XYZ789");
  assert.equal(codes.length, 1);
  const meta = fb.db.data.rooms[codes[0]].meta;
  assert.equal(meta.name, "Nova Mesa");
  assert.equal(meta.master, "u1");
  assert.equal(fb.db.data.userRooms.u1[codes[0]].role, "master");
  assert.equal(state.tab, "campanhas");
  assert.deepEqual(toasts[0], ["Campanha criada.", "ok"]);
  assert.ok(calls.shell > 0);
});

test("campaigns: deleteCampaign com o código certo apaga tudo", async () => {
  const ctx = makePortal();
  const { app, doc, fb } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  await app.campaigns.loadRooms();
  const p = app.campaigns.deleteCampaign("ABC123");
  await tick(2);
  const form = doc.getElementById("form-box");
  form.elements = { c: { value: "abc123" } };
  form.fire("submit", { preventDefault() {} });
  await p;
  assert.equal(fb.db.data.rooms.ABC123, undefined);
  assert.equal(fb.db.data.userRooms.u1.ABC123, undefined);
  assert.equal(doc.getElementById("toasts").children.at(-1).textContent, "Campanha excluída.");
});

test("campaigns: copyLink copia o link do jogador; playerLink tem o formato certo", async () => {
  const ctx = makePortal();
  const { app, clipboard } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  assert.equal(app.campaigns.playerLink("ABC123"), "http://localhost/mapa3d.html?view=players&room=ABC123");
  app.campaigns.copyLink("ABC123");
  await tick();
  assert.deepEqual(clipboard, ["http://localhost/mapa3d.html?view=players&room=ABC123"]);
  assert.equal(app.state.user.uid, "u1");
});

test("campaigns: openMaster navega para a mesa do mestre", async () => {
  const ctx = makePortal();
  const { app, win } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  app.campaigns.openMaster("ABC123");
  assert.equal(win.location.href, "mapa3d.html?room=ABC123");
});

// ---------------------------------------------------------------------------
// Personagens
// ---------------------------------------------------------------------------
test("characters: joinByCode com código desconhecido avisa", async () => {
  const ctx = makePortal();
  const { app, doc } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  const p = app.characters.joinByCode();
  await tick(2);
  const form = doc.getElementById("form-box");
  form.elements = { code: { value: "NOPE" }, name: { value: "Breno" } };
  form.fire("submit", { preventDefault() {} });
  await p;
  assert.equal(doc.getElementById("toasts").children.at(-1).textContent, "Campanha não encontrada. Confira o código.");
});

test("characters: joinByCode do mestre abre a mesa do mestre", async () => {
  const ctx = makePortal();
  const { app, doc, win } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  const p = app.characters.joinByCode();
  await tick(2);
  const form = doc.getElementById("form-box");
  form.elements = { code: { value: "abc123" }, name: { value: "Breno" } };
  form.fire("submit", { preventDefault() {} });
  await p;
  assert.equal(win.location.href, "mapa3d.html?room=ABC123");
});

test("characters: joinByCode de jogador grava a sessão e abre como jogador", async () => {
  const ctx = makePortal();
  const { app, doc, win, storage } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  const p = app.characters.joinByCode();
  await tick(2);
  const form = doc.getElementById("form-box");
  form.elements = { code: { value: "xyz789" }, name: { value: "Breno" } };
  form.fire("submit", { preventDefault() {} });
  await p;
  assert.equal(win.location.href, "mapa3d.html?view=players&room=XYZ789");
  assert.deepEqual(JSON.parse(storage.getItem(ONLINE_KEY)), { room: "XYZ789", name: "Breno", uid: "u1" });
});

test("characters: renameCharacter atualiza o banco e o índice", async () => {
  const ctx = makePortal();
  const { app, doc, fb } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  await app.campaigns.loadRooms();
  const p = app.characters.renameCharacter("XYZ789");
  await tick(2);
  const form = doc.getElementById("form-box");
  form.elements = { name: { value: "Breno 2" } };
  form.fire("submit", { preventDefault() {} });
  await p;
  assert.equal(fb.db.data.rooms.XYZ789.players.u1.name, "Breno 2");
  assert.equal(fb.db.data.userRooms.u1.XYZ789.name, "Breno 2");
});

test("characters: leaveCampaign tira da lista e recarrega", async () => {
  const ctx = makePortal();
  const { app, doc, fb } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  await app.campaigns.loadRooms();
  const p = app.characters.leaveCampaign("XYZ789");
  await tick(2);
  const form = doc.getElementById("form-box");
  form.elements = {};
  form.fire("submit", { preventDefault() {} });
  await p;
  assert.equal(fb.db.data.userRooms.u1.XYZ789, undefined);
});

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------
test("shell: renderShell deslogado mostra a landing; logado mostra o painel", async () => {
  const ctx = makePortal();
  const { app, doc } = ctx;
  app.shell.renderShell();
  assert.equal(doc.getElementById("landing").hidden, false);
  assert.equal(doc.getElementById("app").hidden, true);
  await app.auth.setup();
  await loginUser(ctx);
  await tick();
  assert.equal(doc.getElementById("landing").hidden, true);
  assert.equal(doc.getElementById("app").hidden, false);
  assert.equal(doc.getElementById("who").textContent, "breno@x.com");
  assert.match(doc.getElementById("tab-inicio").innerHTML, /Olá, breno/);
});

test("shell: setTab alterna os painéis e o botão ativo", async () => {
  const ctx = makePortal();
  const { app, doc } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  const mkTab = (tab) => {
    const b = new FakeEl("button");
    b.dataset.tab = tab;
    return b;
  };
  doc.tabButtons = [mkTab("inicio"), mkTab("campanhas"), mkTab("personagens")];
  app.shell.setTab("campanhas");
  assert.equal(doc.getElementById("tab-campanhas").hidden, false);
  assert.equal(doc.getElementById("tab-inicio").hidden, true);
  assert.equal(doc.tabButtons[1].classList.contains("is-on"), true);
  assert.equal(doc.tabButtons[0].classList.contains("is-on"), false);
});

test("shell: renderTab de campanhas usa btn-primary e lista as mesas", async () => {
  const ctx = makePortal();
  const { app, doc } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  await app.campaigns.loadRooms();
  app.shell.setTab("campanhas", true);
  const html = doc.getElementById("tab-campanhas").innerHTML;
  assert.match(html, /Fontes do Ipiranga/);
  assert.match(html, /Abrir mesa/);
  assert.match(html, /btn-primary/);
  assert.doesNotMatch(html, /btn-gold/);
});

test("shell: renderTab vazio mostra o estado vazio", async () => {
  const ctx = makePortal({ data: { rooms: {}, userRooms: { u1: {} } } });
  const { app, doc } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  await app.campaigns.loadRooms();
  app.shell.setTab("campanhas", true);
  assert.match(doc.getElementById("tab-campanhas").innerHTML, /Nenhuma campanha ainda/);
  app.shell.setTab("personagens", true);
  assert.match(doc.getElementById("tab-personagens").innerHTML, /Nenhum personagem ainda/);
});

test("shell: bind — logout desloga e limpa; data-open-auth abre o modal; data-act despacha", async () => {
  const ctx = makePortal();
  const { app, doc, fb } = ctx;
  await app.auth.setup();
  await loginUser(ctx);
  const acts = [];
  app.campaigns.createCampaign = async () => { acts.push("new"); };
  // data-open-auth
  const loginBtn = new FakeEl("button");
  loginBtn.dataset.openAuth = "login";
  doc.authButtons = [loginBtn];
  app.shell.bind();
  loginBtn.click();
  assert.equal(doc.getElementById("modal-auth").hidden, false);
  app.auth.closeAuth();
  // data-act "new" via delegação no #app
  const btn = new FakeEl("button");
  btn.dataset.act = "new";
  btn.closest = (sel) => (sel === "[data-act]" ? btn : null);
  doc.getElementById("app").fire("click", { target: btn });
  await tick();
  assert.deepEqual(acts, ["new"]);
  // logout
  doc.getElementById("btn-logout").fire("click", {});
  await tick();
  assert.equal(fb.authInstance.signedOut, 1);
  assert.deepEqual(app.state.rooms, []);
  assert.equal(app.state.tab, "inicio");
  assert.ok(doc.getElementById("year").textContent.length === 4);
});

// ---------------------------------------------------------------------------
// main.js do portal
// ---------------------------------------------------------------------------
test("portal main: createPortalApp monta todos os módulos e o bootstrap", async () => {
  const ctx = makePortal();
  const { app, doc, fb, win } = ctx;
  assert.ok(app.ui && app.auth && app.campaigns && app.characters && app.shell);
  assert.equal(app.state.tab, "inicio");
  // bootstrap registra no DOMContentLoaded quando pedido
  const ctx2 = makePortal();
  const app2 = createPortalApp({
    document: ctx2.doc,
    window: ctx2.win,
    location: ctx2.win.location,
    storage: ctx2.storage,
    firebaseConfig: FB_CFG,
    firebaseGlobal: ctx2.fb,
  });
  assert.equal(ctx2.win.listeners.DOMContentLoaded.length, 1);
  void app2;
  // bootstrap direto
  app.bootstrap();
  await tick(8);
  assert.ok(app.state.auth);
  assert.ok(app.state.db);
  void fb;
  void doc;
  void win;
});

test("portal main: sem ctx não lança e não toca no DOM", () => {
  const app = createPortalApp({ registerDomContentLoaded: false });
  assert.equal(app.state.user, null);
  assert.equal(app.auth.isCloudOk(), false);
});

test("portal main: barrel do core exporta o portal sem colisão", () => {
  assert.equal(typeof core.createPortalApp, "function");
  assert.equal(typeof core.createAuth, "function");
  assert.equal(typeof core.createCampaigns, "function");
  assert.equal(typeof core.createCharacters, "function");
  assert.equal(typeof core.createShell, "function");
  assert.equal(typeof core.createPortalUI, "function");
  assert.equal(typeof core.esc, "function");
});

// ---------------------------------------------------------------------------
// Estático: index.html e CSS
// ---------------------------------------------------------------------------
const ROOT = new URL("..", import.meta.url).pathname;
const read = (rel) => readFileSync(`${ROOT}${rel}`, "utf-8");

test("estático: index.html é Xandre, com crédito e módulo do portal", () => {
  const html = read("index.html");
  assert.match(html, /<title>Xandre — Mesa virtual de RPG<\/title>/);
  assert.match(html, /Criado por Pablo Vasconcelos/);
  assert.match(html, /<script type="module" src="src\/portal\/main\.js"><\/script>/);
  assert.match(html, /href="styles\/tokens\.css"/);
  assert.match(html, /href="styles\/portal\.css"/);
  assert.doesNotMatch(html, /<script src="portal\.js"><\/script>/);
  assert.doesNotMatch(html, /btn-gold/);
  assert.doesNotMatch(html, /JoJo&nbsp;VTT/);
  // slots de logo preservados
  assert.match(html, /id="logo-slot"/);
  assert.match(html, /id="logo-slot-app"/);
  // PR 13 — estrutura do XPRPG: navbar, estrelas, hero, destinos,
  // planos, tema e menu mobile
  assert.match(html, /id="navbar"/);
  assert.match(html, /id="star-container"/);
  assert.match(html, /id="mobile-menu-toggle"/);
  assert.match(html, /data-theme-toggle/);
  assert.match(html, /id="destinos"/);
  assert.match(html, /id="planos"/);
  assert.match(html, /data-reveal/);
  assert.match(html, /Escolha seu Destino/);
});

test("estático: planos da landing usam os dados do src/online/plans.js", () => {
  const html = read("index.html");
  const plans = read("src/online/plans.js");
  // Preços do plans.js — não inventados aqui
  assert.match(plans, /iniciado[\s\S]{0,200}R\$ 0/);
  assert.match(plans, /aventureiro[\s\S]{0,200}R\$ 14,90/);
  assert.match(plans, /mestre-dos-magos[\s\S]{0,200}R\$ 24,90/);
  // Os mesmos preços na landing
  assert.match(html, /R\$ 0/);
  assert.match(html, /R\$ 14,90/);
  assert.match(html, /R\$ 24,90/);
  assert.match(html, /data-plan-card="iniciado"/);
  assert.match(html, /data-plan-card="aventureiro"/);
  assert.match(html, /data-plan-card="mestre-dos-magos"/);
  assert.match(html, /POPULAR/);
  assert.match(html, /Mapa 3D em Tempo Real/);
  assert.match(html, /Atmosfera Animada/);
});

test("estático: todos os ids que o portal acessa existem no index.html", () => {
  const html = read("index.html");
  const src = [
    read("src/portal/ui.js"),
    read("src/portal/auth.js"),
    read("src/portal/campaigns.js"),
    read("src/portal/characters.js"),
    read("src/portal/shell.js"),
    read("src/portal/animations.js"),
    read("src/portal/main.js"),
  ].join("\n");
  const ids = new Set();
  for (const m of src.matchAll(/get\("([a-zA-Z0-9-]+)"\)/g)) ids.add(m[1]);
  for (const m of src.matchAll(/getElementById\("([a-zA-Z0-9-]+)"\)/g)) ids.add(m[1]);
  // ids criados dinamicamente pelo openForm (não estão no HTML)
  const dynamic = new Set(["form-fields"]);
  for (const id of ids) {
    if (dynamic.has(id)) continue;
    assert.ok(html.includes(`id="${id}"`), `id faltando no index.html: ${id}`);
  }
  assert.ok(ids.size > 15, `esperava >15 ids, achou ${ids.size}`);
});

test("estático: tokens.css define a identidade do XPRPG (fundo cinza, preto como acento)", () => {
  const css = read("styles/tokens.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /--bg: #f3f4f6/);
  assert.match(css, /--text: #0d0d0d/);
  assert.match(css, /--accent: #000000/);
  assert.match(css, /--accent-ink: #ffffff/);
  assert.match(css, /--nav-scrolled-bg: rgba\(0, 0, 0, 0\.95\)/);
  assert.match(css, /--ease-spring: cubic-bezier\(0\.34, 1\.56, 0\.64, 1\)/);
  assert.match(css, /--ease-out: cubic-bezier\(0\.16, 1, 0\.3, 1\)/);
  assert.match(css, /--font-ui: "Inter"/);
  assert.match(css, /--font-title: "Inter"/);
  assert.match(css, /body\.dark-mode/);
  assert.doesNotMatch(css, /#d9ab3a|#8f63d9|gold|violet/i);
});

test("estático: portal.css não tem roxo nem dourado", () => {
  const css = read("styles/portal.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /#d9ab3a|#f0c85a|#8f63d9|#0d0818|#130c22|#171024|#20163a|#34264d|#4b3770|gold|violet/i);
  assert.match(css, /btn-primary/);
  assert.doesNotMatch(css, /btn-gold/);
  assert.match(css, /var\(--accent\)/);
  // PR 13 — efeitos do XPRPG reconstruídos
  assert.match(css, /\.navbar\.scrolled/);
  assert.match(css, /\.shooting-star/);
  assert.match(css, /\[data-reveal\]/);
  assert.match(css, /\.plan-card/);
  assert.match(css, /\.badge/);
  assert.match(css, /\.modal\.open/);
  assert.match(css, /@keyframes toast-in/);
  assert.match(css, /prefers-reduced-motion/);
});

test("estático: animações do portal são importadas pelo main e exportadas pelo barrel", () => {
  const main = read("src/portal/main.js");
  const barrel = read("src/portal/index.js");
  assert.match(main, /createAnimations/);
  assert.match(main, /animations\.init\(\)/);
  assert.match(barrel, /export \* from "\.\/animations\.js"/);
  assert.match(read("src/portal/animations.js"), /THEME_KEY/);
});

test("estático: nenhum módulo do portal referencia portal.js ou mapa3d.js no código", () => {
  const src = [
    read("src/portal/ui.js"),
    read("src/portal/auth.js"),
    read("src/portal/campaigns.js"),
    read("src/portal/characters.js"),
    read("src/portal/shell.js"),
    read("src/portal/main.js"),
  ].join("\n");
  // Os comentários de cabeçalho citam os arquivos originais
  // ("extraído de portal.js") — o que importa é o código.
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /portal\.js/);
  assert.doesNotMatch(code, /mapa3d\.js/);
});
