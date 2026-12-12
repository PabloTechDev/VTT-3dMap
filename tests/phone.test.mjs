/**
 * Xandre — tests/phone.test.mjs
 * PR 8 (Celular do jogador — seção 12c de `mapa3d.js`)
 *
 * Testes Node sem dependências (`node --test`). Cobre o celular
 * com documento, janela, mapa, canvas, áudio e YouTube falsos:
 * load/fill/save (debounce online, quota local), toggle/escape,
 * telas, bateria, números, mensagens, contatos, ligações,
 * ringtone, YouTube, foto da cena e `initPhone` (só jogadores).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import {
  createPhone,
  PHONE_KEY,
  RINGTONE_SRC,
  PHONE_APPS,
  PHONE_CONTACTS,
  PHONE_CLOUD_SAVE_MS,
  PHONE_MUSIC_PLACE_MS,
  PHONE_SHOOT_RERENDER_MS,
  PHONE_FAKE_NOPE_MS,
  PHONE_FAKE_CLEAR_MS,
  PHONE_CALL_TICK_MS,
  PHONE_CLOCK_MS,
} from "../src/phone/phone.js";
import { createMemoryStorage } from "../src/core/store.js";
import { makeCtx, FakeCanvas } from "./fakes.mjs";

/** Relógio falso: os timers só rodam quando o teste manda. */
class FakeTimer {
  constructor() {
    this.pending = [];
    this.n = 0;
  }
  setTimeout(fn, ms) {
    const id = ++this.n;
    this.pending.push({ id, fn, ms, kind: "timeout" });
    return id;
  }
  clearTimeout(id) {
    this.pending = this.pending.filter((t) => t.id !== id);
  }
  setInterval(fn, ms) {
    const id = ++this.n;
    this.pending.push({ id, fn, ms, kind: "interval" });
    return id;
  }
  clearInterval(id) {
    this.clearTimeout(id);
  }
  run(ms) {
    const due = this.pending.filter((t) => t.ms === ms);
    this.pending = this.pending.filter((t) => t.ms !== ms);
    for (const t of due) t.fn();
    return due.length;
  }
  runAll() {
    while (this.pending.length) this.pending.shift().fn();
  }
}

class FakeAudio {
  constructor(src) {
    this.src = src;
    this.loop = false;
    this.currentTime = 0;
    this.played = 0;
    this.paused = 0;
  }
  play() {
    this.played++;
    return { catch: () => {} };
  }
  pause() {
    this.paused++;
  }
}

class FakeYTPlayer {
  constructor(elId, opts) {
    this.elId = elId;
    this.opts = opts;
    this.loaded = [];
    this.played = 0;
    this.paused = 0;
    this.seeks = [];
    this._state = 1;
    this._time = 42;
    if (opts.events && opts.events.onReady) opts.events.onReady({ target: this });
  }
  loadVideoById(id) { this.loaded.push(id); }
  playVideo() { this.played++; }
  pauseVideo() { this.paused++; }
  getPlayerState() { return this._state; }
  getCurrentTime() { return this._time; }
  seekTo(t, allow) { this.seeks.push([t, allow]); }
}

class FakeAudioContext {
  constructor() {
    this.currentTime = 0;
    this.started = 0;
    this.destination = {};
  }
  createOscillator() {
    const ctx = this;
    return {
      frequency: { value: 0 },
      connect() {},
      start() { ctx.started++; },
      stop() {},
    };
  }
  createGain() {
    return { gain: { value: 0 }, connect() {} };
  }
}

/** Monta o celular com fakes. `over.env`/`over.cloud`/`over.hooks` sobrescrevem. */
function makePhone(over = {}) {
  const base = makeCtx();
  const timer = new FakeTimer();
  const storage = over.storage || createMemoryStorage();
  const audio = [];
  const canvas = new FakeCanvas(800, 600);
  const canvases = [];
  const fakeMap = { getCanvas: () => canvas };
  const hooks = {
    ...base.hooks,
    setTimeout: (fn, ms) => timer.setTimeout(fn, ms),
    clearTimeout: (id) => timer.clearTimeout(id),
    setInterval: (fn, ms) => timer.setInterval(fn, ms),
    clearInterval: (id) => timer.clearInterval(id),
    createAudio: (src) => {
      const a = new FakeAudio(src);
      audio.push(a);
      return a;
    },
    createCanvas: () => {
      const c = new FakeCanvas(800, 600);
      canvases.push(c);
      return c;
    },
    map: fakeMap,
    ...(over.hooks || {}),
  };
  if (over.cloud !== undefined) hooks.cloud = over.cloud;
  const phone = createPhone({
    state: base.state,
    runtime: base.runtime,
    env: over.env || null,
    hooks,
    storage,
  });
  return { ...base, phone, timer, storage, audio, canvas, canvases, fakeMap, hooks };
}

/** Alvo falso de clique: `closest` devolve o que o seletor pede. */
function clickTarget(map = {}) {
  return {
    closest: (sel) => map[sel] || null,
    classList: { contains: () => false },
  };
}

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

