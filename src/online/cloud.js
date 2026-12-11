/**
 * Xandre — src/online/cloud.js
 * PR 10 (Online/Firebase — seção 12e de `mapa3d.js`, linhas 6460–7336)
 *
 * O online do mapa, extraído VERBATIM da seção 12e: conta com
 * e-mail/senha ou Google (Firebase Auth), sala por código
 * (Realtime Database em `rooms/{código}`), mestre publica
 * estado/câmera/carros, jogadores entram com nome + código e
 * ganham número de telefone fictício e celular próprio
 * (galeria, contatos, chat, ligações com voz WebRTC).
 * Sem Firebase configurado, tudo continua funcionando só
 * localmente — como no original.
 *
 * Estrutura em `rooms/{código}` (ver `GUIA_FIREBASE.md`):
 * meta, state, cam, cars, images, players, phones, phoneData,
 * numbers, requests, chats, inbox, calls. Índice "minhas
 * salas" em `userRooms/{uid}/{código}` (usado pelo painel).
 *
 * Injeção (padrão dos PRs 1–9): `document`, `window`,
 * `location`, `localStorage`, `setTimeout`/`clearTimeout`,
 * `navigator`, o `RTCPeerConnection`, o Firebase
 * (`hooks.firebaseGlobal` = `window.firebase`,
 * `hooks.firebaseConfig` = `window.JOJO_FIREBASE`) e as
 * dependências (`deps.sync` = seção 12b, `deps.phone` =
 * seção 12c) vêm de `hooks`/`deps`. Em Node sem injeção,
 * as funções que precisam do DOM/Firebase saem sem efeito
 * em vez de lançar — mesma divergência intencional do PR 1.
 *
 * O que era global virou argumento/closure de
 * `createCloud({ state, geo, region, runtime, env, hooks, deps, storage })`:
 * - `cloud` (o objeto de estado: `db`, `auth`, `user`, `uid`,
 *   `room`, `master`, `number`, `players`, `phones`, ...) é o
 *   valor de retorno: o `main.js` o coloca em `boxes.cloud` e
 *   `hooks.cloud` delega para ele — é o MESMO objeto que o
 *   `sync` (PR 7, `hooks.cloud.{room,master}`) e o celular
 *   (PR 8, `hooks.cloud.{number,uid,savePhone,...}`) leem.
 *   Todas as funções da seção viram métodos dele, para que o
 *   celular e o sync possam chamá-las sem importar o módulo.
 * - `CLOUD_OK` é `env.cloudOk` (PR 1, `resolveEnv`); `FB` é
 *   `hooks.firebaseConfig`; `ROOM_PARAM` é `env.roomParam`;
 *   `PARAMS` é `new URLSearchParams(location.search)`;
 *   `PLAYERS_ONLINE` é `env.playersOnline`.
 * - `broadcastStateNow`/`sendCam` e
 *   `applyRemoteState`/`applyRemoteCam`/`applyRemoteCars` são
 *   lidos de `deps.sync` NA HORA DA CHAMADA (o sync é criado
 *   antes do cloud no `main.js`, mas o celular também pode
 *   existir sem ele em teste isolado — sem sync, o envio e
 *   a aplicação remota são no-op, divergência documentada).
 * - As funções do celular (`phoneFill`, `phoneSave`,
 *   `phoneRender`, `phoneApplyHealth`, `phoneNotify`,
 *   `phoneDead`, `ringStart`, `ringStop`, `callShow`,
 *   `callClear`, `phoneAcceptRequest`, `phoneDeclineRequest`,
 *   `contactByUid`, `contactStatus`) são lidas de
 *   `deps.phone` NA HORA DA CHAMADA; o estado do celular
 *   (`phone.data`, `phone.requests`, `phone.call`, ...) é
 *   `deps.phone.phone`.
 * - `phoneAcceptRequest`/`phoneDeclineRequest` (12e): a
 *   parte do estado do celular já vivia no PR 8
 *   (`phone.js`); aqui o `cloud` só completa a parte do
 *   Firebase via `onRequestAccepted`/`onRequestDeclined`
 *   (o `rref(...).update(...)` e o `cloudListenChat`),
 *   chamados pelo celular — o efeito líquido é idêntico
 *   ao original, sem duplicar a lógica de estado.
 * PR 36 — InstaGrão sem nó novo: as regras atuais liberam a
 * leitura da sala para autenticados e a escrita em
 * `chats/$c` só quando `$c` contém o uid de quem escreve (o
 * nó `images/` é só do mestre). Então cada jogador publica,
 * curte e comenta no PRÓPRIO `chats/feed_{uid}` — post
 * `{from, t, kind:"post", text, img?}`, curtida
 * `{from, t, kind:"like", on, post}` e comentário
 * `{from, t, kind:"comment", post, text}`, com
 * `post = "{autorUid}/{pushKey}"`. O app escuta `players` e,
 * para cada jogador, o `chats/feed_{uid}` dele
 * (`limitToLast(50)`); a agregação vive no celular
 * (`aggregateFeed`). Nenhum passo no console do Firebase.
 *
 * PR 35 — chamadas consistentes nos dois sentidos: quem
 * recebe toca com vibração e o ringtone é liberado no primeiro
 * gesto da página (autoplay), segunda ligação simultânea
 * responde `busy` em vez de ser ignorada, quem ligou vê
 * "Celular ocupado." e para de tocar, e o receptor também tem
 * o timeout de 45 s (se quem ligou sumir sem encerrar, o
 * celular não toca para sempre). Nenhum nó novo no Firebase:
 * `busy` é só mais um valor de `calls/{id}/status`, dentro das
 * regras atuais.
 *
 * - `rtc` (a ligação WebRTC ativa) e `callWatch` (o
 *   observador de status da ligação) são closures; `getRtc()`
 *   os expõe para os testes.
 * - `cloudSetup` guarda a promessa única em `cloudSetupP`
 *   (o original); `cloudThrottle` é o throttle por chave
 *   do original (state 250 ms, cam 100 ms, cars 120 ms).
 *
 * SEGREDOS: este arquivo NÃO contém valores de config do
 * Firebase — `firebase-config.js` não entra no delta e os
 * testes usam valores falsos óbvios (`"test-api-key"`).
 *
 * Tempos originais, sem arredondar: throttle state 250 ms,
 * cam 100 ms, cars 120 ms, imagens 200 ms, bateria 150 ms,
 * ligação sem resposta 45.000 ms.
 *
 * PR 33 — persistência da campanha por conta: o estado já
 * subia para `rooms/{código}/state` a cada salvamento do
 * mestre na sala, mas ninguém o restaurava — abrir a campanha
 * num navegador novo transmitia o estado local (vazio ou de
 * outra campanha) POR CIMA do que estava na nuvem. Agora
 * `cloudResumeRoom` busca o estado da nuvem ANTES de
 * `cloudStartMaster` e decide pela regra de
 * `decideCampaignRestore` (nuvem é a fonte da verdade, salvo
 * edições locais mais novas no save da própria campanha).
 * Se a restauração falhar, `cloud.stateBlocked` pausa o envio
 * de `state` para nunca sobrescrever a nuvem às cegas.
 * Nenhum caminho novo no Firebase e nenhuma regra nova: as
 * regras atuais já permitem ao mestre ler/escrever
 * `rooms/{código}/state` e `.../images` (ver docs/PR33.md).
 *
 * PR 36 — grupos do LilZap sem nó novo e sem passo no
 * console: a conversa do grupo vive em
 * `chats/g_{uids dos membros ordenados}` — a regra atual
 * `chats/$c: $c.contains(auth.uid)` libera a escrita de
 * todos os membros, e as mensagens seguem o formato do 1:1
 * (`{from, text, t}`). Membros são FIXOS na criação (o gid
 * os codifica; mesmo conjunto de membros = mesmo grupo, e
 * recriar renomeia) — adicionar/remover membro fica para
 * depois. Os metadados (`{name, members, createdBy, t}`)
 * ficam em `phone.data.groups[gid]` de cada membro; quem
 * cria escreve o convite em `inbox/{uid}/groups/{gid}` dos
 * outros (o `inbox/$uid` aceita escrita de autenticados) e,
 * ao entrar na sala, o cloud escuta o próprio inbox, mescla
 * sem apagar grupos conhecidos, salva e escuta as conversas.
 * Convite cujo gid não bate com os membros (ou do qual não
 * sou membro) é ignorado. `cloudSavePhone` passou a escrever
 * TUDO de `phone.data` (antes só gallery/notes/contacts:
 * campo novo era apagado no save online).
 *
 * PR 37 — administração dos celulares pelo mestre (NPCs por
 * mensagem), também sem nó novo e sem passo no console para
 * o fluxo principal: o NPC tem uid derivado
 * `npc~{uidDoMestre}~{número}` (`npcUidFor`), então a
 * conversa em `chats/{chatId(jogador, npc)}` contém os dois
 * uids e a regra atual libera mestre e jogador. O contato
 * chega ao celular pelo `inbox/{jogador}/npcs` (mesmo
 * caminho dos convites de grupo; mescla sem sobrescrever a
 * agenda do jogador) e o registro do mestre vive em
 * `inbox/{mestre}/npcAdmin`. O número é reservado em
 * `numbers/{número}` (melhor esforço: se a regra negar a
 * escrita do mestre ali, o fluxo principal continua; só a
 * reserva e o aceite automático de pedidos dependem disso —
 * ver docs/PR37.md). Remover o NPC apaga só o registro e o
 * convite: contato e histórico do jogador ficam intactos, e
 * recriar o mesmo número reconecta na mesma conversa (o uid
 * derivado é determinístico).
 */

"use strict";

import { $, escapeHTML, clamp } from "../core/utils.js";

/** Chave do localStorage com a última sala do jogador. */
export const ONLINE_KEY = "jojo_vtt_online_v1";
/** Chave do localStorage com a sala do mestre. */
export const ROOM_KEY = "jojo_vtt_room_v1";
/** STUN público do original (sinalização WebRTC). */
export const RTC_CFG = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };
/** Throttle do envio de estado (original: 250 ms). */
export const CLOUD_THROTTLE_STATE_MS = 250;
/** Throttle do envio de câmera (original: 100 ms). */
export const CLOUD_THROTTLE_CAM_MS = 100;
/** Throttle do envio de carros (original: 120 ms). */
export const CLOUD_THROTTLE_CARS_MS = 120;
/** Throttle da aplicação de imagens (original: 200 ms). */
export const CLOUD_THROTTLE_IMAGES_MS = 200;
/** Throttle do controle de bateria do mestre (original: 150 ms). */
export const CLOUD_THROTTLE_BATTERY_MS = 150;
/** Ligação sem resposta: tempo até encerrar (original: 45.000 ms). */
export const CALL_RING_TIMEOUT_MS = 45000;
/** Tempo mostrando "Celular ocupado." antes de limpar a tela (PR 35). */
export const CALL_BUSY_CLEAR_MS = 2500;

/** Mensagens de erro de login (verbatim, seção 12e). */
export const AUTH_ERR = {
  "auth/invalid-email": "E-mail inválido.",
  "auth/missing-email": "Digite o e-mail.",
  "auth/missing-password": "Digite a senha.",
  "auth/weak-password": "Senha fraca: use pelo menos 6 caracteres.",
  "auth/email-already-in-use": "Esse e-mail já tem conta. Use \"Entrar\".",
  "auth/invalid-credential": "E-mail ou senha incorretos.",
  "auth/wrong-password": "E-mail ou senha incorretos.",
  "auth/user-not-found": "E-mail ou senha incorretos.",
  "auth/too-many-requests": "Muitas tentativas. Espere um pouco e tente de novo.",
  "auth/network-request-failed": "Sem conexão com a internet.",
  "auth/popup-closed-by-user": "Login com o Google cancelado.",
  "auth/cancelled-popup-request": "Login com o Google cancelado.",
  "auth/popup-blocked": "O navegador bloqueou a janela do Google. Libere os pop-ups.",
  "auth/unauthorized-domain": "Este endereço não está autorizado no Firebase (Authentication → Configurações → Domínios autorizados).",
  "auth/operation-not-allowed": "Esse tipo de login não está ativado no Firebase (veja o guia, passo 2).",
};

/** Storage em memória (fallback para Node/testes; o navegador usa o localStorage real). */
function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
  };
}

/** Traduz um erro do Firebase Auth para português (verbatim). */
export const authMsg = (err) => AUTH_ERR[err && err.code] || (err && err.message) || "Não foi possível entrar.";
/** Chave de chat entre dois uids (ordem alfabética, verbatim). */
export const chatId = (a, b) => [a, b].sort().join("_");
/**
 * PR 36 — chave da conversa de um grupo: `g_` + uids dos
 * membros ordenados. É o que faz a regra atual
 * (`chats/$c.contains(auth.uid)`) liberar todos os membros
 * sem nó novo. Membros fixos: mudar o conjunto muda o gid.
 */
