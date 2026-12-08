/**
 * Xandre — src/config/regions.js
 * PR 1 (Config + Geo + Estado + Store)
 *
 * Registro de regiões jogáveis. Por enquanto só existe "diadema".
 *
 * Como adicionar uma região nova (sem tocar em geo.js, state.js ou store.js):
 *   1. Crie `src/config/regions/<id>.js` exportando um objeto região com
 *      exatamente os mesmos campos de `DIADEMA` (id, name, cellMeters,
 *      cols, rows, west, south, playArea, oldGrid, initialView,
 *      defaultPins). Copie `diadema.js` como modelo.
 *   2. Importe-o aqui e acrescente uma linha ao `REGIONS` abaixo.
 *   3. Passe o id para `getRegion(id)` / `createGeo()` / `createState()`.
 *      O save passa a guardar o `regionId`; a migração de névoa usa
 *      `remapExplored()` do store, como já acontece hoje de 199 → 285.
 *
 * Não foi aberto mais para o sul (exigiria remapear linhas) — ver
 * PROJETO_JOJO_VTT.md §16. Essa limitação continua valendo aqui.
 */

"use strict";

import { DIADEMA } from "./regions/diadema.js";

export const REGIONS = {
  diadema: DIADEMA,
};

export const DEFAULT_REGION_ID = "diadema";

/**
 * Devolve a região pelo id. Erro claro para id desconhecido — nunca
 * cai silenciosamente para Diadema, para um save de outra região não
 * ser interpretado com a geografia errada.
 */
export function getRegion(id) {
  const region = REGIONS[id];
  if (!region) {
    throw new Error(
      `Região desconhecida: ${String(id)}. Regiões disponíveis: ${Object.keys(REGIONS).join(", ")}.`,
    );
  }
  return region;
}

export { DIADEMA };
export default REGIONS;