test("constantes: chave, ringtone, 13 apps (8 originais + 4 extras da PR 36 + banco da PR 45) e 5 contatos", () => {
  assert.equal(PHONE_KEY, "jojo_vtt_phone_v1");
  assert.equal(RINGTONE_SRC, "audio/ringtone.mp4");
  assert.deepEqual(PHONE_APPS.map((a) => a.id), ["cam", "gallery", "zap", "insta", "maps", "notes", "music", "set", "gazeta", "horoscopo", "clima", "relogio", "banco"]);
  assert.deepEqual(PHONE_APPS.map((a) => a.name), ["Câmera", "Galeria", "LilZap", "InstaGrão", "Mapinha", "Anotaê", "Spotifai", "Ajustes", "Gazeta", "Horóscopo", "Clima", "Relógio", "Banco"]);
  // PR 36: InstaGrão, Mapinha e Ajustes liberados (nenhum "em breve").
  assert.equal(PHONE_APPS.find((a) => a.id === "insta").soon, undefined);
  assert.equal(PHONE_APPS.find((a) => a.id === "maps").soon, undefined);
  assert.equal(PHONE_APPS.find((a) => a.id === "set").soon, undefined);
  assert.equal(PHONE_APPS.find((a) => a.id === "cam").soon, undefined);
  assert.deepEqual(PHONE_CONTACTS.map((c) => c.id), ["mae", "firma", "tio", "zé", "ex"]);
  assert.equal(PHONE_CONTACTS[0].last, "Filho, já almoçou?");
  assert.equal(PHONE_CLOUD_SAVE_MS, 400);
  assert.equal(PHONE_MUSIC_PLACE_MS, 300);
  assert.equal(PHONE_SHOOT_RERENDER_MS, 250);
  assert.equal(PHONE_FAKE_NOPE_MS, 3500);
  assert.equal(PHONE_FAKE_CLEAR_MS, 2500);
  assert.equal(PHONE_CALL_TICK_MS, 1000);
  assert.equal(PHONE_CLOCK_MS, 20000);
});

// ---------------------------------------------------------------------------
// Números
// ---------------------------------------------------------------------------

test("fmtNumber formata 11 dígitos e devolve o resto como está", () => {
  const { phone } = makePhone();
  assert.equal(phone.fmtNumber("11955551234"), "(11) 95555-1234");
  assert.equal(phone.fmtNumber("(11) 95555-1234"), "(11) 95555-1234");
  assert.equal(phone.fmtNumber("12345"), "12345");
  assert.equal(phone.fmtNumber(""), "");
  assert.equal(phone.fmtNumber(null), "");
});

test("genNumber gera 119 + 8 dígitos", () => {
  const { phone } = makePhone();
  for (let i = 0; i < 20; i++) assert.match(phone.genNumber(), /^119\d{8}$/);
});

test("phoneNumber: offline usa o número local, online usa o cloud.number", () => {
  const off = makePhone();
  off.phone.phone.data.number = "11911112222";
  assert.equal(off.phone.phoneNumber(), "11911112222");
  const on = makePhone({
    env: { playersMode: true, playersOnline: true },
    cloud: { number: "11999998888", uid: "uid-me" },
  });
  on.phone.phone.data.number = "11911112222";
  assert.equal(on.phone.phoneNumber(), "11999998888");
  const noCloud = makePhone({ env: { playersMode: true, playersOnline: true } });
  assert.equal(noCloud.phone.phoneNumber(), "");
});

// ---------------------------------------------------------------------------
// Load / fill / save
// ---------------------------------------------------------------------------

test("phoneLoad: storage vazio gera número e salva na chave própria", () => {
  const { phone, storage } = makePhone();
  assert.equal(phone.phone.data.number, "");
  phone.phoneLoad();
  assert.match(phone.phone.data.number, /^119\d{8}$/);
  const saved = JSON.parse(storage.getItem(PHONE_KEY));
  assert.equal(saved.number, phone.phone.data.number);
  // Segunda carga não troca o número.
  const n = phone.phone.data.number;
  phone.phoneLoad();
  assert.equal(phone.phone.data.number, n);
});

test("phoneLoad: carrega galeria filtrada (só data:image, máx. 12), chats, notas e contatos", () => {
  const storage = createMemoryStorage();
  storage.setItem(
    PHONE_KEY,
    JSON.stringify({
      gallery: ["data:image/jpeg;base64,a", "https://x/y.png", "data:image/png;base64,b", ...Array.from({ length: 15 }, (_, i) => `data:image/jpeg;base64,${i}`)],
      chats: { mae: [["out", "oi"]] },
      notes: "x".repeat(5000),
      contacts: { 11999990000: { name: "Fulano", uid: "u1", status: "pending" } },
      number: "11922223333",
    }),
  );
  const { phone } = makePhone({ storage });
  phone.phoneLoad();
  assert.equal(phone.phone.data.gallery.length, 12);
  assert.ok(phone.phone.data.gallery.every((g) => g.startsWith("data:image/")));
  assert.deepEqual(phone.phone.data.chats, { mae: [["out", "oi"]] });
  assert.equal(phone.phone.data.notes.length, 4000);
  assert.equal(phone.phone.data.contacts["11999990000"].name, "Fulano");
  assert.equal(phone.phone.data.number, "11922223333");
});

test("phoneFill online ignora o número do raw (o número vem do cloud)", () => {
  const { phone } = makePhone({ env: { playersMode: true, playersOnline: true } });
  phone.phoneFill({ gallery: [], chats: {}, notes: "", contacts: {}, number: "11900000000" });
  assert.equal(phone.phone.data.number, "");
});

