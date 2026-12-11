/**
 * Xandre — src/phone/phone.js
 * PR 8 (Celular do jogador — seção 12c de `mapa3d.js`, linhas 5894–6459)
 *
 * O celular dos jogadores, extraído VERBATIM da seção 12c: HTML/CSS
 * por cima do mapa, minimizado no canto; o botão do canto superior
 * esquerdo amplia como modal central. Online (Firebase): cada
 * jogador tem o próprio celular (número fictício, galeria, contatos,
 * bateria/quebra pelo mestre). Local: dados só desta aba
 * (localStorage próprio, nunca o save).
 *
 * Injeção (padrão dos PRs 1–7): `document`, `window`, `localStorage`,
 * `setTimeout`/`clearTimeout`/`setInterval`/`clearInterval`,
 * `Audio`, o player do YouTube (`window.YT`) e o mapa
 * (`hooks.map` ou `runtime.map`) vêm de `hooks` (e, sem eles, dos
 * globais do navegador). Em Node sem injeção, as funções que
 * precisam do DOM saem sem efeito em vez de lançar — mesma
 * divergência intencional do PR 1 com `saveInfoEl`.
 *
 * O que AINDA NÃO está ligado (hooks, ver docs/PR8.md):
 * - 12e online/Firebase: `hooks.cloud` — objeto com `number`,
 *   `uid` e os métodos `savePhone`, `lookupNumber`, `playerName`,
 *   `sendRequest`, `listenChat`, `watchRequest`, `sendChat`,
 *   `callStart`, `callAccept`, `callEnd`, `onRequestAccepted`,
 *   `onRequestDeclined`. Sem ele, o celular funciona em modo
 *   local (offline): `phoneNumber()` usa `phone.data.number`,
 *   `phoneSave()` grava no `PHONE_KEY`, e as ações online
 *   viram no-op ou erro "Número não encontrado." — como no
 *   original quando não há Firebase.
 * - `phoneAcceptRequest` / `phoneDeclineRequest` (seção 12e,
 *   linhas 7057–7095) aqui fazem só a parte do estado do celular
 *   (contatos, `requests`, `phoneSave`, `phoneRender`); o PR 12e
 *   acrescenta a parte do Firebase (`rref(...).update(...)` e
 *   `cloudListenChat`) via `hooks.cloud.onRequestAccepted` /
 *   `onRequestDeclined`.
 * - 12d névoa de visão e 12e online continuam fora deste PR.
 *
 * `initPhone` só roda na visão do jogador: o `bootstrapPlayers`
 * (seção 13, PR 7) é quem o chama, e a factory ainda guarda
 * `env.playersMode` — com `env` presente e `playersMode` falso,
 * `initPhone` não faz nada.
 *
 * PR 35 — toque de quem RECEBE: quem liga dispara o ringtone
 * dentro do clique (gesto do usuário), mas quem recebe dispara
 * num callback assíncrono do Firebase; navegadores móveis
 * podem bloquear esse `play()` por autoplay e o erro era
 * engolido em silêncio. Agora o primeiro gesto na página
 * pré-carrega o MESMO elemento de áudio (mudo), a chamada
 * recebida reusa esse elemento já liberado e, se um `play()`
 * ainda for bloqueado, o próximo gesto tenta de novo enquanto
 * a ligação estiver tocando. Quem recebe também vibra, quando
 * o aparelho suporta.
 *
 * Tempos originais, sem arredondar: debounce do save online
 * 400 ms, `phonePlaceMusic` 300 ms após abrir, rerender da foto
 * 250 ms, ligação falsa "não atende" 3.500 ms + limpar 2.500 ms,
 * tick da ligação 1.000 ms, relógio 20.000 ms.
 */

"use strict";

import { $, ic, escapeHTML, initials } from "../core/utils.js";

/** Chave do localStorage do celular (nunca o save do mapa). */
export const PHONE_KEY = "jojo_vtt_phone_v1";
/** Toque de ligação (o arquivo já existe no repo, em `audio/`). */
export const RINGTONE_SRC = "audio/ringtone.mp4";
export const PHONE_APPS = [
  { id: "cam", name: "Câmera", ico: "📷", bg: "linear-gradient(135deg,#5b6472,#2b303a)" },
  { id: "gallery", name: "Galeria", ico: "🖼️", bg: "linear-gradient(135deg,#f59e0b,#ef4444)" },
  { id: "zap", name: "LilZap", ico: "💬", bg: "linear-gradient(135deg,#22c55e,#15803d)" },
  { id: "insta", name: "InstaGrão", ico: "📸", bg: "linear-gradient(135deg,#a855f7,#ec4899)", soon: true },
  { id: "maps", name: "Mapinha", ico: "🗺️", bg: "linear-gradient(135deg,#38bdf8,#2563eb)", soon: true },
  { id: "notes", name: "Anotaê", ico: "📝", bg: "linear-gradient(135deg,#facc15,#ca8a04)" },
  { id: "music", name: "Spotifai", ico: "🎧", bg: "linear-gradient(135deg,#34d399,#0f766e)" },
  { id: "set", name: "Ajustes", ico: "⚙️", bg: "linear-gradient(135deg,#94a3b8,#475569)", soon: true },
];
export const PHONE_CONTACTS = [
  { id: "mae", name: "Mãe", last: "Filho, já almoçou?", msgs: [["in", "Filho, já almoçou?"], ["in", "Leva casaco, tá frio 🧥"]] },
  { id: "firma", name: "Grupo da Firma 🏢", last: "Reunião amanhã às 8h (obrigatória)", msgs: [["in", "Pessoal, reunião amanhã às 8h"], ["in", "Reunião amanhã às 8h (obrigatória)"]] },
  { id: "tio", name: "Tio do Pavê", last: "Bom dia 🌞🙏 corrente abençoada", msgs: [["in", "Bom dia 🌞🙏"], ["in", "Corrente abençoada, repasse pra 10 pessoas"]] },
  { id: "zé", name: "Delivery do Seu Zé", last: "Seu pedido saiu pra entrega!", msgs: [["in", "Seu pedido saiu pra entrega!"], ["in", "Se não atender o interfone eu deixo com o porteiro"]] },
  { id: "ex", name: "Não Atender", last: "Visualizado", msgs: [["out", "oi"], ["out", "sei que você viu"]] },
];

