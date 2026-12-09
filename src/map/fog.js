/**
 * Xandre — src/map/fog.js
 * PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 *
 * Névoa de guerra (seção 6 de `mapa3d.js`, linhas 3324–3391):
 * `isCellExplored`, `applyFogCircle`, `revealAroundPlayers`,
 * `refreshFog` e `updateExploredBadge`. Lógica VERBATIM; só o
 * que era global (`state`, `map`, `mapLoaded`, `poleLit`) virou
 * argumento, no mesmo padrão de injeção do PR 1.
 *
 * Dependências ainda não migradas — viram hooks injetados:
 * - `updateTokenVisibility()` (seção 7, PR 4) → `hooks.onTokensVisibility`
 * - `updatePinVisibility()` (seção 8, PR 5) → `hooks.onPinsVisibility`
 * - `map.getSource("fog-source")` (seção 10) → `hooks.fogSource`
 *   (ou `runtime.map.getSource("fog-source")`, quando o mapa existir)
 * - `$("fog-percent")` (DOM) → `hooks.badgeEl`; sem elemento, o
 *   percentual é calculado mas não escrito (mesma divergência
 *   intencional do PR 1 com `saveInfoEl`: no original, elemento
 *   ausente lançava TypeError dentro de `refreshFog()`).
 * Defaults de todos os hooks: no-op seguros. `refreshFog()` chama
 * os hooks de visibilidade MESMO com o mapa ainda não carregado —
 * igual ao original, que os chamava antes do `if (!mapLoaded) return`.
 *
 * PR 22 (FOV em tempo real sem rastro permanente — ver docs/PR22.md):
 * o DADO da névoa (`state.explored`) continua sendo marcado para
 * sempre — ele alimenta o selo de % e a vista do mestre — mas o que
 * a camada `fog-layer` DESENHA na visão do jogador passa a ser o
 * campo de visão ATUAL (`isCellVisibleToPlayers`, de
 * `map/vision-fog.js`): o token anda, o destino abre e a origem
 * fecha. Na vista do mestre nada muda (o predicado não é passado e
 * `fogGeoJSON` usa `explored`, como antes). As luzes do FOV são
 * coletadas UMA vez por `refreshFog` e reusadas em todas as células
 * (`opts.lights`), para não recalcular a posição dos tokens 95 mil
 * vezes por refresh.
 */

"use strict";

import { $ } from "../core/utils.js";
import { effVision } from "../core/geo.js";
import { fogGeoJSON } from "./geojson.js";
import { isCellVisibleToPlayers, playerFovLights } from "./vision-fog.js";

/** Uma célula conta como explorada se está dentro do grid e marcada. */
export function isCellExplored(state, geo, col, row) {
  return (
    col >= 0 &&
    col < geo.cols &&
    row >= 0 &&
    row < geo.rows &&
    state.explored[geo.cellIndex(col, row)] === 1
  );
}

/**
 * Pinta (value = 1) ou apaga (value = 0) um círculo de névoa em
 * volta de (cc, cr). O raio usa `(r + 0.35)²`, então raio 1 pinta
 * o centro + os 4 vizinhos ortogonais. Devolve `true` se algo mudou.
 */
export function applyFogCircle(state, geo, cc, cr, radius, value) {
  if (radius < 0) return false;
  let changed = false;
  const r = Math.floor(radius);
  const rSq = (r + 0.35) * (r + 0.35);
  for (
    let row = Math.max(0, cr - r);
    row <= Math.min(geo.rows - 1, cr + r);
    row++
  ) {
    for (
      let col = Math.max(0, cc - r);
      col <= Math.min(geo.cols - 1, cc + r);
      col++
    ) {
      const dx = col - cc,
        dy = row - cr;
      if (dx * dx + dy * dy <= rSq) {
        const idx = geo.cellIndex(col, row);
        if (state.explored[idx] !== value) {
          state.explored[idx] = value;
          changed = true;
        }
      }
    }
  }
  return changed;
}

/**
 * Revela em volta de cada token JOGADOR com visão > 0, usando a
 * visão efetiva do horário (`effVision`, PR 1: dia 1.5×, noite 0.5×).
 * Inimigos não revelam. Devolve `true` se algo mudou.
 */
