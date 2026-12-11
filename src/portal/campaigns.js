/**
 * Xandre — src/portal/campaigns.js
 * PR 12 (Painel / portal — index.html + portal.css + portal.js)
 *
 * Campanhas do portal, extraídas VERBATIM de `portal.js`:
 * o índice "minhas salas" (`userRooms/{uid}/{código}`, com
 * cópia no localStorage como reserva caso a regra ainda não
 * esteja publicada), `loadRooms` (lê o `meta` de cada sala e
 * conta os jogadores), `createCampaign`, `deleteCampaign`,
 * `copyLink`, `openMaster` e `playerLink`.
 *
 * O Firebase chega pelo `state.db` (montado pelo `auth.js`
 * no `setup()`); sem ele, as funções que precisam do banco
 * saem sem efeito ou avisam por toast, como no original.
 * O `storage` é o `localStorage` no navegador (em Node, o
 * `storage` injetado — sem ele, o índice local vira no-op).
 * As chaves são as mesmas do original:
 * `jojo_portal_idx_v1_{uid}` e `jojo_vtt_room_v1`.
 *
 * `hooks.openForm` / `hooks.toast` / `hooks.renderShell` /
 * `hooks.renderTab` são ligados pelo `main.js` do portal
 * (padrão de caixas mutáveis do PR 4).
 */

"use strict";

export const MAP = "mapa3d.html";
export const ROOM_KEY = "jojo_vtt_room_v1";

