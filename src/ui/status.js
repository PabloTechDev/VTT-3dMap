/**
 * Xandre — src/ui/status.js
 * PR 6 (Interface geral + Eventos — seção 11 de `mapa3d.js`)
 *
 * Linha de status e sincronização da interface com o estado,
 * extraídos VERBATIM da seção 11 (linhas 5032–5036 e 5092–5156):
 * `setStatus`, `applyToolUI`, `applyViewModeUI`, `applyLayersUI`
 * e `applySidebarUI`.
 *
 * PR 15 (Frente B): `applySidebarUI` marca `js-map-ready` no body —
 * o CSS usa a marca para não deixar a sidebar cobrir o mapa no
 * primeiro paint do celular (ver o bloco PR 15 no `mapa3d.css`).
 *
 * PR 34: o tema da interface usa a MESMA classe do portal,
 * `body.dark-mode` (valores em `styles/tokens.css`). O mapa
 * nasce escuro (HTML) e o ajuste existente `state.lightSidebar`
 * ("Interface clara") remove a classe, clareando todo o cromo —
 * antes ele só clareava a sidebar, com paleta própria.
 *
 * A factory chama-se `createChrome` (é o "cromo" da janela: linha
 * de status, ferramentas, modo de visão, camadas e sidebar) e
 * `createStatus` é um apelido da mesma factory.
 *
 * Hooks lidos a cada chamada (padrão dos PRs 1–5):
 * - `updateTokenVisibility` / `updatePinVisibility`: dos módulos
 *   `tokens`/`pins` passados, senão de `hooks` — o PR 4 já os
 *   entrega de verdade.
 * - `renderTokenList`: de `hooks` — o PR 6 entrega a
 *   implementação real em `token-list.js`; o `main.js` do PR 7
 *   liga as duas. Sem ela, a lista só não é redesenhada.
 * - `clearHoverHelpers`: de `hooks` (PR 5, `hover.js`).
 * - `applyVisionFogStrength` / `drawVisionFogSoon` /
 *   `syncVisionFogUI`: da seção 12d (névoa de visão), ainda não
 *   migrada — hooks no-op até o PR que a trouxer. `applyLayersUI`
 *   e `applyViewModeUI` continuam funcionando sem ela.
 * - `refreshFog`: do módulo `fog` passado, senão de `hooks`
 *   (PR 22) — trocar de vista muda o DADO da névoa de exploração
 *   (mestre: `explored`; jogador: FOV atual), não só a opacidade;
 *   sem ele, a troca de vista deixaria o dado velho até o próximo
 *   movimento de token.
 * - `isInsideInterior`: do `main.js` (PR 21, `boxes.interiors`) —
 *   PR 23: dentro de um interior, `applyLayersUI` e
 *   `applyViewModeUI` NÃO reexibem as camadas da cidade (ver
 *   docs/PR23.md — era o vazamento dos Pins). Sem o hook,
 *   o comportamento é o de antes.
 * - `map`: `hooks.map` ou `runtime.map`; `mapLoaded` é
 *   `runtime.mapLoaded`.
 */

"use strict";

import { $ } from "../core/utils.js";
import { explorationFogOpacity } from "../map/vision-fog.js";

