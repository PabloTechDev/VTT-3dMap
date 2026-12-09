/**
 * Xandre — src/adapter.js
 * PR 1 (Config + Geo + Estado + Store)
 *
 * DOCUMENTAÇÃO EXECUTÁVEL — NÃO é integração.
 *
 * Este arquivo mostra como o `mapa3d.js` antigo importaria os módulos
 * do PR 1 no futuro, sem alterar comportamento. Nada aqui é executado
 * na importação: `wireLegacyAdapter()` só roda quando chamada, e o
 * `mapa3d.html` atual continua carregando o `mapa3d.js` monolítico.
 * A integração de verdade acontece no PR 7 (main.js), quando os
 * módulos de mapa, UI, câmera e online existirem.
 *
 * O que este exemplo já prova:
 * - `createGeo(getRegion("diadema"))` substitui as constantes globais
 *   da seção 1 (BOUNDS, DLON/DLAT, GRID_COLS/ROWS).
 * - `createState(region)` substitui o `state` global da seção 2.
 * - `createStore({ state, geo, region, ... })` substitui as funções
 *   da seção 3. Os hooks ligam o store ao que hoje é global:
 *   `onBroadcast` → `broadcastStateSoon()` (seção 12b, PR 7);
 *   `notify` → `showToast()` (seção 11, PR 6);
 *   `saveInfoEl` → `$("#save-info")` (mapa3d.html, sem mudança).
 * - `deps` ficam VAZIAS aqui de propósito: `sanitizeObject`,
 *   `isVehicle` e `maxObjects` só existem a partir do PR 3.
 *   Até lá, `applyPayload()` com desenhos lança o erro claro
 *   "ainda não migrado (PR 3)" — ver docs/PR1.md.
 *   (PR 16: no `main.js` de verdade as deps JÁ são ligadas desde
 *   o PR 16 — sem elas, nenhuma importação de .json com estruturas
 *   funcionava. Este arquivo é só o exemplo do PR 1 e continua
 *   com as deps vazias; não use `wireLegacyAdapter()` para importar.)
 */

"use strict";

import { getRegion } from "./config/regions.js";
import { createGeo } from "./core/geo.js";
import { createState, createRuntime } from "./core/state.js";
import { createStore, resolveBrowserEnv } from "./core/store.js";

/**
 * Monta Geo + Estado + Runtime + Store para a região pedida,
 * no ambiente do navegador. Devolve tudo que o `main.js` futuro
 * vai precisar — e nada mais.
 */
export function wireLegacyAdapter({ regionId = "diadema", isWideScreen } = {}) {
  const region = getRegion(regionId);
  const geo = createGeo(region);
  const state = createState(region, { isWideScreen });
  const runtime = createRuntime(region);
  const env = resolveBrowserEnv();

  const store = createStore({
    state,
    geo,
    region,
    env,
    // deps: {} — sanitizeObject/isVehicle/maxObjects chegam no PR 3.
    hooks: {
      // PR 7: trocar por broadcastStateSoon() (debounce de 120 ms).
      onBroadcast: () => {},
      // PR 6: trocar por showToast(message, variant).
      notify: (message, variant = "") => console.warn(`[toast ${variant}] ${message}`),
      // Elemento real do mapa3d.html; null em Node/testes.
      saveInfoEl:
        typeof document !== "undefined"
          ? document.getElementById("save-info")
          : null,
    },
  });

  return { region, geo, state, runtime, env, store };
}

export default wireLegacyAdapter;
