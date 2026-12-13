/**
 * Xandre — src/portal/shell.js
 * PR 12 (Painel / portal — index.html + portal.css + portal.js)
 *
 * Casca do painel, extraída VERBATIM de `portal.js`:
 * `renderShell` (alterna landing/painel e mostra quem está
 * logado), `setTab` / `renderTab` (abas Início, Campanhas e
 * Personagens, com os mesmos textos e a mesma marcação) e
 * `bind` (botões de auth, logout, abas e a delegação de
 * cliques `[data-go]` / `[data-act]` do painel).
 *
 * Única mudança de texto em relação ao original: a classe
 * `btn-gold` virou `btn-primary` (o portal agora é preto e
 * branco — ver `styles/tokens.css`; não há mais dourado).
 * Os textos, a ordem das abas e os `data-act` são idênticos.
 *
 * `deps.auth` é o `createAuth` (logout e `openAuth`);
 * `deps.campaigns` / `deps.characters` são os módulos de
 * ações. `hooks.displayName` vem do auth (ligado pelo
 * `main.js` do portal).
 */

"use strict";

import { esc } from "./ui.js";

export function createShell({ state, document: doc = null, getEl = null, window: win = null, hooks = {}, deps = {} } = {}) {
  if (!state) throw new Error("createShell({ state }): state é obrigatório.");
  const get = getEl || (doc ? (id) => doc.getElementById(id) : () => null);
  const displayName = hooks.displayName || (() => "");
  const auth = deps.auth || null;
  const campaigns = deps.campaigns || null;
  const characters = deps.characters || null;

  // ---------- telas ----------
  function renderShell() {
    const logged = !!state.user;
    const landing = get("landing");
    const app = get("app");
    if (landing) landing.hidden = logged;
    if (app) app.hidden = !logged;
    if (!logged) return;
    const who = get("who");
    if (who) who.textContent = state.user.email || displayName();
    setTab(state.tab, true);
    if (campaigns) campaigns.loadRooms();
  }

  function setTab(tab, silent) {
    state.tab = tab;
    if (doc) {
      doc.querySelectorAll(".tab").forEach((b) => b.classList.toggle("is-on", b.dataset.tab === tab));
    }
    ["inicio", "campanhas", "personagens"].forEach((t) => {
      const el = get(`tab-${t}`);
      if (el) el.hidden = t !== tab;
    });
    if (!silent && win) win.scrollTo({ top: 0 });
    renderTab();
  }

  function renderTab() {
    if (!state.user) return;
    const masters = state.rooms.filter((r) => r.master),
      chars = state.rooms.filter((r) => !r.master);
    const loading = '<p class="loading">Carregando…</p>';

    if (state.tab === "inicio") {
      get("tab-inicio").innerHTML = `
        <div class="panel-head"><div><h1>Olá, ${esc(displayName())}</h1><p>O que vamos jogar hoje?</p></div></div>
        <div class="stats">
          <div class="stat"><b>${state.loading ? "–" : masters.length}</b><span>Campanhas que você mestra</span></div>
          <div class="stat"><b>${state.loading ? "–" : chars.length}</b><span>Personagens em campanhas</span></div>
        </div>
        <div class="quick">
          <button type="button" class="card" data-act="new"><div class="card-ico" aria-hidden="true"><svg class="card-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"/></svg></div><h3>Criar campanha</h3><p>Monte uma nova mesa e convide seus jogadores por link.</p></button>
          <button type="button" class="card" data-go="campanhas"><div class="card-ico" aria-hidden="true"><svg class="card-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/></svg></div><h3>Minhas campanhas</h3><p>Abra a mesa de uma campanha que você mestra.</p></button>
          <button type="button" class="card" data-act="join"><div class="card-ico" aria-hidden="true"><svg class="card-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="6" r="2.6"/><path d="M9.2 11.2h5.6l1 5.3H8.2z"/><path d="M6.5 20h11M7.5 16.5h9"/></svg></div><h3>Entrar com um código</h3><p>Recebeu um código do mestre? Entre com o seu personagem.</p></button>
        </div>`;
      return;
    }

    if (state.tab === "campanhas") {
      get("tab-campanhas").innerHTML = `
        <div class="panel-head"><div><h1>Campanhas</h1><p>Mesas em que você é o mestre.</p></div>
          <button type="button" class="btn btn-primary" data-act="new">+ Nova campanha</button></div>
        ${
          state.loading
            ? loading
            : masters.length
              ? `<div class="list">${masters
                  .map(
                    (r) => `<article class="item" data-code="${esc(r.code)}">
                  <div class="item-top"><div><h3>${esc(r.name)}</h3><small>${r.players || 0} jogador(es) na mesa</small></div><span class="badge" title="Código da campanha">${esc(r.code)}</span></div>
                  <div class="item-actions">
                    <button type="button" class="btn btn-primary btn-sm" data-act="open-master">Abrir mesa</button>
                    <button type="button" class="btn btn-sm" data-act="copy">Copiar link</button>
                    <button type="button" class="btn btn-danger btn-sm" data-act="delete">Excluir</button>
                  </div></article>`,
                  )
                  .join("")}</div>`
              : `<div class="empty"><h3>Nenhuma campanha ainda</h3><p>Crie a sua primeira mesa e convide os jogadores.</p><button type="button" class="btn btn-primary" data-act="new">Criar campanha</button></div>`
        }`;
      return;
    }

    get("tab-personagens").innerHTML = `
      <div class="panel-head"><div><h1>Personagens</h1><p>Seus personagens, separados por campanha.</p></div>
        <button type="button" class="btn btn-primary" data-act="join">+ Entrar em campanha</button></div>
      ${
        state.loading
          ? loading
          : chars.length
            ? `<div class="list">${chars
                .map(
                  (r) => `<article class="item" data-code="${esc(r.code)}">
                <div class="item-top"><div><h3>${esc(r.char)}</h3><small>Campanha: ${esc(r.name)}</small></div><span class="badge" title="Código da campanha">${esc(r.code)}</span></div>
                <div class="item-actions">
                  <button type="button" class="btn btn-primary btn-sm" data-act="open-player">Entrar na mesa</button>
                  <button type="button" class="btn btn-sm" data-act="rename">Renomear</button>
                  <button type="button" class="btn btn-danger btn-sm" data-act="leave">Tirar da lista</button>
                </div></article>`,
                )
                .join("")}</div>`
            : `<div class="empty"><h3>Nenhum personagem ainda</h3><p>Quando você entrar em uma campanha como jogador, o personagem aparece aqui.</p><button type="button" class="btn btn-primary" data-act="join">Entrar com um código</button></div>`
      }`;
  }

  // ---------- eventos ----------
  function bind() {
    if (doc) {
      doc.querySelectorAll("[data-open-auth]").forEach((b) => b.addEventListener("click", () => auth.openAuth(b.dataset.openAuth)));
      doc.querySelectorAll("[data-tab]").forEach((b) =>
        b.addEventListener("click", (e) => {
          e.preventDefault();
          setTab(b.dataset.tab);
        }),
      );
    }
    const logout = get("btn-logout");
    if (logout) {
      logout.addEventListener("click", async () => {
        try { await state.auth.signOut(); } catch (_) {}
        state.rooms = [];
        state.tab = "inicio";
      });
    }
    const app = get("app");
    if (app) {
      app.addEventListener("click", (e) => {
        const go = e.target.closest("[data-go]");
        if (go) return setTab(go.dataset.go);
        const btn = e.target.closest("[data-act]");
        if (!btn) return;
        const act = btn.dataset.act;
        const item = btn.closest("[data-code]");
        const code = item ? item.dataset.code : "";
        const room = state.rooms.find((r) => r.code === code);
        if (act === "new") campaigns.createCampaign();
        else if (act === "join") characters.joinByCode();
        else if (act === "open-master") campaigns.openMaster(code);
        else if (act === "copy") campaigns.copyLink(code);
        else if (act === "delete") campaigns.deleteCampaign(code);
        else if (act === "open-player") characters.openPlayer(code, room ? room.char : "");
        else if (act === "rename") characters.renameCharacter(code);
        else if (act === "leave") characters.leaveCampaign(code);
      });
    }
    const year = get("year");
    if (year) year.textContent = new Date().getFullYear();
  }

  return { renderShell, setTab, renderTab, bind };
}
