/**
 * Xandre — src/config/constants.js
 * PR 1 (Config + Geo + Estado + Store)
 *
 * Constantes puras extraídas VERBATIM das seções 1–3 de `mapa3d.js`.
 * Nada aqui depende do DOM, do mapa ou do Firebase: pode ser importado
 * em Node (testes) e no navegador.
 *
 * Regra de origem:
 * - Grade em metros, visão por horário, tamanhos e ícones: seção 1.
 * - WEST / SOUTH / GRID_COLS / GRID_ROWS: seção 1. São os valores da
 *   região de Diadema, mas vivem aqui como fonte única; `regions/diadema.js`
 *   os reusa para compor a região (não há segunda cópia dos números).
 * - MAX_OBJECTS = 800: valor ORIGINAL da seção 5a (fora do PR 1).
 *   Ele está registrado aqui só como referência documentada. O store
 *   (src/core/store.js) NÃO o usa silenciosamente: `applyPayload()` só
 *   aplica o limite quando `deps.maxObjects` é injetado (ver PR1.md).
 * - SAVE_VERSION = 3: versão do payload de `buildSavePayload()`.
 */

"use strict";

// Células de 15 m x 15 m, quadradas em metros (seção 1).
export const CELL_METERS = 15;
export const MID_LAT = -23.6575;
export const METERS_PER_DEG_LAT = 111132;
export const METERS_PER_DEG_LON = 111320 * Math.cos((MID_LAT * Math.PI) / 180);
export const DLON = CELL_METERS / METERS_PER_DEG_LON;
export const DLAT = CELL_METERS / METERS_PER_DEG_LAT;

// Grade atual (seção 1 + rodada 4 do PROJETO_JOJO_VTT.md §16).
// A origem (oeste/sul) é a mesma de antes: só ganhou colunas a leste,
// então tokens e névoa de saves antigos continuam no lugar.
export const GRID_COLS = 285; // ~4,2 km (eram 199)
export const GRID_ROWS = 335; // ~4,72 km
export const WEST = -46.6345;
export const SOUTH = -23.6785;

// Visão/exploração varia com a hora: de dia enxerga mais, à noite menos.
export const VISION_MULT = { day: 1.5, dusk: 1, night: 0.5 };

// Tamanho do token em metros (seção 1).
export const SIZE_METERS = { S: 3, M: 5, L: 9 };

// Ícones de pin disponíveis (seção 1).
export const ICON_CHOICES = [
  "pin",
  "home",
  "school",
  "tree",
  "paw",
  "flag",
  "key",
  "warning",
  "star",
  "target",
  "eye",
];

// Versão do formato do save (buildSavePayload / applyPayload).
export const SAVE_VERSION = 3;

// Limite de estruturas — valor original da seção 5a (fora do PR 1).
// Ver o aviso no cabeçalho: o store não usa este valor por padrão.
export const MAX_OBJECTS = 800;

// Persistência (seção 1) e sincronia entre abas (seções 1 e 12b).
export const BASE_STORAGE_KEY = "jojo_vtt_fontes_ipiranga_v2";
export const OLD_STORAGE_KEY = "jojo_vtt_fontes_ipiranga_v1";
export const SYNC_CHANNEL = "jojo_vtt_sync_v1";

// Debounces originais (persistSoon: 300 ms, seção 5a/12; broadcast: 120 ms, seção 12b).
export const PERSIST_DEBOUNCE_MS = 300;
export const BROADCAST_DEBOUNCE_MS = 120;
