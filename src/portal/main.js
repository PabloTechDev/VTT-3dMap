/**
 * Xandre — src/portal/main.js
 * PR 12 (Painel / portal — index.html + portal.css + portal.js)
 *
 * Ponto de entrada do painel refatorado: cria todos os
 * módulos do portal e liga uns aos outros, exatamente como o
 * IIFE do `portal.js` fazia no `DOMContentLoaded` — `bind()`,
 * `bindAuth()` e `setup()`, nessa ordem.
 *
 * `createPortalApp(ctx)` é testável e NÃO toca no DOM real
 * sem um `ctx` injetado: `document`, `window`, `location`,
 * `localStorage`, o Firebase (`window.firebase`,
 * `window.JOJO_FIREBASE`) e os relógios vêm de `ctx` (ou dos
 * globais do navegador, quando existem). Em Node sem `ctx`,
 * o app monta com fakes nulos e o bootstrap não faz nada
 * que lance — as funções que precisam do DOM/Firebase saem
 * sem efeito, como nos PRs 1–11.
 *
 * Ordem de criação (decidida pelas dependências capturadas
 * na criação — padrão de caixas mutáveis do PR 4):
 * 1. `state` compartilhado (`{ auth, db, user, tab, rooms,
 *    loading }` — o mesmo `st` do original);
 * 2. `hooks` com delegações para as caixas mutáveis `boxes`:
 *    `toast` / `openForm` → `ui`, `renderShell` /
 *    `renderTab` → `shell`, `loadRooms` → `campaigns`,
 *    `displayName` → `auth`, `onUserChanged` → `shell`.
 *    Como os factories capturam essas funções NA CRIAÇÃO,
 *    elas precisam existir ANTES de qualquer factory — e
 *    delegar para `boxes`, que só é preenchida depois;
 * 3. `ui` → `auth` → `campaigns` → `characters` → `shell`.
 *
 * Ponto de integração com o mapa (preparação para o futuro,
 * ver `docs/PR12.md`): o painel abre o mapa por URL —
 * `${MAP}?room=${code}` (mestre) e
 * `${MAP}?view=players&room=${code}` (jogador), com a
 * sessão do jogador em `ONLINE_KEY`. Nada aqui conhece o
 * interior do mapa: a fronteira é só a URL + as chaves de
 * localStorage, então os futuros upgrades do mapa (fluidez,
 * estética, tokens 3D) não precisam tocar no painel.
 *
 * Ponto de integração com os planos (seam do PR 10):
 * `src/online/plans.js` (`canUse`, `planOf`) NÃO é usado
 * aqui ainda — quando o sistema de planos for implementado
 * (depois da pausa de análise), é ele que vai dizer o que
 * cada conta pode fazer no painel (ex.: criar campanha,
 * importar token 3D).
 *
 * PR 13 (identidade visual do XPRPG): o `bootstrap` também
 * inicia as animações (`src/portal/animations.js`) — navbar
 * que encolhe ao rolar, tema claro/escuro, menu mobile,
 * estrelas cadentes e reveal-on-scroll. O `init()` das
 * animações roda ANTES de `shell.bind()` para o tema salvo
 * ser aplicado sem piscar a página clara.
 */

"use strict";

import { createPortalUI } from "./ui.js";
import { createAuth } from "./auth.js";
import { createCampaigns } from "./campaigns.js";
import { createCharacters } from "./characters.js";
import { createShell } from "./shell.js";
import { createAnimations } from "./animations.js";

/**
 * Monta o painel. `ctx` (tudo opcional):
 * - `document`, `window`, `location`, `getEl`;
 * - `storage` (localStorage no navegador; em Node, o padrão
 *   do portal — memória nula, índice local vira no-op);
 * - `firebaseConfig` (`window.JOJO_FIREBASE`),
 *   `firebaseGlobal` (`window.firebase`);
 * - `setTimeout`;
 * - `hooks`: hooks futuros — `warn`;
 * - `registerDomContentLoaded` (padrão `true`): registra
 *   `bootstrap` no `DOMContentLoaded`, como o original.
 */
