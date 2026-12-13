/**
 * Xandre — src/online/index.js
 * PR 10 (Online/Firebase — seção 12e de `mapa3d.js`)
 *
 * Barrel do online: `createCloud` (todo o estado e as funções
 * da seção 12e), as constantes `ONLINE_KEY`, `ROOM_KEY`,
 * `RTC_CFG`, `AUTH_ERR` e os tempos originais, os puros
 * `authMsg`, `chatId`, `safeKey`, `randomCode`, e o seam de
 * planos `canUse`/`PLANS`/`planOf` (liberado por enquanto,
 * sem uso — ver `plans.js`).
 */

"use strict";

export {
  createCloud,
  ONLINE_KEY,
  ROOM_KEY,
  RTC_CFG,
  AUTH_ERR,
  authMsg,
  chatId,
  safeKey,
  randomCode,
  CLOUD_THROTTLE_STATE_MS,
  CLOUD_THROTTLE_CAM_MS,
  CLOUD_THROTTLE_CARS_MS,
  CLOUD_THROTTLE_IMAGES_MS,
  CLOUD_THROTTLE_BATTERY_MS,
  CALL_RING_TIMEOUT_MS,
} from "./cloud.js";
export { canUse, planOf, PLANS } from "./plans.js";
export { decideMasterAccess } from "./master-gate.js";