/** Debounce do save online (original: 400 ms). */
export const PHONE_CLOUD_SAVE_MS = 400;
/** Espera antes de reposicionar o vídeo do Spotifai ao abrir (original: 300 ms). */
export const PHONE_MUSIC_PLACE_MS = 300;
/** Espera antes de rerenderizar após tirar a foto (original: 250 ms). */
export const PHONE_SHOOT_RERENDER_MS = 250;
/** Ligação falsa: tempo até virar "não atende" (original: 3500 ms). */
export const PHONE_FAKE_NOPE_MS = 3500;
/** Ligação falsa: tempo até limpar a tela após "não atende" (original: 2500 ms). */
export const PHONE_FAKE_CLEAR_MS = 2500;
/** Tick do relógio da ligação (original: 1000 ms). */
export const PHONE_CALL_TICK_MS = 1000;
/** Intervalo do relógio do celular (original: 20000 ms). */
export const PHONE_CLOCK_MS = 20000;

/** Storage em memória (fallback para Node/testes; o navegador usa o localStorage real). */
function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
  };
}

export function createPhone({ state, runtime = {}, env = null, hooks = {}, storage = null } = {}) {
  if (!state) {
    throw new Error("createPhone({ state }): state é obrigatório.");
  }

  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const win =
    hooks.window !== undefined
      ? hooks.window
      : typeof window !== "undefined"
        ? window
        : null;
  const getEl = hooks.getEl || $;
  const setTimeoutFn =
    hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimeoutFn =
    hooks.clearTimeout || ((id) => clearTimeout(id));
  const setIntervalFn =
    hooks.setInterval ||
    (win && typeof win.setInterval === "function"
      ? (fn, ms) => win.setInterval(fn, ms)
      : (fn, ms) => setInterval(fn, ms));
  const clearIntervalFn =
    hooks.clearInterval ||
    (win && typeof win.clearInterval === "function"
      ? (id) => win.clearInterval(id)
      : (id) => clearInterval(id));
  const warn = hooks.warn || ((...args) => console.warn(...args));
  const notify =
    hooks.notify || ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const phoneStorage =
    storage ||
    hooks.storage ||
    (typeof globalThis !== "undefined" && globalThis.localStorage
      ? globalThis.localStorage
      : memoryStorage());
  // `Audio` injetável (o original usa `new Audio(...)` direto).
  // Resolvido na hora do uso (PR 35): capturar o construtor na
  // criação do módulo deixava o ringtone mudo para sempre se o
  // `Audio` só aparecesse depois do `createPhone`.
  const createAudio = (src) => {
    if (typeof hooks.createAudio === "function") return hooks.createAudio(src);
    if (win && win.Audio) return new win.Audio(src);
    if (typeof Audio !== "undefined") return new Audio(src);
    return null;
  };
  // `document.createElement("canvas")` injetável (o original usa o
  // `document` direto; o fake de `document` dos testes não cria
  // canvas de verdade, então os testes passam um aqui).
  const createCanvasEl =
    hooks.createCanvas ||
    (doc ? (tag) => doc.createElement(tag) : null);

  const isOnline = () => !!(env && env.playersOnline);
  const getCloud = () => hooks.cloud || null;
  const cloudNumber = () => {
    const c = getCloud();
    return c && typeof c.number === "string" ? c.number : "";
  };
  const cloudUid = () => {
    const c = getCloud();
    return c && typeof c.uid === "string" ? c.uid : "";
  };
  const getMap = () => hooks.map || runtime.map || null;
  const tokenMarkers = () => runtime.tokenMarkers || new Map();

  // --- adaptadores do cloud (12e): no-op / null sem Firebase --------
  const cloudSavePhone = () => {
    const c = getCloud();
    if (c && typeof c.savePhone === "function") return c.savePhone();
  };
  const cloudLookupNumber = async (digits) => {
    const c = getCloud();
    return c && typeof c.lookupNumber === "function" ? c.lookupNumber(digits) : null;
  };
  const cloudPlayerName = async (uid) => {
    const c = getCloud();
    return c && typeof c.playerName === "function" ? c.playerName(uid) : null;
  };
  const cloudSendRequest = async (uid) => {
    const c = getCloud();
    return c && typeof c.sendRequest === "function" ? c.sendRequest(uid) : null;
  };
  const cloudListenChat = (digits, uid) => {
    const c = getCloud();
    if (c && typeof c.listenChat === "function") c.listenChat(digits, uid);
  };
  const cloudWatchRequest = (digits, uid) => {
    const c = getCloud();
    if (c && typeof c.watchRequest === "function") c.watchRequest(digits, uid);
  };
  const cloudSendChat = (uid, text) => {
    const c = getCloud();
    if (c && typeof c.sendChat === "function") c.sendChat(uid, text);
  };
  const cloudCallStart = (uid, name) => {
    const c = getCloud();
    if (c && typeof c.callStart === "function") c.callStart(uid, name);
  };
  const cloudCallAccept = () => {
    const c = getCloud();
    if (c && typeof c.callAccept === "function") c.callAccept();
  };
  const cloudCallEnd = (status) => {
    const c = getCloud();
    if (c && typeof c.callEnd === "function") c.callEnd(status);
  };

  const phone = {
    open: false,
    max: false,
    view: "home",
    arg: null,
    data: { gallery: [], chats: {}, notes: "", contacts: {}, number: "" },
    health: { battery: 100, broken: false },
    call: null,
    cloudChats: {},
    requests: {},
    reqNames: {},
  };
  const contactStatus = (c) => (c && c.status) || "accepted"; // contatos antigos (sem status) valem como aceitos
  const contactByUid = (uid) => Object.entries(phone.data.contacts || {}).find(([, c]) => c && c.uid === uid) || null;
  const pendingRequests = () => Object.entries(phone.requests || {}).filter(([, r]) => r && r.number && r.status === "pending");

  const fmtNumber = (d) => {
    d = String(d || "").replace(/\D/g, "");
    return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d;
  };
  const genNumber = () => "119" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
  const phoneNumber = () => (isOnline() ? cloudNumber() : phone.data.number);
  const phoneDead = () => phone.health.battery <= 0;

  function phoneLoad() {
    try {
      const raw = JSON.parse(phoneStorage.getItem(PHONE_KEY) || "null");
      if (raw && typeof raw === "object") phoneFill(raw);
    } catch (_) {}
    if (!phone.data.number) {
      phone.data.number = genNumber();
      phoneSave();
    }
  }
  function phoneFill(raw) {
    const d = phone.data;
    d.gallery = Array.isArray(raw.gallery) ? raw.gallery.filter((x) => typeof x === "string" && x.startsWith("data:image/")).slice(0, 12) : [];
    d.chats = raw.chats && typeof raw.chats === "object" ? raw.chats : {};
    d.notes = typeof raw.notes === "string" ? raw.notes.slice(0, 4000) : "";
    d.contacts = raw.contacts && typeof raw.contacts === "object" ? raw.contacts : {};
    if (!isOnline() && typeof raw.number === "string") d.number = raw.number;
  }
  let phoneSaveTimer = 0;
  function phoneSave() {
    if (isOnline()) {
      clearTimeoutFn(phoneSaveTimer);
      phoneSaveTimer = setTimeoutFn(cloudSavePhone, PHONE_CLOUD_SAVE_MS);
      return;
    }
    for (let tries = 0; tries < 6; tries++) {
      try {
        phoneStorage.setItem(PHONE_KEY, JSON.stringify(phone.data));
        return;
      } catch (_) {
        if (!phone.data.gallery.length) return;
        phone.data.gallery.pop(); // espaço cheio: descarta a foto mais antiga
      }
    }
  }

  function phoneToggle() {
    phone.open = !phone.open;
    if (!phone.open) phone.max = false;
    phoneApplyShell();
  }
  function phoneEscape() {
    if (phone.max) phone.max = false;
    else phone.open = false;
    phoneApplyShell();
  }
  function phoneApplyShell() {
    if (!doc) return;
    getEl("phone").hidden = !phone.open;
    getEl("phone").classList.toggle("is-max", phone.max);
    getEl("phone-fab").hidden = phone.open;
    if (phone.open) getEl("phone-fab").classList.remove("has-new");
    getEl("ph-expand").title = phone.max ? "Reduzir celular" : "Ampliar celular";
    getEl("ph-expand").innerHTML = ic(phone.max ? "shrink" : "expand");
    if (phone.open) phoneRender();
    setTimeoutFn(phonePlaceMusic, PHONE_MUSIC_PLACE_MS);
  }
  function phoneGo(view, arg = null) {
    phone.view = view;
    phone.arg = arg;
    phoneRender();
  }
  function phoneClock() {
    const el = getEl("ph-clock");
    if (el) el.textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  function phoneApplyHealth() {
    if (!doc) return;
    const scr = getEl("ph-screen");
    if (!scr) return;
    scr.classList.toggle("is-dead", phoneDead());
    scr.classList.toggle("is-broken", !!phone.health.broken && !phoneDead());
    const b = getEl("ph-bat");
    if (b) b.textContent = `5G ${phone.health.battery}%`;
    if (phone.open) phoneRender();
  }
  function phoneNotify() {
    if (!doc) return;
    if (!phone.open) getEl("phone-fab").classList.add("has-new");
    try {
      const AC = win && (win.AudioContext || win.webkitAudioContext);
      if (!AC) return;
      const ctx = new AC();
      const o = ctx.createOscillator(),
        g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.value = 0.05;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.12);
    } catch (_) {}
  }

  // ---------- YouTube (Spotifai) ----------
  let ytPlayer = null,
    ytApi = null;
  const ytId = (u) => {
    const m = String(u || "").match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  };
  function ytLoadApi() {
    if (win && win.YT && win.YT.Player) return Promise.resolve();
    if (ytApi) return ytApi;
    // Sem navegador não há API do YouTube para carregar.
    if (!win || !doc) return Promise.resolve();
    ytApi = new Promise((res) => {
      win.onYouTubeIframeAPIReady = res;
      const sc = doc.createElement("script");
      sc.src = "https://www.youtube.com/iframe_api";
      doc.head.appendChild(sc);
    });
    return ytApi;
  }
  async function ytPlay(url) {
    const id = ytId(url);
    if (!id) return notify("Link do YouTube inválido.", "warn");
    await ytLoadApi();
    if (!win || !win.YT || !win.YT.Player) return;
    if (ytPlayer && ytPlayer.loadVideoById) {
      ytPlayer.loadVideoById(id);
      return;
    }
    ytPlayer = new win.YT.Player("ph-yt", {
      videoId: id,
      playerVars: { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1 },
      events: { onReady: (e) => e.target.playVideo() },
    });
    phoneMusicNow(id);
  }
  function phoneMusicNow(id) {
    phone.music = id;
    if (!doc) return;
    getEl("ph-music-host").classList.add("has-video");
    phonePlaceMusic();
  }
  function ytCmd(cmd) {
    if (!ytPlayer || !ytPlayer.getPlayerState) return;
    if (cmd === "toggle") (ytPlayer.getPlayerState() === 1 ? ytPlayer.pauseVideo() : ytPlayer.playVideo());
    else if (cmd === "back") ytPlayer.seekTo(Math.max(0, ytPlayer.getCurrentTime() - 10), true);
    else if (cmd === "fwd") ytPlayer.seekTo(ytPlayer.getCurrentTime() + 10, true);
  }
  /** O vídeo vive fora da lista de telas (para não parar ao trocar de app) e é posicionado sobre o "slot". */
  function phonePlaceMusic() {
    const host = getEl("ph-music-host"),
      scr = getEl("ph-screen");
    if (!host || !scr) return;
    const slot = scr.querySelector(".ph-yt-slot");
    if (phone.view !== "music" || !slot || phoneDead()) {
      host.classList.add("is-away");
      return;
    }
    host.classList.remove("is-away");
    const a = scr.getBoundingClientRect(),
      b = slot.getBoundingClientRect();
    host.style.left = `${b.left - a.left}px`;
    host.style.top = `${b.top - a.top}px`;
    host.style.width = `${b.width}px`;
    host.style.height = `${b.height}px`;
  }

  // ---------- telas ----------
  function phoneRender() {
    if (!doc) return;
    const v = getEl("ph-view");
    const scr = getEl("ph-screen");
    scr.dataset.view = phone.view;
    getEl("ph-back").disabled = phone.view === "home" || phoneDead();
    phoneClock();
    getEl("ph-bat").textContent = `5G ${phone.health.battery}%`;
    scr.classList.toggle("is-dead", phoneDead());
    scr.classList.toggle("is-broken", !!phone.health.broken && !phoneDead());
    if (phoneDead()) {
      v.innerHTML = '<div class="ph-dead"><div class="ph-dead-ico">🪫</div><p>Sem bateria</p><small>Carregue o celular.</small></div>';
      return phonePlaceMusic();
    }
    const call = phone.call;
    if (call && phone.view !== "call") phone.view = "call";
    if (phone.view === "home") {
      v.innerHTML = `<div class="ph-wall"><div class="ph-date">${new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</div>
        <div class="ph-grid">${PHONE_APPS.map((a) => `<button type="button" class="ph-app" data-app="${a.id}"><span class="ph-ico" style="background:${a.bg}">${a.ico}</span>${a.id === "zap" && isOnline() && pendingRequests().length ? `<span class="ph-badge">${pendingRequests().length}</span>` : ""}<span class="ph-name">${a.name}</span></button>`).join("")}</div></div>`;
    } else if (phone.view === "cam") {
      const last = phone.data.gallery[0];
      v.innerHTML = `<div class="ph-cam"><div class="ph-cam-top">Câmera</div>
        <div class="ph-cam-hint">Enquadre a cena do mapa e toque no botão.</div>
        <div class="ph-cam-bar">
          <button type="button" class="ph-thumb" data-act="open-gallery" aria-label="Abrir galeria">${last ? `<img src="${last}" alt="" />` : ""}</button>
          <button type="button" class="ph-shutter" data-act="shoot" aria-label="Tirar foto"></button>
          <span class="ph-thumb ph-ghost"></span>
        </div></div>`;
    } else if (phone.view === "gallery") {
      const g = phone.data.gallery;
      v.innerHTML = `<div class="ph-page"><h4>Galeria</h4>${
        g.length
          ? `<div class="ph-photos">${g.map((src, i) => `<button type="button" class="ph-photo" data-photo="${i}"><img src="${src}" alt="Foto ${i + 1}" /></button>`).join("")}</div>`
          : '<p class="ph-empty">Nenhuma foto ainda. Abra a Câmera e tire um print da cena.</p>'
      }</div>`;
    } else if (phone.view === "photo") {
      const src = phone.data.gallery[phone.arg];
      if (!src) return phoneGo("gallery");
      v.innerHTML = `<div class="ph-page"><img class="ph-bigphoto" src="${src}" alt="Foto" />
        <div class="ph-row"><a class="ph-btn" href="${src}" download="foto-jojo-vtt-${Date.now()}.jpg">Baixar</a>
        <button type="button" class="ph-btn danger" data-act="del-photo">Apagar</button></div></div>`;
    } else if (phone.view === "zap") {
      const added = Object.entries(phone.data.contacts || {});
      const reqs = isOnline() ? pendingRequests() : [];
      const reqHTML = reqs.length
        ? `<div class="ph-reqs"><h5>Solicitações de contato (${reqs.length})</h5>${reqs
            .map(([uid, r]) => {
              const msgs = (phone.cloudChats[String(r.number)] || []).filter((m) => m.from !== cloudUid()).slice(-3);
              return `<div class="ph-req" data-req="${escapeHTML(uid)}"><div class="ph-req-num">📞 ${escapeHTML(fmtNumber(r.number))}</div><small>quer te adicionar</small>${
                msgs.length ? `<div class="ph-req-msgs">${msgs.map((m) => `<div class="ph-msg in">${escapeHTML(m.text)}</div>`).join("")}</div>` : ""
              }<input class="ph-req-name" type="text" maxlength="30" placeholder="Nome do contato (opcional)" value="${escapeHTML(phone.reqNames[uid] || "")}" /><div class="ph-row"><button type="button" class="ph-btn danger" data-act="req-decline">Recusar</button><button type="button" class="ph-btn ok" data-act="req-accept">Aceitar</button></div></div>`;
            })
            .join("")}</div>`
        : "";
      const stLabel = (c) => (contactStatus(c) === "pending" ? "Aguardando aceitar · " : contactStatus(c) === "declined" ? "Recusado · " : "");
      v.innerHTML = `<div class="ph-page"><h4>LilZap <small class="ph-num">${fmtNumber(phoneNumber())}</small></h4>
        ${isOnline() ? '<button type="button" class="ph-btn" data-act="add-contact">+ Adicionar contato</button>' : ""}
        ${reqHTML}
        <div class="ph-contacts">${added
          .map(([n, c]) => `<button type="button" class="ph-contact" data-contact="${n}"><span class="ph-av">${escapeHTML(initials(c.name))}</span><span class="ph-cinfo"><b>${escapeHTML(c.name)}</b><small>${escapeHTML(stLabel(c) + (lastCloudMsg(n) || fmtNumber(n)))}</small></span></button>`)
          .join("")}${PHONE_CONTACTS.map((c) => {
          const msgs = [...c.msgs, ...(phone.data.chats[c.id] || [])];
          const lastMsg = msgs.length ? msgs[msgs.length - 1][1] : c.last;
          return `<button type="button" class="ph-contact" data-contact="${c.id}"><span class="ph-av">${escapeHTML(initials(c.name))}</span><span class="ph-cinfo"><b>${escapeHTML(c.name)}</b><small>${escapeHTML(lastMsg)}</small></span></button>`;
        }).join("")}</div></div>`;
    } else if (phone.view === "addcontact") {
      v.innerHTML = `<div class="ph-page"><h4>Novo contato</h4>
        <form id="ph-add-form" class="ph-form" autocomplete="off">
          <input id="ph-add-name" type="text" maxlength="30" placeholder="Nome" />
          <input id="ph-add-num" type="tel" maxlength="20" placeholder="Número (ex.: 11 95555-1234)" />
          <p class="ph-empty" id="ph-add-err"></p>
          <button type="submit" class="ph-btn">Enviar pedido</button>
          <p class="ph-empty">A pessoa recebe uma solicitação e escolhe se aceita.</p>
        </form></div>`;
    } else if (phone.view === "chat") {
      const fake = PHONE_CONTACTS.find((x) => x.id === phone.arg);
      const cc = (phone.data.contacts || {})[phone.arg];
      if (!fake && !cc) return phoneGo("zap");
      const msgs = fake
        ? [...fake.msgs, ...(phone.data.chats[fake.id] || [])].map(([d, t]) => [d, t])
        : (phone.cloudChats[phone.arg] || []).map((m) => [m.from === cloudUid() ? "out" : "in", m.text]);
      const keep = getEl("ph-msg-input") ? getEl("ph-msg-input").value : "";
      const st = fake ? "accepted" : contactStatus(cc);
      const banner =
        st === "pending"
          ? '<div class="ph-banner">Aguardando a pessoa aceitar o seu contato. Você já pode mandar mensagem.</div>'
          : st === "declined"
            ? '<div class="ph-banner danger">A pessoa recusou o seu contato. Você não pode mais mandar mensagem.</div>'
            : "";
      v.innerHTML = `<div class="ph-page ph-chat"><h4>${escapeHTML(fake ? fake.name : cc.name)}${st === "accepted" ? '<button type="button" class="ph-callbtn" data-act="call" aria-label="Ligar">📞</button>' : ""}</h4>${banner}
        <div class="ph-msgs" id="ph-msgs">${msgs.map(([d, t]) => `<div class="ph-msg ${d === "out" ? "out" : "in"}">${escapeHTML(t)}</div>`).join("")}</div>
        <form class="ph-compose" id="ph-compose"><input id="ph-msg-input" type="text" maxlength="200" placeholder="${st === "declined" ? "Conversa bloqueada" : "Mensagem"}" autocomplete="off" ${st === "declined" ? "disabled" : ""} /><button type="submit" class="ph-send" aria-label="Enviar" ${st === "declined" ? "disabled" : ""}>➤</button></form></div>`;
      getEl("ph-msg-input").value = keep;
      const box = getEl("ph-msgs");
      box.scrollTop = box.scrollHeight;
    } else if (phone.view === "call") {
      if (!call) return phoneGo("home");
      const secs = call.startedAt ? Math.floor((Date.now() - call.startedAt) / 1000) : 0;
      const txt =
        call.status === "ringing" && call.role === "callee"
          ? "está ligando..."
          : call.status === "active"
            ? `Em ligação · ${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`
            : call.status === "nope"
              ? "Esse número não atende."
              : call.status === "busy"
                ? "Celular ocupado."
                : "Chamando...";
      v.innerHTML = `<div class="ph-call"><div class="ph-av big">${escapeHTML(initials(call.name))}</div><h4>${escapeHTML(call.name)}</h4><p id="ph-call-txt">${txt}</p>
        <div class="ph-row">${call.status === "ringing" && call.role === "callee" ? '<button type="button" class="ph-btn danger" data-act="call-reject">Recusar</button><button type="button" class="ph-btn ok" data-act="call-accept">Atender</button>' : '<button type="button" class="ph-btn danger" data-act="call-end">Desligar</button>'}</div></div>`;
    } else if (phone.view === "notes") {
      v.innerHTML = `<div class="ph-page"><h4>Anotaê</h4><textarea id="ph-notes" class="ph-notes" maxlength="4000" placeholder="Escreva suas anotações...">${escapeHTML(phone.data.notes)}</textarea></div>`;
    } else if (phone.view === "music") {
      v.innerHTML = `<div class="ph-page"><h4>Spotifai</h4>
        <form id="ph-yt-form" class="ph-form" autocomplete="off"><input id="ph-yt-url" type="url" placeholder="Cole o link do YouTube" /><button type="submit" class="ph-btn">Tocar</button></form>
        <div class="ph-yt-slot">${phone.music ? "" : '<p class="ph-empty">Cole um link de música ou vídeo do YouTube.</p>'}</div>
        <div class="ph-row ph-ytc"><button type="button" class="ph-btn" data-act="yt-back">⏪ 10s</button><button type="button" class="ph-btn" data-act="yt-toggle">⏯</button><button type="button" class="ph-btn" data-act="yt-fwd">10s ⏩</button></div></div>`;
    } else {
      const a = PHONE_APPS.find((x) => x.id === phone.view);
      v.innerHTML = `<div class="ph-page ph-soon"><div class="ph-ico big" style="background:${a ? a.bg : "#444"}">${a ? a.ico : "?"}</div><h4>${a ? a.name : "App"}</h4><p class="ph-empty">Esse app ainda está sendo instalado...<br />Em breve.</p></div>`;
    }
    phonePlaceMusic();
  }
  const lastCloudMsg = (n) => {
    const a = phone.cloudChats[n];
    return a && a.length ? a[a.length - 1].text : "";
  };

  function captureScene(maxW = 960, quality = 0.78) {
    const map = getMap();
    const cv = map.getCanvas();
    const k = Math.min(1, maxW / cv.width);
    const out = createCanvasEl("canvas");
    out.width = Math.max(1, Math.round(cv.width * k));
    out.height = Math.max(1, Math.round(cv.height * k));
    const g = out.getContext("2d");
    g.drawImage(cv, 0, 0, out.width, out.height);
    // os tokens são elementos HTML (não estão no canvas): desenhados por cima
    const cr = cv.getBoundingClientRect();
    const sx = out.width / cr.width, sy = out.height / cr.height;
    for (const [id, entry] of tokenMarkers()) {
      const t = state.tokens.find((x) => x.id === id);
      const fig = entry.el.querySelector(".tk-figure");
      if (!t || !fig || entry.el.style.display === "none") continue;
      const r = fig.getBoundingClientRect();
      const cx = (r.left + r.width / 2 - cr.left) * sx, cy = (r.top + r.height / 2 - cr.top) * sy;
      const rad = (Math.max(r.width, r.height) / 2) * Math.min(sx, sy);
      if (cx < -rad || cy < -rad || cx > out.width + rad || cy > out.height + rad || rad < 2) continue;
      g.save();
      g.beginPath();
      g.arc(cx, cy, rad, 0, Math.PI * 2);
      g.fillStyle = t.color;
      g.fill();
      g.lineWidth = Math.max(1.5, rad * 0.12);
      g.strokeStyle = "#fff";
      g.stroke();
      const img = fig.querySelector("img");
      if (img && img.complete && img.naturalWidth && /^data:/.test(img.src)) {
        g.clip();
        try { g.drawImage(img, cx - rad, cy - rad, rad * 2, rad * 2); } catch (_) {}
      } else {
        g.fillStyle = "#fff";
        g.font = `700 ${Math.max(8, rad)}px Inter, sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(initials(t.name), cx, cy);
      }
      g.restore();
    }
    return out.toDataURL("image/jpeg", quality);
  }

  function phoneShoot() {
    try {
      const data = isOnline() ? captureScene(520, 0.6) : captureScene();
      const max = isOnline() ? 6 : 12;
      phone.data.gallery.unshift(data);
      phone.data.gallery = phone.data.gallery.slice(0, max);
      phoneSave();
      const f = getEl("ph-flash");
      f.classList.remove("go");
      void f.offsetWidth;
      f.classList.add("go");
      setTimeoutFn(() => phone.view === "cam" && phoneRender(), PHONE_SHOOT_RERENDER_MS);
    } catch (err) {
      warn("Não foi possível tirar a foto:", err);
      notify("A câmera do celular falhou.", "warn");
    }
  }

  // ---------- contatos, mensagens e ligações ----------
  async function phoneAddContact(name, numRaw) {
    const err = getEl("ph-add-err");
    const digits = String(numRaw || "").replace(/\D/g, "");
    if (digits.length < 10) return (err.textContent = "Número inválido.");
    if (digits === cloudNumber()) return (err.textContent = "Esse é o seu número.");
    if (phone.data.contacts[digits]) return phoneGo("chat", digits); // já está nos contatos
    try {
      const uid = await cloudLookupNumber(digits);
      if (!uid) return (err.textContent = "Número não encontrado.");
      const given = (name || "").trim();
      if (phone.requests[uid]) {
        // essa pessoa já tinha pedido para falar com você: adicionar de volta aceita o pedido
        phone.requests[uid].number = digits;
        phoneAcceptRequest(uid, given);
        return phoneGo("zap");
      }
      const nm = given || (await cloudPlayerName(uid)) || fmtNumber(digits);
      const status = await cloudSendRequest(uid);
      phone.data.contacts[digits] = { name: nm.slice(0, 30), uid, status };
      phoneSave();
      cloudListenChat(digits, uid);
      if (status === "pending") cloudWatchRequest(digits, uid);
      phoneGo("chat", digits);
    } catch (e) {
      warn(e);
      err.textContent = "Falha ao enviar o pedido. Confira se as regras do Firebase foram atualizadas (guia, passo 4).";
    }
  }
  // Parte do estado do celular de `phoneAcceptRequest` /
  // `phoneDeclineRequest` (seção 12e, linhas 7057–7095). A parte do
  // Firebase (`rref(...).update(...)` e `cloudListenChat`) fica
  // para o PR 12e, via `hooks.cloud.onRequestAccepted` /
  // `onRequestDeclined` (no-op sem cloud).
  function phoneAcceptRequest(uid, name) {
    const r = phone.requests[uid];
    if (!r) return;
    const n = String(r.number);
    const ex = phone.data.contacts[n];
    const nm = String(name || "").trim() || (ex && ex.name) || fmtNumber(n);
    phone.data.contacts[n] = { name: nm.slice(0, 30), uid, status: "accepted" };
    r.status = "accepted";
    delete phone.reqNames[uid];
    phoneSave();
    const c = getCloud();
    if (c && typeof c.onRequestAccepted === "function") c.onRequestAccepted(uid);
    if (phone.open) phoneRender();
  }
  function phoneDeclineRequest(uid) {
    const r = phone.requests[uid];
    if (!r) return;
    r.status = "declined";
    delete phone.reqNames[uid];
    const c = getCloud();
    if (c && typeof c.onRequestDeclined === "function") c.onRequestDeclined(uid);
    if (phone.open) phoneRender();
  }
  function phoneSendMessage(text) {
    const fake = PHONE_CONTACTS.find((x) => x.id === phone.arg);
    if (fake) {
      (phone.data.chats[fake.id] = phone.data.chats[fake.id] || []).push(["out", text.slice(0, 200)]);
      phoneSave();
      return phoneRender();
    }
    const c = phone.data.contacts[phone.arg];
    if (c && contactStatus(c) !== "declined") cloudSendChat(c.uid, text.slice(0, 200));
  }

  let ringAudio = null,
    ringUnlocked = false,
    ringUnlocking = false,
    ringWanted = false,
    ringVibrate = false,
    ringPlaying = false,
    remoteAudioPrimed = false,
    callTick = 0;
  function ensureRingAudio() {
    if (!ringAudio) {
      ringAudio = createAudio(RINGTONE_SRC);
      if (!ringAudio) return null;
      ringAudio.loop = true;
      ringAudio.preload = "auto";
      ringAudio.playsInline = true;
    }
    return ringAudio;
  }
  function ringVibrateNow(pattern) {
    try {
      const nav = hooks.navigator || (win && win.navigator);
      if (nav && typeof nav.vibrate === "function") nav.vibrate(pattern);
    } catch (_) {}
  }
  function ringStart(opts = {}) {
    ringWanted = true;
    ringVibrate = !!(opts && opts.vibrate);
    const audio = ensureRingAudio();
    if (ringVibrate) ringVibrateNow([400, 200, 400, 200, 400]);
    if (!audio) return;
    try {
      audio.muted = false;
      audio.volume = 1;
      audio.currentTime = 0;
      ringPlaying = true;
      const p = audio.play();
      if (p && typeof p.then === "function") {
        p.then(
          () => { ringUnlocked = true; ringPlaying = true; },
          () => {
            ringPlaying = false;
            // Autoplay bloqueado (típico de quem recebe: o toque
            // nasce num callback do Firebase, sem gesto). Não
            // desiste: `ringWanted` continua ligado e o próximo
            // gesto chama `ringUnlock`, que tenta de novo.
            ringUnlocked = false;
          },
        );
      } else {
        ringUnlocked = true;
      }
    } catch (_) {
      ringUnlocked = false;
      ringPlaying = false;
    }
  }
  function primeRemoteAudio() {
    if (remoteAudioPrimed || !doc) return;
    try {
      const remote = getEl("ph-remote-audio");
      if (!remote || remote.srcObject || typeof remote.play !== "function") return;
      remoteAudioPrimed = true;
      remote.playsInline = true;
      remote.muted = true;
      const done = () => {
        // Se a voz remota já entrou enquanto o prime estava
        // pendente, não pausa a ligação no meio.
        if (!remote.srcObject) {
          try { remote.pause(); } catch (_) {}
        }
        remote.muted = false;
      };
      const p = remote.play();
      if (p && typeof p.then === "function") p.then(done, () => { remote.muted = false; });
      else done();
    } catch (_) {}
  }
  function ringUnlock() {
    primeRemoteAudio();
    if (ringUnlocked) return Promise.resolve(true);
    const audio = ensureRingAudio();
    if (!audio) return Promise.resolve(false);
    if (ringWanted) {
      // Já há uma ligação tocando (ou tentando tocar): este
      // gesto é a chance de o navegador liberar o som.
      ringStart({ vibrate: ringVibrate });
      return Promise.resolve(ringUnlocked);
    }
    if (ringUnlocking) return Promise.resolve(false);
    ringUnlocking = true;
    const done = () => {
      ringUnlocking = false;
      ringUnlocked = true;
      audio.muted = false;
      audio.volume = 1;
      if (ringWanted && ringPlaying) {
        // A chamada chegou enquanto o prime carregava e já está
        // tocando: não pausa nem reinicia o toque no meio.
        return true;
      }
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch (_) {}
      if (ringWanted) ringStart({ vibrate: ringVibrate });
      return true;
    };
    const fail = () => {
      ringUnlocking = false;
      audio.muted = false;
      audio.volume = 1;
      return false;
    };
    try {
      // Pré-carrega o mesmo elemento que a chamada recebida vai
      // reusar, sem fazer barulho: mudo + volume 0, play/pause
      // dentro do gesto. É isso que libera o `play()` futuro
      // fora de gesto nos navegadores móveis.
      audio.muted = true;
      audio.volume = 0;
      audio.currentTime = 0;
      const p = audio.play();
      if (p && typeof p.then === "function") return p.then(done, fail);
      return Promise.resolve(done());
    } catch (_) {
      return Promise.resolve(fail());
    }
  }
  function ringStop() {
    ringWanted = false;
    ringVibrate = false;
    ringPlaying = false;
    ringVibrateNow(0);
    if (ringAudio) {
      try { ringAudio.pause(); } catch (_) {}
    }
  }
  const getRingState = () => ({ unlocked: ringUnlocked, wanted: ringWanted, hasAudio: !!ringAudio });
  function callShow() {
    phone.open = true;
    phone.view = "call";
    phoneApplyShell();
    clearIntervalFn(callTick);
    callTick = setIntervalFn(() => {
      if (!phone.call) return clearIntervalFn(callTick);
      if (phone.call.status === "active") phoneRender();
    }, PHONE_CALL_TICK_MS);
  }
  function callClear() {
    ringStop();
    clearIntervalFn(callTick);
    phone.call = null;
    if (phone.view === "call") phone.view = "home";
    if (phone.open) phoneRender();
  }
  function phoneCallStart() {
    const fake = PHONE_CONTACTS.find((x) => x.id === phone.arg);
    if (fake) {
      phone.call = { role: "caller", name: fake.name, status: "calling", fake: true };
      ringStart();
      callShow();
      setTimeoutFn(() => {
        if (!phone.call || !phone.call.fake) return;
        ringStop();
        phone.call.status = "nope";
        phoneRender();
        setTimeoutFn(() => phone.call && phone.call.fake && callClear(), PHONE_FAKE_CLEAR_MS);
      }, PHONE_FAKE_NOPE_MS);
      return;
    }
    const c = phone.data.contacts[phone.arg];
    if (c && contactStatus(c) === "accepted") cloudCallStart(c.uid, c.name);
  }

  function initPhone() {
    phoneLoad();
    // Só na visão do jogador: com `env` presente e `playersMode`
    // falso, não liga nada (o `bootstrapPlayers` é quem chama).
    if (env && !env.playersMode) return;
    if (!doc) return;
    phoneApplyShell();
    // PR 35: primeiro gesto em qualquer lugar da página libera
    // o ringtone de quem recebe (ver cabeçalho). Os listeners
    // ficam: `ringUnlock` sai cedo depois de liberado e, se um
    // toque for bloqueado, o próximo gesto tenta de novo.
    const unlockRing = () => { ringUnlock(); };
    for (const type of ["pointerdown", "touchstart", "keydown", "click"]) {
      if (typeof doc.addEventListener === "function")
        doc.addEventListener(type, unlockRing, { capture: true, passive: true });
      else if (win && typeof win.addEventListener === "function")
        win.addEventListener(type, unlockRing, { capture: true, passive: true });
    }
    getEl("phone-fab").addEventListener("click", phoneToggle);
    getEl("ph-close").addEventListener("click", () => {
      phone.open = false;
      phone.max = false;
      phoneApplyShell();
    });
    getEl("ph-expand").addEventListener("click", () => {
      phone.max = !phone.max;
      phoneApplyShell();
    });
    getEl("ph-back").addEventListener("click", () => {
      if (phone.call) return;
      if (phone.view === "photo") phoneGo("gallery");
      else if (phone.view === "chat" || phone.view === "addcontact") phoneGo("zap");
      else phoneGo("home");
    });
    getEl("ph-home").addEventListener("click", () => {
      if (!phone.call && !phoneDead()) phoneGo("home");
    });
    getEl("ph-view").addEventListener("click", (e) => {
      if (phoneDead()) return;
      const app = e.target.closest("[data-app]");
      if (app) return phoneGo(app.dataset.app);
      const ct = e.target.closest("[data-contact]");
      if (ct) return phoneGo("chat", ct.dataset.contact);
      const ph = e.target.closest("[data-photo]");
      if (ph) return phoneGo("photo", Number(ph.dataset.photo));
      const act = e.target.closest("[data-act]");
      if (!act) return;
      const a = act.dataset.act;
      if (a === "shoot") phoneShoot();
      else if (a === "open-gallery") phoneGo("gallery");
      else if (a === "del-photo") {
        phone.data.gallery.splice(phone.arg, 1);
        phoneSave();
        phoneGo("gallery");
      } else if (a === "add-contact") phoneGo("addcontact");
      else if (a === "req-accept" || a === "req-decline") {
        const w = act.closest("[data-req]");
        if (w) (a === "req-accept" ? phoneAcceptRequest(w.dataset.req, phone.reqNames[w.dataset.req]) : phoneDeclineRequest(w.dataset.req));
      } else if (a === "call") phoneCallStart();
      else if (a === "call-accept") cloudCallAccept();
      else if (a === "call-reject") cloudCallEnd("rejected");
      else if (a === "call-end") (phone.call && phone.call.fake ? callClear() : cloudCallEnd("ended"));
      else if (a === "yt-toggle") ytCmd("toggle");
      else if (a === "yt-back") ytCmd("back");
      else if (a === "yt-fwd") ytCmd("fwd");
    });
    getEl("ph-view").addEventListener("submit", (e) => {
      e.preventDefault();
      if (e.target.id === "ph-compose") {
        const inp = getEl("ph-msg-input");
        const text = inp.value.trim();
        if (!text) return;
        inp.value = "";
        phoneSendMessage(text);
        const i2 = getEl("ph-msg-input");
        if (i2) i2.focus();
      } else if (e.target.id === "ph-add-form") phoneAddContact(getEl("ph-add-name").value, getEl("ph-add-num").value);
      else if (e.target.id === "ph-yt-form") {
        ytPlay(getEl("ph-yt-url").value);
        phoneRender();
      }
    });
    getEl("ph-view").addEventListener("input", (e) => {
      if (e.target.classList && e.target.classList.contains("ph-req-name")) {
        const w = e.target.closest("[data-req]");
        if (w) phone.reqNames[w.dataset.req] = e.target.value;
        return;
      }
      if (e.target.id !== "ph-notes") return;
      phone.data.notes = e.target.value;
      phoneSave();
    });
    if (win) win.addEventListener("resize", phonePlaceMusic);
    setIntervalFn(phoneClock, PHONE_CLOCK_MS);
  }

  return {
    phone,
    contactStatus,
    contactByUid,
    pendingRequests,
    fmtNumber,
    genNumber,
    phoneNumber,
    phoneDead,
    phoneLoad,
    phoneFill,
    phoneSave,
    phoneToggle,
    phoneEscape,
    phoneApplyShell,
    phoneGo,
    phoneClock,
    phoneApplyHealth,
    phoneNotify,
    ytId,
    ytLoadApi,
    ytPlay,
    phoneMusicNow,
    ytCmd,
    phonePlaceMusic,
    phoneRender,
    lastCloudMsg,
    captureScene,
    phoneShoot,
    phoneAddContact,
    phoneAcceptRequest,
    phoneDeclineRequest,
    phoneSendMessage,
    ringStart,
    ringStop,
    ringUnlock,
    getRingState,
    callShow,
    callClear,
    phoneCallStart,
    initPhone,
    // Para os testes (e para o PR 12e): o player atual e o timer.
    getYtPlayer: () => ytPlayer,
    setYtPlayer: (p) => { ytPlayer = p; },
    getPhoneSaveTimer: () => phoneSaveTimer,
    PHONE_KEY,
    RINGTONE_SRC,
    PHONE_CLOUD_SAVE_MS,
    PHONE_MUSIC_PLACE_MS,
    PHONE_SHOOT_RERENDER_MS,
    PHONE_FAKE_NOPE_MS,
    PHONE_FAKE_CLEAR_MS,
    PHONE_CALL_TICK_MS,
    PHONE_CLOCK_MS,
  };
}

export default createPhone;
