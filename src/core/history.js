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
 *
 * PR 24 (Desfazer Ctrl+Z — estruturas): o histórico passa a
 * guardar DOIS tipos de ação na MESMA pilha, em ordem
 * cronológica (um Ctrl+Z desfaz a última ação, seja ela de
 * token ou de estrutura — ver `docs/PR24.md`):
 * - Ações de movimento (PR 4, sem `kind`): `{ id, from, to }`
 *   ou `{ group: [...] }` — só tokens, aplicadas por
 *   `applyMoveAction` como antes, sem nenhuma mudança.
 * - Ações de desenho (`{ kind: "drawings", before, after }`):
 *   snapshots profundos de `state.drawings` ANTES e DEPOIS de
 *   uma mutação de estruturas (criar, apagar, mover,
 *   redimensionar, girar, duplicar). O snapshot é o formato
 *   inteiro do desenho — incluindo os `children` de interiores
 *   (PR 21), que vivem aninhados no pai — então um desfazer
 *   dentro de um interior restaura os filhos junto, sem nenhum
 *   código especial para interiores. `pushDrawingsHistory`
 *   compara `before`/`after` e NÃO empilha quando nada mudou
 *   (clique sem arrasto, por exemplo) — e, nesse caso, também
 *   não limpa o redo.
 * - `applyDrawingsAction` restaura o snapshot (sempre clonado
 *   de novo, para o snapshot guardado nunca virar apelido do
 *   estado vivo), poda a seleção de estruturas para os ids que
 *   ainda existem, valida a sessão de interior (se o pai aberto
 *   sumiu, o interior fecha — hook `validateInterior`) e chama
 *   os hooks de redesenho na ordem: `refreshDrawings`,
 *   `refreshSelection` (gizmo + painel), `updatePoleLighting`,
 *   `persistState`. Todos opcionais — sem eles, só o dado é
 *   restaurado, como `applyMoveAction` já fazia com os seus.
 * - `undoMove`/`redoMove` despacham pelo `kind` da ação e
 *   mantêm os nomes (são a API que os botões e os testes
 *   conhecem); hoje eles desfazem qualquer ação, não só
 *   movimentos. O limite continua 20 ações, somando os dois
 *   tipos — um snapshot guarda o `state.drawings` inteiro
 *   (até 3.000 objetos), então 20 entradas são o teto de memória
 *   aceito por este PR (ver `docs/PR24.md`, "Riscos").
 */

"use strict";

import { $ } from "./utils.js";
import { isVehicle } from "../entities/specs.js";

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

// --- snapshots de desenhos (PR 24) ------------------------------------------

/**
 * Cópia profunda de uma lista de desenhos. Desenhos são só
 * dados JSON (números, strings, booleanos, arrays — `pts`,
 * `children`), então o clone por JSON é o mesmo caminho do
 * save (PR 1) e nunca carrega função, marcador ou referência
 * do mapa junto.
 */
export function cloneDrawings(drawings) {
  return JSON.parse(JSON.stringify(drawings || []));
}

/** Todos os ids de uma lista de desenhos, incluindo filhos (PR 21). */
export function drawingIds(drawings) {
  const ids = [];
  const walk = (list) => {
    for (const d of list || []) {
      ids.push(d.id);
      if (Array.isArray(d.children)) walk(d.children);
    }
  };
  walk(drawings);
  return ids;
}

/**
 * Empilha uma ação de desenho a partir do snapshot de ANTES da
 * mutação. O `after` é o `state.drawings` atual, clonado aqui —
 * e o `before` também é clonado, então quem chama pode passar
 * o array vivo sem medo de apelido. Quando nada mudou
 * (`before` igual a `after`), não empilha nada e NÃO limpa o
 * redo: um clique sem arrasto não pode apagar um refazer.
 * Devolve `true` quando empilhou, `false` quando não houve
 * mudança.
 */
export function pushDrawingsHistory(state, before, hooks = {}) {
  // PR 58: serializa uma vez só por lado (antes eram 2 clones +
  // 2 stringify de comparação — com 3.000 estruturas, ~1 MB de
  // JSON por edição). O snapshot é o parse do mesmo texto.
  const beforeJson = JSON.stringify(before || []);
  const afterJson = JSON.stringify(state.drawings || []);
  if (beforeJson === afterJson) return false;
  pushHistory(
    state,
    { kind: "drawings", before: JSON.parse(beforeJson), after: JSON.parse(afterJson) },
    hooks,
  );
  return true;
}