test("phoneFill com raw inválido não quebra e zera os campos", () => {
  const { phone } = makePhone();
  phone.phoneFill({ gallery: "não-array", chats: "não-obj", notes: 42, contacts: null });
  assert.deepEqual(phone.phone.data.gallery, []);
  assert.deepEqual(phone.phone.data.chats, {});
  assert.equal(phone.phone.data.notes, "");
  assert.deepEqual(phone.phone.data.contacts, {});
});

test("phoneSave local: sem espaço, descarta a foto mais antiga até caber", () => {
  let calls = 0;
  const failing = {
    getItem: () => null,
    setItem: () => {
      calls++;
      if (calls <= 2) throw new Error("QuotaExceeded");
    },
    removeItem: () => {},
  };
  const { phone } = makePhone({ storage: failing });
  phone.phone.data.gallery = ["data:image/jpeg;base64,1", "data:image/jpeg;base64,2", "data:image/jpeg;base64,3"];
  phone.phoneSave();
  assert.equal(calls, 3); // 2 falhas (pop) + 1 sucesso
  assert.equal(phone.phone.data.gallery.length, 1);
  // Sem galeria e sem espaço, desiste sem lançar.
  const alwaysFail = { getItem: () => null, setItem: () => { throw new Error("x"); }, removeItem: () => {} };
  const p2 = makePhone({ storage: alwaysFail });
  assert.doesNotThrow(() => p2.phone.phoneSave());
});

test("phoneSave online: debounce de 400 ms, um save cancela o anterior", () => {
  let saved = 0;
  const cloud = { number: "11999998888", uid: "uid-me", savePhone: () => { saved++; } };
  const { phone, timer } = makePhone({
    env: { playersMode: true, playersOnline: true },
    cloud,
  });
  phone.phoneSave();
  phone.phoneSave();
  assert.equal(timer.pending.filter((t) => t.ms === 400).length, 1);
  assert.equal(saved, 0);
  timer.run(400);
  assert.equal(saved, 1);
});

test("contactStatus/contactByUid/pendingRequests", () => {
  const { phone } = makePhone();
  assert.equal(phone.contactStatus(undefined), "accepted");
  assert.equal(phone.contactStatus({}), "accepted");
  assert.equal(phone.contactStatus({ status: "pending" }), "pending");
  phone.phone.data.contacts = { "11999990000": { name: "Fulano", uid: "u1", status: "accepted" } };
  assert.equal(phone.contactByUid("u1")[0], "11999990000");
  assert.equal(phone.contactByUid("ninguém"), null);
  phone.phone.requests = {
    u2: { number: "11988887777", status: "pending" },
    u3: { number: "11977776666", status: "accepted" },
    u4: { status: "pending" },
  };
  assert.deepEqual(phone.pendingRequests().map(([k]) => k), ["u2"]);
});

// ---------------------------------------------------------------------------
// Toggle / escape / telas
// ---------------------------------------------------------------------------

test("phoneToggle/phoneEscape: abre, maximiza, reduz e fecha", () => {
  const { phone, doc } = makePhone();
  assert.equal(phone.phone.open, false);
  phone.phoneToggle();
  assert.equal(phone.phone.open, true);
  assert.equal(doc.getElementById("phone").hidden, false);
  phone.phone.max = true;
  phone.phoneEscape();
  assert.equal(phone.phone.max, false);
  assert.equal(phone.phone.open, true);
  phone.phoneEscape();
  assert.equal(phone.phone.open, false);
  assert.equal(doc.getElementById("phone").hidden, true);
  phone.phoneToggle();
  assert.equal(phone.phone.open, true);
  phone.phoneToggle();
  assert.equal(phone.phone.open, false);
  assert.equal(phone.phone.max, false);
});

test("phoneRender: home lista os 13 apps; cam, galeria, notas, música, feed e mapa", () => {
  const { phone, doc } = makePhone();
  phone.phoneGo("home");
  const home = doc.getElementById("ph-view").innerHTML;
  for (const name of ["Câmera", "Galeria", "LilZap", "InstaGrão", "Mapinha", "Anotaê", "Spotifai", "Ajustes", "Gazeta", "Horóscopo", "Clima", "Relógio", "Banco"]) {
    assert.ok(home.includes(name), `falta ${name} na home`);
  }
  phone.phoneGo("cam");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("Câmera"));
  phone.phoneGo("gallery");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("Nenhuma foto ainda"));
  phone.phone.data.gallery = ["data:image/jpeg;base64,a"];
  phone.phoneGo("gallery");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("ph-photo"));
  phone.phoneGo("photo", 0);
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("ph-bigphoto"));
  phone.phoneGo("photo", 5); // sem foto: volta para a galeria
  assert.equal(phone.phone.view, "gallery");
  phone.phone.data.notes = "lembrar do dragão";
  phone.phoneGo("notes");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("lembrar do dragão"));
  phone.phoneGo("music");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("Spotifai"));
  // PR 36: InstaGrão e Mapinha são apps de verdade, sem "em breve".
  phone.phoneGo("insta");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("InstaGrão"));
  assert.ok(!doc.getElementById("ph-view").innerHTML.includes("Em breve"));
  phone.phoneGo("maps");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("Mapinha"));
  assert.ok(!doc.getElementById("ph-view").innerHTML.includes("Em breve"));
});

