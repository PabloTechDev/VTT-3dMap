/**
 * Xandre — src/portal/index.js
 * PR 12 (Painel / portal — index.html + portal.css + portal.js)
 *
 * Barrel: re-exporta Auth + Campanhas + Personagens + Shell
 * + UI + main do portal para o `core/index.js` e para quem
 * quiser importar o painel inteiro. Importar daqui é o mesmo
 * que importar de cada módulo — não há lógica nova neste
 * arquivo.
 */

"use strict";

export * from "./ui.js";
export * from "./auth.js";
export * from "./campaigns.js";
export * from "./characters.js";
export * from "./shell.js";
export * from "./animations.js";
export * from "./main.js";