export const randomCode = () => {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = "";
  for (let i = 0; i < 6; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
};

export function createCampaigns({ state, document: doc = null, getEl = null, window: win = null, hooks = {}, storage = null } = {}) {
  if (!state) throw new Error("createCampaigns({ state }): state é obrigatório.");
  const get = getEl || (doc ? (id) => doc.getElementById(id) : () => null);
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
  const renderShell = hooks.renderShell || (() => {});
  const renderTab = hooks.renderTab || (() => {});

  // ---------- índice "minhas salas" ----------
  const idxKey = () => `jojo_portal_idx_v1_${state.user.uid}`;
  const idxLocalGet = () => { try { return JSON.parse(store.getItem(idxKey()) || "{}") || {}; } catch (_) { return {}; } };
  const idxLocalSet = (o) => { try { store.setItem(idxKey(), JSON.stringify(o)); } catch (_) {} };

  async function addIndex(code, data) {
    const row = { ...data, t: Date.now() };
    if (store) {
      const locIdx = idxLocalGet();
      locIdx[code] = { ...(locIdx[code] || {}), ...row };
      idxLocalSet(locIdx);
    }
    try { await state.db.ref(`userRooms/${state.user.uid}/${code}`).update(row); } catch (e) { warn("userRooms (publique a regra nova):", e.message); }
  }
  async function removeIndex(code) {
    if (store) {
      const locIdx = idxLocalGet();
      delete locIdx[code];
      idxLocalSet(locIdx);
    }
    try { await state.db.ref(`userRooms/${state.user.uid}/${code}`).remove(); } catch (_) {}
  }
  async function loadIndex() {
    let remote = {};
    try { remote = (await state.db.ref(`userRooms/${state.user.uid}`).once("value")).val() || {}; } catch (_) {}
    return { ...(store ? idxLocalGet() : {}), ...remote };
  }

  async function loadRooms() {
    if (!state.user) return;
    state.loading = true;
    renderTab();
    const uid = state.user.uid;
    const idx = await loadIndex();
    const out = [];
    await Promise.all(
      Object.entries(idx).map(async ([code, info]) => {
        try {
          const meta = (await state.db.ref(`rooms/${code}/meta`).once("value")).val();
          if (!meta) return removeIndex(code); // sala encerrada
          const master = meta.master === uid;
          if (info.role === "master" && !master) return removeIndex(code);
          const e = { code, master, name: meta.name || `Campanha ${code}`, created: meta.created || 0, t: info.t || 0 };
          if (master) {
            const ps = (await state.db.ref(`rooms/${code}/players`).once("value")).val() || {};
            e.players = Object.keys(ps).length;
          } else {
            const me = (await state.db.ref(`rooms/${code}/players/${uid}`).once("value")).val() || {};
            e.char = me.name || info.name || "Sem nome";
          }
          out.push(e);
        } catch (err) {
          warn("Sala", code, err.message);
          out.push({ code, master: info.role === "master", name: info.name || `Campanha ${code}`, char: info.name || "Sem nome", players: 0, t: info.t || 0 });
        }
      }),
    );
    out.sort((a, b) => (b.t || 0) - (a.t || 0));
    state.rooms = out;
    state.loading = false;
    renderTab();
  }

  // ---------- ações ----------
  async function createCampaign() {
    const v = await openForm({
      title: "Nova campanha",
      sub: "Dê um nome para a sua campanha. Você pode abrir a mesa em seguida.",
      fields: [{ name: "name", label: "Nome da campanha", placeholder: "Ex.: Fontes do Ipiranga", maxlength: 40 }],
      confirm: "Criar campanha",
      validate: (o) => (o.name ? "" : "Digite um nome."),
    });
    if (!v) return;
    try {
      let code = "";
      for (let i = 0; i < 8; i++) {
        code = randomCode();
        if (!(await state.db.ref(`rooms/${code}/meta`).once("value")).exists()) break;
      }
      await state.db.ref(`rooms/${code}/meta`).set({ master: state.user.uid, created: Date.now(), name: v.name });
      await addIndex(code, { role: "master", name: v.name });
      toast("Campanha criada.", "ok");
      state.tab = "campanhas";
      renderShell();
      loadRooms();
    } catch (e) {
      warn(e);
      toast("Não foi possível criar a campanha. Confira as regras do Firebase.", "warn");
    }
  }

  async function deleteCampaign(code) {
    const room = state.rooms.find((r) => r.code === code);
    const v = await openForm({
      title: "Excluir campanha?",
      sub: `"${room ? room.name : code}" será apagada com os celulares, contatos e conversas dos jogadores. Isso não pode ser desfeito. Digite o código ${code} para confirmar.`,
      fields: [{ name: "c", label: "Código da campanha", placeholder: code, maxlength: 8, upper: true }],
      confirm: "Excluir",
      validate: (o) => (o.c === code ? "" : "O código não confere."),
    });
    if (!v) return;
    try {
      await state.db.ref(`rooms/${code}`).remove();
      await removeIndex(code);
      try { if (store && store.getItem(ROOM_KEY) === code) store.removeItem(ROOM_KEY); } catch (_) {}
      // PR 33: apaga também o cache local do mapa desta
      // campanha — senão um código reciclado ressuscitaria o
      // mapa excluído neste navegador (a nuvem é a fonte da
      // verdade, mas o cache órfão não deve sobrar).
      try { if (store) store.removeItem(`jojo_vtt_fontes_ipiranga_v2_${code}`); } catch (_) {}
      toast("Campanha excluída.", "ok");
      loadRooms();
    } catch (e) {
      warn(e);
      toast("Não foi possível excluir.", "warn");
    }
  }

  const playerLink = (code) => new URL(`${MAP}?view=players&room=${code}`, loc.href).toString();

  function copyLink(code) {
    const link = playerLink(code);
    const nav =
      win && win.navigator
        ? win.navigator
        : typeof navigator !== "undefined"
          ? navigator
          : null;
    if (nav && nav.clipboard) nav.clipboard.writeText(link).then(() => toast("Link copiado. Envie para os jogadores.", "ok"), () => win.prompt("Link da campanha:", link));
    else if (win) win.prompt("Link da campanha:", link);
  }

  function openMaster(code) {
    if (loc) loc.href = `${MAP}?room=${code}`;
  }

  return {
    loadRooms,
    loadIndex,
    addIndex,
    removeIndex,
    createCampaign,
    deleteCampaign,
    copyLink,
    openMaster,
    playerLink,
    randomCode,
  };
}
