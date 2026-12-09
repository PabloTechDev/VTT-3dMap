/**
 * Xandre — src/portal/ui.js
 * PR 12 (Painel / portal — index.html + portal.css + portal.js)
 *
 * UI genérica do portal, extraída VERBATIM de `portal.js`:
 * `toast` (aviso de 3800 ms) e `openForm` (modal de formulário
 * genérico que devolve uma Promise com os valores ou `null`
 * quando cancelado), mais o `esc` de HTML do original.
 *
 * Sem dependência do Firebase e sem dependência dos outros
 * módulos do portal: `createPortalUI` só precisa do documento
 * (`document`, `getEl`) e do relógio (`setTimeout`). Sem
 * documento, as funções saem sem efeito (mesma divergência
 * intencional do PR 1) — nunca lançam.
 *
 * PR 13 (identidade visual do XPRPG): o modal ganha a
 * entrada de mola do XPRPG — ao abrir, tira o `hidden` e
 * adiciona a classe `.open` no próximo tick (o CSS anima
 * `opacity` e `translateY`); ao fechar, remove `.open` e
 * esconde na hora (sem animação de saída, para o `hidden`
 * continuar síncrono como nos testes e no original).
 */

"use strict";

/** Escape de HTML do `portal.js` original (escapa também `'`). */
export const esc = (s) =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function createPortalUI({ document: doc = null, getEl = null, setTimeout: setTimeoutFn = null } = {}) {
  const get = getEl || (doc ? (id) => doc.getElementById(id) : () => null);
  const later =
    setTimeoutFn || ((fn, ms) => setTimeout(fn, ms));

  // ---------- avisos ----------
  function toast(msg, kind) {
    const box = get("toasts");
    if (!box || !doc) return;
    const t = doc.createElement("div");
    t.className = `toast ${kind || ""}`;
    t.textContent = msg;
    box.appendChild(t);
    later(() => t.remove(), 3800);
  }

  // ---------- modal de formulário genérico ----------
  /** fields: [{name,label,placeholder,value,maxlength,upper}] → Promise com {name:valor} ou null (cancelado). */
  function openForm({ title, sub, fields = [], confirm = "Confirmar", validate }) {
    return new Promise((resolve) => {
      const modal = get("modal-form"),
        form = get("form-box"),
        err = get("form-err");
      if (!modal || !form || !err) {
        resolve(null);
        return;
      }
      get("form-title").textContent = title;
      get("form-sub").textContent = sub || "";
      get("form-sub").hidden = !sub;
      get("form-ok").textContent = confirm;
      err.textContent = "";
      get("form-fields").innerHTML = fields
        .map(
          (f) =>
            `<label>${esc(f.label)}<input name="${esc(f.name)}" type="text" maxlength="${f.maxlength || 40}" placeholder="${esc(f.placeholder || "")}" value="${esc(f.value || "")}" ${f.upper ? 'style="text-transform:uppercase"' : ""} /></label>`,
        )
        .join("");
      modal.hidden = false;
      // Entrada de mola (PR 13): a classe `.open` no próximo
      // tick deixa o CSS animar opacity/translateY.
      later(() => modal.classList.add("open"), 0);
      const first = form.querySelector("input");
      if (first) later(() => first.focus(), 30);
      const done = (val) => {
        modal.classList.remove("open");
        modal.hidden = true;
        form.removeEventListener("submit", onSubmit);
        modal.removeEventListener("click", onClick);
        if (doc) doc.removeEventListener("keydown", onKey);
        resolve(val);
      };
      const onSubmit = (e) => {
        e.preventDefault();
        const out = {};
        fields.forEach((f) => {
          let v = String(form.elements[f.name].value || "").trim();
          if (f.upper) v = v.toUpperCase();
          out[f.name] = v;
        });
        const bad = validate ? validate(out) : "";
        if (bad) {
          err.textContent = bad;
          return;
        }
        done(out);
      };
      const onClick = (e) => {
        if (e.target === modal || e.target.closest("[data-close]")) done(null);
      };
      const onKey = (e) => {
        if (e.key === "Escape") done(null);
      };
      form.addEventListener("submit", onSubmit);
      modal.addEventListener("click", onClick);
      if (doc) doc.addEventListener("keydown", onKey);
    });
  }

  return { toast, openForm, esc };
}