export function createChrome({
  state,
  geo,
  runtime = {},
  tokens = null,
  pins = null,
  fog = null,
  hooks = {},
} = {}) {
  if (!state) {
    throw new Error("createChrome({ state }): state é obrigatório.");
  }

  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const getEl = hooks.getEl || $;
  const map = () => hooks.map || runtime.map || null;
  const mapLoaded = () => !!runtime.mapLoaded;

  const updateTokenVisibility = () => {
    if (tokens && typeof tokens.updateTokenVisibility === "function")
      return tokens.updateTokenVisibility();
    if (typeof hooks.updateTokenVisibility === "function")
      return hooks.updateTokenVisibility();
  };
  const updatePinVisibility = () => {
    if (pins && typeof pins.updatePinVisibility === "function")
      return pins.updatePinVisibility();
    if (typeof hooks.updatePinVisibility === "function")
      return hooks.updatePinVisibility();
  };
  const renderTokenList = () => {
    if (typeof hooks.renderTokenList === "function")
      return hooks.renderTokenList();
  };
  const clearHoverHelpers = () => {
    if (typeof hooks.clearHoverHelpers === "function")
      return hooks.clearHoverHelpers();
  };
  // Seção 12d (névoa de visão) — ainda não migrada; hooks no-op.
  const applyVisionFogStrength = () => {
    if (typeof hooks.applyVisionFogStrength === "function")
      return hooks.applyVisionFogStrength();
  };
  const drawVisionFogSoon = () => {
    if (typeof hooks.drawVisionFogSoon === "function")
      return hooks.drawVisionFogSoon();
  };
  const syncVisionFogUI = () => {
    if (typeof hooks.syncVisionFogUI === "function")
      return hooks.syncVisionFogUI();
  };
  // PR 22: o dado da névoa depende da vista (ver cabeçalho).
  const refreshFog = () => {
    if (fog && typeof fog.refreshFog === "function") return fog.refreshFog();
    if (typeof hooks.refreshFog === "function") return hooks.refreshFog();
  };
  // PR 23: o isolamento do interior é uma sessão de runtime —
  // `state.showTrees`/`state.showGrid` continuam ligados lá
  // dentro (só as camadas somem); quem reaplica a visibilidade
  // a partir do estado precisa saber que está dentro, senão
  // reexibe a cidade (o bug dos Pins). Lido a cada chamada.
  const isInsideInterior = () =>
    typeof hooks.isInsideInterior === "function" && hooks.isInsideInterior();

  function setStatus(text) {
    const el = getEl("status-line");
    if (el) el.textContent = text;
  }

  function applyToolUI() {
    const segButtons = doc
      ? doc.querySelectorAll("#tool-seg button")
      : [];
    segButtons.forEach((b) =>
      b.setAttribute(
        "aria-pressed",
        String(b.dataset.tool === state.activeTool),
      ),
    );
    const brushBox = getEl("brush-box");
    if (brushBox) {
      brushBox.hidden = !(
        state.activeTool === "reveal" || state.activeTool === "hide"
      );
    }
    const brushButtons = doc
      ? doc.querySelectorAll("#brush-box button")
      : [];
    brushButtons.forEach((b) =>
      b.setAttribute(
        "aria-pressed",
        String(Number(b.dataset.brush) === state.brushRadius),
      ),
    );
    clearHoverHelpers();
  }

  function applyViewModeUI() {
    const player = state.viewMode === "player";
    const btn = getEl("btn-view-mode");
    if (btn) btn.classList.toggle("is-player", player);
    const icon = getEl("view-icon");
    if (icon) icon.innerHTML = `<use href="#i-${player ? "eye" : "crown"}"/>`;
    const label = getEl("view-label");
    if (label) {
      label.textContent = player
        ? "Visão dos jogadores"
        : "Visão do mestre";
    }
    const m = map();
    if (mapLoaded() && m && m.getLayer("fog-layer")) {
      // PR 19: na visão do jogador com a névoa de visão ligada, a
      // névoa de exploração some (opacidade 0) — o FOV dinâmico já
      // cobre o mapa; com ela desligada, volta a 0.99. No mestre,
      // 0.48 como antes. Ver `explorationFogOpacity()` em
      // `src/map/vision-fog.js`.
      // PR 23: dentro do interior a névoa de exploração continua
      // apagada — a camada está escondida (`applyInteriorView`),
      // mas trocar a vista não pode reacender a opacidade por
      // baixo dela (ao sair, `applyInteriorView` reaplica a
      // opacidade da vista de qualquer jeito).
      m.setPaintProperty(
        "fog-layer",
        "fill-extrusion-opacity",
        isInsideInterior() ? 0 : explorationFogOpacity(state),
      );
    }
    // PR 22: trocar de vista muda o DADO da névoa, não só a
    // opacidade — o `refreshFog` redesenha a `fog-source` com o
    // predicado da vista nova (jogador: FOV atual; mestre:
    // `explored`). Sem isto, o jogador continuaria vendo o rastro
    // de `explored` até o próximo movimento de token.
    refreshFog();
    updateTokenVisibility();
    updatePinVisibility();
    renderTokenList();
    applyVisionFogStrength();
    drawVisionFogSoon();
  }

  function applyLayersUI() {
    syncVisionFogUI();
    drawVisionFogSoon();
    const chkTrees = getEl("chk-trees");
    if (chkTrees) chkTrees.checked = state.showTrees;
    const chkGrid = getEl("chk-grid");
    if (chkGrid) chkGrid.checked = state.showGrid;
    const chkPins = getEl("chk-pins");
    if (chkPins) chkPins.checked = state.showPins;
    const chkSnap = getEl("chk-snap-grid");
    if (chkSnap) chkSnap.checked = state.snapToGrid;
    const m = map();
    if (mapLoaded() && m) {
      // PR 23: dentro de um interior, árvores e grade ficam
      // escondidas MESMO com `showTrees`/`showGrid` ligados — as
      // flags são o estado da cidade, não da vista atual (o
      // `applyInteriorView` as escondeu ao entrar; reaplicá-las
      // aqui era o vazamento: alternar QUALQUER checkbox de
      // camada — Árvores, Grade ou Pins — reexibia a cidade lá
      // dentro). Ao sair, `applyInteriorView` já as devolve
      // conforme o estado, e a próxima chamada daqui também.
      const v = !isInsideInterior() && state.showTrees ? "visible" : "none";
      ["trees-trunks", "trees-canopy-lower", "trees-canopy-upper"].forEach(
        (id) => m.getLayer(id) && m.setLayoutProperty(id, "visibility", v),
      );
      if (m.getLayer("grid-lines"))
        m.setLayoutProperty(
          "grid-lines",
          "visibility",
          !isInsideInterior() && state.showGrid ? "visible" : "none",
        );
    }
    updatePinVisibility();
  }

  function applySidebarUI() {
    const body =
      doc && doc.body
        ? doc.body
        : typeof document !== "undefined"
          ? document.body
          : null;
    if (!body) return;
    // PR 15 (Frente B): marca que o JS já aplicou o estado da sidebar.
    // O CSS esconde a sidebar no celular ANTES disso (o HTML nasce
    // com `body.sb-open` para o desktop pintar certo); sem a marca, a
    // sidebar cobriria o mapa no primeiro paint do celular. Depois da
    // marca, só `sb-open` manda — o toggle continua igual.
    if (body.classList && typeof body.classList.add === "function")
      body.classList.add("js-map-ready");
    body.classList.toggle("sb-open", state.sidebarOpen);
    body.classList.toggle("dark-mode", !state.lightSidebar);
  }

  return {
    setStatus,
    applyToolUI,
    applyViewModeUI,
    applyLayersUI,
    applySidebarUI,
  };
}

/** Apelido: a factory do cromo da janela também é o "status". */
export const createStatus = createChrome;

export default createChrome;
