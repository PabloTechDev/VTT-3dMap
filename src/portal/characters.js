/**
 * Xandre — src/portal/characters.js
 * PR 12 (Painel / portal — index.html + portal.css + portal.js)
 *
 * Personagens do portal, extraídos VERBATIM de `portal.js`:
 * `joinByCode` (entrar numa campanha com o código de 6 letras
 * e o nome do personagem), `openPlayer` (grava a sessão do
 * jogador na chave `jojo_vtt_online_v1` — a mesma que o mapa
 * usa para "voltar direto à mesa" — e abre o mapa como
 * jogador), `renameCharacter` e `leaveCampaign`.
 *
 * `deps.campaigns` é o `createCampaigns` do portal (índice
 * "minhas salas" e `loadRooms`); `hooks.openForm` /
 * `hooks.toast` são ligados pelo `main.js` do portal.
 * O `storage` é o `localStorage` no navegador (em Node, o
 * `storage` injetado — sem ele, `openPlayer` só navega).
 */

"use strict";

import { MAP } from "./campaigns.js";

export const ONLINE_KEY = "jojo_vtt_online_v1";

export function createCharacters({ state, document: doc = null, getEl = null, window: win = null, hooks = {}, deps = {}, storage = null } = {}) {
  if (!state) throw new Error("createCharacters({ state }): state é obrigatório.");
  const loc =
    win && win.location
      ? win.location
      : typeof location !== "undefined"
        ? location
        : null;
  const store =
    storage !== undefined && storage !== null
      ? storage
      : typeof localStorage !== "undefined"
        ? localStorage
        : null;
  const warn = hooks.warn || ((...args) => console.warn(...args));
  const toast = hooks.toast || (() => {});
  const openForm = hooks.openForm || (() => Promise.resolve(null));
  const campaigns = deps.campaigns || null;
  const displayName = hooks.displayName || (() => "");

  function openPlayer(code, name) {
    try { if (store) store.setItem(ONLINE_KEY, JSON.stringify({ room: code, name, uid: state.user.uid })); } catch (_) {}
    if (loc) loc.href = `${MAP}?view=players&room=${code}`;
  }

  async function joinByCode() {
    const v = await openForm({
      title: "Entrar em uma campanha",
      sub: "Peça o código (6 letras) ao mestre e escolha o nome do seu personagem.",
      fields: [
        { name: "code", label: "Código da campanha", placeholder: "Ex.: K7X2QM", maxlength: 8, upper: true },
        { name: "name", label: "Nome do personagem", placeholder: "Ex.: Breno", maxlength: 24, value: displayName().slice(0, 24) },
      ],
      confirm: "Entrar",
      validate: (o) => (o.code.length < 4 ? "Digite o código da campanha." : !o.name ? "Digite o nome do personagem." : ""),
    });
    if (!v) return;
    try {
      const meta = (await state.db.ref(`rooms/${v.code}/meta`).once("value")).val();
      if (!meta) return toast("Campanha não encontrada. Confira o código.", "warn");
      if (meta.master === state.user.uid) return campaigns.openMaster(v.code);
      openPlayer(v.code, v.name);
    } catch (e) {
      warn(e);
      toast("Não foi possível entrar na campanha.", "warn");
    }
  }

  async function renameCharacter(code) {
    const r = state.rooms.find((x) => x.code === code);
    const v = await openForm({
      title: "Renomear personagem",
      fields: [{ name: "name", label: "Nome do personagem", maxlength: 24, value: r ? r.char : "" }],
      confirm: "Salvar",
      validate: (o) => (o.name ? "" : "Digite um nome."),
    });
    if (!v) return;
    try {
      await state.db.ref(`rooms/${code}/players/${state.user.uid}`).update({ name: v.name });
    } catch (e) { warn(e); }
    if (campaigns) await campaigns.addIndex(code, { name: v.name });
    toast("Personagem atualizado.", "ok");
    if (campaigns) campaigns.loadRooms();
  }

  async function leaveCampaign(code) {
    const r = state.rooms.find((x) => x.code === code);
    const v = await openForm({
      title: "Tirar da lista?",
      sub: `"${r ? r.name : code}" some desta lista. Seu personagem e seu número continuam salvos na campanha: se entrar de novo com o código, tudo volta.`,
      confirm: "Tirar da lista",
    });
    if (!v) return;
    if (campaigns) await campaigns.removeIndex(code);
    if (campaigns) campaigns.loadRooms();
  }

  return { joinByCode, openPlayer, renameCharacter, leaveCampaign };
}
