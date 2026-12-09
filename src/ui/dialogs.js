/**
 * Xandre — src/ui/dialogs.js
 * PR 6 (Interface geral + Eventos — seção 11 de `mapa3d.js`)
 *
 * Diálogo genérico de confirmação, extraído VERBATIM da seção 11
 * (linhas 5158–5177): `openConfirm`. O `confirmCallback` vive no
 * runtime (PR 1, `createRuntime()`), nunca no save.
 *
 * O handler do botão `#cf-ok` vivia em `bindEvents` (seção 12,
 * linhas 5500–5506); ele veio para cá como `confirmDialogOk()`,
 * sem mudar uma linha de lógica, porque pertence a este diálogo —
 * `events.js` (PR 6) só o chama.
 *
 * Injeção (padrão dos PRs 1–5): `document` vem de `hooks`. Sem
 * documento (Node sem injeção), `openConfirm` sai sem efeito em
 * vez de lançar — mesma divergência intencional do PR 1 com
 * `saveInfoEl`. Nos testes o documento é falso e o comportamento
 * é completo, incluindo `showModal()`/`close()`.
 */

"use strict";

import { $ } from "../core/utils.js";

export function createDialogs({ runtime = {}, hooks = {} } = {}) {
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const getEl = hooks.getEl || $;

  function openConfirm({
    title,
    message,
    confirmText = "Confirmar",
    showExtra = false,
    onConfirm,
  }) {
    const titleEl = getEl("cf-title");
    const messageEl = getEl("cf-message");
    const okEl = getEl("cf-ok");
    const extraEl = getEl("cf-extra");
    const extraChk = getEl("cf-extra-chk");
    const dialog = getEl("dlg-confirm");
    if (!titleEl || !messageEl || !okEl || !extraEl || !extraChk || !dialog) return;
    titleEl.textContent = title;
    messageEl.textContent = message;
    okEl.textContent = confirmText;
    extraEl.hidden = !showExtra;
    extraChk.checked = true;
    runtime.confirmCallback = () => onConfirm(extraChk.checked);
    dialog.showModal();
  }

  /**
   * Handler do botão `#cf-ok` (original em `bindEvents`, seção 12).
   * Lê o callback, zera-o, fecha o diálogo e só então o chama.
   */
  function confirmDialogOk() {
    const cb = runtime.confirmCallback;
    runtime.confirmCallback = null;
    const dialog = getEl("dlg-confirm");
    if (dialog && typeof dialog.close === "function") dialog.close();
    if (cb) cb();
  }

  return {
    openConfirm,
    confirmDialogOk,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get confirmCallback() {
        return runtime.confirmCallback;
      },
    },
  };
}

export default createDialogs;
