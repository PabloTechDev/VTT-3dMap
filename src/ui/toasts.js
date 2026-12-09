/**
 * Xandre — src/ui/toasts.js
 * PR 6 (Interface geral + Eventos — seção 11 de `mapa3d.js`)
 *
 * `showToast`, extraído VERBATIM da seção 11 (linhas 5038–5050).
 * Tempos originais, sem arredondar: o toast some após 2.800 ms,
 * com fade de 0,25 s e remoção 260 ms depois.
 *
 * Injeção (padrão dos PRs 1–5): `document` e `setTimeout` vêm de
 * `hooks` (e, sem eles, dos globais do navegador). Em Node sem
 * injeção, `showToast` não faz nada em vez de lançar ReferenceError
 * — mesma divergência intencional do PR 1 com `saveInfoEl`.
 * O `setTimeout` injetável é o que permite testar os 2.800 ms com
 * relógio falso, sem esperar de verdade.
 */

"use strict";

import { $ } from "../core/utils.js";

/** Tempo até o toast começar a sumir (original: 2800 ms). */
export const TOAST_HIDE_MS = 2800;
/** Duração do fade de saída (original: "opacity 0.25s"). */
export const TOAST_FADE_MS = 250;
/** Tempo entre o início do fade e a remoção do nó (original: 260 ms). */
export const TOAST_REMOVE_MS = 260;

export function createToasts({ hooks = {} } = {}) {
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const getEl = hooks.getEl || $;
  const setTimeoutFn =
    hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));

  function showToast(message, variant = "") {
    const toasts = getEl("toasts");
    if (!doc || !toasts) return;
    const toast = doc.createElement("div");
    toast.className = `toast ${variant}`;
    toast.textContent = message;
    toasts.appendChild(toast);
    setTimeoutFn(() => {
      toast.style.transition = "opacity 0.25s";
      toast.style.opacity = "0";
      setTimeoutFn(() => toast.remove(), TOAST_REMOVE_MS);
    }, TOAST_HIDE_MS);
  }

  return {
    showToast,
    // Constantes re-exportadas para os testes e para o PR 7.
    TOAST_HIDE_MS,
    TOAST_FADE_MS,
    TOAST_REMOVE_MS,
  };
}

export default createToasts;