/**
 * Restaura um snapshot de desenhos (desfazer: `before`;
 * refazer: `after`). O snapshot guardado é clonado de novo
 * antes de virar o estado vivo — sem isto, a próxima mutação
 * corromperia o histórico. A seleção é podada para os ids que
 * ainda existem (o objeto desfeito pode ter sumido); a sessão
 * de interior é validada antes do redesenho (o pai aberto pode
 * ter sumido junto). Depois, redesenha, reconstrói a seleção,
 * reacende os postes e persiste — tudo por hooks opcionais.
 */
export function applyDrawingsAction(state, action, reverse, hooks = {}) {
  state.drawings = cloneDrawings(reverse ? action.before : action.after);
  const alive = new Set(drawingIds(state.drawings));
  // PR 55: desfazer/refazer que faz um veículo/portal sumir
  // (ex.: Ctrl+Z da colocação da bicicleta no galpão com
  // alguém embarcado) solta os ocupantes no lugar — token
  // nunca fica preso/invisível num desenho que não existe.
  // A célula do token já é a do veículo (embarque a gravou).
  {
    const byId = new Map();
    const walk = (list) => {
      for (const d of list || []) {
        byId.set(d.id, d);
        if (Array.isArray(d.children)) walk(d.children);
      }
    };
    walk(state.drawings);
    for (const t of state.tokens || []) {
      if (t.inCar) {
        const car = byId.get(t.inCar);
        if (!isVehicle(car)) {
          // Sumiu ou virou outra coisa (substituir/undo):
          // solta o ocupante no lugar.
          t.inCar = null;
          t.boardedAt = null;
        }
      }
      if (t.inPortal) {
        const portal = byId.get(t.inPortal);
        if (!portal || portal.type !== "portal-interdimensional") t.inPortal = null;
      }
    }
  }
  state.selectedObjectIds = (state.selectedObjectIds || []).filter((id) => alive.has(id));
  if (state.selectedObjectId && !alive.has(state.selectedObjectId)) {
    state.selectedObjectId = state.selectedObjectIds.length
      ? state.selectedObjectIds[state.selectedObjectIds.length - 1]
      : null;
  }
  if (typeof hooks.validateInterior === "function") hooks.validateInterior();
  if (typeof hooks.syncTokenMarkers === "function") hooks.syncTokenMarkers();
  if (typeof hooks.syncCarBadges === "function") hooks.syncCarBadges();
  if (typeof hooks.refreshDrawings === "function") hooks.refreshDrawings();
  if (typeof hooks.refreshSelection === "function") hooks.refreshSelection();
  if (typeof hooks.updatePoleLighting === "function") hooks.updatePoleLighting();
  if (typeof hooks.persistState === "function") hooks.persistState();
}

/**
 * Desfaz a última ação (vai para a pilha de redo). O `kind`
 * decide o aplicador: `drawings` restaura o snapshot,
 * qualquer outra coisa é movimento de token (PR 4).
 */
export function undoMove(state, hooks = {}) {
  const a = state.history.pop();
  if (!a) return;
  if (a.kind === "drawings") applyDrawingsAction(state, a, true, hooks);
  else applyMoveAction(state, a, true, hooks);
  state.redo.push(a);
  updateHistoryButtons(state, hooks);
}

/** Refaz a última ação desfeita (volta para o histórico). */
export function redoMove(state, hooks = {}) {
  const a = state.redo.pop();
  if (!a) return;
  if (a.kind === "drawings") applyDrawingsAction(state, a, false, hooks);
  else applyMoveAction(state, a, false, hooks);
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
 *
 * PR 24: os hooks de desenho (`refreshDrawings`,
 * `refreshSelection`, `updatePoleLighting`, `validateInterior`)
 * seguem a mesma regra — o `main.js` os delega para as caixas
 * (`boxes.drawings` / `boxes.poles` / `boxes.gizmo` /
 * `boxes.interiors`), então a instância do `tokens` (que é quem
 * atende o botão e o Ctrl+Z) restaura desenhos sem conhecer o
 * mapa. `build` e `gizmo` criam a sua própria instância sobre o
 * mesmo `state` só para empilhar — as pilhas vivem no `state`,
 * não no factory, então todas as instâncias veem o mesmo
 * histórico.
 */
export function createHistory({ state, hooks = {} } = {}) {
  if (!state) throw new Error("createHistory({ state }): state é obrigatório.");
  return {
    pushHistory: (action) => pushHistory(state, action, hooks),
    pushDrawingsHistory: (before) => pushDrawingsHistory(state, before, hooks),
    updateHistoryButtons: () => updateHistoryButtons(state, hooks),
    applyMoveAction: (action, reverse) => applyMoveAction(state, action, reverse, hooks),
    applyDrawingsAction: (action, reverse) => applyDrawingsAction(state, action, reverse, hooks),
    undoMove: () => undoMove(state, hooks),
    redoMove: () => redoMove(state, hooks),
  };
}

export default createHistory;