test("phoneRender zap: contatos fixos + adicionados, sem botão online no modo local", () => {
  const { phone, doc } = makePhone();
  phone.phone.data.contacts = { "11999990000": { name: "Fulano", uid: "u1", status: "accepted" } };
  phone.phoneGo("zap");
  const html = doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes("LilZap"));
  assert.ok(html.includes("Fulano"));
  assert.ok(html.includes("Mãe"));
  assert.ok(html.includes("Grupo da Firma"));
  assert.ok(!html.includes("Adicionar contato"));
  const on = makePhone({ env: { playersMode: true, playersOnline: true }, cloud: { number: "1", uid: "u" } });
  on.phone.phoneGo("zap");
  assert.ok(on.doc.getElementById("ph-view").innerHTML.includes("Adicionar contato"));
});

test("phoneRender chat: contato falso mostra as mensagens e o botão de ligar", () => {
  const { phone, doc } = makePhone();
  phone.phoneGo("chat", "mae");
  const html = doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes("Mãe"));
  assert.ok(html.includes("Filho, já almoçou?"));
  assert.ok(html.includes("ph-callbtn"));
  phone.phoneGo("chat", "inexistente");
  assert.equal(phone.phone.view, "zap"); // sem contato: volta para o zap
});

test("phoneRender call: textos de cada status da ligação", () => {
  const { phone, doc } = makePhone();
  phone.phone.call = { role: "callee", name: "Fulano", status: "ringing" };
  phone.phoneGo("call");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("está ligando..."));
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("Recusar"));
  phone.phone.call = { role: "caller", name: "Fulano", status: "active", startedAt: Date.now() - 65000 };
  phone.phoneGo("call");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("Em ligação · 01:05"));
  phone.phone.call = { role: "caller", name: "Fulano", status: "nope" };
  phone.phoneGo("call");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("Esse número não atende."));
  phone.phone.call = { role: "caller", name: "Fulano", status: "busy" };
  phone.phoneGo("call");
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("Celular ocupado."));
  phone.phone.call = null;
  phone.phoneGo("call");
  assert.equal(phone.phone.view, "home"); // sem ligação: volta para a home
});

// ---------------------------------------------------------------------------
// Bateria / saúde
// ---------------------------------------------------------------------------

test("phoneDead: bateria 0 mostra 'Sem bateria' e trava a volta; broken mostra is-broken", () => {
  const { phone, doc } = makePhone();
  assert.equal(phone.phoneDead(), false);
  phone.phone.health.battery = 0;
  assert.equal(phone.phoneDead(), true);
  phone.phoneGo("home");
  const html = doc.getElementById("ph-view").innerHTML;
  assert.ok(html.includes("Sem bateria"));
  assert.ok(html.includes("Carregue o celular."));
  assert.equal(doc.getElementById("ph-back").disabled, true);
  phone.phone.health.battery = 50;
  phone.phone.health.broken = true;
  phone.phoneApplyHealth();
  const scr = doc.getElementById("ph-screen");
  assert.equal(scr.classList.contains("is-broken"), true);
  assert.equal(scr.classList.contains("is-dead"), false);
  assert.equal(doc.getElementById("ph-bat").textContent, "5G 50%");
  phone.phone.health.battery = 0;
  phone.phoneApplyHealth();
  assert.equal(scr.classList.contains("is-dead"), true);
  assert.equal(scr.classList.contains("is-broken"), false);
});

test("phoneClock escreve a hora no formato pt-BR", () => {
  const { phone, doc } = makePhone();
  phone.phoneClock();
  assert.match(doc.getElementById("ph-clock").textContent, /^\d{2}:\d{2}$/);
});

// ---------------------------------------------------------------------------
// Mensagens e contatos
// ---------------------------------------------------------------------------

test("phoneSendMessage: contato falso guarda local e trunca em 200", () => {
  const { phone, doc } = makePhone();
  phone.phoneGo("chat", "mae");
  phone.phoneSendMessage("x".repeat(250));
  // Só a enviada vive em data.chats (as 2 fixas são do PHONE_CONTACTS);
  // na tela, as 3 aparecem juntas.
  assert.equal(phone.phone.data.chats.mae.length, 1);
  assert.deepEqual(phone.phone.data.chats.mae[0], ["out", "x".repeat(200)]);
  assert.ok(doc.getElementById("ph-view").innerHTML.includes("x".repeat(200)));
});

test("phoneSendMessage: contato real aceito usa o cloud; recusado não envia", () => {
  const sent = [];
  const cloud = { number: "1", uid: "me", sendChat: (uid, text) => sent.push([uid, text]) };
  const { phone } = makePhone({ env: { playersMode: true, playersOnline: true }, cloud });
  phone.phone.data.contacts = { "11999990000": { name: "Fulano", uid: "u1", status: "accepted" } };
  phone.phone.arg = "11999990000";
  phone.phoneSendMessage("oi");
  assert.deepEqual(sent, [["u1", "oi"]]);
  phone.phone.data.contacts["11999990000"].status = "declined";
  phone.phoneSendMessage("oi de novo");
  assert.equal(sent.length, 1);
});

test("phoneAddContact: número inválido, próprio número e número não encontrado", async () => {
  const cloud = { number: "11988887777", uid: "me", lookupNumber: async () => null };
  const { phone, doc } = makePhone({ env: { playersMode: true, playersOnline: true }, cloud });
  await phone.phoneAddContact("X", "123");
  assert.equal(doc.getElementById("ph-add-err").textContent, "Número inválido.");
  await phone.phoneAddContact("Eu", "11988887777");
  assert.equal(doc.getElementById("ph-add-err").textContent, "Esse é o seu número.");
  await phone.phoneAddContact("X", "11999990000");
  assert.equal(doc.getElementById("ph-add-err").textContent, "Número não encontrado.");
});