export function revealAroundPlayers(state, geo) {
  let changed = false;
  for (const t of state.tokens) {
    if (
      t.type === "player" &&
      t.vision > 0 &&
      applyFogCircle(state, geo, t.col, t.row, effVision(t, state.lightPreset), 1)
    )
      changed = true;
  }
  return changed;
}

/** Porcentagem do mapa explorado (0–100, inteiro). Pura, para testes. */
export function exploredPercent(state) {
  let n = 0;
  for (let i = 0; i < state.explored.length; i++) if (state.explored[i]) n++;
  return Math.round((n / state.explored.length) * 100);
}

/**
 * Escreve o percentual no selo da interface (`#fog-percent`).
 * Sem elemento (Node/testes), não faz nada — ver cabeçalho.
 */
export function updateExploredBadge(state, hooks = {}) {
  const pct = exploredPercent(state);
  const el =
    hooks.badgeEl !== undefined
      ? hooks.badgeEl
      : typeof document !== "undefined"
        ? $("fog-percent")
        : null;
  if (el) el.textContent = `${pct}%`;
  return pct;
}

/**
 * Fecha a névoa sobre um `state`/`geo`/`runtime` (mesma assinatura
 * de `createStore()` no PR 1).
 *
 * @param {object} args
 * @param {object} args.state — `createState()` (PR 1).
 * @param {object} args.geo — `createGeo()` (PR 1).
 * @param {object} [args.runtime] — `createRuntime()` (PR 1): `poleLit`,
 *   `map`, `mapLoaded`. Sem runtime, `poleLit` vazio e mapa ausente.
 * @param {object} [args.hooks]
 * @param {Function} [args.hooks.onTokensVisibility] — seção 7 (PR 4).
 * @param {Function} [args.hooks.onPinsVisibility] — seção 8 (PR 5).
 * @param {object} [args.hooks.fogSource] — fonte MapLibre `fog-source`
 *   (seção 10). Sem ela, tenta `runtime.map.getSource("fog-source")`.
 * @param {object} [args.hooks.badgeEl] — elemento `#fog-percent`.
 */
export function createFog({ state, geo, runtime = {}, hooks = {} } = {}) {
  if (!state || !geo) {
    throw new Error("createFog({ state, geo }): state e geo são obrigatórios.");
  }
  const poleLit = runtime.poleLit || new Uint8Array(geo.cols * geo.rows);
  const onTokensVisibility = hooks.onTokensVisibility || (() => {});
  const onPinsVisibility = hooks.onPinsVisibility || (() => {});
  const badgeHooks = hooks.badgeEl !== undefined ? { badgeEl: hooks.badgeEl } : {};

  /**
   * O GeoJSON da camada `fog-layer` para a vista ATUAL (PR 22):
   * - mestre: `fogGeoJSON` sem predicado — `explored`, como antes;
   * - jogador: com o predicado de visibilidade atual
   *   (`isCellVisibleToPlayers`), que no FOV dinâmico é a posição
   *   atual dos tokens — sem memória de onde já passaram. As luzes
   *   são coletadas uma vez aqui e passadas por `opts.lights`.
   */
  function fogGeoJSONForView() {
    if (state.viewMode !== "player") return fogGeoJSON({ state, geo, poleLit });
    const lights = playerFovLights(state, geo);
    const visible = (col, row) =>
      isCellVisibleToPlayers(state, geo, col, row, poleLit, { lights });
    return fogGeoJSON({ state, geo, poleLit, visible });
  }

  function refreshFog() {
    updateExploredBadge(state, badgeHooks);
    onTokensVisibility();
    onPinsVisibility();
    const mapLoaded = runtime.mapLoaded || false;
    if (!mapLoaded) return;
    const src =
      hooks.fogSource ||
      (runtime.map && typeof runtime.map.getSource === "function"
        ? runtime.map.getSource("fog-source")
        : null);
    if (src) src.setData(fogGeoJSONForView());
  }

  return {
    isCellExplored: (col, row) => isCellExplored(state, geo, col, row),
    applyFogCircle: (cc, cr, radius, value) =>
      applyFogCircle(state, geo, cc, cr, radius, value),
    revealAroundPlayers: () => revealAroundPlayers(state, geo),
    exploredPercent: () => exploredPercent(state),
    updateExploredBadge: () => updateExploredBadge(state, badgeHooks),
    refreshFog,
    fogGeoJSON: () => fogGeoJSONForView(),
  };
}

export default createFog;
