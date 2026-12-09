/**
 * Xandre — src/entities/pins.js
 * PR 4 (Tokens + Pins)
 *
 * Pins editáveis, extraídos VERBATIM da seção 8 de
 * `mapa3d.js` (linhas 3865–4062): `buildPinMarkers`,
 * `updatePinVisibility`, `renderPinList`, `renderIconPicker`,
 * `fillPinForm`, `readPinForm`, `openPinDialog`,
 * `savePinFromForm`, `deletePinFromForm`, `startPlacing`,
 * `endPlacing`.
 *
 * O que era global virou argumento/closure de
 * `createPins({ state, geo, region, runtime, hooks })`:
 * - `state.pins` é lido e MUTADO, como no original.
 * - `pinMarkers` é o Map do `createRuntime()` (PR 1): runtime,
 *   NUNCA vai para o save. `pinDraft` também vive no runtime.
 * - `map` vem de `runtime` (PR 1) ou de `hooks.map`.
 * - `persistState` vem de `hooks.persistState` (PR 1, store).
 * - `showToast` → `hooks.notify` (PR 5, seção 11).
 * - `openConfirm` → `hooks.openConfirm` (PR 5, seção 11):
 *   sem ele, `deletePinFromForm` não abre a confirmação —
 *   documentado abaixo; em produção o PR 5 liga o diálogo
 *   real. Nos testes, injeta-se um confirm que executa o
 *   `onConfirm` na hora.
 * - `clearHoverHelpers` → `hooks.clearHoverHelpers` (PR 5,
 *   seção 9).
 * - O `document` para criar elementos: `hooks.document`
 *   (default: o `document` global quando existe); os campos
 *   do formulário passam por `hooks.getEl` (default: `$`).
 * - A criação do marcador MapLibre passa por
 *   `hooks.createMarker` (default: `maplibregl.Marker`
 *   global quando existe; sem ele, o marcador é ignorado e
 *   só a lógica roda) — mesmo padrão de `createTokens()`.
 *
 * Regras preservadas: pin de jogador só é visível se a célula
 * foi explorada e `gmOnly` for falso; `gmOnly` esconde o pin
 * dos jogadores mesmo em célula explorada; novo pin nasce no
 * centro da tela com ícone `pin`, cor `#d9ab3a`, nome vazio;
 * `readPinForm` usa `"Pin"` quando o nome vem vazio.
 *
 * PR 22 (FOV em tempo real sem rastro permanente — ver docs/PR22.md):
 * a regra acima era a do original, mas deixava um rastro permanente
 * de pins: revelada uma vez, a célula mostrava o pin para sempre,
 * mesmo depois de os jogadores andarem para longe. Na visão do
 * jogador, a visibilidade do pin passa a ser a visibilidade ATUAL
 * da célula (`isCellVisibleToPlayers`, de `map/vision-fog.js` —
 * dentro do FOV atual ou iluminada por poste; com o FOV dinâmico
 * desligado, volta a ser `explored`). Na vista do mestre nada muda.
 *
 * PR 23 (Pins vazando para o interior — ver docs/PR23.md):
 * dentro de um interior, só os pins dentro da pegada do pai
 * aparecem — pins da cidade (fora da pegada) são elementos
 * externos e não vazam para dentro, na vista do mestre nem na
 * do jogador (a regra do FOV do PR 22 continua valendo por
 * cima, na visão do jogador). O pai chega por
 * `hooks.interiorParent()` e o "estar dentro" por
 * `hooks.isInsideInterior()` (o `main.js` liga os dois); sem
 * eles, o comportamento é o de antes.
 */

"use strict";

import { $, ic, escapeHTML } from "../core/utils.js";
import { isCellVisibleToPlayers } from "../map/vision-fog.js";
import { isPointInsideParent } from "./interiors.js";
import { ICON_CHOICES } from "../config/constants.js";

