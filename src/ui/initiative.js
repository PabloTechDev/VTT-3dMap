/**
 * Xandre — src/ui/initiative.js
 * PR 5 (UI de construção/edição + Seção 9)
 *
 * Rastreador de iniciativa, extraído VERBATIM da seção 9 de
 * `mapa3d.js` (linhas 4064–4088): `renderInitiative`,
 * `selectInitiativeToken` e `toggleTracker`.
 *
 * O que era global virou argumento/closure de
 * `createInitiative({ state, geo, runtime, tokens, hooks })`:
 * - `renderInitiative` reconstrói `state.initiative` a partir
 *   de `state.tokens` (só os com `initiative !== false`),
 *   preservando o `score` anterior por id, ordenando do maior
 *   para o menor e limitando `state.initiativeTurn`.
 * - `selectInitiativeToken` usa `tokens.selectToken` (PR 4) ou
 *   `hooks.selectToken`, e `map.easeTo` via `hooks.map`/
 *   `runtime.map`; `setStatus` é hook (PR 6).
 * - O elemento `#initiative-list` / `#initiative-tracker`
 *   passa por `hooks.getEl` (default: `$` do utils) e o
 *   `document` por `hooks.document`; sem DOM, `renderInitiative`
 *   ainda reconstrói o estado e devolve a lista — só não escreve
 *   no HTML (mesma divergência intencional do PR 1).
 */

"use strict";

import { $, escapeHTML } from "../core/utils.js";
import { getObject as getObjectDeep } from "../entities/objects.js";

/**
 * Reconstrói a lista de iniciativa a partir dos tokens.
 * Pura sobre o estado (só lê/escreve `state.initiative` e
 * `state.initiativeTurn`): devolve a lista ordenada.
 */
export function buildInitiativeList(state) {
  const prior = new Map(state.initiative.map((i) => [i.id, i]));
  const list = state.tokens
    .filter((t) => t.initiative !== false)
    .map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      score: prior.get(t.id)?.score || 0,
    }));
  list.sort((a, b) => b.score - a.score);
  return list;
}

export function createInitiative({ state, geo, runtime = {}, tokens = null, hooks = {} } = {}) {
  if (!state) {
    throw new Error("createInitiative({ state }): state é obrigatório.");
  }
  const setStatus = hooks.setStatus || (() => {});
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const getEl = hooks.getEl || $;
  const map = () => hooks.map || runtime.map || null;
  const mapLoaded = () => !!runtime.mapLoaded;
  const selectToken = (id) => {
    if (tokens && typeof tokens.selectToken === "function") return tokens.selectToken(id);
    if (typeof hooks.selectToken === "function") return hooks.selectToken(id);
  };
  const getSelectedToken = () => {
    if (tokens && typeof tokens.getSelectedToken === "function") return tokens.getSelectedToken();
    if (typeof hooks.getSelectedToken === "function") return hooks.getSelectedToken();
    return state.tokens.find((t) => t.id === state.selectedTokenId) || null;
  };

  function renderInitiative() {
    state.initiative = buildInitiativeList(state);
    state.initiativeTurn = Math.min(
      state.initiativeTurn,
      Math.max(0, state.initiative.length - 1),
    );
    const box = doc || hooks.getEl ? getEl("initiative-list") : null;
    if (!box) return state.initiative;
    box.innerHTML = state.initiative.length
      ? state.initiative
          .map(
            (x, i) =>
              `<div class="initiative-item ${i === state.initiativeTurn ? "active" : ""}" style="--c:${x.color}"><span>${escapeHTML(x.name)}</span><input data-init-score="${escapeHTML(x.id)}" type="number" value="${Number(x.score) || 0}" /></div>`,
          )
          .join("")
      : '<p class="hint">Marque “Adicionar ao rastreador” em um token.</p>';
    return state.initiative;
  }
  /** Seleciona (e leva a câmera até) o token de quem joga agora. */
  function selectInitiativeToken() {
    const cur = state.initiative[state.initiativeTurn];
    if (!cur) return;
    const token = state.tokens.find((t) => t.id === cur.id);
    if (!token) return;
    selectToken(token.id);
    if (mapLoaded() && getSelectedToken() && getSelectedToken().id === token.id) {
      const m = map();
      if (m && typeof m.easeTo === "function") {
        // tokenPosition do original: carro → freeCoords → centro da célula.
        const getObject =
          hooks.getObject || ((id) => getObjectDeep(state, id));
        const center = geo.tokenPosition(token, { getObject, snapToGrid: state.snapToGrid });
        m.easeTo({ center, duration: 600 });
      }
    }
    setStatus(`Turno de ${token.name}.`);
  }
  function toggleTracker(show) {
    const el = doc || hooks.getEl ? getEl("initiative-tracker") : null;
    if (el) el.hidden = !show;
    if (show) renderInitiative();
  }

  return {
    renderInitiative,
    selectInitiativeToken,
    toggleTracker,
  };
}

export default createInitiative;