export const groupChatId = (uids) => `g_${[...new Set(uids || [])].sort().join("_")}`;
/**
 * PR 37 — uid de um NPC administrado pelo mestre: derivado do
 * uid do mestre + número, determinístico (recriar o mesmo
 * número reconecta na mesma conversa e no mesmo histórico).
 * Conter o uid do mestre é o que faz a regra atual
 * `chats/$c.contains(auth.uid)` liberar o mestre a escrever
 * em `chats/{chatId(jogador, npc)}` sem nó novo nem regra
 * nova. O `~` não aparece em uid do Firebase Auth, então
 * nunca colide com um jogador real.
 */
export const npcUidFor = (gmUid, digits) => `npc~${gmUid}~${digits}`;
/** O uid é de um NPC administrado (PR 37)? */
export const isNpcUid = (uid) => /^npc~[^~]+~\d{11}$/.test(String(uid || ""));
/** Número de um uid de NPC (ou "" se não for NPC). */
export const npcNumberOf = (uid) => (isNpcUid(uid) ? String(uid).split("~")[2] : "");
/** Chave segura para o Firebase (verbatim): `.`, `#`, `$`, `[`, `]`, `/` viram `_`. */
export const safeKey = (k) => String(k).replace(/[.#$\[\]\/]/g, "_");
/** Código de sala: 6 caracteres sem letras confusas (verbatim). */
export const randomCode = () => {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = "";
  for (let i = 0; i < 6; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
};

/**
 * PR 33 — regra de conflito nuvem × localStorage ao abrir a
 * campanha logado como mestre. Devolve:
 * - "seed": não há estado na nuvem (campanha nova ou nunca
 *   aberta online) — o estado local sobe e semeia a nuvem,
 *   como sempre foi;
 * - "cloud": restaura o estado da nuvem (navegador novo, cache
 *   limpo, save herdado de outra campanha ou nuvem mais nova);
 * - "local": edições locais mais novas que a nuvem, feitas no
 *   save da PRÓPRIA campanha (`loadedFrom === "room"`, ex.:
 *   editou offline com ?room=CODIGO) — o local vence e sobe.
 * `localEditedAfterBlock`: o mestre editou enquanto o envio
 * estava pausado por falha de restauração; ao retentar, o
 * local vence (última escrita vence, com o mestre presente).
 * Timestamps são o `savedAt` dos payloads (epoch ms; 0 =
 * desconhecido). Relógios de aparelhos diferentes podem
 * divergir — é última-escrita-vence, documentado em
 * docs/PR33.md.
 */
export function decideCampaignRestore({ hasCloudState, cloudSavedAt = 0, localSavedAt = 0, loadedFrom = "empty", localEditedAfterBlock = false } = {}) {
  if (!hasCloudState) return "seed";
  if (localEditedAfterBlock) return "local";
  if (loadedFrom !== "room") return "cloud";
  return localSavedAt > cloudSavedAt ? "local" : "cloud";
}

export function createCloud({ state, geo, region, runtime = {}, env = null, hooks = {}, deps = {}, storage = null } = {}) {
  if (!state) {
    throw new Error("createCloud({ state }): state é obrigatório.");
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
  const loc =
    hooks.location !== undefined
      ? hooks.location
      : win && win.location
        ? win.location
        : typeof location !== "undefined"
          ? location
          : null;
  const getEl = hooks.getEl || $;
  const setTimeoutFn =
    hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimeoutFn =
    hooks.clearTimeout || ((id) => clearTimeout(id));
  const warn = hooks.warn || ((...args) => console.warn(...args));
  const notify =
    hooks.notify || ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const openConfirm =
    hooks.openConfirm || (() => undefined);
  const nav =
    hooks.navigator !== undefined
      ? hooks.navigator
      : win && win.navigator
        ? win.navigator
        : typeof navigator !== "undefined"
          ? navigator
          : null;
  const firebaseGlobal =
    hooks.firebaseGlobal !== undefined
      ? hooks.firebaseGlobal
      : win && win.firebase
        ? win.firebase
        : typeof globalThis !== "undefined" && globalThis.firebase
          ? globalThis.firebase
          : null;
  const firebaseConfig =
    hooks.firebaseConfig !== undefined
      ? hooks.firebaseConfig
      : win && win.JOJO_FIREBASE
        ? win.JOJO_FIREBASE
        : null;
  const fb = firebaseConfig || {};
  const cloudOk =
    env && typeof env.cloudOk === "boolean"
      ? env.cloudOk
      : !!(fb.apiKey && fb.databaseURL && firebaseGlobal);
  const roomParam =
    env && typeof env.roomParam === "string" ? env.roomParam : "";
  const params = new URLSearchParams(loc && loc.search ? loc.search : "");
  const cloudStorage =
    storage ||
    hooks.storage ||
    (typeof globalThis !== "undefined" && globalThis.localStorage
      ? globalThis.localStorage
      : memoryStorage());
  const RTCPeerConnectionCtor =
    hooks.RTCPeerConnection !== undefined
      ? hooks.RTCPeerConnection
      : win && win.RTCPeerConnection
        ? win.RTCPeerConnection
        : typeof RTCPeerConnection !== "undefined"
          ? RTCPeerConnection
          : null;

  // Dependências lidas NA HORA DA CHAMADA (o `main.js` cria o
  // sync e o celular antes do cloud, mas em teste isolado eles
  // podem não existir — sem eles, envio/aplicação remota e as
  // funções do celular são no-op, ver docs/PR10.md).
  const getSync = () => deps.sync || null;
  // PR 33: o store (save local) chega pela caixa `boxes` do
  // main.js (`deps.store`), lido na hora da chamada como o
  // sync e o celular. Sem store (teste isolado do cloud), a
  // restauração é pulada e o comportamento é o antigo.
  const getStore = () => deps.store || null;
  const getPhone = () => deps.phone || null;
  const phoneObj = () => {
    const p = getPhone();
    return p ? p.phone : null;
  };
  const phoneFn = (name) => {
    const p = getPhone();
    return p && typeof p[name] === "function" ? p[name] : null;
  };
  // `fmtNumber`/`genNumber` vivem no celular (PR 8, `phone.js`) —
  // o cloud os lê de `deps.phone`; sem celular (só em teste
  // isolado), cai na fórmula verbatim do original.
  const fmtNumber = (d) => {
    const f = phoneFn("fmtNumber");
    if (f) return f(d);
    d = String(d || "").replace(/\D/g, "");
    return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d;
  };
  const genNumber = () => {
    const g = phoneFn("genNumber");
    if (g) return g();
    return "119" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
  };
  const activeEl = () =>
    doc && "activeElement" in doc
      ? doc.activeElement
      : typeof document !== "undefined"
        ? document.activeElement
        : null;

  const cloud = {
    db: null,
    auth: null,
    user: null,
    ready: false,
    uid: null,
    room: null,
    master: false,
    name: "",
    number: "",
    images: {},
    imgSig: {},
    lastState: null,
    players: {},
    phones: {},
    chatRefs: {},
    // PR 36 — InstaGrão: registros por dono do nó
    // (`chats/feed_{uid}`), refs dos listeners e se o listener
    // de `players` do feed já está ligado.
    feedByUid: {},
    feedRefs: {},
    feedPlayersOn: false,
    // PR 37 — NPCs administrados pelo mestre: registro
    // (`inbox/{mestre}/npcAdmin`, chave
    // `{playerUid}_{número}`) e mensagens por conversa.
    npcAdmin: {},
    npcChats: {},
    throttles: {},
    unsubs: [],
    // PR 33: envio de `state` pausado porque a restauração da
    // campanha falhou (nunca sobrescrever a nuvem às cegas) e
    // se o estado atual veio da nuvem nesta sessão.
    stateBlocked: false,
    blockedAt: 0,
    restoredFromCloud: false,
  };

  const rref = (path) => cloud.db.ref(`rooms/${cloud.room}/${path}`);
  const accountLabel = () => (cloud.user ? cloud.user.displayName || cloud.user.email || "conta" : "");
  function cloudSetUser(u) {
    cloud.user = u || null;
    cloud.uid = u ? u.uid : null;
  }

  // ---------- conta (login persistente) ----------
  let cloudSetupP = null;
  function cloudSetup() {
    if (!cloudSetupP)
      cloudSetupP = (async () => {
        if (!cloudOk) throw new Error("Firebase não configurado");
        if (!firebaseGlobal.apps.length) firebaseGlobal.initializeApp(firebaseConfig);
        const auth = firebaseGlobal.auth();
        try { await auth.setPersistence(firebaseGlobal.auth.Auth.Persistence.LOCAL); } catch (_) {}
        cloud.db = firebaseGlobal.database();
        // espera o Firebase restaurar o login salvo neste navegador
        let user = await new Promise((res) => {
          const off = auth.onAuthStateChanged((u) => {
            off();
            res(u);
          });
        });
        // sessões anônimas da versão antiga não valem mais: exige conta
        if (user && user.isAnonymous) {
          try { await auth.signOut(); } catch (_) {}
          user = null;
        }
        cloud.auth = auth;
        cloudSetUser(user);
        cloud.ready = true;
        auth.onAuthStateChanged((u) => {
          if (u && u.isAnonymous) return;
          cloudSetUser(u);
          renderOnlineUI();
        });
      })().catch((err) => {
        cloudSetupP = null;
        throw err;
      });
    return cloudSetupP;
  }
  async function cloudInit() {
    await cloudSetup();
    if (!cloud.uid) throw new Error("Faça login para continuar.");
  }
  async function authLogin(email, pass) {
    await cloudSetup();
    cloudSetUser((await cloud.auth.signInWithEmailAndPassword(email, pass)).user);
  }
  async function authSignup(email, pass) {
    await cloudSetup();
    cloudSetUser((await cloud.auth.createUserWithEmailAndPassword(email, pass)).user);
  }
  async function authGoogle() {
    await cloudSetup();
    cloudSetUser((await cloud.auth.signInWithPopup(new firebaseGlobal.auth.GoogleAuthProvider())).user);
  }
  async function authReset(email) {
    await cloudSetup();
    await cloud.auth.sendPasswordResetEmail(email);
  }
  async function authLogout() {
    await cloudSetup();
    cloudStop();
    cloud.room = null;
    cloud.master = false;
    cloud.stateBlocked = false;
    cloud.blockedAt = 0;
    cloud.restoredFromCloud = false;
    cloud.players = {};
    cloud.phones = {};
    await cloud.auth.signOut();
    cloudSetUser(null);
    renderOnlineUI();
    renderGmPhones();
  }

  /** Formulário de login (e-mail/senha, criar conta, Google, esqueci a senha). Usado no mestre e na tela dos jogadores. */
  function mountAuthForm(host, onDone) {
    if (!host || host.dataset.mounted) return;
    host.dataset.mounted = "1";
    host.innerHTML = `<form class="auth-form" autocomplete="on">
      <label>E-mail<input type="email" name="email" autocomplete="email" placeholder="voce@email.com" /></label>
      <label>Senha<input type="password" name="password" autocomplete="current-password" placeholder="mínimo 6 caracteres" /></label>
      <p class="auth-err" role="alert"></p>
      <div class="auth-row">
        <button type="submit" class="auth-btn primary">Entrar</button>
        <button type="button" class="auth-btn" data-a="signup">Criar conta</button>
      </div>
      <button type="button" class="auth-btn" data-a="google">Entrar com o Google</button>
      <button type="button" class="auth-link" data-a="reset">Esqueci a senha</button>
    </form>`;
    const form = host.querySelector("form"),
      err = host.querySelector(".auth-err");
    const email = () => form.elements.email.value.trim(),
      pass = () => form.elements.password.value;
    const busy = (b) => host.querySelectorAll("button").forEach((x) => (x.disabled = b));
    const msg = (t, ok) => {
      err.textContent = t || "";
      err.classList.toggle("ok", !!ok);
    };
    const run = async (fn) => {
      msg("");
      busy(true);
      try {
        await fn();
        form.elements.password.value = "";
        if (onDone) onDone();
      } catch (e) {
        warn(e);
        msg(authMsg(e));
      }
      busy(false);
    };
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      run(() => authLogin(email(), pass()));
    });
    host.querySelector('[data-a="signup"]').addEventListener("click", () => run(() => authSignup(email(), pass())));
    host.querySelector('[data-a="google"]').addEventListener("click", () => run(authGoogle));
    host.querySelector('[data-a="reset"]').addEventListener("click", async () => {
      if (!email()) return msg("Digite seu e-mail acima e clique de novo.");
      try {
        await authReset(email());
        msg("Enviamos um e-mail para você redefinir a senha.", true);
      } catch (e) {
        msg(authMsg(e));
      }
    });
  }
  function cloudListen(ref, ev, fn) {
    ref.on(ev, fn);
    cloud.unsubs.push(() => ref.off(ev, fn));
  }
  function cloudStop() {
    cloud.unsubs.forEach((f) => {
      try { f(); } catch (_) {}
    });
    cloud.unsubs = [];
    Object.values(cloud.chatRefs).forEach((f) => f());
    cloud.chatRefs = {};
    Object.values(cloud.feedRefs).forEach((f) => {
      try { f(); } catch (_) {}
    });
    cloud.feedRefs = {};
    cloud.feedByUid = {};
    cloud.feedPlayersOn = false;
    // PR 37: listeners de NPC vivem em chatRefs (limpos
    // acima); o estado da administração zera junto.
    cloud.npcAdmin = {};
    cloud.npcChats = {};
    gmNpcUi.openKey = null;
  }
  function cloudThrottle(key, ms, fn) {
    const t = cloud.throttles[key] || (cloud.throttles[key] = { last: 0, timer: 0, fn: null });
    t.fn = fn;
    if (t.timer) return;
    const wait = Math.max(0, ms - (Date.now() - t.last));
    t.timer = setTimeoutFn(() => {
      t.timer = 0;
      t.last = Date.now();
      t.fn();
    }, wait);
  }

  // ---------- PR 33: persistência da campanha por conta ----------
  const payloadSavedAtMs = (payload, fallback) => {
    const t = payload && typeof payload.savedAt === "string" ? Date.parse(payload.savedAt) : NaN;
    if (Number.isFinite(t)) return t;
    return Number.isFinite(Number(fallback)) ? Number(fallback) : 0;
  };

  /** Redesenha tudo que depende do payload depois de restaurar
   *  da nuvem — o mesmo conjunto que `applyRemoteState` (sync)
   *  e o bootstrap do mestre atualizam, sem forçar a vista do
   *  jogador. Cada peça é opcional (teste isolado do cloud). */
  function refreshAfterRestore() {
    if (typeof hooks.isInsideInterior === "function" && hooks.isInsideInterior() && typeof hooks.exitInterior === "function")
      hooks.exitInterior();
    const call = (box, fn) => {
      const b = deps[box];
      // Refresh é cosmético: uma falha aqui nunca pode virar
      // "falha de restauração" e bloquear o envio (PR 33).
      try {
        if (b && typeof b[fn] === "function") b[fn]();
      } catch (err) {
        warn(`refresh pós-restauração (${box}.${fn}):`, err);
      }
    };
    call("drawings", "afterPayloadBuild");
    call("tokens", "syncTokenMarkers");
    call("tokens", "updateHistoryButtons");
    call("pins", "buildPinMarkers");
    call("pins", "renderPinList");
    call("fog", "refreshFog");
    call("fog", "updateExploredBadge");
    call("wind", "applyMapLight");
    call("chrome", "applyViewModeUI");
    call("chrome", "applyLayersUI");
    call("chrome", "applySidebarUI");
    call("chrome", "applyToolUI");
    call("tokenList", "renderTokenList");
    call("build", "syncBuildUI");
    call("initiative", "renderInitiative");
    const chk = (id, v) => { const el = getEl(id); if (el) el.checked = !!v; };
    chk("chk-wind", state.wind);
    chk("chk-shadows", state.shadows);
    chk("chk-light-sidebar", state.lightSidebar);
    chk("chk-map-labels", state.showMapLabels);
  }

  /**
   * Busca `rooms/{code}/state` e aplica a regra de conflito
   * ANTES de o mestre começar a transmitir. Devolve a decisão
   * ("seed" | "cloud" | "local"). Lança em falha de rede ou
   * estado corrompido — quem chama pausa o envio de `state`
   * (`cloud.stateBlocked`) para não sobrescrever a nuvem.
   */
  async function restoreCampaignState(code, { retryAfterBlock = false } = {}) {
    const store = getStore();
    if (!store) return "seed"; // sem store ligado: comportamento antigo
    const snap = await cloud.db.ref(`rooms/${code}/state`).once("value");
    const val = snap.exists() ? snap.val() : null;
    if (!val || typeof val.json !== "string" || !val.json) return "seed";
    let payload;
    try {
      payload = JSON.parse(val.json);
    } catch (err) {
      throw new Error(`estado da campanha na nuvem está corrompido (${err.message})`);
    }
    if (!payload || typeof payload !== "object") throw new Error("estado da campanha na nuvem está corrompido (formato inválido)");
    const cloudSavedAt = payloadSavedAtMs(payload, val.n);
    const loadedFrom = store.loadedFrom || "empty";
    const decision = decideCampaignRestore({
      hasCloudState: true,
      cloudSavedAt,
      localSavedAt: store.lastSavedAt || 0,
      loadedFrom,
      localEditedAfterBlock: retryAfterBlock && (store.lastSavedAt || 0) > cloud.blockedAt,
    });
    if (decision === "local") {
      notify("Alterações locais mais recentes desta campanha foram mantidas e serão enviadas para a nuvem.", "ok");
      return decision;
    }
    // Retratos dos tokens vivem em rooms/{code}/images e o
    // payload só guarda a referência "@img:{id}" — reidrata
    // antes de aplicar, senão o sanitize apaga a imagem e a
    // próxima transmissão perde o retrato para sempre.
    const needImages = (payload.tokens || []).some((t) => typeof t.image === "string" && t.image.startsWith("@img:"));
    if (needImages) {
      const imgs = (await cloud.db.ref(`rooms/${code}/images`).once("value")).val() || {};
      for (const t of payload.tokens) {
        if (typeof t.image === "string" && t.image.startsWith("@img:")) {
          const img = imgs[safeKey(t.image.slice(5))];
          t.image = typeof img === "string" ? img : "";
          if (t.image) cloud.imgSig[t.id] = `${t.image.length}:${t.image.slice(-32)}`;
        }
      }
    }
    store.applyPayload(payload);
    // Restaurar é abrir a mesa do mestre: mesmo que o save
    // tenha sido gravado com a prévia da vista do jogador
    // ligada, a campanha abre como mestre.
    state.viewMode = "gm";
    // Câmera dos jogadores: "free" ou id de um veículo que
    // ainda existe no estado restaurado.
    const camMode = val.camMode || "free";
    state.camMode = camMode === "free" || state.drawings.some((d) => d.id === camMode) ? camMode : "free";
    if (typeof store.markRestoredFromCloud === "function") store.markRestoredFromCloud(cloudSavedAt);
    cloud.restoredFromCloud = true;
    // Cache local: o próximo boot neste navegador já nasce com
    // a campanha, mesmo offline. `cloud.room` ainda não foi
    // definido neste caminho, então o broadcast do
    // persistState não escreve na nuvem — só avisa a aba local
    // dos jogadores. Na retentativa (sala já aberta), o envio
    // segue pausado até quem chama desbloquear.
    try {
      store.persistState();
    } catch (err) {
      warn("cache local pós-restauração:", err);
    }
    refreshAfterRestore();
    if (loadedFrom !== "room")
      notify("Campanha restaurada da nuvem — tudo como você deixou.", "ok");
    return decision;
  }

  // ---------- mestre ----------
  async function cloudCreateRoom() {
    await cloudInit();
    let code = "";
    for (let i = 0; i < 6; i++) {
      code = randomCode();
      const snap = await cloud.db.ref(`rooms/${code}/meta`).once("value");
      if (!snap.exists()) break;
    }
    await cloud.db.ref(`rooms/${code}/meta`).set({ master: cloud.uid, created: Date.now() });
    cloud.stateBlocked = false;
    cloud.restoredFromCloud = false;
    cloudStartMaster(code);
  }
  let resumeInFlight = null;
  function cloudResumeRoom() {
    if (!cloudOk) return Promise.resolve();
    // Login + setup podem chamar o resume ao mesmo tempo; a
    // restauração (PR 33) alarga a janela assíncrona, então
    // uma única execução por vez — os demais esperam a mesma.
    if (resumeInFlight) return resumeInFlight;
    resumeInFlight = cloudResumeRoomOnce().finally(() => { resumeInFlight = null; });
    return resumeInFlight;
  }
  async function cloudResumeRoomOnce() {
    // PR 33: retentativa da restauração que falhou (o envio de
    // `state` ficou pausado). Recarregar a página também cai
    // aqui pelo caminho normal, sem sala aberta.
    if (cloud.room && cloud.master && cloud.stateBlocked) {
      try {
        await restoreCampaignState(cloud.room, { retryAfterBlock: true });
        cloud.stateBlocked = false;
        cloud.blockedAt = 0;
        const sync = getSync();
        if (sync) sync.broadcastStateNow();
        notify("Campanha sincronizada com a nuvem.", "ok");
      } catch (err) {
        warn("Restauração da campanha continua falhando:", err);
      }
      return;
    }
    if (cloud.room) return;
    let code = "";
    try { code = roomParam || cloudStorage.getItem(ROOM_KEY) || ""; } catch (_) {}
    if (!code) return;
    try {
      await cloudSetup();
      if (!cloud.uid) return; // sem login: espera a conta
      const snap = await cloud.db.ref(`rooms/${code}/meta`).once("value");
      if (!snap.exists()) return;
      if (snap.val().master !== cloud.uid) {
        // Campanha de outra conta aberta pelo link do mestre:
        // não transmite nada por cima dela e avisa o porquê.
        if (roomParam === code)
          notify("Esta campanha pertence a outra conta. Entre com a conta do mestre para abrir a mesa dela.", "warn");
        return;
      }
      // PR 33: restaurar ANTES de transmitir — sem isto, abrir
      // num navegador novo sobrescrevia a campanha na nuvem
      // com o estado local vazio/herdado.
      try {
        await restoreCampaignState(code);
      } catch (err) {
        cloud.stateBlocked = true;
        cloud.blockedAt = Date.now();
        warn("Não foi possível restaurar a campanha da nuvem:", err);
        notify(
          `Não foi possível restaurar a campanha da nuvem (${err && err.message ? err.message : err}). Para não sobrescrever o que está salvo lá, o envio do mapa fica pausado — recarregue a página para tentar de novo.`,
          "warn",
        );
      }
      cloudStartMaster(code);
    } catch (err) {
      warn("Não foi possível retomar a sala:", err);
    }
  }
  /** Índice "minhas salas" usado pelo painel (index.html). Falha em silêncio se a regra ainda não foi publicada. */
  function cloudIndexRoom(code, data) {
    try {
      if (!cloud.db || !cloud.uid) return;
      cloud.db.ref(`userRooms/${cloud.uid}/${code}`).update({ ...data, t: Date.now() }).catch(() => {});
    } catch (_) {}
  }
  function cloudStartMaster(code) {
    cloud.room = code;
    cloud.master = true;
    cloudIndexRoom(code, { role: "master" });
    try { cloudStorage.setItem(ROOM_KEY, code); } catch (_) {}
    cloudListen(rref("players"), "value", (snap) => {
      cloud.players = snap.val() || {};
      renderOnlineUI();
      // PR 37: os cartões de "Celulares dos jogadores" leem
      // `cloud.players`; sem redesenhar aqui, jogador que
      // volta à sala (nó `phones` já existia, nada muda lá)
      // não aparecia até alguma bateria mudar.
      renderGmPhones();
    });
    cloudListen(rref("phones"), "value", (snap) => {
      cloud.phones = snap.val() || {};
      renderGmPhones();
    });
    // PR 37: registro dos NPCs administrados (inbox do mestre).
    cloudListen(rref(`inbox/${cloud.uid}/npcAdmin`), "value", (snap) => onNpcAdmin(snap.val() || {}));
    // PR 33: se restaurou da nuvem, os retratos já estão em
    // rooms/{code}/images e o imgSig da restauração evita
    // reenviá-los; sala nova zera para forçar o envio.
    if (!cloud.restoredFromCloud) cloud.imgSig = {};
    const s = getSync();
    if (s) {
      s.broadcastStateNow();
      s.sendCam(false);
    }
    renderOnlineUI();
  }
  async function cloudCloseRoom() {
    if (!cloud.room || !cloud.master) return;
    const code = cloud.room;
    cloudStop();
    try { await cloud.db.ref(`rooms/${code}`).remove(); } catch (err) { warn(err); }
    cloud.room = null;
    cloud.master = false;
    cloud.stateBlocked = false;
    cloud.blockedAt = 0;
    cloud.restoredFromCloud = false;
    cloud.players = {};
    cloud.phones = {};
    try { cloudStorage.removeItem(ROOM_KEY); } catch (_) {}
    try { cloud.db.ref(`userRooms/${cloud.uid}/${code}`).remove().catch(() => {}); } catch (_) {}
    renderOnlineUI();
    renderGmPhones();
  }

  function cloudSend(msg) {
    if (!cloud.room || !cloud.master) return;
    // PR 33: restauração falhou — nunca sobrescrever o estado
    // da campanha na nuvem com o estado local às cegas.
    if (msg.t === "state" && cloud.stateBlocked) return;
    if (msg.t === "state") {
      const payload = { ...msg.payload, tokens: (msg.payload.tokens || []).map((t) => ({ ...t })) };
      for (const t of payload.tokens) {
        if (typeof t.image === "string" && t.image.startsWith("data:")) {
          const sig = `${t.image.length}:${t.image.slice(-32)}`;
          if (cloud.imgSig[t.id] !== sig) {
            cloud.imgSig[t.id] = sig;
            rref(`images/${safeKey(t.id)}`).set(t.image).catch(() => {});
          }
          t.image = `@img:${t.id}`;
        }
      }
      cloudThrottle("state", CLOUD_THROTTLE_STATE_MS, () =>
        rref("state").set({ json: JSON.stringify(payload), camMode: msg.camMode || "free", n: Date.now() }).catch((e) => warn("state:", e)),
      );
    } else if (msg.t === "cam") {
      cloudThrottle("cam", CLOUD_THROTTLE_CAM_MS, () =>
        rref("cam").set({ cam: JSON.stringify(msg.cam), mode: msg.mode || "free", live: msg.live ? 1 : 0, n: Date.now() }).catch(() => {}),
      );
    } else if (msg.t === "cars" && msg.cars && msg.cars[0]) {
      const c = msg.cars[0];
      cloudThrottle("cars", CLOUD_THROTTLE_CARS_MS, () => rref("cars").set({ id: c.id, cx: c.cx, cy: c.cy, rot: c.rot, n: Date.now() }).catch(() => {}));
    }
  }

  function roomLink() {
    if (!loc || !loc.href) return "";
    const u = new URL(loc.href);
    u.search = `?view=players&room=${cloud.room}`;
    u.hash = "";
    return u.toString();
  }

  function renderOnlineUI() {
    const box = getEl("room-box");
    if (!box) return;
    getEl("room-off").hidden = cloudOk;
    const logged = !!cloud.uid;
    const ah = getEl("auth-host");
    ah.hidden = !cloudOk || !cloud.ready || logged;
    if (!ah.hidden) mountAuthForm(ah, () => { renderOnlineUI(); cloudResumeRoom(); });
    getEl("account-row").hidden = !cloudOk || !logged;
    getEl("account-name").textContent = accountLabel();
    getEl("btn-room-create").hidden = !cloudOk || !logged || !!cloud.room;
    getEl("room-info").hidden = !cloud.room;
    if (!cloud.room) return;
    getEl("room-code").textContent = cloud.room;
    const list = Object.entries(cloud.players);
    getEl("room-players").innerHTML = list.length
      ? list
          .map(([uid, p]) => `<li><span class="dot ${p.online ? "on" : ""}"></span>${escapeHTML(p.name || "?")} <small>${escapeHTML(fmtNumber(p.number))}</small></li>`)
          .join("")
      : '<li class="hint">Ninguém entrou ainda.</li>';
  }

  function renderGmPhones() {
    const box = getEl("gm-phones");
    if (!box) return;
    const list = Object.entries(cloud.players);
    if (!cloud.room || !list.length) {
      box.innerHTML = '<p class="hint" style="margin:0">Crie uma sala online e espere os jogadores entrarem para controlar os celulares.</p>';
      return;
    }
    // não refaz a lista enquanto o mestre está mexendo num controle
    const ae = activeEl();
    if (ae && typeof box.contains === "function" && box.contains(ae) && ae.matches("input")) return;
    box.innerHTML = list
      .map(([uid, p]) => {
        const ph = cloud.phones[uid] || { battery: 100, broken: false };
        return `<div class="gm-phone" data-uid="${escapeHTML(uid)}">
          <div class="gm-phone-head"><b>${escapeHTML(p.name || "?")}</b><small>${escapeHTML(fmtNumber(p.number))}</small><span class="gm-bat">${ph.battery}%</span></div>
          <input type="range" min="0" max="100" step="1" value="${ph.battery}" data-bat />
          <div class="row">
            <button class="btn btn-sm" type="button" data-bat-set="0">0%</button>
            <button class="btn btn-sm" type="button" data-bat-add="-10">-10</button>
            <button class="btn btn-sm" type="button" data-bat-add="10">+10</button>
            <button class="btn btn-sm" type="button" data-bat-set="100">100%</button>
          </div>
          <label class="check"><span>Celular quebrado (tela falhando)</span><input type="checkbox" data-broken ${ph.broken ? "checked" : ""} /></label>
          ${gmNpcSectionHTML(uid)}
        </div>`;
      })
      .join("");
  }
  function gmSetPhone(uid, patch) {
    if (!cloud.room || !cloud.master) return;
    const cur = cloud.phones[uid] || { battery: 100, broken: false };
    const next = { ...cur, ...patch };
    next.battery = clamp(Math.round(Number(next.battery) || 0), 0, 100);
    cloud.phones[uid] = next;
    rref(`phones/${uid}`).update({ battery: next.battery, broken: !!next.broken }).catch(() => {});
  }

  // ---------- PR 37: NPCs administrados pelo mestre ----------
  // O mestre seleciona o celular de um jogador, adiciona um
  // número (manual ou aleatório), cria o contato naquele
  // celular e conversa como NPC. Ver o cabeçalho do arquivo
  // para onde os dados vivem (sem nó novo). O jogador não vê
  // selo nenhum: contato normal, mensagem normal, notificação
  // normal — a graça é o NPC parecer real.
  const gmNpcKey = (playerUid, digits) => `${playerUid}_${digits}`;
  // Estado só da interface do mestre (não persiste): conversa
  // aberta, rascunhos, erros do formulário e quantas
  // mensagens de cada conversa já foram vistas (selo).
  const gmNpcUi = { openKey: null, drafts: {}, addDrafts: {}, errors: {}, seen: {} };

  /** Registro bem-formado e meu (uid derivado confere), ou false. */
  function npcEntryOk(key, e) {
    return (
      !!e && typeof e === "object" && !Array.isArray(e) &&
      typeof e.name === "string" && !!e.name.trim() &&
      typeof e.number === "string" && /^\d{11}$/.test(e.number) &&
      typeof e.playerUid === "string" && !!e.playerUid &&
      e.uid === npcUidFor(cloud.uid, e.number) &&
      key === gmNpcKey(e.playerUid, e.number)
    );
  }
  function gmNpcMsgsHTML(key, entry) {
    const msgs = cloud.npcChats[key] || [];
    if (!msgs.length)
      return '<p class="hint" style="margin:0">Nenhuma mensagem ainda. Mande a primeira como o NPC.</p>';
    return msgs
      .map((m) => `<div class="gm-npc-msg ${m.from === entry.playerUid ? "in" : "out"}">${escapeHTML(m.text)}</div>`)
      .join("");
  }
  function gmNpcThreadHTML(key, entry) {
    return `<div class="gm-npc-thread">
      <div class="gm-npc-msgs" id="gm-npc-msgs-${escapeHTML(key)}">${gmNpcMsgsHTML(key, entry)}</div>
      <form class="gm-npc-compose" data-npc-compose="${escapeHTML(key)}">
        <input type="text" maxlength="200" placeholder="Mensagem como ${escapeHTML(entry.name)}" data-npc-draft="${escapeHTML(key)}" id="gm-npc-draft-${escapeHTML(key)}" value="${escapeHTML(gmNpcUi.drafts[key] || "")}" autocomplete="off" />
        <button class="btn btn-sm btn-primary gm-npc-btn" type="submit">Enviar</button>
      </form>
    </div>`;
  }
  /** Atualiza só as mensagens da conversa aberta (sem tocar no compose). */
  function renderGmNpcThread(key) {
    const entry = cloud.npcAdmin[key];
    if (!entry) return;
    gmNpcUi.seen[key] = (cloud.npcChats[key] || []).length;
    const box = getEl(`gm-npc-msgs-${key}`);
    if (box) {
      box.innerHTML = gmNpcMsgsHTML(key, entry);
      box.scrollTop = box.scrollHeight;
    }
  }
  /** Subseção de NPCs dentro do cartão do celular do jogador. */
  function gmNpcSectionHTML(uid) {
    const entries = Object.entries(cloud.npcAdmin)
      .filter(([, e]) => e.playerUid === uid)
      .sort((a, b) => (a[1].t || 0) - (b[1].t || 0));
    const draft = gmNpcUi.addDrafts[uid] || { name: "", number: "" };
    const err = gmNpcUi.errors[uid] || "";
    const rows = entries
      .map(([key, e]) => {
        const msgs = cloud.npcChats[key] || [];
        const last = msgs[msgs.length - 1];
        const open = gmNpcUi.openKey === key;
        if (open) gmNpcUi.seen[key] = msgs.length;
        const unseen = msgs.filter((m, i) => i >= (gmNpcUi.seen[key] || 0) && m.from === uid).length;
        return `<div class="gm-npc" data-npc-key="${escapeHTML(key)}">
          <div class="gm-npc-head"><b>${escapeHTML(e.name)}</b><small>${escapeHTML(fmtNumber(e.number))}</small>${unseen && !open ? `<span class="gm-npc-badge">${unseen}</span>` : ""}</div>
          ${last ? `<div class="gm-npc-last">${escapeHTML(last.from === uid ? last.text : `Você: ${last.text}`)}</div>` : ""}
          <div class="row">
            <button class="btn btn-sm gm-npc-btn" type="button" data-npc-open="${escapeHTML(key)}">${open ? "Fechar conversa" : "Conversar"}</button>
            <button class="btn btn-sm btn-danger gm-npc-btn" type="button" data-npc-remove="${escapeHTML(key)}">Remover</button>
          </div>
          ${open ? gmNpcThreadHTML(key, e) : ""}
        </div>`;
      })
      .join("");
    return `<div class="gm-npcs">
      <div class="gm-npcs-title">Contatos administrados (NPCs)</div>
      ${rows || '<p class="hint" style="margin:0">Nenhum NPC neste celular ainda.</p>'}
      <form class="gm-npc-add" data-npc-add="${escapeHTML(uid)}">
        <input type="text" maxlength="30" placeholder="Nome do NPC" data-npc-name="${escapeHTML(uid)}" value="${escapeHTML(draft.name)}" autocomplete="off" />
        <div class="row">
          <input type="tel" maxlength="20" placeholder="Número (11 dígitos)" data-npc-number="${escapeHTML(uid)}" value="${escapeHTML(draft.number)}" autocomplete="off" />
          <button class="btn btn-sm gm-npc-btn" type="button" data-npc-gen="${escapeHTML(uid)}">Gerar aleatório</button>
        </div>
        ${err ? `<p class="gm-npc-err">${escapeHTML(err)}</p>` : ""}
        <button class="btn btn-sm btn-block gm-npc-btn" type="submit">Adicionar número e criar contato</button>
      </form>
    </div>`;
  }
  /** Escuta a conversa de um NPC (histórico + respostas ao vivo). */
  function gmListenNpcChat(key, entry) {
    const refKey = `npc:${key}`;
    if (cloud.chatRefs[refKey]) return;
    if (!cloud.npcChats[key]) cloud.npcChats[key] = [];
    const ref = rref(`chats/${chatId(entry.playerUid, entry.uid)}`).limitToLast(100);
    const fn = (snap) => {
      const m = snap.val();
      if (!m || typeof m.text !== "string") return;
      (cloud.npcChats[key] = cloud.npcChats[key] || []).push(m);
      if (gmNpcUi.openKey === key) renderGmNpcThread(key);
      // Prévia/selo na lista; coalescido e barrado enquanto o
      // mestre digita (guarda do `renderGmPhones`).
      cloudThrottle("gm-npc-render", 150, renderGmPhones);
    };
    ref.on("child_added", fn);
    cloud.chatRefs[refKey] = () => ref.off("child_added", fn);
  }
  /**
   * Pedidos de contato endereçados a um NPC: quem achou o
   * número em cena e adicionou manualmente é aceito pelo
   * mestre na hora, e a conversa entra na administração.
   * Melhor esforço: se a regra negar a escrita do mestre em
   * `requests/{npcUid}`, o pedido fica pendente e o caminho
   * principal (convite pelo inbox) continua valendo.
   */
  function gmWatchNpcRequests(npcUid) {
    const refKey = `npcreq:${npcUid}`;
    if (cloud.chatRefs[refKey] || !cloud.master) return;
    const digits = npcNumberOf(npcUid);
    const ref = rref(`requests/${npcUid}`);
    const fn = (snap) => {
      const map = snap.val() || {};
      for (const [playerUid, r] of Object.entries(map)) {
        if (!r || r.status !== "pending") continue;
        rref(`requests/${npcUid}/${playerUid}`).update({ status: "accepted" }).catch((e) => warn("npc request:", e));
        const key = gmNpcKey(playerUid, digits);
        if (!cloud.npcAdmin[key] && cloud.players[playerUid]) {
          const known = Object.values(cloud.npcAdmin).find((e) => e.number === digits);
          const entry = { name: known ? known.name : fmtNumber(digits), number: digits, playerUid, uid: npcUid, t: Date.now() };
          cloud.npcAdmin[key] = entry;
          rref(`inbox/${cloud.uid}/npcAdmin/${key}`).set(entry).catch((e) => warn("npcAdmin:", e));
          rref(`inbox/${playerUid}/npcs/${digits}`).set({ name: entry.name, uid: npcUid, t: entry.t }).catch((e) => warn("npc invite:", e));
          gmListenNpcChat(key, entry);
          renderGmPhones();
        }
      }
    };
    ref.on("value", fn);
    cloud.chatRefs[refKey] = () => ref.off("value", fn);
  }
  /** Registro do mestre chegou/mudou: mescla, escuta e redesenha. */
  function onNpcAdmin(map) {
    if (!cloud.master) return;
    const next = {};
    for (const [key, e] of Object.entries(map || {})) {
      if (!npcEntryOk(key, e)) continue;
      next[key] = {
        name: e.name.trim().slice(0, 30),
        number: e.number,
        playerUid: e.playerUid,
        uid: e.uid,
        t: Number.isFinite(Number(e.t)) ? Number(e.t) : 0,
      };
    }
    // Registro removido (outra aba do mestre): para de escutar.
    for (const key of Object.keys(cloud.npcAdmin)) {
      if (next[key]) continue;
      const refKey = `npc:${key}`;
      if (cloud.chatRefs[refKey]) {
        cloud.chatRefs[refKey]();
        delete cloud.chatRefs[refKey];
      }
      delete cloud.npcChats[key];
      if (gmNpcUi.openKey === key) gmNpcUi.openKey = null;
    }
    cloud.npcAdmin = next;
    for (const [key, e] of Object.entries(next)) {
      gmListenNpcChat(key, e);
      gmWatchNpcRequests(e.uid);
    }
    renderGmPhones();
  }
  /** Número aleatório livre na sala (jogadores + NPCs + `numbers/`). */
  async function gmGenNpcNumber() {
    const taken = new Set();
    for (const p of Object.values(cloud.players)) if (p && p.number) taken.add(String(p.number));
    for (const e of Object.values(cloud.npcAdmin)) taken.add(e.number);
    for (let i = 0; i < 24; i++) {
      const n = genNumber();
      if (taken.has(n)) continue;
      try {
        const s = await rref(`numbers/${n}`).once("value");
        if (s.exists()) {
          taken.add(n);
          continue;
        }
      } catch (_) {}
      return n;
    }
    return genNumber(); // improvável; a criação valida de novo
  }
  /**
   * Cria o contato do NPC no celular do jogador: registro do
   * mestre + convite no inbox do jogador + reserva do número.
   * Devolve `{ ok, key, number, uid }` ou `{ ok:false, error }`
   * (erro real, para a interface mostrar — nunca genérico).
   * Mesmo número em OUTRO celular é o mesmo NPC (persona),
   * conversa separada; no MESMO celular, é duplicado.
   */
  async function gmCreateNpcContact(playerUid, name, numberRaw) {
    const fail = (error) => ({ ok: false, error });
    if (!cloud.room || !cloud.master || !cloud.uid)
      return fail("Crie uma sala online para administrar os celulares.");
    if (!cloud.players[playerUid]) return fail("Esse jogador não está na sala.");
    const cleanName = String(name || "").trim().slice(0, 30);
    if (!cleanName) return fail("Dê um nome ao contato.");
    const digits = String(numberRaw || "").replace(/\D/g, "");
    if (digits.length !== 11) return fail("Número inválido: use 11 dígitos com DDD.");
    const key = gmNpcKey(playerUid, digits);
    if (cloud.npcAdmin[key]) return fail("Esse número já está neste celular.");
    for (const p of Object.values(cloud.players))
      if (p && String(p.number) === digits) return fail("Esse número já é de um jogador da sala.");
    const uid = npcUidFor(cloud.uid, digits);
    try {
      const snap = await rref(`numbers/${digits}`).once("value");
      if (snap.exists() && snap.val() !== uid) return fail("Esse número já está em uso na sala.");
      if (!snap.exists()) await rref(`numbers/${digits}`).set(uid);
    } catch (e) {
      // Reserva é melhor esforço (ver cabeçalho): sem ela, o
      // fluxo principal continua; só um jogador futuro poderia
      // sortear o mesmo número (probabilidade ínfima).
      warn("npc numbers:", e);
    }
    const entry = { name: cleanName, number: digits, playerUid, uid, t: Date.now() };
    await rref(`inbox/${cloud.uid}/npcAdmin/${key}`).set(entry);
    await rref(`inbox/${playerUid}/npcs/${digits}`).set({ name: cleanName, uid, t: entry.t });
    cloud.npcAdmin[key] = entry;
    gmListenNpcChat(key, entry);
    gmWatchNpcRequests(uid);
    renderGmPhones();
    return { ok: true, key, number: digits, uid };
  }
  /**
   * Remove o NPC da administração: apaga registro e convite.
   * O contato e o histórico no celular do jogador ficam
   * intactos (regra dura de preservação), a reserva do
   * número continua, e recriar o mesmo número reconecta na
   * mesma conversa.
   */
  async function gmRemoveNpcContact(key) {
    const entry = cloud.npcAdmin[key];
    if (!entry || !cloud.room || !cloud.master) return false;
    delete cloud.npcAdmin[key];
    if (gmNpcUi.openKey === key) gmNpcUi.openKey = null;
    const refKey = `npc:${key}`;
    if (cloud.chatRefs[refKey]) {
      cloud.chatRefs[refKey]();
      delete cloud.chatRefs[refKey];
    }
    delete cloud.npcChats[key];
    try {
      await rref(`inbox/${cloud.uid}/npcAdmin/${key}`).remove();
    } catch (e) {
      warn("npcAdmin remove:", e);
    }
    try {
      await rref(`inbox/${entry.playerUid}/npcs/${entry.number}`).remove();
    } catch (_) {}
    renderGmPhones();
    return true;
  }
  /** Manda mensagem como o NPC (mesmo nó/formato do 1:1). */
  function gmSendNpcChat(key, text) {
    const entry = cloud.npcAdmin[key];
    const clean = String(text || "").trim().slice(0, 200);
    if (!entry || !clean || !cloud.room || !cloud.master) return false;
    rref(`chats/${chatId(entry.playerUid, entry.uid)}`)
      .push({ from: entry.uid, text: clean, t: Date.now() })
      .catch((e) => warn("npc chat:", e));
    return true;
  }
  function bindOnlineEvents() {
    getEl("btn-room-create").addEventListener("click", () =>
      cloudCreateRoom().catch((err) => {
        warn(err);
        notify(
          err && /login/i.test(err.message || "")
            ? err.message
            : "Não foi possível criar a sala. Confira o firebase-config.js e as regras.",
          "warn",
        );
      }),
    );
    getEl("btn-auth-out").addEventListener("click", () =>
      authLogout().catch((err) => notify(authMsg(err), "warn")),
    );
    getEl("btn-room-close").addEventListener("click", () =>
      openConfirm({
        title: "Encerrar sala online?",
        message: "Os jogadores serão desconectados e os dados da sala (celulares, conversas) serão apagados.",
        confirmText: "Encerrar",
        onConfirm: cloudCloseRoom,
      }),
    );
    getEl("btn-room-copy").addEventListener("click", () => {
      const link = roomLink();
      if (nav && nav.clipboard) nav.clipboard.writeText(link).then(() => notify("Link da sala copiado.", "ok"), () => win.prompt("Link da sala:", link));
      else if (win) win.prompt("Link da sala:", link);
    });
    const gp = getEl("gm-phones");
    gp.addEventListener("input", (e) => {
      const w = e.target.closest("[data-uid]");
      if (w && e.target.matches("[data-bat]")) {
        w.querySelector(".gm-bat").textContent = `${e.target.value}%`;
        cloudThrottle(`bat-${w.dataset.uid}`, CLOUD_THROTTLE_BATTERY_MS, () => gmSetPhone(w.dataset.uid, { battery: Number(e.target.value) }));
      }
      // PR 37: rascunhos da administração de NPCs — o render
      // completo é barrado enquanto digita, e o rascunho
      // guarda o texto para o próximo render não apagar.
      const d = e.target.dataset || {};
      if (e.target.matches("[data-npc-draft]")) gmNpcUi.drafts[d.npcDraft] = e.target.value;
      else if (e.target.matches("[data-npc-name]"))
        (gmNpcUi.addDrafts[d.npcName] ||= { name: "", number: "" }).name = e.target.value;
      else if (e.target.matches("[data-npc-number]"))
        (gmNpcUi.addDrafts[d.npcNumber] ||= { name: "", number: "" }).number = e.target.value;
    });
    // PR 37: formulários de NPC (criar contato / mandar mensagem).
    gp.addEventListener("submit", (e) => {
      const d = (e.target && e.target.dataset) || {};
      if (d.npcAdd) {
        e.preventDefault();
        const draft = gmNpcUi.addDrafts[d.npcAdd] || { name: "", number: "" };
        gmCreateNpcContact(d.npcAdd, draft.name, draft.number).then((r) => {
          if (r.ok) {
            gmNpcUi.addDrafts[d.npcAdd] = { name: "", number: "" };
            delete gmNpcUi.errors[d.npcAdd];
            gmNpcUi.openKey = r.key; // já abre a conversa do NPC novo
          } else {
            gmNpcUi.errors[d.npcAdd] = r.error;
          }
          renderGmPhones();
        });
      } else if (d.npcCompose) {
        e.preventDefault();
        const key = d.npcCompose;
        if (gmSendNpcChat(key, gmNpcUi.drafts[key] || "")) {
          gmNpcUi.drafts[key] = "";
          const inp = getEl(`gm-npc-draft-${key}`);
          if (inp) inp.value = "";
        }
      }
    });
    gp.addEventListener("change", (e) => {
      const w = e.target.closest("[data-uid]");
      if (w && e.target.matches("[data-broken]")) gmSetPhone(w.dataset.uid, { broken: e.target.checked });
    });
    gp.addEventListener("click", (e) => {
      // PR 37: botões da administração de NPCs (antes da bateria).
      const npcOpen = e.target.closest("[data-npc-open]");
      const npcRemove = e.target.closest("[data-npc-remove]");
      const npcGen = e.target.closest("[data-npc-gen]");
      if (npcOpen) {
        const key = npcOpen.dataset.npcOpen;
        gmNpcUi.openKey = gmNpcUi.openKey === key ? null : key;
        if (gmNpcUi.openKey) gmNpcUi.seen[key] = (cloud.npcChats[key] || []).length;
        renderGmPhones();
        return;
      }
      if (npcRemove) {
        const key = npcRemove.dataset.npcRemove;
        const entry = cloud.npcAdmin[key];
        openConfirm({
          title: "Remover NPC deste celular?",
          message: `O contato "${entry ? entry.name : ""}" sai da sua administração. O contato e o histórico continuam no celular do jogador; recriar o mesmo número reconecta na mesma conversa.`,
          confirmText: "Remover",
          onConfirm: () => gmRemoveNpcContact(key),
        });
        return;
      }
      if (npcGen) {
        const uid = npcGen.dataset.npcGen;
        gmGenNpcNumber().then((n) => {
          (gmNpcUi.addDrafts[uid] ||= { name: "", number: "" }).number = n;
          renderGmPhones();
        });
        return;
      }
      const w = e.target.closest("[data-uid]");
      if (!w) return;
      const uid = w.dataset.uid;
      const cur = (cloud.phones[uid] || { battery: 100 }).battery;
      const set = e.target.closest("[data-bat-set]"),
        add = e.target.closest("[data-bat-add]");
      if (set) gmSetPhone(uid, { battery: Number(set.dataset.batSet) });
      else if (add) gmSetPhone(uid, { battery: cur + Number(add.dataset.batAdd) });
      else return;
      box_refresh();
    });
    const box_refresh = () => {
      const a = activeEl();
      if (a && a.blur) a.blur();
      renderGmPhones();
    };
    renderOnlineUI();
    renderGmPhones();
    if (cloudOk)
      cloudSetup()
        .then(() => {
          renderOnlineUI();
          return cloudResumeRoom();
        })
        .catch((err) => warn("Firebase:", err));
  }

  // ---------- jogador ----------
  function joinError(msg) {
    const e = getEl("join-err");
    if (e) e.textContent = msg || "";
  }
  async function cloudJoin(code, name) {
    code = String(code || "").trim().toUpperCase();
    name = String(name || "").trim().slice(0, 24);
    if (!name) throw new Error("Digite seu nome.");
    if (code.length < 4) throw new Error("Digite o código da sala.");
    await cloudInit();
    const meta = await cloud.db.ref(`rooms/${code}/meta`).once("value");
    if (!meta.exists()) throw new Error("Sala não encontrada.");
    cloud.room = code;
    cloud.master = false;
    cloud.name = name;
    // número fictício único (reaproveitado se o jogador voltar)
    const me = await rref(`players/${cloud.uid}`).once("value");
    let number = me.exists() && me.val().number;
    if (!number) {
      for (let i = 0; i < 12 && !number; i++) {
        const n = genNumber();
        const s = await rref(`numbers/${n}`).once("value");
        if (!s.exists()) {
          await rref(`numbers/${n}`).set(cloud.uid);
          number = n;
        }
      }
    }
    if (!number) throw new Error("Não foi possível gerar um número. Tente de novo.");
    cloud.number = number;
    await rref(`players/${cloud.uid}`).update({ name, number, online: true, joined: Date.now() });
    cloudIndexRoom(code, { role: "player", name });
    rref(`players/${cloud.uid}/online`).onDisconnect().set(false);
    const ph = await rref(`phones/${cloud.uid}`).once("value");
    if (!ph.exists()) await rref(`phones/${cloud.uid}`).set({ battery: 100, broken: false });
    try { cloudStorage.setItem(ONLINE_KEY, JSON.stringify({ room: code, name, uid: cloud.uid })); } catch (_) {}

    // dados do celular
    const pd = await rref(`phoneData/${cloud.uid}`).once("value");
    const phoneFill = phoneFn("phoneFill");
    if (pd.exists() && phoneFill) phoneFill(pd.val());
    const ph2 = phoneObj();
    if (ph2) ph2.requests = {};
    for (const [n, c] of Object.entries((ph2 && ph2.data.contacts) || {})) {
      cloudListenChat(n, c.uid);
      if (c.status === "pending") cloudWatchRequest(n, c.uid);
    }
    cloudListen(rref(`requests/${cloud.uid}`), "value", (snap) => onRequests(snap.val() || {}));
    // PR 36 — grupos já conhecidos escutam a conversa desde a
    // entrada; convites novos (ou esperando no inbox) chegam
    // pelo listener e são mesclados sem apagar os conhecidos.
    for (const gid of Object.keys((ph2 && ph2.data.groups) || {})) cloudListenGroup(gid);
    cloudListen(rref(`inbox/${cloud.uid}/groups`), "value", (snap) => onGroupInvites(snap.val() || {}));
    // PR 37 — contatos de NPC administrados pelo mestre
    // (convite pelo inbox, mescla sem tocar na agenda).
    cloudListen(rref(`inbox/${cloud.uid}/npcs`), "value", (snap) => onNpcInvites(snap.val() || {}));
    cloudListenFeed(); // PR 36 — InstaGrão (players + chats/feed_{uid})

    // transmissão do mestre
    cloudListen(rref("state"), "value", (snap) => onCloudState(snap.val()));
    const onImg = (snap) => {
      cloud.images[snap.key] = snap.val();
      cloudThrottle("imgs", CLOUD_THROTTLE_IMAGES_MS, applyCloudState);
    };
    cloudListen(rref("images"), "child_added", onImg);
    cloudListen(rref("images"), "child_changed", onImg);
    cloudListen(rref("cam"), "value", (snap) => {
      const v = snap.val();
      if (!v) return;
      try {
        const s = getSync();
        if (s) s.applyRemoteCam({ cam: JSON.parse(v.cam), mode: v.mode, live: !!v.live, smooth: true });
      } catch (_) {}
    });
    cloudListen(rref("cars"), "value", (snap) => {
      const v = snap.val();
      const s = getSync();
      if (v && s) s.applyRemoteCars({ cars: [v] });
    });
    cloudListen(rref(`phones/${cloud.uid}`), "value", (snap) => {
      const v = snap.val();
      if (!v) return;
      const ph3 = phoneObj();
      const phoneApplyHealth = phoneFn("phoneApplyHealth");
      if (ph3) ph3.health = { battery: clamp(Number(v.battery) || 0, 0, 100), broken: !!v.broken };
      if (phoneApplyHealth) phoneApplyHealth();
    });
    cloudListen(rref(`inbox/${cloud.uid}/call`), "value", (snap) => onIncomingCall(snap.val()));
    const phoneRender = phoneFn("phoneRender");
    if (phoneRender) phoneRender();
    phoneMigrateContacts();
  }

  function onCloudState(val) {
    if (!val || !val.json) return;
    try {
      cloud.lastState = { payload: JSON.parse(val.json), camMode: val.camMode || "free" };
    } catch (_) {
      return;
    }
    applyCloudState();
  }
  function applyCloudState() {
    const ls = cloud.lastState;
    if (!ls) return;
    const payload = JSON.parse(JSON.stringify(ls.payload));
    for (const t of payload.tokens || [])
      if (typeof t.image === "string" && t.image.startsWith("@img:")) t.image = cloud.images[safeKey(t.image.slice(5))] || "";
    const s = getSync();
    if (s) s.applyRemoteState({ payload, camMode: ls.camMode });
  }

  function cloudSavePhone() {
    if (!cloud.room || !cloud.uid) return;
    const ph = phoneObj();
    if (!ph) return;
    const d = ph.data;
    // PR 36 — preservação: escreve TUDO de `phone.data`
    // (gallery/notes/contacts/groups/settings, chats, número
    // e qualquer campo desconhecido preservado pelo
    // `phoneFill`). Antes só iam gallery/notes/contacts e o
    // resto era apagado neste save. O teto de 6 fotos online
    // é o existente (o `phoneShoot` online já limita a 6).
    const payload = {
      ...d,
      gallery: (Array.isArray(d.gallery) ? d.gallery : []).slice(0, 6),
      notes: d.notes || "",
      contacts: d.contacts || {},
      groups: d.groups || {},
      settings: d.settings || {},
      feedLocal: Array.isArray(d.feedLocal) ? d.feedLocal.slice(-300) : [],
    };
    // Firebase recusa `undefined`: campo sem valor não vai
    // (e não apaga o que já estava gravado com esse nome…
    // na prática, dado vindo de JSON nunca é undefined).
    for (const k of Object.keys(payload)) if (payload[k] === undefined) delete payload[k];
    rref(`phoneData/${cloud.uid}`)
      .set(payload)
      .catch((e) => warn("phoneData:", e));
  }
  async function cloudLookupNumber(digits) {
    const s = await rref(`numbers/${digits}`).once("value");
    return s.exists() ? s.val() : null;
  }
  async function cloudPlayerName(uid) {
    const s = await rref(`players/${uid}/name`).once("value");
    return s.exists() ? s.val() : "";
  }

  // ---------- pedidos de contato (o outro jogador precisa aceitar) ----------
  /** Envia o pedido (uma vez só por par). Devolve o status atual: pending | accepted | declined. */
  async function cloudSendRequest(peerUid) {
    const ref = rref(`requests/${peerUid}/${cloud.uid}`);
    const snap = await ref.once("value");
    if (snap.exists()) return (snap.val() && snap.val().status) || "pending";
    await ref.set({ status: "pending", number: cloud.number, t: Date.now() });
    return "pending";
  }
  /** Quem pediu fica sabendo quando o outro aceita ou recusa. */
  function cloudWatchRequest(digits, uid) {
    const key = `req:${uid}`;
    if (cloud.chatRefs[key]) return;
    const ref = rref(`requests/${uid}/${cloud.uid}`);
    const fn = (snap) => {
      const v = snap.val();
      const ph = phoneObj();
      const c = ph && ph.data.contacts[digits];
      if (!v || !c || !v.status || c.status === v.status) return;
      const was = c.status;
      c.status = v.status;
      const phoneSave = phoneFn("phoneSave");
      if (phoneSave) phoneSave();
      if (v.status === "accepted" && was !== "accepted") {
        notify(`${c.name} aceitou o seu contato.`, "ok");
        const phoneNotify = phoneFn("phoneNotify");
        if (phoneNotify) phoneNotify();
      }
      if (ph && ph.open) {
        const phoneRender = phoneFn("phoneRender");
        if (phoneRender) phoneRender();
      }
    };
    ref.on("value", fn);
    cloud.chatRefs[key] = () => ref.off("value", fn);
  }
  function onRequests(map) {
    const ph = phoneObj();
    const prev = (ph && ph.requests) || {};
    if (ph) ph.requests = map;
    let fresh = false;
    for (const [uid, r] of Object.entries(map)) {
      if (!r || !r.number || r.status !== "pending") continue;
      const n = String(r.number);
      const mine = ph && ph.data.contacts[n];
      if (mine && mine.uid === uid && mine.status !== "declined") {
        phoneAcceptRequest(uid, ""); // os dois se adicionaram: aceita sozinho
        continue;
      }
      cloudListenChat(n, uid); // para mostrar o que a pessoa já mandou
      if (!prev[uid] || prev[uid].status !== "pending") fresh = true;
    }
    if (fresh) {
      const phoneNotify = phoneFn("phoneNotify");
      if (phoneNotify) phoneNotify();
    }
    if (ph && ph.open && (ph.view === "zap" || ph.view === "home")) {
      const phoneRender = phoneFn("phoneRender");
      if (phoneRender) phoneRender();
    }
  }
  // Parte do Firebase de `phoneAcceptRequest` / `phoneDeclineRequest`
  // (a parte do estado do celular já vive no PR 8, em `phone.js`, e
  // chama estes ganchos via `hooks.cloud.onRequestAccepted` /
  // `onRequestDeclined` — ver o cabeçalho).
  function onRequestAccepted(uid) {
    const ph = phoneObj();
    const r = ph && ph.requests[uid];
    if (!r) return;
    const n = String(r.number);
    cloudListenChat(n, uid);
    rref(`requests/${cloud.uid}/${uid}`).update({ status: "accepted" }).catch((e) => warn("requests:", e));
  }
  function onRequestDeclined(uid) {
    rref(`requests/${cloud.uid}/${uid}`).update({ status: "declined" }).catch((e) => warn("requests:", e));
  }
  function phoneAcceptRequest(uid, name) {
    const p = getPhone();
    if (p) return p.phoneAcceptRequest(uid, name);
  }
  function phoneDeclineRequest(uid) {
    const p = getPhone();
    if (p) return p.phoneDeclineRequest(uid);
  }
  /** Contatos criados antes dos pedidos existirem (sem status) viram pedidos agora. */
  async function phoneMigrateContacts() {
    const ph = phoneObj();
    let changed = false;
    for (const [n, c] of Object.entries((ph && ph.data.contacts) || {})) {
      if (c.status) continue;
      try {
        c.status = await cloudSendRequest(c.uid);
        changed = true;
        if (c.status === "pending") cloudWatchRequest(n, c.uid);
      } catch (e) {
        warn("migração de contato:", e);
      }
    }
    if (changed) {
      const phoneSave = phoneFn("phoneSave");
      if (phoneSave) phoneSave();
      if (ph && ph.open) {
        const phoneRender = phoneFn("phoneRender");
        if (phoneRender) phoneRender();
      }
    }
  }
  function cloudListenChat(digits, otherUid) {
    if (cloud.chatRefs[digits]) return;
    const ref = rref(`chats/${chatId(cloud.uid, otherUid)}`).limitToLast(100);
    const ph = phoneObj();
    if (ph) ph.cloudChats[digits] = [];
    const fn = (snap) => {
      const m = snap.val();
      if (!m) return;
      const ph2 = phoneObj();
      if (ph2) ph2.cloudChats[digits].push(m);
      if (m.from !== cloud.uid) {
        const phoneNotify = phoneFn("phoneNotify");
        if (phoneNotify) phoneNotify();
      }
      if (ph2 && ph2.open && (ph2.view === "zap" || (ph2.view === "chat" && ph2.arg === digits))) {
        const phoneRender = phoneFn("phoneRender");
        if (phoneRender) phoneRender();
      }
    };
    ref.on("child_added", fn);
    cloud.chatRefs[digits] = () => ref.off("child_added", fn);
  }
  function cloudSendChat(otherUid, text) {
    const p = getPhone();
    const known = p ? p.contactByUid(otherUid) : null;
    if (known && p.contactStatus(known[1]) === "declined") return;
    rref(`chats/${chatId(cloud.uid, otherUid)}`).push({ from: cloud.uid, text, t: Date.now() }).catch(() => {});
  }

  // ---------- PR 36: grupos do LilZap ----------
  // Sem nó novo: conversa em `chats/g_{uids ordenados}`,
  // metadados em `phone.data.groups[gid]`, convite em
  // `inbox/{uid}/groups/{gid}` (ver cabeçalho do arquivo).
  /** Metadados bem-formados e coerentes com o gid, ou null. */
  function validGroupMeta(gid, meta) {
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
    if (typeof meta.name !== "string" || !meta.name.trim()) return null;
    if (!Array.isArray(meta.members)) return null;
    const seen = new Set();
    const members = [];
    for (const m of meta.members) {
      if (!m || typeof m !== "object" || typeof m.uid !== "string" || !m.uid || seen.has(m.uid)) return null;
      seen.add(m.uid);
      members.push({ uid: m.uid, number: typeof m.number === "string" ? m.number : "" });
    }
    if (members.length < 2) return null;
    // O gid TEM de ser o dos membros (convite forjado para
    // conversa alheia é ignorado) e eu tenho de ser membro.
    if (groupChatId(members.map((m) => m.uid)) !== gid) return null;
    if (!seen.has(cloud.uid)) return null;
    return {
      name: meta.name.slice(0, 60),
      members,
      createdBy: typeof meta.createdBy === "string" ? meta.createdBy : "",
      t: Number.isFinite(Number(meta.t)) ? Number(meta.t) : 0,
    };
  }
  /**
   * Cria o grupo: monta os membros (quem cria entra sempre),
   * escreve o convite no inbox de cada outro membro e
   * devolve `{ gid, name, members, createdBy, t }` para o
   * celular guardar nos metadados e escutar a conversa.
   */
  async function cloudCreateGroup(name, members) {
    if (!cloud.room || !cloud.uid) return null;
    const groupName = String(name || "").trim().slice(0, 60);
    if (!groupName) return null;
    const byUid = new Map();
    byUid.set(cloud.uid, { uid: cloud.uid, number: cloud.number || "" });
    for (const m of Array.isArray(members) ? members : []) {
      if (m && typeof m.uid === "string" && m.uid && !byUid.has(m.uid))
        byUid.set(m.uid, { uid: m.uid, number: typeof m.number === "string" ? m.number : "" });
    }
    if (byUid.size < 2) return null;
    const meta = {
      name: groupName,
      members: [...byUid.values()],
      createdBy: cloud.uid,
      t: Date.now(),
    };
    const gid = groupChatId(meta.members.map((m) => m.uid));
    await Promise.all(
      meta.members
        .filter((m) => m.uid !== cloud.uid)
        .map((m) => rref(`inbox/${m.uid}/groups/${gid}`).set(meta)),
    );
    return { gid, ...meta };
  }
  /** Escuta a conversa do grupo (mesmo padrão do chat 1:1). */
  function cloudListenGroup(gid) {
    const key = `group:${gid}`;
    if (cloud.chatRefs[key]) return;
    const ph = phoneObj();
    // Só escuta grupo conhecido e do qual sou membro.
    if (!ph || !validGroupMeta(gid, (ph.data.groups || {})[gid])) return;
    const ref = rref(`chats/${gid}`).limitToLast(100);
    if (!ph.groupChats) ph.groupChats = {};
    ph.groupChats[gid] = [];
    const fn = (snap) => {
      const m = snap.val();
      if (!m) return;
      const ph2 = phoneObj();
      if (ph2) {
        if (!ph2.groupChats) ph2.groupChats = {};
        (ph2.groupChats[gid] = ph2.groupChats[gid] || []).push(m);
      }
      if (m.from !== cloud.uid) {
        const phoneNotify = phoneFn("phoneNotify");
        if (phoneNotify) phoneNotify();
      }
      if (ph2 && ph2.open && (ph2.view === "zap" || (ph2.view === "groupchat" && ph2.arg === gid))) {
        const phoneRender = phoneFn("phoneRender");
        if (phoneRender) phoneRender();
      }
    };
    ref.on("child_added", fn);
    cloud.chatRefs[key] = () => ref.off("child_added", fn);
  }
  function cloudSendGroupChat(gid, text) {
    if (!cloud.room || !cloud.uid) return;
    const ph = phoneObj();
    if (!ph || !validGroupMeta(gid, (ph.data.groups || {})[gid])) return;
    rref(`chats/${gid}`).push({ from: cloud.uid, text, t: Date.now() }).catch(() => {});
  }
  /**
   * Convites do inbox: mescla em `phone.data.groups` sem
   * apagar grupos já conhecidos (convite mais novo do mesmo
   * gid atualiza nome/membros — é o "recriar renomeia"),
   * salva e passa a escutar as conversas.
   */
  function onGroupInvites(map) {
    const ph = phoneObj();
    if (!ph || !map || typeof map !== "object") return;
    if (!ph.data.groups || typeof ph.data.groups !== "object") ph.data.groups = {};
    let changed = false;
    let fresh = false;
    for (const [gid, raw] of Object.entries(map)) {
      const meta = validGroupMeta(gid, raw);
      if (!meta) continue;
      const known = ph.data.groups[gid];
      if (!known) {
        ph.data.groups[gid] = meta;
        changed = true;
        fresh = true;
      } else if (meta.t > (known.t || 0) && JSON.stringify(meta) !== JSON.stringify(known)) {
        ph.data.groups[gid] = { ...known, ...meta };
        changed = true;
      }
      cloudListenGroup(gid);
    }
    if (!changed) return;
    const phoneSave = phoneFn("phoneSave");
    if (phoneSave) phoneSave();
    if (fresh) {
      const phoneNotify = phoneFn("phoneNotify");
      if (phoneNotify) phoneNotify();
    }
    if (ph.open && (ph.view === "zap" || ph.view === "home" || ph.view === "groupchat")) {
      const phoneRender = phoneFn("phoneRender");
      if (phoneRender) phoneRender();
    }
  }

  /**
   * PR 37 — convites de NPC no inbox do jogador: mescla o
   * contato na agenda SEM sobrescrever o que o jogador já
   * tem (contato existente com outro uid vence; pendente do
   * mesmo NPC vira aceito; nome que o jogador salvou fica).
   * Contato novo notifica e já escuta a conversa — inclusive
   * o histórico que o mestre mandou enquanto ele estava
   * offline. Convite malformado é ignorado.
   */
  function onNpcInvites(map) {
    const ph = phoneObj();
    if (!ph || !map || typeof map !== "object") return;
    if (!ph.data.contacts || typeof ph.data.contacts !== "object") ph.data.contacts = {};
    let changed = false;
    let fresh = false;
    for (const [digits, raw] of Object.entries(map)) {
      if (!/^\d{11}$/.test(digits) || !raw || typeof raw !== "object") continue;
      if (typeof raw.name !== "string" || !raw.name.trim() || !isNpcUid(raw.uid)) continue;
      const ex = ph.data.contacts[digits];
      if (!ex) {
        ph.data.contacts[digits] = { name: raw.name.trim().slice(0, 30), uid: raw.uid, status: "accepted" };
        changed = true;
        fresh = true;
      } else if (ex.uid === raw.uid && ex.status === "pending") {
        ex.status = "accepted";
        changed = true;
      } else if (ex.uid !== raw.uid) {
        continue; // agenda do jogador vence: nunca sobrescreve
      }
      cloudListenChat(digits, raw.uid);
    }
    if (!changed) return;
    const phoneSave = phoneFn("phoneSave");
    if (phoneSave) phoneSave();
    if (fresh) {
      const phoneNotify = phoneFn("phoneNotify");
      if (phoneNotify) phoneNotify();
    }
    if (ph.open && (ph.view === "zap" || ph.view === "home" || ph.view === "chat")) {
      const phoneRender = phoneFn("phoneRender");
      if (phoneRender) phoneRender();
    }
  }

  // ---------- PR 36: InstaGrão (feed em chats/feed_{uid}) ----------
  /**
   * Escuta a lista de jogadores e, para cada um, o nó de feed
   * dele. Idempotente: chamar de novo (abrir o app, voltar à
   * sala) não duplica listener. Sem notificação a cada like —
   * o feed só redesenha se estiver aberto na tela.
   */
  let feedRenderTimer = 0;
  function cloudListenFeed() {
    if (!cloud.db || !cloud.room || !cloud.uid) return;
    // Rajada inicial de `child_added` (histórico de um jogador
    // que acabou de entrar) vira um render só, não 50.
    const renderFeedSoon = () => {
      const ph = phoneObj();
      if (!ph || !ph.open || ph.view !== "insta" || feedRenderTimer) return;
      feedRenderTimer = setTimeoutFn(() => {
        feedRenderTimer = 0;
        const ph2 = phoneObj();
        if (ph2 && ph2.open && ph2.view === "insta") {
          const phoneRender = phoneFn("phoneRender");
          if (phoneRender) phoneRender();
        }
      }, 50);
    };
    const ensure = (uid) => {
      if (!uid || cloud.feedRefs[uid]) return;
      cloud.feedByUid[uid] = cloud.feedByUid[uid] || {};
      const ref = rref(`chats/feed_${uid}`).limitToLast(50);
      const fn = (snap) => {
        const entry = snap.val();
        if (!entry || typeof entry !== "object") return;
        cloud.feedByUid[uid][snap.key] = entry;
        renderFeedSoon();
      };
      ref.on("child_added", fn);
      cloud.feedRefs[uid] = () => ref.off("child_added", fn);
    };
    ensure(cloud.uid);
    for (const uid of Object.keys(cloud.players || {})) ensure(uid);
    if (cloud.feedPlayersOn) return;
    cloud.feedPlayersOn = true;
    cloudListen(rref("players"), "value", (snap) => {
      cloud.players = snap.val() || {};
      for (const uid of Object.keys(cloud.players)) ensure(uid);
      renderFeedSoon();
    });
  }
  // Escrita sempre no MEU nó (a regra `chats/$c` exige o uid no
  // nome): publicar, curtir e comentar são registros novos,
  // nunca edição do nó de outro jogador.
  function cloudFeedPush(entry) {
    if (!cloud.db || !cloud.room || !cloud.uid) return null;
    return rref(`chats/feed_${cloud.uid}`).push({ from: cloud.uid, t: Date.now(), ...entry });
  }
  function cloudFeedPublish({ text = "", img = "" } = {}) {
    const clean = String(text || "").trim().slice(0, 500);
    const image = typeof img === "string" && img.startsWith("data:image/") && img.length <= 600000 ? img : "";
    if (!clean && !image) return null;
    const entry = { kind: "post", text: clean };
    if (image) entry.img = image;
    return cloudFeedPush(entry);
  }
  function cloudFeedLike(postId, on) {
    if (typeof postId !== "string" || !postId.includes("/")) return null;
    return cloudFeedPush({ kind: "like", on: !!on, post: postId.slice(0, 160) });
  }
  function cloudFeedComment(postId, text) {
    const clean = String(text || "").trim().slice(0, 200);
    if (typeof postId !== "string" || !postId.includes("/") || !clean) return null;
    return cloudFeedPush({ kind: "comment", post: postId.slice(0, 160), text: clean });
  }

  // ---------- ligações (sinalização no Firebase, voz por WebRTC) ----------
  let rtc = null;
  function rtcCleanup() {
    if (!rtc) return;
    try { rtc.pc && rtc.pc.close(); } catch (_) {}
    try { rtc.local && rtc.local.getTracks().forEach((t) => t.stop()); } catch (_) {}
    rtc.unsubs.forEach((f) => { try { f(); } catch (_) {} });
    rtc = null;
    const a = getEl("ph-remote-audio");
    if (a) a.srcObject = null;
  }
  async function rtcStart(role, id) {
    if (!RTCPeerConnectionCtor) throw new Error("WebRTC indisponível neste ambiente.");
    if (!nav || !nav.mediaDevices || typeof nav.mediaDevices.getUserMedia !== "function")
      throw new Error("Microfone indisponível neste ambiente.");
    rtcCleanup();
    rtc = { pc: null, local: null, unsubs: [], pending: [], haveRemote: false };
    const pc = new RTCPeerConnectionCtor(RTC_CFG);
    rtc.pc = pc;
    rtc.local = await nav.mediaDevices.getUserMedia({ audio: true });
    rtc.local.getTracks().forEach((t) => pc.addTrack(t, rtc.local));
    pc.ontrack = (e) => {
      const a = getEl("ph-remote-audio");
      if (!a) return;
      a.playsInline = true;
      a.muted = false;
      a.srcObject = e.streams[0];
      const p = a.play();
      if (p && p.catch) p.catch(() => {});
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) rref(`calls/${id}/ice_${role}`).push(JSON.stringify(e.candidate));
    };
    const other = role === "caller" ? "callee" : "caller";
    const iceRef = rref(`calls/${id}/ice_${other}`);
    const onIce = (snap) => {
      try {
        const c = JSON.parse(snap.val());
        if (rtc && rtc.haveRemote) pc.addIceCandidate(c).catch(() => {});
        else if (rtc) rtc.pending.push(c);
      } catch (_) {}
    };
    iceRef.on("child_added", onIce);
    rtc.unsubs.push(() => iceRef.off("child_added", onIce));
    const flush = () => {
      rtc.haveRemote = true;
      rtc.pending.splice(0).forEach((c) => pc.addIceCandidate(c).catch(() => {}));
    };
    if (role === "caller") {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await rref(`calls/${id}/offer`).set(JSON.stringify(offer));
      const aRef = rref(`calls/${id}/answer`);
      const onAns = async (snap) => {
        if (!snap.exists() || !rtc || rtc.haveRemote) return;
        await pc.setRemoteDescription(JSON.parse(snap.val()));
        flush();
      };
      aRef.on("value", onAns);
      rtc.unsubs.push(() => aRef.off("value", onAns));
    } else {
      const oRef = rref(`calls/${id}/offer`);
      const onOffer = async (snap) => {
        if (!snap.exists() || !rtc || rtc.haveRemote) return;
        await pc.setRemoteDescription(JSON.parse(snap.val()));
        flush();
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        await rref(`calls/${id}/answer`).set(JSON.stringify(ans));
      };
      oRef.on("value", onOffer);
      rtc.unsubs.push(() => oRef.off("value", onOffer));
    }
  }

  let callWatch = null,
    callTimeout = null;
  function clearCallTimeout() {
    if (callTimeout) clearTimeoutFn(callTimeout);
    callTimeout = null;
  }
  function armCallTimeout(id) {
    clearCallTimeout();
    callTimeout = setTimeoutFn(() => {
      const ph = phoneObj();
      if (ph && ph.call && ph.call.id === id && (ph.call.status === "calling" || ph.call.status === "ringing"))
        cloudCallEnd("ended");
    }, CALL_RING_TIMEOUT_MS);
  }
  function watchCall(id) {
    if (callWatch) callWatch();
    const ref = rref(`calls/${id}/status`);
    const fn = (snap) => {
      const st = snap.val();
      const ph = phoneObj();
      const c = ph && ph.call;
      if (!c || c.id !== id) return;
      if (st === "active" && c.status !== "active") {
        clearCallTimeout();
        c.status = "active";
        c.startedAt = Date.now();
        const ringStop = phoneFn("ringStop");
        if (ringStop) ringStop();
        rtcStart(c.role, id).catch((err) => {
          warn("Voz indisponível:", err);
          notify("Não foi possível abrir o microfone. O chat continua funcionando.", "warn");
        });
        const phoneRender = phoneFn("phoneRender");
        if (phoneRender) phoneRender();
      } else if (st === "busy") {
        clearCallTimeout();
        if (c.role !== "caller") return callFinish(false);
        c.status = "busy";
        const ringStop = phoneFn("ringStop");
        if (ringStop) ringStop();
        notify("Celular ocupado.");
        const phoneRender = phoneFn("phoneRender");
        if (phoneRender) phoneRender();
        callTimeout = setTimeoutFn(() => {
          const ph2 = phoneObj();
          if (ph2 && ph2.call && ph2.call.id === id && ph2.call.status === "busy") callFinish(false);
        }, CALL_BUSY_CLEAR_MS);
      } else if (st === "ended" || st === "rejected") {
        notify(st === "rejected" ? "Ligação recusada." : "Ligação encerrada.");
        callFinish(false);
      }
    };
    ref.on("value", fn);
    callWatch = () => ref.off("value", fn);
  }
  function callFinish(write) {
    const ph = phoneObj();
    const c = ph && ph.call;
    clearCallTimeout();
    if (callWatch) callWatch();
    callWatch = null;
    rtcCleanup();
    if (c && c.id && write) {
      rref(`calls/${c.id}/status`).set(write).catch(() => {});
      rref(`inbox/${c.role === "caller" ? c.peer : cloud.uid}/call`).remove().catch(() => {});
    }
    const callClear = phoneFn("callClear");
    if (callClear) callClear();
  }
  function cloudCallStart(peerUid, name) {
    const ph = phoneObj();
    if (!ph || ph.call) return;
    const id = rref("calls").push().key;
    ph.call = { id, role: "caller", peer: peerUid, name, status: "calling" };
    rref(`calls/${id}`).set({ from: cloud.uid, to: peerUid, fromName: cloud.name, status: "ringing", n: Date.now() });
    rref(`inbox/${peerUid}/call`).set({ id, from: cloud.uid, fromName: cloud.name });
    watchCall(id);
    const ringStart = phoneFn("ringStart");
    if (ringStart) ringStart();
    const callShow = phoneFn("callShow");
    if (callShow) callShow();
    armCallTimeout(id);
  }
  function onIncomingCall(v) {
    if (!v || !v.id) return;
    const ph = phoneObj();
    if (!ph) return;
    if (ph.call) {
      // Já há uma ligação nesta tela: a nova recebe `busy`
      // (quem ligou para de tocar e vê "Celular ocupado."),
      // em vez de ser ignorada e tocar 45 s no vazio. A
      // ligação atual não é tocada. Reentrega da MESMA
      // ligação (listener refazendo o valor) é ignorada.
      if (ph.call.id !== v.id) {
        rref(`calls/${v.id}/status`).set("busy").catch(() => {});
        rref(`inbox/${cloud.uid}/call`).remove().catch(() => {});
      }
      return;
    }
    const phoneDead = phoneFn("phoneDead");
    if (phoneDead && phoneDead()) {
      rref(`calls/${v.id}/status`).set("rejected").catch(() => {});
      rref(`inbox/${cloud.uid}/call`).remove().catch(() => {});
      return;
    }
    const p = getPhone();
    const known = p ? p.contactByUid(v.from) : null;
    if (!known || p.contactStatus(known[1]) !== "accepted") {
      // só toca para quem está nos seus contatos
      rref(`calls/${v.id}/status`).set("rejected").catch(() => {});
      rref(`inbox/${cloud.uid}/call`).remove().catch(() => {});
      return;
    }
    ph.call = { id: v.id, role: "callee", peer: v.from, name: known[1].name || v.fromName || "Número desconhecido", status: "ringing" };
    watchCall(v.id);
    const ringStart = phoneFn("ringStart");
    if (ringStart) ringStart({ vibrate: true });
    const callShow = phoneFn("callShow");
    if (callShow) callShow();
    armCallTimeout(v.id);
  }
  function cloudCallAccept() {
    const ph = phoneObj();
    const c = ph && ph.call;
    if (!c || c.role !== "callee") return;
    const ringStop = phoneFn("ringStop");
    if (ringStop) ringStop();
    // Atender é um gesto: aproveita para deixar o áudio
    // liberado para as próximas chamadas recebidas.
    const ringUnlock = phoneFn("ringUnlock");
    if (ringUnlock) ringUnlock();
    rref(`calls/${c.id}/status`).set("active").catch(() => {});
    rref(`inbox/${cloud.uid}/call`).remove().catch(() => {});
  }
  function cloudCallEnd(status) {
    callFinish(status || "ended");
  }

  async function cloudPlayerBoot() {
    const form = getEl("join-form"),
      name = getEl("join-name"),
      room = getEl("join-room"),
      authCard = getEl("join-auth-card");
    if (!form) return;
    const urlRoom = (params.get("room") || "").toUpperCase();
    getEl("join-screen").hidden = false;
    try {
      await cloudSetup();
    } catch (err) {
      warn(err);
      authCard.hidden = false;
      getEl("join-auth").innerHTML = '<p class="auth-err">Não foi possível conectar ao Firebase. Confira o firebase-config.js.</p>';
      return;
    }
    const savedFor = () => {
      let saved = null;
      try { saved = JSON.parse(cloudStorage.getItem(ONLINE_KEY) || "null"); } catch (_) {}
      return saved && saved.uid === cloud.uid ? saved : null; // só vale para a mesma conta
    };
    const showStep = () => {
      const logged = !!cloud.uid;
      authCard.hidden = logged;
      form.hidden = !logged;
      if (!logged) return;
      getEl("join-who").textContent = accountLabel();
      const saved = savedFor();
      const fallback = (cloud.user.displayName || (cloud.user.email || "").split("@")[0] || "").slice(0, 24);
      if (!name.value) name.value = (saved && saved.name) || fallback;
      if (!room.value) room.value = urlRoom || (saved && saved.room) || "";
    };
    const go = async () => {
      joinError("");
      getEl("join-btn").disabled = true;
      try {
        await cloudJoin(room.value, name.value);
        getEl("join-screen").hidden = true;
      } catch (err) {
        warn(err);
        joinError(err && err.message ? err.message : "Não foi possível entrar.");
        cloudStop();
        cloud.room = null;
      }
      getEl("join-btn").disabled = false;
    };
    const tryAuto = () => {
      const saved = savedFor();
      if (saved && saved.name && saved.room && (!urlRoom || urlRoom === saved.room)) {
        name.value = saved.name;
        room.value = saved.room;
        go(); // volta direto para a mesa, com o mesmo perfil
      }
    };
    mountAuthForm(getEl("join-auth"), () => {
      showStep();
      tryAuto();
    });
    getEl("join-logout").addEventListener("click", async () => {
      try { await authLogout(); } catch (_) {}
      name.value = "";
      joinError("");
      showStep();
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      go();
    });
    showStep();
    if (cloud.uid) tryAuto();
  }

  // --- retorno: o próprio objeto `cloud` (estado + métodos) --------
  // O `main.js` o coloca em `boxes.cloud` e `hooks.cloud` delega
  // para ele; o sync lê `cloud.room`/`cloud.master` e o celular
  // lê `cloud.number`/`cloud.uid` e os adaptadores `savePhone`,
  // `lookupNumber`, `playerName`, `sendRequest`, `listenChat`,
  // `watchRequest`, `sendChat`, `callStart`, `callAccept`,
  // `callEnd`, `onRequestAccepted`, `onRequestDeclined` (PR 8)
  // e `createGroup`, `listenGroup`, `sendGroupChat` (PR 36).
  Object.assign(cloud, {
    authMsg,
    accountLabel,
    cloudSetUser,
    cloudSetup,
    cloudInit,
    authLogin,
    authSignup,
    authGoogle,
    authReset,
    authLogout,
    mountAuthForm,
    cloudListen,
    cloudStop,
    cloudThrottle,
    cloudCreateRoom,
    cloudResumeRoom,
    restoreCampaignState,
    cloudIndexRoom,
    cloudStartMaster,
    cloudCloseRoom,
    cloudSend,
    roomLink,
    renderOnlineUI,
    renderGmPhones,
    gmSetPhone,
    // PR 37 — administração dos celulares pelo mestre (NPCs).
    gmNpcKey,
    gmCreateNpcContact,
    gmGenNpcNumber,
    gmRemoveNpcContact,
    gmSendNpcChat,
    onNpcAdmin,
    onNpcInvites,
    npcUidFor,
    isNpcUid,
    bindOnlineEvents,
    joinError,
    cloudJoin,
    onCloudState,
    applyCloudState,
    cloudSavePhone,
    cloudLookupNumber,
    cloudPlayerName,
    chatId,
    cloudSendRequest,
    cloudWatchRequest,
    onRequests,
    phoneAcceptRequest,
    phoneDeclineRequest,
    phoneMigrateContacts,
    cloudListenChat,
    cloudSendChat,
    // PR 36 — grupos do LilZap.
    groupChatId,
    cloudCreateGroup,
    cloudListenGroup,
    cloudSendGroupChat,
    onGroupInvites,
    cloudListenFeed,
    cloudFeedPublish,
    cloudFeedLike,
    cloudFeedComment,
    rtcCleanup,
    rtcStart,
    watchCall,
    callFinish,
    cloudCallStart,
    onIncomingCall,
    cloudCallAccept,
    cloudCallEnd,
    cloudPlayerBoot,
    // --- adaptadores do celular (PR 8) ---
    savePhone: cloudSavePhone,
    lookupNumber: cloudLookupNumber,
    playerName: cloudPlayerName,
    sendRequest: cloudSendRequest,
    listenChat: cloudListenChat,
    watchRequest: cloudWatchRequest,
    sendChat: cloudSendChat,
    // PR 36 — adaptadores de grupo do celular.
    createGroup: cloudCreateGroup,
    listenGroup: cloudListenGroup,
    sendGroupChat: cloudSendGroupChat,
    // PR 36 — InstaGrão
    listenFeed: cloudListenFeed,
    feedPublish: cloudFeedPublish,
    feedLike: cloudFeedLike,
    feedComment: cloudFeedComment,
    callStart: cloudCallStart,
    callAccept: cloudCallAccept,
    callEnd: cloudCallEnd,
    onRequestAccepted,
    onRequestDeclined,
    // --- para os testes ---
    getRtc: () => rtc,
    getCloudOk: () => cloudOk,
    getCloudSetupPromise: () => cloudSetupP,
  });
  return cloud;
}

export default createCloud;
