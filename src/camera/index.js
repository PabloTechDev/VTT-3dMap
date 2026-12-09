/**
 * Xandre — src/camera/index.js
 * PR 7 (main.js: init do mapa + câmera/sync + bootstrap)
 *
 * Barrel da câmera: `createCamera` (seção 12b — câmera dos
 * jogadores e câmera em 3ª pessoa do carro) e `createSync`
 * (seção 12b — sincronização mestre ↔ jogadores).
 *
 * Os dois factories compartilham a caixa mutável `camRuntime`
 * (ver `camera.js` / `sync.js`); o `main.js` cria uma única
 * caixa e a passa aos dois.
 */

"use strict";

export { createCamera, CHASE, CHASE_TYPE } from "./camera.js";
export { createSync, SYNC_CHANNEL, SYNC_DEBOUNCE_MS, PLAYERS_TAB_FIRST_SYNC_MS } from "./sync.js";