test("phoneAddContact: número conhecido adiciona o contato e abre o chat", async () => {
  const calls = { listen: [], watch: [] };
  const cloud = {
    number: "11988887777",
    uid: "me",
    lookupNumber: async (d) => (d === "11999990000" ? "u-other" : null),
    playerName: async () => "Fulano",
    sendRequest: async () => "pending",
    listenChat: (d, uid) => calls.listen.push([d, uid]),
    watchRequest: (d, uid) => calls.watch.push([d, uid]),
  };
  const { phone } = makePhone({ env: { playersMode: true, playersOnline: true }, cloud });
  await phone.phoneAddContact("", "11999990000");
  assert.equal(phone.phone.data.contacts["11999990000"].name, "Fulano");
  assert.equal(phone.phone.data.contacts["11999990000"].status, "pending");
  assert.deepEqual(calls.listen, [["11999990000", "u-other"]]);
  assert.deepEqual(calls.watch, [["11999990000", "u-other"]]);
  assert.equal(phone.phone.view, "chat");
  assert.equal(phone.phone.arg, "11999990000");
  // Contato já existente: vai direto para o chat, sem cloud.
  await phone.phoneAddContact("Fulano", "11999990000");
  assert.equal(phone.phone.view, "chat");
});

test("phoneAddContact: pedido pendente da outra pessoa é aceito ao adicionar de volta", async () => {
  const cloud = { number: "1", uid: "me", lookupNumber: async () => "u-other" };
  const { phone } = makePhone({ env: { playersMode: true, playersOnline: true }, cloud });
  phone.phone.requests = { "u-other": { number: "11999990000", status: "pending" } };
  await phone.phoneAddContact("Fulano", "11999990000");
  assert.equal(phone.phone.data.contacts["11999990000"].status, "accepted");
  assert.equal(phone.phone.view, "zap");
});

test("phoneAcceptRequest/phoneDeclineRequest: estado do celular + gancho do cloud", () => {
  let accepted = 0;
  let declined = 0;
  const cloud = {
    number: "1",
    uid: "me",
    onRequestAccepted: () => { accepted++; },
    onRequestDeclined: () => { declined++; },
  };
  const { phone } = makePhone({ env: { playersMode: true, playersOnline: true }, cloud });
  phone.phone.requests = { u2: { number: "11988887777", status: "pending" } };
  phone.phone.reqNames = { u2: "Beltrano" };
  phone.phoneAcceptRequest("u2", phone.phone.reqNames.u2); // o nome vem do input (reqNames), como no initPhone
  assert.equal(phone.phone.data.contacts["11988887777"].name, "Beltrano");
  assert.equal(phone.phone.data.contacts["11988887777"].status, "accepted");
  assert.equal(phone.phone.requests.u2.status, "accepted");
  assert.equal(phone.phone.reqNames.u2, undefined);
  assert.equal(accepted, 1);
  phone.phone.requests = { u3: { number: "11977776666", status: "pending" } };
  phone.phoneDeclineRequest("u3");
  assert.equal(phone.phone.requests.u3.status, "declined");
  assert.equal(declined, 1);
  phone.phoneAcceptRequest("inexistente"); // sem pedido: não faz nada
  assert.equal(Object.keys(phone.phone.data.contacts).length, 1);
});

test("lastCloudMsg devolve a última mensagem do chat do cloud", () => {
  const { phone } = makePhone();
  assert.equal(phone.lastCloudMsg("11999990000"), "");
  phone.phone.cloudChats = { "11999990000": [{ text: "oi" }, { text: "tudo bem?" }] };
  assert.equal(phone.lastCloudMsg("11999990000"), "tudo bem?");
});

// ---------------------------------------------------------------------------
// Ringtone e ligações
// ---------------------------------------------------------------------------

test("ringStart/ringStop: cria o Audio do ringtone em loop e pausa", () => {
  const { phone, audio } = makePhone();
  phone.ringStart();
  assert.equal(audio.length, 1);
  assert.equal(audio[0].src, RINGTONE_SRC);
  assert.equal(audio[0].loop, true);
  assert.equal(audio[0].played, 1);
  phone.ringStart(); // reusa o mesmo Audio
  assert.equal(audio.length, 1);
  assert.equal(audio[0].played, 2);
  phone.ringStop();
  assert.equal(audio[0].paused, 1);
});

test("ringUnlock: gesto pré-carrega o mesmo Audio mudo e libera o toque assíncrono", async () => {
  const { phone, audio } = makePhone();
  assert.equal(typeof phone.ringUnlock, "function");
  await phone.ringUnlock();
  assert.equal(audio.length, 1);
  assert.equal(audio[0].played, 1);
  assert.equal(audio[0].paused, 1);
  assert.equal(audio[0].muted, false);
  assert.equal(audio[0].volume, 1);
  assert.equal(phone.getRingState().unlocked, true);
  // A chamada recebida chega depois, fora de um gesto: reusa o
  // elemento já liberado e toca audível.
  phone.ringStart({ vibrate: true });
  assert.equal(audio.length, 1);
  assert.equal(audio[0].played, 2);
  assert.equal(audio[0].muted, false);
});