export function createPortalApp(ctx = {}) {
  const doc =
    ctx.document !== undefined
      ? ctx.document
      : typeof document !== "undefined"
        ? document
        : null;
  const win =
    ctx.window !== undefined
      ? ctx.window
      : typeof window !== "undefined"
        ? window
        : null;
  const loc =
    ctx.location !== undefined
      ? ctx.location
      : win && win.location
        ? win.location
        : typeof location !== "undefined"
          ? location
          : null;
  const getEl =
    ctx.getEl ||
    (doc ? (id) => doc.getElementById(id) : () => null);
  const setTimeoutFn =
    ctx.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const storage =
    ctx.storage !== undefined
      ? ctx.storage
      : typeof localStorage !== "undefined"
        ? localStorage
        : null;

  // O mesmo `st` do `portal.js` original.
  const state = { auth: null, db: null, user: null, tab: "inicio", rooms: [], loading: false };

  const boxes = {};
  const futureHooks = ctx.hooks || {};
  const hooks = {
    document: doc,
    window: win,
    location: loc,
    getEl,
    setTimeout: setTimeoutFn,
    warn: futureHooks.warn || ((...args) => console.warn(...args)),
    // --- delegações para as caixas (lidas a cada chamada) ---
    toast: (msg, kind) => {
      if (boxes.ui) boxes.ui.toast(msg, kind);
      else if (typeof futureHooks.toast === "function") futureHooks.toast(msg, kind);
    },
    openForm: (opts) => {
      if (boxes.ui) return boxes.ui.openForm(opts);
      if (typeof futureHooks.openForm === "function") return futureHooks.openForm(opts);
      return Promise.resolve(null);
    },
    renderShell: () => {
      if (boxes.shell) boxes.shell.renderShell();
    },
    renderTab: () => {
      if (boxes.shell) boxes.shell.renderTab();
    },
    loadRooms: () => {
      if (boxes.campaigns) return boxes.campaigns.loadRooms();
      return Promise.resolve();
    },
    displayName: () => {
      if (boxes.auth) return boxes.auth.displayName();
      return "";
    },
    onUserChanged: () => {
      if (boxes.shell) boxes.shell.renderShell();
    },
    firebaseConfig:
      ctx.firebaseConfig !== undefined
        ? ctx.firebaseConfig
        : win && win.JOJO_FIREBASE
          ? win.JOJO_FIREBASE
          : null,
    firebaseGlobal:
      ctx.firebaseGlobal !== undefined
        ? ctx.firebaseGlobal
        : win && win.firebase
          ? win.firebase
          : null,
  };

  // --- criação dos módulos (ordem documentada no cabeçalho) ---
  const ui = createPortalUI({ document: doc, getEl, setTimeout: setTimeoutFn });
  boxes.ui = ui;

  const auth = createAuth({
    state,
    document: doc,
    getEl,
    window: win,
    firebaseConfig: hooks.firebaseConfig,
    firebaseGlobal: hooks.firebaseGlobal,
    hooks,
  });
  boxes.auth = auth;

  const campaigns = createCampaigns({ state, document: doc, getEl, window: win, hooks, storage });
  boxes.campaigns = campaigns;

  const characters = createCharacters({
    state,
    document: doc,
    getEl,
    window: win,
    hooks,
    deps: { campaigns },
    storage,
  });
  boxes.characters = characters;

  const shell = createShell({
    state,
    document: doc,
    getEl,
    window: win,
    hooks,
    deps: { auth, campaigns, characters },
  });
  boxes.shell = shell;

  // Animações da landing (PR 13): navbar, tema, menu mobile,
  // estrelas e reveal — sem dependência dos outros módulos.
  const animations = createAnimations({
    document: doc,
    window: win,
    storage,
    setTimeout: setTimeoutFn,
  });
  boxes.animations = animations;

  // --- bootstrap (ordem INVARIANTE do original) ---
  function bootstrap() {
    animations.init();
    shell.bind();
    auth.bindAuth();
    auth.setup().catch((e) => {
      hooks.warn("Firebase:", e);
      hooks.toast("Não foi possível conectar ao Firebase.", "warn");
    });
  }

  const app = {
    state,
    boxes,
    hooks,
    ui,
    auth,
    campaigns,
    characters,
    shell,
    animations,
    bootstrap,
  };

  if (ctx.registerDomContentLoaded !== false && win && typeof win.addEventListener === "function") {
    win.addEventListener("DOMContentLoaded", bootstrap);
  }

  return app;
}

export default createPortalApp;

// --- Ponto de entrada no navegador (PR 12) ---
// Quando este arquivo é carregado como
// `<script type="module" src="src/portal/main.js">` pelo
// `index.html`, monta o painel com os globais reais
// (`document`, `window`, `location`, `localStorage`,
// `window.firebase`, `window.JOJO_FIREBASE`) e registra o
// bootstrap no `DOMContentLoaded` — exatamente como o IIFE
// do `portal.js` original fazia. Scripts `type="module"`
// são adiados por padrão, então o `DOMContentLoaded` ainda
// não disparou quando este bloco roda.
// Em Node/testes, `createPortalApp` é importado e não há
// `document`/`window` globais: este bloco não roda e quem
// importa continua no controle.
if (typeof document !== "undefined" && typeof window !== "undefined") {
  createPortalApp();
}