export function createPins({
  state,
  geo,
  region,
  runtime = {},
  hooks = {},
} = {}) {
  if (!state || !geo) {
    throw new Error("createPins({ state, geo }): state e geo são obrigatórios.");
  }
  if (!region) {
    throw new Error("createPins({ state, geo, region }): region é obrigatória.");
  }

  const notify =
    hooks.notify || ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const getEl = hooks.getEl || $;
  const map = () => hooks.map || runtime.map || null;
  const persist = () => {
    if (typeof hooks.persistState === "function") return hooks.persistState();
  };
  const clearHoverHelpers = () => {
    if (typeof hooks.clearHoverHelpers === "function") return hooks.clearHoverHelpers();
  };
  const createMarker = hooks.createMarker || ((el, opts) => {
    if (typeof maplibregl !== "undefined" && maplibregl.Marker) {
      return new maplibregl.Marker({ element: el, anchor: opts.anchor });
    }
    return null;
  });
  const openConfirm =
    hooks.openConfirm ||
    (() => {
      // Sem o diálogo de confirmação (PR 5), a exclusão não
      // acontece sozinha: o chamador precisa confirmar. Em
      // produção o PR 5 liga o `openConfirm` real aqui.
      console.warn("[pins] openConfirm indisponível — exclusão de pin cancelada.");
    });

  function buildPinMarkers() {
    const pinMarkers = runtime.pinMarkers || new Map();
    for (const { marker } of pinMarkers.values()) marker.remove();
    pinMarkers.clear();
    const m = map();
    if (!m) return;

    for (const pin of state.pins) {
      if (!doc) continue;
      const el = doc.createElement("div");
      el.className = "pin";
      el.style.setProperty("--pc", pin.color);
      el.title = pin.desc || pin.name;
      el.innerHTML = ic(pin.icon);
      const label = doc.createElement("span");
      label.textContent = pin.name;
      el.appendChild(label);

      el.addEventListener("click", (e) => {
        e.stopPropagation();
        runtime.lastMarkerClickTime =
          typeof performance !== "undefined" ? performance.now() : Date.now();
        if (state.placing) return;
        if (state.viewMode === "gm") openPinDialog(pin);
        else notify(pin.desc ? `${pin.name}: ${pin.desc}` : pin.name);
      });

      const marker = createMarker(el, { anchor: "center" });
      if (!marker) continue;
      marker.setLngLat(pin.coords);
      if (typeof marker.addTo === "function") marker.addTo(m);
      pinMarkers.set(pin.id, { marker, el });
    }
    updatePinVisibility();
  }

  function updatePinVisibility() {
    const pinMarkers = runtime.pinMarkers || new Map();
    // PR 22: na visão do jogador, o pin só aparece se a célula dele
    // está visível AGORA (dentro do FOV atual ou iluminada por poste)
    // — antes, bastava estar em `explored` e o pin ficava visível
    // para sempre, mesmo depois de os jogadores irem embora.
    // PR 23: dentro de um interior, só os pins dentro da pegada do
    // pai aparecem — um pin da cidade é um elemento externo e não
    // vaza para dentro (vale nas duas vistas; na do jogador, o FOV
    // continua valendo por cima). Sem o pai (fiação incompleta), o
    // isolamento manda e nenhum pin aparece lá dentro.
    const poleLit = runtime.poleLit || null;
    const insideInterior =
      typeof hooks.isInsideInterior === "function" && hooks.isInsideInterior();
    const interiorParent =
      insideInterior && typeof hooks.interiorParent === "function"
        ? hooks.interiorParent()
        : null;
    for (const pin of state.pins) {
      const entry = pinMarkers.get(pin.id);
      if (!entry) continue;
      let visible = state.showPins;
      if (visible && insideInterior) {
        visible =
          !!interiorParent &&
          isPointInsideParent(interiorParent, pin.coords[0], pin.coords[1]);
      }
      if (visible && state.viewMode === "player") {
        const cell = geo.lngLatToCell(pin.coords[0], pin.coords[1]);
        visible =
          !pin.gmOnly &&
          !!cell &&
          isCellVisibleToPlayers(state, geo, cell.col, cell.row, poleLit);
      }
      entry.el.style.display = visible ? "flex" : "none";
    }
  }

  function renderPinList() {
    const box = getEl("pin-list");
    const countEl = getEl("pin-count");
    if (countEl) {
      countEl.textContent = state.pins.length ? String(state.pins.length) : "";
    }
    if (!box) return;
    if (!state.pins.length) {
      box.innerHTML =
        '<div class="empty">Nenhum pin. Crie o primeiro acima.</div>';
      return;
    }
    box.innerHTML = state.pins
      .map(
        (p) => `
      <div class="item" data-pin="${escapeHTML(p.id)}" style="--c:${p.color}">
        <div class="avatar pin-av">${ic(p.icon)}</div>
        <div class="meta">
          <div class="name">${escapeHTML(p.name)}${p.gmOnly ? '<span class="tag">Mestre</span>' : ""}</div>
          <div class="sub">${escapeHTML(p.desc || "Sem descrição")}</div>
        </div>
        <div class="acts">
          <button type="button" data-act="focus" title="Ir até o pin" aria-label="Ir até o pin">${ic("target")}</button>
          <button type="button" data-act="edit" title="Editar pin" aria-label="Editar pin">${ic("edit")}</button>
        </div>
      </div>`,
      )
      .join("");
  }

  function renderIconPicker() {
    const box = getEl("pn-icons");
    if (!box) return;
    box.innerHTML = ICON_CHOICES.map(
      (name) => `
      <label title="${name}">
        <input type="radio" name="pn-icon" value="${name}" />
        <span class="opt">${ic(name)}</span>
      </label>`,
    ).join("");
  }

  function fillPinForm() {
    const draft = runtime.pinDraft || { id: null, name: "", desc: "", icon: "pin", color: "#d9ab3a", gmOnly: false };
    const title = getEl("pin-dlg-title");
    if (title) title.textContent = draft.id ? "Editar pin" : "Novo pin";
    const setVal = (id, value) => {
      const el = getEl(id);
      if (el) el.value = value;
    };
    const setChecked = (id, value) => {
      const el = getEl(id);
      if (el) el.checked = value;
    };
    setVal("pn-name", draft.name);
    setVal("pn-desc", draft.desc);
    setVal("pn-color", draft.color);
    setChecked("pn-gm", draft.gmOnly);
    const radio =
      doc && typeof doc.querySelector === "function"
        ? doc.querySelector(`input[name="pn-icon"][value="${draft.icon}"]`)
        : null;
    if (radio) radio.checked = true;
    const delBtn = getEl("btn-pin-delete");
    if (delBtn) delBtn.hidden = !draft.id;
  }

  function readPinForm() {
    const draft = runtime.pinDraft || { id: null, name: "", desc: "", icon: "pin", color: "#d9ab3a", gmOnly: false };
    const chosen =
      doc && typeof doc.querySelector === "function"
        ? doc.querySelector('input[name="pn-icon"]:checked')
        : null;
    const val = (id) => {
      const el = getEl(id);
      return el ? el.value : "";
    };
    const checked = (id) => {
      const el = getEl(id);
      return el ? !!el.checked : false;
    };
    draft.name = val("pn-name").trim() || "Pin";
    draft.desc = val("pn-desc").trim();
    draft.color = val("pn-color") || "#d9ab3a";
    draft.gmOnly = checked("pn-gm");
    draft.icon = chosen ? chosen.value : "pin";
    runtime.pinDraft = draft;
    return draft;
  }

  function openPinDialog(pin = null) {
    if (pin) {
      runtime.pinDraft = {
        id: pin.id,
        name: pin.name,
        desc: pin.desc,
        icon: pin.icon,
        color: pin.color,
        coords: [...pin.coords],
        gmOnly: pin.gmOnly,
      };
    } else {
      const m = map();
      const c = m
        ? m.getCenter()
        : { lng: region.initialView.center[0], lat: region.initialView.center[1] };
      runtime.pinDraft = {
        id: null,
        name: "",
        desc: "",
        icon: "pin",
        color: "#d9ab3a",
        coords: geo.clampLngLat(c.lng, c.lat),
        gmOnly: false,
      };
    }
    fillPinForm();
    const dlg = getEl("dlg-pin");
    if (dlg && typeof dlg.showModal === "function") dlg.showModal();
    const nameEl = getEl("pn-name");
    if (nameEl && typeof nameEl.focus === "function") nameEl.focus();
  }

  function savePinFromForm() {
    readPinForm();
    const draft = runtime.pinDraft;
    if (draft.id) {
      const pin = state.pins.find((p) => p.id === draft.id);
      if (pin)
        Object.assign(pin, {
          name: draft.name,
          desc: draft.desc,
          icon: draft.icon,
          color: draft.color,
          coords: draft.coords,
          gmOnly: draft.gmOnly,
        });
    } else {
      state.pins.push({ ...draft, id: `pin-${Date.now().toString(36)}` });
    }
    const dlg = getEl("dlg-pin");
    if (dlg && typeof dlg.close === "function") dlg.close();
    buildPinMarkers();
    renderPinList();
    persist();
    notify(`Pin "${draft.name}" salvo.`, "ok");
  }

  function deletePinFromForm() {
    const draft = runtime.pinDraft || {};
    const pin = state.pins.find((p) => p.id === draft.id);
    if (!pin) return;
    const dlg = getEl("dlg-pin");
    if (dlg && typeof dlg.close === "function") dlg.close();
    openConfirm({
      title: "Excluir pin",
      message: `Remover "${pin.name}" do mapa?`,
      confirmText: "Excluir",
      onConfirm: () => {
        state.pins = state.pins.filter((p) => p.id !== pin.id);
        buildPinMarkers();
        renderPinList();
        persist();
        notify(`Pin "${pin.name}" removido.`, "warn");
      },
    });
  }

  function startPlacing() {
    readPinForm();
    const dlg = getEl("dlg-pin");
    if (dlg && typeof dlg.close === "function") dlg.close();
    state.placing = true;
    const mapEl = getEl("map");
    if (mapEl && mapEl.classList) mapEl.classList.add("cursor-place");
    const text = getEl("placing-text");
    if (text) {
      text.textContent = `Clique no mapa para posicionar "${runtime.pinDraft.name}".`;
    }
    const banner = getEl("placing-banner");
    if (banner) banner.hidden = false;
    clearHoverHelpers();
  }

  function endPlacing(coords) {
    state.placing = false;
    const mapEl = getEl("map");
    if (mapEl && mapEl.classList) mapEl.classList.remove("cursor-place");
    const banner = getEl("placing-banner");
    if (banner) banner.hidden = true;
    if (coords) runtime.pinDraft.coords = geo.clampLngLat(coords.lng, coords.lat);
    fillPinForm();
    const dlg = getEl("dlg-pin");
    if (dlg && typeof dlg.showModal === "function") dlg.showModal();
  }

  return {
    buildPinMarkers,
    updatePinVisibility,
    renderPinList,
    renderIconPicker,
    fillPinForm,
    readPinForm,
    openPinDialog,
    savePinFromForm,
    deletePinFromForm,
    startPlacing,
    endPlacing,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get pinMarkers() {
        return runtime.pinMarkers;
      },
      get pinDraft() {
        return runtime.pinDraft;
      },
    },
  };
}

export default createPins;