test("ringStart bloqueado por autoplay: próximo gesto tenta de novo sem perder a chamada", async () => {
  let attempts = 0;
  const audio = {
    src: "", loop: false, currentTime: 0, muted: false, volume: 1, played: 0, paused: 0,
    play() {
      this.played++;
      attempts++;
      return attempts === 1
        ? Promise.reject(Object.assign(new Error("blocked"), { name: "NotAllowedError" }))
        : Promise.resolve();
    },
    pause() { this.paused++; },
  };
  const { phone } = makePhone({ hooks: { createAudio: (src) => { audio.src = src; return audio; } } });
  phone.ringStart({ vibrate: true });
  await Promise.resolve();
  assert.equal(phone.getRingState().wanted, true);
  assert.equal(phone.getRingState().unlocked, false);
  await phone.ringUnlock();
  assert.equal(audio.played, 2);
  assert.equal(audio.muted, false);
  assert.equal(phone.getRingState().unlocked, true);
  phone.ringStop();
  assert.equal(phone.getRingState().wanted, false);
});

test("initPhone: primeiro gesto na página libera o ringtone do receptor", async () => {
  const { phone, doc, audio } = makePhone({ env: { playersMode: true, playersOnline: true } });
  phone.initPhone();
  assert.ok(doc.listeners.pointerdown?.length);
  assert.ok(doc.listeners.keydown?.length);
  doc.fire("pointerdown");
  await Promise.resolve();
  assert.equal(audio.length, 1);
  assert.equal(audio[0].played, 1);
  assert.equal(audio[0].paused, 1);
  assert.equal(phone.getRingState().unlocked, true);
});

test("ringUnlock também prepara o áudio remoto da voz (mesma classe de autoplay)", async () => {
  const { phone, doc } = makePhone();
  const remote = doc.getElementById("ph-remote-audio");
  remote.srcObject = null;
  remote.muted = false;
  remote.played = 0;
  remote.paused = 0;
  remote.play = () => { remote.played++; return Promise.resolve(); };
  remote.pause = () => { remote.paused++; };
  await phone.ringUnlock();
  assert.equal(remote.played, 1);
  assert.equal(remote.paused, 1);
  assert.equal(remote.muted, false);
  assert.equal(remote.playsInline, true);
});

test("callShow/callClear: abre a tela de ligação e limpa o tick", () => {
  const { phone, timer } = makePhone();
  phone.phone.call = { role: "caller", name: "Fulano", status: "calling" };
  phone.callShow();
  assert.equal(phone.phone.open, true);
  assert.equal(phone.phone.view, "call");
  assert.equal(timer.pending.filter((t) => t.ms === 1000).length, 1);
  phone.callClear();
  assert.equal(phone.phone.call, null);
  assert.equal(phone.phone.view, "home");
  assert.equal(timer.pending.filter((t) => t.ms === 1000).length, 0);
});

test("phoneCallStart falso: toca, vira 'não atende' em 3500 ms e limpa em 2500 ms", () => {
  const { phone, timer, audio } = makePhone();
  phone.phone.arg = "mae";
  phone.phoneCallStart();
  assert.deepEqual(
    { role: phone.phone.call.role, name: phone.phone.call.name, status: phone.phone.call.status, fake: phone.phone.call.fake },
    { role: "caller", name: "Mãe", status: "calling", fake: true },
  );
  assert.equal(audio[0].played, 1);
  assert.equal(phone.phone.view, "call");
  assert.equal(timer.run(3500), 1);
  assert.equal(phone.phone.call.status, "nope");
  assert.equal(audio[0].paused, 1);
  assert.equal(timer.run(2500), 1);
  assert.equal(phone.phone.call, null);
});

test("phoneCallStart real: aceito e pending usam o cloud (pending reconcilia lá); recusado não liga", () => {
  // PR 38: `pending` local pode ser status velho de quem
  // solicitou — o celular delega e o cloud reconcilia a
  // partir de `requests`, ligando só com aceite comprovado.
  const started = [];
  const cloud = { number: "1", uid: "me", callStart: (uid, name) => started.push([uid, name]) };
  const { phone } = makePhone({ env: { playersMode: true, playersOnline: true }, cloud });
  phone.phone.data.contacts = { "11999990000": { name: "Fulano", uid: "u1", status: "pending" } };
  phone.phone.arg = "11999990000";
  phone.phoneCallStart();
  assert.deepEqual(started, [["u1", "Fulano"]]);
  phone.phone.data.contacts["11999990000"].status = "declined";
  phone.phoneCallStart();
  assert.deepEqual(started, [["u1", "Fulano"]], "recusado não delega nem liga");
  phone.phone.data.contacts["11999990000"].status = "accepted";
  phone.phoneCallStart();
  assert.deepEqual(started, [["u1", "Fulano"], ["u1", "Fulano"]]);
});

// ---------------------------------------------------------------------------
// YouTube (Spotifai)
// ---------------------------------------------------------------------------

test("ytId extrai o id de watch, youtu.be, embed, shorts e live", () => {
  const { phone } = makePhone();
  assert.equal(phone.ytId("https://www.youtube.com/watch?v=AbC123_-xYz"), "AbC123_-xYz");
  assert.equal(phone.ytId("https://youtu.be/AbC123_-xYz?t=10"), "AbC123_-xYz");
  assert.equal(phone.ytId("https://www.youtube.com/embed/AbC123_-xYz"), "AbC123_-xYz");
  assert.equal(phone.ytId("https://www.youtube.com/shorts/AbC123_-xYz"), "AbC123_-xYz");
  assert.equal(phone.ytId("https://www.youtube.com/live/AbC123_-xYz"), "AbC123_-xYz");
  assert.equal(phone.ytId("https://example.com/"), null);
  assert.equal(phone.ytId(""), null);
  assert.equal(phone.ytId(null), null);
});

