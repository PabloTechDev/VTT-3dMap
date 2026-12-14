/**
 * Xandre — src/core/index.js
 * PR 1 (Config + Geo + Estado + Store) + PR 2 (Mapa / GeoJSON / Névoa / Árvores)
 * + PR 3 (Entidades: estruturas, postes e veículos)
 * + PR 4 (Tokens + Pins)
 * + PR 5 (UI de construção/edição + Seção 9)
 * + PR 6 (Interface geral + Eventos — seções 11 e 12)
 *
 * Barrel: re-exporta Config + Geo + Estado + Store + Mapa + Entidades
 * + UI para o `main.js` futuro (PR 7+). Importar daqui é o mesmo que importar
 * de cada módulo — não há lógica nova neste arquivo.
 *
 * Atualização do PR 4: acrescenta `history.js` (undo/redo dos
 * movimentos, seção 7).
 *
 * Atualização do PR 5: acrescenta o barrel de `src/ui/` (construção,
 * gizmo, iniciativa, hover, minimapa). O restante é idêntico ao arquivo
 * do PR 4, que está na main.
 *
 * Atualização do PR 6: o barrel de `src/ui/` agora inclui também
 * `toasts.js`, `dialogs.js`, `status.js`, `token-list.js` e
 * `events.js` (seções 11 e 12). Nenhuma outra linha mudou.
 *
 * Atualização do PR 7: acrescenta o barrel de `src/camera/`
 * (câmera e sync, seção 12b). `SYNC_CHANNEL` existe em
 * `config/constants.js` e em `camera/sync.js` com o MESMO
 * valor (`"jojo_vtt_sync_v1"`); o export explícito abaixo
 * resolve a ambiguidade do `export *` e fixa a fonte canônica:
 * `config/constants.js` (mesmo padrão do `MAX_OBJECTS`).
 *
 * Atualização do PR 9: acrescenta o barrel de `src/phone/`
 * (celular do jogador, seção 12c). Sem colisão de nomes com
 * os demais barrels.
 *
 * Atualização do PR 10: acrescenta o barrel de `src/online/`
 * (online/Firebase, seção 12e) e o seam de planos
 * (`plans.js`). Sem colisão de nomes com os demais barrels.
 *
 * Atualização do PR 12: acrescenta o barrel de `src/portal/`
 * (painel: auth, campanhas, personagens, shell, UI).
 * Sem colisão de nomes com os demais barrels.
 */

"use strict";

export * from "../config/constants.js";
export * from "../config/regions.js";
export { DIADEMA, PLAY_AREA, OLD_GRID, INITIAL_VIEW, DEFAULT_PINS } from "../config/regions/diadema.js";
export * from "./utils.js";
export * from "./rng.js";
export * from "./geo.js";
export * from "./state.js";
export * from "./store.js";
export * from "./history.js";
export * from "../map/index.js";
export * from "../entities/index.js";
export * from "../ui/index.js";
export * from "../camera/index.js";
export * from "../phone/index.js";
export * from "../online/index.js";
export * from "../portal/index.js";
// `MAX_OBJECTS` existe nos dois lugares com o MESMO valor (3.000):
// em `config/constants.js` (PR 1, só referência) e em
// `entities/specs.js` (PR 3, o valor real, onde o original o usava).
// O export explícito abaixo resolve a ambiguidade do `export *`
// e fixa a fonte canônica a partir deste PR: `entities/specs.js`.
export { MAX_OBJECTS } from "../entities/specs.js";
export { SYNC_CHANNEL } from "../config/constants.js";
