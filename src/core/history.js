/**
 * Xandre — src/core/history.js
 * PR 4 (Tokens + Pins)
 *
 * Histórico de movimentos (undo/redo), extraído VERBATIM da
 * seção 7 de `mapa3d.js` (linhas 3583–3611): `pushHistory`,
 * `updateHistoryButtons`, `applyMoveAction`, `undoMove`,
 * `redoMove`.
 *
 * O que era global virou argumento, no padrão dos PRs 1–3:
 * - `state.history` / `state.redo` são os arrays do `createState()`
 *   (PR 1). O limite é 20 ações — a 21ª descarta a mais antiga
 *   (`shift()`), igual ao original.
 * - `applyMoveAction` move tokens de volta (`reverse`) ou para
 *   frente, zerando `freeCoords` (o token volta a ficar preso ao
 *   grid, como no original), e depois sincroniza marcadores,
 *   névoa e save — tudo por hooks, com default no-op.
 * - `updateHistoryButtons` escreve `disabled` em `#btn-undo` /
 *   `#btn-redo` (seção 11, PR 5). Os elementos vêm de
 *   `hooks.undoEl` / `hooks.redoEl`; sem eles, tenta o `$` do
 *   utils quando há `document`; sem documento (Node/testes),
 *   não faz nada — mesma divergência intencional do PR 1 com
 *   `saveInfoEl`.
 *
 * `pushHistory` é usado por tokens (este PR), veículos (PR 3,
 * `groupMoveBy`) e estruturas (PR 5): por isso vive em
 * `src/core/`, e não em `src/entities/tokens.js`. O factory
 * `createHistory()` devolve as funções ligadas a um `state`;
 * as versões puras aceitam `(state, ...)` explícito e são
 * exportadas para os testes.
 */

"use strict";

import { $ } from "./utils.js";

/** Limite de ações guardadas no histórico (original: 20). */
export const HISTORY_LIMIT = 20;

function resolveButton(hooks, name, id) {
  if (hooks && hooks[name] !== undefined) return hooks[name];
  if (typeof document !== "undefined") return $(id);
  return null;
}

/** Habilita/desabilita os botões de desfazer/refazer. */
export function updateHistoryButtons(state, hooks = {}) {
  const undoEl = resolveButton(hooks, "undoEl", "btn-undo");
  const redoEl = resolveButton(hooks, "redoEl", "btn-redo");
  if (undoEl) undoEl.disabled = !state.history.length;
  if (redoEl) redoEl.disabled = !state.redo.length;
}

/**
 * Empilha uma ação (ou um grupo, `{ group: [...] }`) e limpa o
 * redo — um movimento novo invalida o que foi desfeito.
 */
export function pushHistory(state, action, hooks = {}) {
  state.history.push(action);
  if (state.history.length > HISTORY_LIMIT) state.history.shift();
  state.redo = [];
  updateHistoryButtons(state, hooks);
}

/**
 * Aplica (ou reverte) uma ação de movimento: cada item do grupo
 * (ou a ação sozinha) volta/ vai para `from`/`to`, com
 * `freeCoords = null`. Depois sincroniza marcadores, névoa e
 * save, na ordem do original.
 */
export function applyMoveAction(state, action, reverse, hooks = {}) {
  for (const a of action.group || [action]) {
    const token = state.tokens.find((t) => t.id === a.id);
    if (!token) continue;
    const pos = reverse ? a.from : a.to;
    token.col = pos.col;
    token.row = pos.row;
    token.freeCoords = null;
  }
  if (typeof hooks.syncTokenMarkers === "function") hooks.syncTokenMarkers();
  if (typeof hooks.refreshFog === "function") hooks.refreshFog();
  if (typeof hooks.persistState === "function") hooks.persistState();
}

/** Desfaz o último movimento (vai para a pilha de redo). */
export function undoMove(state, hooks = {}) {
  const a = state.history.pop();
  if (!a) return;
  applyMoveAction(state, a, true, hooks);
  state.redo.push(a);
  updateHistoryButtons(state, hooks);
}

/** Refaz o último movimento desfeito (volta para o histórico). */
export function redoMove(state, hooks = {}) {
  const a = state.redo.pop();
  if (!a) return;
  applyMoveAction(state, a, false, hooks);
  state.history.push(a);
  updateHistoryButtons(state, hooks);
}

/**
 * Fecha o histórico sobre um `state`, no padrão de `createStore()`
 * (PR 1) e `createFog()` (PR 2). Os hooks de sincronização
 * (`syncTokenMarkers`, `refreshFog`, `persistState`) são lidos
 * do objeto `hooks` a cada chamada — não fotografados na criação
 * — para o `main.js` (PR 7) poder ligá-los depois, como o PR 3
 * faz com `hooks.refreshCars`.
 */
export function createHistory({ state, hooks = {} } = {}) {
  if (!state) throw new Error("createHistory({ state }): state é obrigatório.");
  return {
    pushHistory: (action) => pushHistory(state, action, hooks),
    updateHistoryButtons: () => updateHistoryButtons(state, hooks),
    applyMoveAction: (action, reverse) => applyMoveAction(state, action, reverse, hooks),
    undoMove: () => undoMove(state, hooks),
    redoMove: () => redoMove(state, hooks),
  };
}

export default createHistory;