test("ytPlay: link inválido avisa; link válido cria o player e marca a música", async () => {
  const { phone, doc, fakeWindow, calls } = makePhone();
  const players = [];
  fakeWindow.YT = {
    Player: class extends FakeYTPlayer {
      constructor(elId, opts) {
        super(elId, opts);
        players.push(this);
      }
    },
  };
  await phone.ytPlay("https://example.com/");
  assert.deepEqual(calls.notify, [["Link do YouTube inválido.", "warn"]]);
  assert.equal(players.length, 0);
  await phone.ytPlay("https://www.youtube.com/watch?v=AbC123_-xYz");
  assert.equal(players.length, 1);
  assert.equal(players[0].elId, "ph-yt");
  assert.equal(players[0].opts.videoId, "AbC123_-xYz");
  assert.equal(players[0].opts.playerVars.autoplay, 1);
  assert.equal(phone.phone.music, "AbC123_-xYz");
  assert.equal(players[0].played, 1); // onReady → playVideo
  assert.equal(doc.getElementById("ph-music-host").classList.contains("has-video"), true);
  // Segunda música reusa o player.
  await phone.ytPlay("https://youtu.be/ZzZ999_-aBc");
  assert.equal(players.length, 1);
  assert.deepEqual(players[0].loaded, ["ZzZ999_-aBc"]);
});

test("ytLoadApi injeta o script do YouTube e resolve no callback", async () => {
  const { phone, doc, fakeWindow } = makePhone();
  assert.equal(fakeWindow.YT, undefined);
  const p = phone.ytLoadApi();
  const scripts = doc.head.children;
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, "https://www.youtube.com/iframe_api");
  assert.equal(typeof fakeWindow.onYouTubeIframeAPIReady, "function");
  fakeWindow.onYouTubeIframeAPIReady();
  await p;
  // Segunda chamada reusa a mesma promessa (sem segundo script).
  const p2 = phone.ytLoadApi();
  assert.equal(doc.head.children.length, 1);
  await p2;
});

test("ytCmd: toggle/pausa, voltar e avançar 10s", () => {
  const { phone } = makePhone();
  phone.ytCmd("toggle"); // sem player: não faz nada
  const player = new FakeYTPlayer("ph-yt", {});
  phone.setYtPlayer(player);
  assert.equal(phone.getYtPlayer(), player);
  player._state = 1;
  phone.ytCmd("toggle");
  assert.equal(player.paused, 1);
  player._state = 2;
  phone.ytCmd("toggle");
  assert.equal(player.played, 1);
  phone.ytCmd("back");
  assert.deepEqual(player.seeks, [[32, true]]); // 42 - 10
  player._time = 5;
  phone.ytCmd("back");
  assert.deepEqual(player.seeks[1], [0, true]); // não volta abaixo de 0
  phone.ytCmd("fwd");
  assert.deepEqual(player.seeks[2], [15, true]);
});

test("phonePlaceMusic: fora da tela de música o vídeo fica is-away", () => {
  const { phone, doc } = makePhone();
  phone.phone.view = "home";
  phone.phonePlaceMusic();
  assert.equal(doc.getElementById("ph-music-host").classList.contains("is-away"), true);
});

// ---------------------------------------------------------------------------
// Foto da cena
// ---------------------------------------------------------------------------

test("captureScene devolve JPEG e respeita maxW/qualidade", () => {
  const { phone, canvases } = makePhone();
  const data = phone.captureScene();
  assert.ok(data.startsWith("data:image/jpeg"));
  assert.equal(canvases[0].ctx.ops.filter((o) => o.op === "drawImage").length, 1);
  const out = phone.captureScene(520, 0.6);
  assert.ok(out.startsWith("data:image/jpeg"));
  assert.equal(canvases[1].width, 520);
  assert.equal(canvases[1].height, 390);
});

test("phoneShoot: guarda a foto, limita a galeria e dispara o flash", () => {
  const { phone, doc, timer, storage } = makePhone();
  phone.phone.view = "cam";
  phone.phoneShoot();
  assert.equal(phone.phone.data.gallery.length, 1);
  assert.ok(phone.phone.data.gallery[0].startsWith("data:image/jpeg"));
  assert.equal(doc.getElementById("ph-flash").classList.contains("go"), true);
  assert.equal(timer.pending.filter((t) => t.ms === 250).length, 1);
  const saved = JSON.parse(storage.getItem(PHONE_KEY));
  assert.equal(saved.gallery.length, 1);
  // Offline: no máximo 12 fotos.
  for (let i = 0; i < 15; i++) phone.phoneShoot();
  assert.equal(phone.phone.data.gallery.length, 12);
});

test("phoneShoot online: no máximo 6 fotos e captura menor (520/0.6)", () => {
  const { phone } = makePhone({ env: { playersMode: true, playersOnline: true }, cloud: { number: "1", uid: "me" } });
  for (let i = 0; i < 10; i++) phone.phoneShoot();
  assert.equal(phone.phone.data.gallery.length, 6);
});

test("phoneShoot sem mapa: avisa que a câmera falhou, sem lançar", () => {
  const ctx = makePhone({ hooks: { map: null } });
  ctx.runtime.map = null; // sem mapa em hooks nem em runtime
  ctx.phone.phoneShoot();
  assert.ok(ctx.calls.notify.some(([m, v]) => m === "A câmera do celular falhou." && v === "warn"));
  assert.equal(ctx.phone.phone.data.gallery.length, 0);
});

