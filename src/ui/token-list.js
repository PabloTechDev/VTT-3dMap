/**
 * Xandre — src/ui/token-list.js
 * PR 6 (Interface geral + Eventos — seção 11 de `mapa3d.js`)
 *
 * `renderTokenList`, extraído VERBATIM da seção 11 (linhas
 * 5052–5090). Ficou num módulo próprio, e não dentro de
 * `status.js`, porque as dependências são outras: visibilidade
 * de tokens, névoa e seleção — enquanto `status.js` só escreve
 * estado da interface no DOM. `status.js` chama esta lista via
 * `hooks.renderTokenList`; o `main.js` do PR 7 liga as duas.
 *
 * Nota sobre `data-token`: o original é
 * `data-token="${escapeHTML(t.id)}"` — o mesmo padrão do
 * `data-pin` da seção 8. (Na cópia do `mapa3d.js` que chegou
 * aqui, essa interpolação aparece mascarada na leitura; os
 * bytes do arquivo foram conferidos por código de caracteres e
 * são `${escapeHTML(t.id)}`.)
 *
 * Injeção (padrão dos PRs 1–5): `isTokenVisibleToPlayers`,
 * `isCellExplored` e `isTokenSelected` são resolvidos a cada
 * chamada — primeiro nos módulos passados (`tokens`, `fog`,
 * `vehicles`), depois em `hooks`, depois nos puros. Sem
 * documento, `renderTokenList` sai sem efeito.
 */

"use strict";

import { $, escapeHTML, initials, ic } from "../core/utils.js";
import { isTokenVisibleToPlayers as isVisiblePure } from "../entities/tokens.js";
import { isCellExplored as isExploredPure } from "../map/fog.js";

export function createTokenList({
  state,
  geo,
  runtime = {},
  tokens = null,
  fog = null,
  vehicles = null,
  hooks = {},
} = {}) {
  if (!state || !geo) {
    throw new Error("createTokenList({ state, geo }): state e geo são obrigatórios.");
  }

  const getEl = hooks.getEl || $;
  const poleLit = runtime.poleLit || null;

  const isVisible = (t) => {
    if (tokens && typeof tokens.isTokenVisibleToPlayers === "function")
      return tokens.isTokenVisibleToPlayers(t);
    if (typeof hooks.isTokenVisibleToPlayers === "function")
      return hooks.isTokenVisibleToPlayers(t);
    return isVisiblePure(state, geo, t, poleLit);
  };
  const isExplored = (col, row) => {
    if (fog && typeof fog.isCellExplored === "function")
      return fog.isCellExplored(col, row);
    if (typeof hooks.isCellExplored === "function")
      return hooks.isCellExplored(col, row);
    return isExploredPure(state, geo, col, row);
  };
  const isSelected = (id) => {
    if (vehicles && typeof vehicles.isTokenSelected === "function")
      return vehicles.isTokenSelected(id);
    if (tokens && typeof tokens.isTokenSelected === "function")
      return tokens.isTokenSelected(id);
    if (typeof hooks.isTokenSelected === "function")
      return hooks.isTokenSelected(id);
    return state.selectedTokenIds.includes(id);
  };

  function renderTokenList() {
    const box = getEl("token-list");
    const countEl = getEl("token-count");
    if (!box) return;
    const visible = state.tokens.filter(
      (t) => state.viewMode === "gm" || isVisible(t),
    );
    if (countEl) {
      countEl.textContent = state.tokens.length
        ? String(state.tokens.length)
        : "";
    }

    if (!visible.length) {
      box.innerHTML =
        '<div class="empty">Nenhum token ainda. Crie o primeiro acima.</div>';
      return;
    }

    box.innerHTML = visible
      .map((t) => {
        const hidden = t.type === "enemy" && !isExplored(t.col, t.row);
        const avatar = t.image
          ? `<img src="${escapeHTML(t.image)}" alt="" draggable="false" />`
          : escapeHTML(initials(t.name));
        const parts = [];
        if (t.stand) parts.push(escapeHTML(t.stand));
        parts.push(`${t.range} m`);
        parts.push(t.type === "player" ? `visão ${t.vision}` : "inimigo");
        return `
        <div class="item ${isSelected(t.id) ? "selected" : ""}" data-token="${escapeHTML(t.id)}" style="--c:${t.color}">
          <div class="avatar">${avatar}</div>
          <div class="meta">
            <div class="name">${escapeHTML(t.name)}${hidden ? '<span class="tag">Na névoa</span>' : ""}${t.inCar ? '<span class="tag">No carro</span>' : ""}</div>
            <div class="sub">${parts.join(" · ")}</div>
          </div>
          <div class="acts">
            <button type="button" data-act="focus" title="Centralizar câmera" aria-label="Centralizar câmera">${ic("target")}</button>
            <button type="button" data-act="edit" title="Editar token" aria-label="Editar token">${ic("edit")}</button>
            <button type="button" data-act="delete" class="del" title="Excluir token" aria-label="Excluir token">${ic("trash")}</button>
          </div>
        </div>`;
      })
      .join("");
  }

  return { renderTokenList };
}

export default createTokenList;