// ---------------------------------------------------------------------------
// phoneNotify
// ---------------------------------------------------------------------------

test("phoneNotify: sem AudioContext não faz nada; com AudioContext toca o bip", () => {
  const { phone, doc } = makePhone();
  assert.doesNotThrow(() => phone.phoneNotify());
  assert.equal(doc.getElementById("phone-fab").classList.contains("has-new"), true);
  const { phone: p2, fakeWindow } = makePhone();
  fakeWindow.AudioContext = FakeAudioContext;
  p2.phone.open = true; // aberto: não marca has-new
  assert.doesNotThrow(() => p2.phoneNotify());
});

// ---------------------------------------------------------------------------
// initPhone
// ---------------------------------------------------------------------------

test("initPhone: carrega, liga os listeners e o relógio de 20 s (só jogadores)", () => {
  const { phone, doc, fakeWindow, timer } = makePhone({ env: { playersMode: true, playersOnline: false } });
  phone.initPhone();
  assert.match(phone.phone.data.number, /^119\d{8}$/);
  assert.equal(doc.getElementById("phone-fab").listeners.click.length, 1);
  assert.equal(doc.getElementById("ph-close").listeners.click.length, 1);
  assert.equal(doc.getElementById("ph-expand").listeners.click.length, 1);
  assert.equal(doc.getElementById("ph-back").listeners.click.length, 1);
  assert.equal(doc.getElementById("ph-home").listeners.click.length, 1);
  assert.equal(doc.getElementById("ph-view").listeners.click.length, 1);
  assert.equal(doc.getElementById("ph-view").listeners.submit.length, 1);
  assert.equal(doc.getElementById("ph-view").listeners.input.length, 1);
  assert.equal(fakeWindow.listeners.resize.length, 1);
  assert.equal(timer.pending.filter((t) => t.ms === 20000).length, 1);
  // Clicar no fab abre o celular.
  doc.getElementById("phone-fab").fire("click", {});
  assert.equal(phone.phone.open, true);
});

test("initPhone: clique em app, contato, foto e ações navegam as telas", () => {
  const { phone, doc } = makePhone({ env: { playersMode: true, playersOnline: false } });
  phone.initPhone();
  const view = doc.getElementById("ph-view");
  view.fire("click", { target: clickTarget({ "[data-app]": { dataset: { app: "cam" } } }) });
  assert.equal(phone.phone.view, "cam");
  view.fire("click", { target: clickTarget({ "[data-app]": { dataset: { app: "gallery" } } }) });
  assert.equal(phone.phone.view, "gallery");
  phone.phone.data.gallery = ["data:image/jpeg;base64,a"];
  view.fire("click", { target: clickTarget({ "[data-photo]": { dataset: { photo: "0" } } }) });
  assert.equal(phone.phone.view, "photo");
  assert.equal(phone.phone.arg, 0);
  view.fire("click", { target: clickTarget({ "[data-act]": { dataset: { act: "del-photo" } } }) });
  assert.equal(phone.phone.data.gallery.length, 0);
  assert.equal(phone.phone.view, "gallery");
  view.fire("click", { target: clickTarget({ "[data-contact]": { dataset: { contact: "mae" } } }) });
  assert.equal(phone.phone.view, "chat");
  assert.equal(phone.phone.arg, "mae");
  // Com bateria zerada, o clique não faz nada.
  phone.phone.health.battery = 0;
  view.fire("click", { target: clickTarget({ "[data-app]": { dataset: { app: "music" } } }) });
  assert.equal(phone.phone.view, "chat");
});

test("initPhone: submit do chat envia a mensagem; input de notas salva", () => {
  const { phone, doc } = makePhone({ env: { playersMode: true, playersOnline: false } });
  phone.initPhone();
  phone.phoneGo("chat", "mae");
  const view = doc.getElementById("ph-view");
  const input = doc.getElementById("ph-msg-input");
  input.value = "  oi, mãe!  ";
  view.fire("submit", { target: { id: "ph-compose" }, preventDefault: () => {} });
  assert.equal(phone.phone.data.chats.mae.at(-1)[1], "oi, mãe!");
  assert.equal(input.value, "");
  view.fire("input", {
    target: { id: "ph-notes", value: "anotação", classList: { contains: () => false }, closest: () => null },
  });
  assert.equal(phone.phone.data.notes, "anotação");
});

test("initPhone: no modo mestre não liga nada; sem documento não lança", () => {
  const master = makePhone({ env: { playersMode: false, playersOnline: false } });
  master.phone.initPhone();
  assert.equal(master.doc.getElementById("phone-fab").listeners.click, undefined);
  const { phone } = makePhone({ hooks: { document: null, window: null, getEl: () => null } });
  assert.doesNotThrow(() => phone.initPhone());
  assert.match(phone.phone.data.number, /^119\d{8}$/); // o load roda mesmo sem DOM
});

test("phoneToggle/phoneEscape via hooks do app (tecla P / Escape da câmera)", () => {
  const { phone } = makePhone({ env: { playersMode: true, playersOnline: false } });
  phone.initPhone();
  phone.phoneToggle();
  assert.equal(phone.phone.open, true);
  phone.phoneEscape();
  assert.equal(phone.phone.open, false);
});
