/**
 * Xandre — src/ui/events.js
 * PR 6 (Interface geral + Eventos — seção 12 de `mapa3d.js`)
 *
 * `bindEvents`, extraído VERBATIM da seção 12 (linhas 5181–5546).
 * Cada handler foi transcrito, sem deixar nenhum para trás e sem
 * inventar atalhos — a lista completa está em `docs/PR6.md`.
 *
 * Para poder testar sem navegador, os corpos dos handlers de
 * teclado, exportar e importar também são exportados como
 * `handleKeyDown`, `exportSave` e `importSaveFile`; `bindEvents`
 * só os liga aos elementos, como no original.
 *
 * Hooks lidos a cada chamada (padrão dos PRs 1–5):
 * - Módulos já migrados, passados na factory: `chrome` (PR 6,
 *   `status.js`), `dialogs` (PR 6), `tokens`/`pins` (PR 4),
 *   `vehicles` (PR 3, `driveKey`/`groupMoveBy`), `build` (PR 5,
 *   `bindBuildEvents`/`handleBuildKey`), `initiative` (PR 5),
 *   `wind` (PR 5, `applyMapLight`), `fog` (PR 2), `store`
 *   (PR 1, `persistState`/`buildSavePayload`/`applyPayload`),
 *   `drawings` (PR 3, `afterPayloadBuild`). Sem o módulo, o
 *   hook de mesmo nome em `hooks` é usado; sem nenhum dos dois,
 *   a ação vira no-op.
 * - `bindCamEvents` (seção 12b), `bindVisionFogEvents` e
 *   `syncVisionFogUI`/`drawVisionFogSoon` (seção 12d) e
 *   `bindOnlineEvents` (seção 12e): ainda não migradas — hooks
 *   no-op até os PRs que as trouxerem (PR 7 e seguintes).
 * - `map`: `hooks.map` ou `runtime.map`. `document`/`window`:
 *   `hooks.document`/`hooks.window` ou os globais.
 * - `FileReader`, `Blob`, `createObjectURL`/`revokeObjectURL`:
 *   `hooks.*` ou os globais do navegador/Node.
 *
 * PR 15 (Frente B — drawer mobile): `bindEvents` passa a ligar o
 * fechamento do drawer — botão `#btn-sidebar-close`, toque no scrim
 * `#sb-scrim` e deslize para a esquerda na sidebar — e `handleKeyDown`
 * fecha a sidebar com Escape em tela estreita. Nada muda no desktop
 * nem nos fluxos existentes; os ids novos vivem no `mapa3d.html`.
 *
 * PR 24 (Desfazer Ctrl+Z): `handleKeyDown` passa a tratar
 * Ctrl+Z (desfazer), Ctrl+Shift+Z e Ctrl+Y (refazer) — a última
 * ação, seja movimento de token ou de estrutura (`history.js`).
 * O atalho fica DEPOIS da guarda de input/textarea/select, então
 * o Ctrl+Z dentro de um campo continua sendo do navegador, e
 * ANTES do WASD/dirigir, para nunca mover um token junto. Na
 * aba dos jogadores não há `bindEvents` (`bootstrapPlayers`,
 * `main.js`), então lá não há Ctrl+Z — jogador não edita o mapa.
 */

"use strict";

import { $ } from "../core/utils.js";
import { INITIAL_VIEW } from "../config/regions/diadema.js";
import {
  MAP_COLOR_KEYS,
  MAP_PALETTES,
  DEFAULT_MAP_COLORS,
  paletteById,
  resolveMapColors,
} from "../map/palette.js";

export function createEvents({
  state,
  geo,
  region,
  runtime = {},
  store = null,
  fog = null,
  tokens = null,
  pins = null,
  vehicles = null,
  build = null,
  gizmo = null,
  initiative = null,
  wind = null,
  chrome = null,
  dialogs = null,
  drawings = null,
  hooks = {},
} = {}) {
  if (!state || !geo) {
    throw new Error("createEvents({ state, geo }): state e geo são obrigatórios.");
  }

  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const win =
    hooks.window !== undefined
      ? hooks.window
      : typeof window !== "undefined"
        ? window
        : null;
  const getEl = hooks.getEl || $;
  const map = () => hooks.map || runtime.map || null;
  const bounds = geo.bounds;
  const initialView = (region && region.initialView) || INITIAL_VIEW;

  // --- resolvers (lidos a cada chamada) ------------------------------------
  const notify =
    hooks.notify || ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const persist = () => {
    if (store && typeof store.persistState === "function") return store.persistState();
    if (typeof hooks.persistState === "function") return hooks.persistState();
  };
  const persistSoon = () => {
    if (store && typeof store.persistSoon === "function") return store.persistSoon();
    if (typeof hooks.persistSoon === "function") return hooks.persistSoon();
  };
  const buildSavePayload = () => {
    if (store && typeof store.buildSavePayload === "function")
      return store.buildSavePayload();
    if (typeof hooks.buildSavePayload === "function") return hooks.buildSavePayload();
    return null;
  };
  const applyPayload = (parsed) => {
    if (store && typeof store.applyPayload === "function") return store.applyPayload(parsed);
    if (typeof hooks.applyPayload === "function") return hooks.applyPayload(parsed);
    throw new Error("applyPayload indisponível — store não ligado (PR 1).");
  };
  const applyToolUI = () => {
    if (chrome && typeof chrome.applyToolUI === "function") return chrome.applyToolUI();
    if (typeof hooks.applyToolUI === "function") return hooks.applyToolUI();
  };
  const applyViewModeUI = () => {
    if (chrome && typeof chrome.applyViewModeUI === "function")
      return chrome.applyViewModeUI();
    if (typeof hooks.applyViewModeUI === "function") return hooks.applyViewModeUI();
  };
  const applyLayersUI = () => {
    if (chrome && typeof chrome.applyLayersUI === "function")
      return chrome.applyLayersUI();
    if (typeof hooks.applyLayersUI === "function") return hooks.applyLayersUI();
  };
  const applySidebarUI = () => {
    if (chrome && typeof chrome.applySidebarUI === "function")
      return chrome.applySidebarUI();
    if (typeof hooks.applySidebarUI === "function") return hooks.applySidebarUI();
  };
  // PR 15 (Frente B — drawer mobile): fechar a sidebar (botão de
  // fechar, scrim, deslize, Escape) só muda o estado e reaplica a UI,
  // igual ao toggle do `#btn-sidebar`.
  const closeSidebar = () => {
    if (!state.sidebarOpen) return;
    state.sidebarOpen = false;
    applySidebarUI();
  };
  // Estreito = o mesmo corte do `state.js` (sidebar nasce fechada
  // abaixo de 768px). Sem largura conhecida (testes sem window),
  // responde "não estreito" para não mudar o comportamento antigo.
  const isNarrowViewport = () => {
    const w =
      win && typeof win.innerWidth === "number"
        ? win.innerWidth
        : typeof window !== "undefined" && typeof window.innerWidth === "number"
          ? window.innerWidth
          : null;
    return w !== null && w < 768;
  };
  const applyMapLight = () => {
    if (wind && typeof wind.applyMapLight === "function") return wind.applyMapLight();
    if (typeof hooks.applyMapLight === "function") return hooks.applyMapLight();
  };
  const applyMapPalette = () => {
    if (typeof hooks.applyMapPalette === "function") return hooks.applyMapPalette();
  };
  // PR 46 — editor de cores + paletas bizarras ("Mapa e
  // iluminação"): os campos/botões nascem da fonte única
  // (`palette.js`), então uma cor/preset novo aparece sozinho.
  function syncMapColorUI() {
    const colors = resolveMapColors(state);
    for (const [key] of MAP_COLOR_KEYS) {
      const el = getEl(`map-color-${key}`);
      if (el && (!doc || doc.activeElement !== el)) el.value = colors[key];
    }
    if (doc) {
      doc.querySelectorAll("[data-map-palette]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.mapPalette === state.mapPalette)),
      );
    }
  }
  function bindMapColorEvents() {
    const fields = getEl("map-color-fields");
    if (fields && !fields.children.length) {
      fields.innerHTML = MAP_COLOR_KEYS.map(
        ([key, label]) =>
          `<label class="map-color-field"><span>${label}</span><input id="map-color-${key}" type="color" data-map-color="${key}" /></label>`,
      ).join("");
      fields.querySelectorAll("[data-map-color]").forEach((input) =>
        input.addEventListener("input", () => {
          state.mapColors = { ...resolveMapColors(state), [input.dataset.mapColor]: input.value };
          state.mapPalette = "custom";
          applyMapPalette();
          applyMapLight();
          syncMapColorUI();
          persistSoon();
        }),
      );
    }
    const buttons = getEl("map-palette-buttons");
    if (buttons && !buttons.children.length) {
      buttons.innerHTML = MAP_PALETTES.map(
        (p) =>
          `<button class="btn palette-btn" type="button" data-map-palette="${p.id}" aria-pressed="false"><span class="palette-swatches">${["grass", "water", "avenue", "building"]
            .map((k) => `<i style="background:${p.colors[k]}"></i>`)
            .join("")}</span>${p.label}</button>`,
      ).join("");
      buttons.querySelectorAll("[data-map-palette]").forEach((b) =>
        b.addEventListener("click", () => {
          const preset = paletteById(b.dataset.mapPalette);
          if (!preset) return;
          state.mapPalette = preset.id;
          state.mapColors = { ...preset.colors };
          applyMapPalette();
          applyMapLight();
          syncMapColorUI();
          persist();
          notify(`Paleta aplicada: ${preset.label}.`, "ok");
        }),
      );
    }
    const reset = getEl("btn-map-colors-reset");
    if (reset && !reset.dataset.bound) {
      reset.dataset.bound = "1";
      reset.addEventListener("click", () => {
        state.mapPalette = "normal";
        state.mapColors = { ...DEFAULT_MAP_COLORS };
        applyMapPalette();
        applyMapLight();
        syncMapColorUI();
        persist();
      });
    }
    syncMapColorUI();
  }
  const drawVisionFogSoon = () => {
    if (typeof hooks.drawVisionFogSoon === "function") return hooks.drawVisionFogSoon();
  };
  const refreshFog = () => {
    if (fog && typeof fog.refreshFog === "function") return fog.refreshFog();
    if (typeof hooks.refreshFog === "function") return hooks.refreshFog();
  };
  const revealAroundPlayers = () => {
    if (fog && typeof fog.revealAroundPlayers === "function")
      return fog.revealAroundPlayers();
    if (typeof hooks.revealAroundPlayers === "function")
      return hooks.revealAroundPlayers();
  };
  const syncTokenMarkers = () => {
    if (tokens && typeof tokens.syncTokenMarkers === "function")
      return tokens.syncTokenMarkers();
    if (typeof hooks.syncTokenMarkers === "function") return hooks.syncTokenMarkers();
  };
  const buildPinMarkers = () => {
    if (pins && typeof pins.buildPinMarkers === "function") return pins.buildPinMarkers();
    if (typeof hooks.buildPinMarkers === "function") return hooks.buildPinMarkers();
  };
  const renderPinList = () => {
    if (pins && typeof pins.renderPinList === "function") return pins.renderPinList();
    if (typeof hooks.renderPinList === "function") return hooks.renderPinList();
  };
  const afterPayloadBuild = () => {
    if (drawings && typeof drawings.afterPayloadBuild === "function")
      return drawings.afterPayloadBuild();
    if (typeof hooks.afterPayloadBuild === "function") return hooks.afterPayloadBuild();
  };
  const openConfirm = (opts) => {
    if (dialogs && typeof dialogs.openConfirm === "function")
      return dialogs.openConfirm(opts);
    if (typeof hooks.openConfirm === "function") return hooks.openConfirm(opts);
  };
  const confirmDialogOk = () => {
    if (dialogs && typeof dialogs.confirmDialogOk === "function")
      return dialogs.confirmDialogOk();
    if (typeof hooks.confirmDialogOk === "function") return hooks.confirmDialogOk();
  };
  const toggleTracker = (show) => {
    if (initiative && typeof initiative.toggleTracker === "function")
      return initiative.toggleTracker(show);
    if (typeof hooks.toggleTracker === "function") return hooks.toggleTracker(show);
  };
  const renderInitiative = () => {
    if (initiative && typeof initiative.renderInitiative === "function")
      return initiative.renderInitiative();
    if (typeof hooks.renderInitiative === "function") return hooks.renderInitiative();
  };
  const selectInitiativeToken = () => {
    if (initiative && typeof initiative.selectInitiativeToken === "function")
      return initiative.selectInitiativeToken();
    if (typeof hooks.selectInitiativeToken === "function")
      return hooks.selectInitiativeToken();
  };
  const undoMove = () => {
    if (tokens && typeof tokens.undoMove === "function") return tokens.undoMove();
    if (typeof hooks.undoMove === "function") return hooks.undoMove();
  };
  const redoMove = () => {
    if (tokens && typeof tokens.redoMove === "function") return tokens.redoMove();
    if (typeof hooks.redoMove === "function") return hooks.redoMove();
  };
  const handleBuildKey = (e) => {
    if (build && typeof build.handleBuildKey === "function")
      return build.handleBuildKey(e);
    if (typeof hooks.handleBuildKey === "function") return hooks.handleBuildKey(e);
    return false;
  };
  const driveKey = (e) => {
    if (vehicles && typeof vehicles.driveKey === "function")
      return vehicles.driveKey(e);
    if (typeof hooks.driveKey === "function") return hooks.driveKey(e);
    return false;
  };
  const getSelectedTokens = () => {
    if (vehicles && typeof vehicles.getSelectedTokens === "function")
      return vehicles.getSelectedTokens();
    if (typeof hooks.getSelectedTokens === "function") return hooks.getSelectedTokens();
    return state.selectedTokenIds
      .map((id) => state.tokens.find((t) => t.id === id))
      .filter(Boolean);
  };
  const groupMoveBy = (tokensList, dc, dr) => {
    if (vehicles && typeof vehicles.groupMoveBy === "function")
      return vehicles.groupMoveBy(tokensList, dc, dr);
    if (typeof hooks.groupMoveBy === "function")
      return hooks.groupMoveBy(tokensList, dc, dr);
  };
  const bindBuildEvents = () => {
    if (build && typeof build.bindBuildEvents === "function")
      return build.bindBuildEvents();
    if (typeof hooks.bindBuildEvents === "function") return hooks.bindBuildEvents();
  };
  // Seções 12b / 12d / 12e — ainda não migradas; hooks no-op.
  const bindCamEvents = () => {
    if (typeof hooks.bindCamEvents === "function") return hooks.bindCamEvents();
  };
  const bindVisionFogEvents = () => {
    if (typeof hooks.bindVisionFogEvents === "function")
      return hooks.bindVisionFogEvents();
  };
  const bindOnlineEvents = () => {
    if (typeof hooks.bindOnlineEvents === "function") return hooks.bindOnlineEvents();
  };

  // --- exportar / importar save (corpos extraídos de bindEvents) -----------

  function exportSave() {
    try {
      const BlobCtor =
        hooks.Blob || (typeof Blob !== "undefined" ? Blob : null);
      if (!BlobCtor) throw new Error("Blob indisponível.");
      const blob = new BlobCtor([JSON.stringify(buildSavePayload(), null, 2)], {
        type: "application/json",
      });
      const createURL =
        hooks.createObjectURL ||
        ((b) => URL.createObjectURL(b));
      const revokeURL =
        hooks.revokeObjectURL ||
        ((u) => URL.revokeObjectURL(u));
      const url = createURL(blob);
      const a = doc.createElement("a");
      a.href = url;
      a.download = `jojo-vtt-save-${new Date().toISOString().slice(0, 10)}.json`;
      doc.body.appendChild(a);
      a.click();
      a.remove();
      revokeURL(url);
      notify("Save exportado.", "ok");
    } catch (err) {
      notify("Erro ao exportar o save.", "warn");
    }
  }

  function importSaveFile(file) {
    if (!file) return;
    const Reader =
      hooks.FileReader || (typeof FileReader !== "undefined" ? FileReader : null);
    if (!Reader) {
      // PR 16: antes, a mensagem genérica de "inválido ou corrompido"
      // aparecia até quando o problema era só a falta do FileReader.
      notify("Não consegui ler arquivos .json neste navegador.", "warn");
      return;
    }
    const reader = new Reader();
    // PR 16: sem isto, uma falha de leitura não dava nenhum feedback.
    reader.onerror = () => {
      notify("Não consegui ler o arquivo .json.", "warn");
    };
    reader.onload = () => {
      try {
        const migrated = applyPayload(JSON.parse(String(reader.result)));
        applyViewModeUI();
        applyLayersUI();
        applyToolUI();
        applyMapPalette();
        applyMapLight();
        syncMapColorUI();
        refreshFog();
        syncTokenMarkers();
        buildPinMarkers();
        renderPinList();
        afterPayloadBuild();
        persist();
        notify(
          migrated
            ? "Save antigo importado e convertido para o grid de 15 m."
            : "Save importado.",
          "ok",
        );
      } catch (err) {
        if (typeof console !== "undefined" && console.warn) console.warn(err);
        // PR 16: o erro genérico escondia a causa real (foi assim que o
        // bug do PR 16 passou despercebido: a mensagem era sempre a mesma,
        // importasse o que importasse). Mostra o motivo de verdade.
        notify(
          `Importação falhou: ${err && err.message ? err.message : "arquivo .json inválido ou corrompido."}`,
          "warn",
        );
      }
    };
    reader.readAsText(file);
  }

  // --- teclado global (corpo extraído de bindEvents) ------------------------

  function handleKeyDown(e) {
    if (doc && doc.querySelector("dialog[open]")) return;
    if (e.key === "Escape" && state.placing) {
      if (pins && typeof pins.endPlacing === "function") pins.endPlacing(null);
      else if (typeof hooks.endPlacing === "function") hooks.endPlacing(null);
      return;
    }
    // PR 15 (Frente B): em tela estreita, Escape fecha o drawer (o
    // Tab continua sendo o atalho de abrir/fechar em qualquer tela).
    if (e.key === "Escape" && state.sidebarOpen && isNarrowViewport()) {
      closeSidebar();
      return;
    }

    const tag = doc && doc.activeElement ? doc.activeElement.tagName : "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    // PR 46: campo editável (contentEditable) também é texto —
    // Espaço/WASD ali dentro são do texto, não do mapa.
    if (doc && doc.activeElement && doc.activeElement.isContentEditable) return;

    if (handleBuildKey(e)) return;

    // PR 24: Ctrl+Z desfaz, Ctrl+Shift+Z / Ctrl+Y refaz — a última
    // ação, seja movimento de token ou de estrutura (`history.js`).
    // Só chega aqui fora de input/textarea/select (a guarda acima
    // devolve o Ctrl+Z ao navegador nesses campos) e sem diálogo
    // aberto. Funciona sem nada selecionado e antes do WASD, para
    // o Ctrl+Z nunca mover um token junto.
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && key === "z") {
      e.preventDefault();
      if (e.shiftKey) redoMove();
      else undoMove();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && key === "y") {
      e.preventDefault();
      redoMove();
      return;
    }

    if (driveKey(e)) return; // carro selecionado: WASD dirige

    const sel = getSelectedTokens();
    if (!sel.length) return;
    let dCol = 0,
      dRow = 0;
    if (key === "arrowup" || key === "w") dRow = 1;
    else if (key === "arrowdown" || key === "s") dRow = -1;
    else if (key === "arrowleft" || key === "a") dCol = -1;
    else if (key === "arrowright" || key === "d") dCol = 1;
    else return;
    e.preventDefault();
    const outside = sel.filter((t) => !t.inCar && !t.inPortal);
    if (!outside.length) {
      // PR 31: ocupante do portal não anda com as setas — sai
      // pelo mesmo gesto do carro (clique fora do portal).
      notify(
        sel.some((t) => t.inPortal)
          ? "Esse token está no portal: clique no mapa, fora do portal, para sair."
          : "Esse token está no carro: clique no mapa, fora do carro, para sair.",
        "warn",
      );
      return;
    }
    groupMoveBy(outside, dCol, dRow);
  }

  // --- bindEvents (seção 12, verbatim na ordem original) --------------------

  function bindEvents() {
    // Sem documento não há o que ligar (Node sem injeção): sai sem
    // efeito em vez de lançar — mesma divergência intencional do PR 1.
    if (!doc) return;
    getEl("btn-sidebar").addEventListener("click", () => {
      state.sidebarOpen = !state.sidebarOpen;
      applySidebarUI();
    });
    // PR 15 (Frente B — drawer mobile): fechar por botão, por toque
    // fora (scrim) e por deslize para a esquerda na sidebar. Só vale
    // em tela estreita; no desktop o botão de fechar nem aparece (CSS)
    // e o scrim nunca recebe clique (pointer-events: none).
    getEl("btn-sidebar-close").addEventListener("click", closeSidebar);
    getEl("sb-scrim").addEventListener("click", closeSidebar);
    const sidebarEl = getEl("sidebar");
    if (sidebarEl && typeof sidebarEl.addEventListener === "function") {
      let swipeX = null;
      sidebarEl.addEventListener("touchstart", (e) => {
        swipeX =
          e && e.touches && e.touches[0] ? e.touches[0].clientX : null;
      });
      sidebarEl.addEventListener("touchend", (e) => {
        if (swipeX === null || !isNarrowViewport()) {
          swipeX = null;
          return;
        }
        const endX =
          e && e.changedTouches && e.changedTouches[0]
            ? e.changedTouches[0].clientX
            : null;
        if (endX !== null && swipeX - endX >= 60) closeSidebar();
        swipeX = null;
      });
    }
    getEl("minimap").addEventListener("click", (e) => {
      const m = map();
      if (!m) return;
      const r = e.currentTarget.getBoundingClientRect(),
        lng =
          bounds.west +
          ((e.clientX - r.left) / r.width) * (bounds.east - bounds.west),
        lat =
          bounds.south +
          ((e.clientY - r.top) / r.height) * (bounds.north - bounds.south);
      m.easeTo({ center: [lng, lat], duration: 550 });
    });

    getEl("chk-wind").addEventListener("change", (e) => {
      state.wind = e.target.checked;
      persist();
    });
    getEl("chk-shadows").addEventListener("change", (e) => {
      state.shadows = e.target.checked;
      applyMapLight();
      persist();
    });
    getEl("chk-map-labels").addEventListener("change", (e) => {
      state.showMapLabels = e.target.checked;
      applyMapLight();
      persist();
    });
    doc.querySelectorAll(".light-preset").forEach((b) =>
      b.addEventListener("click", () => {
        state.lightPreset = b.dataset.light;
        applyMapLight();
        drawVisionFogSoon();
        // PR 22: o horário muda o alcance do FOV (dia 300 m / noite
        // 60 m), então o DADO da névoa de exploração na visão do
        // jogador muda junto — sem isto, o círculo visível só
        // mudaria na névoa de visão (quando ligada) e o próximo
        // movimento de token.
        refreshFog();
        persist();
      }),
    );
    // PR 56 — tempo do mapa: só o mestre controla; persiste em
    // settings e sincroniza para os jogadores pelo broadcast.
    doc.querySelectorAll("[data-weather]").forEach((b) =>
      b.addEventListener("click", () => {
        state.weather = b.dataset.weather;
        if (typeof hooks.applyWeather === "function") hooks.applyWeather();
        persist();
      }),
    );
    bindMapColorEvents();
    getEl("btn-toggle-tracker").addEventListener("click", () =>
      toggleTracker(true),
    );
    getEl("btn-close-tracker").addEventListener("click", () =>
      toggleTracker(false),
    );
    getEl("btn-next-turn").addEventListener("click", () => {
      if (state.initiative.length) {
        state.initiativeTurn =
          (state.initiativeTurn + 1) % state.initiative.length;
        renderInitiative();
        selectInitiativeToken();
        persist();
      }
    });
    getEl("initiative-list").addEventListener("change", (e) => {
      if (!e.target.matches("[data-init-score]")) return;
      const x = state.initiative.find(
        (i) => i.id === e.target.dataset.initScore,
      );
      if (x) {
        x.score = Number(e.target.value) || 0;
        renderInitiative();
        persist();
      }
    });
    getEl("btn-undo").addEventListener("click", undoMove);
    getEl("btn-redo").addEventListener("click", redoMove);
    getEl("chk-light-sidebar").addEventListener("change", (e) => {
      state.lightSidebar = e.target.checked;
      applySidebarUI();
      persist();
    });

    doc.querySelectorAll("#tool-seg button").forEach((b) =>
      b.addEventListener("click", () => {
        state.activeTool = b.dataset.tool;
        applyToolUI();
      }),
    );
    bindBuildEvents();
    bindCamEvents();
    bindVisionFogEvents();
    bindOnlineEvents();
    doc.querySelectorAll("#brush-box button").forEach((b) =>
      b.addEventListener("click", () => {
        state.brushRadius = Number(b.dataset.brush);
        applyToolUI();
        persist();
      }),
    );

    getEl("btn-view-mode").addEventListener("click", () => {
      state.viewMode = state.viewMode === "gm" ? "player" : "gm";
      applyViewModeUI();
      persist();
      notify(
        state.viewMode === "gm"
          ? "Visão do mestre: névoa translúcida, inimigos visíveis."
          : "Visão dos jogadores: névoa opaca, inimigos ocultos.",
      );
    });

    // Fechar diálogos
    doc
      .querySelectorAll("dialog [data-close]")
      .forEach((b) =>
        b.addEventListener("click", () => b.closest("dialog").close()),
      );

    // Tokens
    getEl("btn-new-token").addEventListener("click", () => {
      if (tokens && typeof tokens.openTokenDialog === "function")
        tokens.openTokenDialog();
      else if (typeof hooks.openTokenDialog === "function") hooks.openTokenDialog();
    });
    getEl("form-token").addEventListener("submit", (e) => {
      e.preventDefault();
      if (tokens && typeof tokens.saveTokenFromForm === "function")
        tokens.saveTokenFromForm();
      else if (typeof hooks.saveTokenFromForm === "function") hooks.saveTokenFromForm();
    });
    getEl("tk-type").addEventListener("change", (e) => {
      getEl("tk-vision").value = e.target.value === "enemy" ? "0" : "3";
    });
    getEl("btn-tk-file").addEventListener("click", () => getEl("tk-file").click());
    getEl("tk-file").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const draft = runtime.tokenDraft;
        if (!draft) return;
        const fileToDataURL =
          tokens && typeof tokens.fileToDataURL === "function"
            ? tokens.fileToDataURL
            : hooks.fileToDataURL;
        draft.image = await fileToDataURL(file);
        getEl("tk-url").value = "";
        if (tokens && typeof tokens.setTokenPreview === "function")
          tokens.setTokenPreview(draft.image);
        else if (typeof hooks.setTokenPreview === "function")
          hooks.setTokenPreview(draft.image);
      } catch (err) {
        // PR 43: o motivo de verdade (tipo/tamanho/formato),
        // não um genérico que esconde a causa.
        notify(err && err.message ? err.message : "Não foi possível ler essa imagem.", "warn");
        e.target.value = "";
      }
    });
    getEl("tk-url").addEventListener("input", (e) => {
      const v = e.target.value.trim();
      const draft = runtime.tokenDraft;
      if (!draft) return;
      draft.image = /^https?:\/\//i.test(v) ? v : "";
      if (tokens && typeof tokens.setTokenPreview === "function")
        tokens.setTokenPreview(draft.image);
      else if (typeof hooks.setTokenPreview === "function")
        hooks.setTokenPreview(draft.image);
    });
    getEl("btn-tk-clear").addEventListener("click", () => {
      const draft = runtime.tokenDraft;
      if (draft) draft.image = "";
      getEl("tk-url").value = "";
      getEl("tk-file").value = "";
      if (tokens && typeof tokens.setTokenPreview === "function")
        tokens.setTokenPreview("");
      else if (typeof hooks.setTokenPreview === "function") hooks.setTokenPreview("");
    });

    // PR 43: slider de escala do recorte — prévia ao vivo no
    // marcador do mapa (sem persistir) e restauração ao fechar
    // o diálogo sem salvar. Passa pelo `tokens` real montado
    // no main.js; sem ele, só o rótulo acompanha.
    getEl("tk-scale").addEventListener("input", (e) => {
      const draft = runtime.tokenDraft;
      const scale = Number(e.target.value) || 1;
      if (draft) draft.scale = scale;
      const out = getEl("tk-scale-val");
      if (out) out.textContent = `${Math.round(scale * 100)}%`;
      if (draft && draft.id && tokens && typeof tokens.previewTokenScale === "function")
        tokens.previewTokenScale(draft.id, scale);
    });
    getEl("dlg-token").addEventListener("close", () => {
      const draft = runtime.tokenDraft;
      if (draft && draft.id && tokens && typeof tokens.restoreTokenScalePreview === "function")
        tokens.restoreTokenScalePreview(draft.id);
    });

    getEl("token-list").addEventListener("click", (e) => {
      const item = e.target.closest("[data-token]");
      if (!item) return;
      const id = item.dataset.token;
      const act = e.target.closest("[data-act]");
      if (!act) {
        if (tokens && typeof tokens.selectToken === "function")
          tokens.selectToken(id, e.shiftKey || e.ctrlKey || e.metaKey);
        else if (typeof hooks.selectToken === "function")
          hooks.selectToken(id, e.shiftKey || e.ctrlKey || e.metaKey);
        return;
      }
      e.stopPropagation();
      if (act.dataset.act === "focus") {
        if (tokens && typeof tokens.focusToken === "function") tokens.focusToken(id);
        else if (typeof hooks.focusToken === "function") hooks.focusToken(id);
      } else if (act.dataset.act === "edit") {
        const t = state.tokens.find((x) => x.id === id);
        if (t) {
          if (tokens && typeof tokens.openTokenDialog === "function")
            tokens.openTokenDialog(t);
          else if (typeof hooks.openTokenDialog === "function") hooks.openTokenDialog(t);
        }
      } else if (act.dataset.act === "delete") {
        const t = state.tokens.find((x) => x.id === id);
        if (t)
          openConfirm({
            title: "Excluir token",
            message: `Remover "${t.name}" do mapa?`,
            confirmText: "Excluir",
            onConfirm: () => {
              if (tokens && typeof tokens.deleteToken === "function")
                tokens.deleteToken(id);
              else if (typeof hooks.deleteToken === "function") hooks.deleteToken(id);
            },
          });
      }
    });

    // Pins
    getEl("btn-new-pin").addEventListener("click", () => {
      if (pins && typeof pins.openPinDialog === "function") pins.openPinDialog();
      else if (typeof hooks.openPinDialog === "function") hooks.openPinDialog();
    });
    getEl("form-pin").addEventListener("submit", (e) => {
      e.preventDefault();
      if (pins && typeof pins.savePinFromForm === "function") pins.savePinFromForm();
      else if (typeof hooks.savePinFromForm === "function") hooks.savePinFromForm();
    });
    getEl("btn-pin-move").addEventListener("click", () => {
      if (pins && typeof pins.startPlacing === "function") pins.startPlacing();
      else if (typeof hooks.startPlacing === "function") hooks.startPlacing();
    });
    getEl("btn-pin-delete").addEventListener("click", () => {
      if (pins && typeof pins.deletePinFromForm === "function") pins.deletePinFromForm();
      else if (typeof hooks.deletePinFromForm === "function") hooks.deletePinFromForm();
    });
    getEl("btn-placing-cancel").addEventListener("click", () => {
      if (pins && typeof pins.endPlacing === "function") pins.endPlacing(null);
      else if (typeof hooks.endPlacing === "function") hooks.endPlacing(null);
    });
    getEl("pin-list").addEventListener("click", (e) => {
      const item = e.target.closest("[data-pin]");
      if (!item) return;
      const pin = state.pins.find((p) => p.id === item.dataset.pin);
      if (!pin) return;
      const act = e.target.closest("[data-act]");
      const m = map();
      if (act && act.dataset.act === "edit") {
        if (pins && typeof pins.openPinDialog === "function") pins.openPinDialog(pin);
        else if (typeof hooks.openPinDialog === "function") hooks.openPinDialog(pin);
      } else if (m) {
        m.flyTo({
          center: pin.coords,
          zoom: Math.max(m.getZoom(), 17),
          duration: 700,
        });
      }
    });

    // Névoa
    getEl("btn-reveal-all").addEventListener("click", () => {
      state.explored.fill(1);
      refreshFog();
      persist();
      notify("Mapa inteiro revelado.", "ok");
    });
    getEl("btn-reset-fog").addEventListener("click", () =>
      openConfirm({
        title: "Resetar névoa",
        message: "A névoa vai cobrir de novo todas as áreas exploradas.",
        confirmText: "Resetar",
        showExtra: true,
        onConfirm: (keep) => {
          state.explored.fill(0);
          if (keep) revealAroundPlayers();
          refreshFog();
          persist();
          notify("Névoa resetada.", "warn");
        },
      }),
    );

    // Camadas
    getEl("chk-trees").addEventListener("change", (e) => {
      state.showTrees = e.target.checked;
      applyLayersUI();
      persist();
    });
    getEl("chk-grid").addEventListener("change", (e) => {
      state.showGrid = e.target.checked;
      applyLayersUI();
      persist();
    });
    getEl("chk-pins").addEventListener("change", (e) => {
      state.showPins = e.target.checked;
      applyLayersUI();
      persist();
    });
    getEl("chk-snap-grid").addEventListener("change", (e) => {
      state.snapToGrid = e.target.checked;
      if (state.snapToGrid)
        state.tokens.forEach((t) => {
          t.freeCoords = null;
        });
      syncTokenMarkers();
      persist();
      notify(
        state.snapToGrid
          ? "Tokens presos ao centro do grid."
          : "Tokens livres: arraste-os ou clique no mapa.",
        "ok",
      );
    });

    // Câmera
    getEl("rng-pitch").addEventListener("input", (e) => {
      const m = map();
      if (m) m.setPitch(Number(e.target.value));
    });
    getEl("btn-cam-3d").addEventListener(
      "click",
      () => {
        const m = map();
        if (m) m.easeTo({ pitch: 58, bearing: -15, duration: 600 });
      },
    );
    // PR 59: olhar o céu — inclina até perto do teto (85°),
    // onde a faixa de horizonte/sol/lua aparece.
    const btnSky = getEl("btn-cam-sky");
    if (btnSky) btnSky.addEventListener("click", () => {
      const m = map();
      if (m) m.easeTo({ pitch: 82, duration: 700 });
    });
    getEl("btn-cam-2d").addEventListener(
      "click",
      () => {
        const m = map();
        if (m) m.easeTo({ pitch: 0, bearing: 0, duration: 600 });
      },
    );
    getEl("btn-cam-north").addEventListener(
      "click",
      () => {
        const m = map();
        if (m) m.easeTo({ bearing: 0, duration: 500 });
      },
    );
    getEl("btn-cam-reset").addEventListener(
      "click",
      () => {
        const m = map();
        if (m) m.flyTo({ ...initialView, duration: 850 });
      },
    );

    // Sessão
    getEl("btn-export").addEventListener("click", exportSave);

    const fileInput = getEl("inp-import");
    getEl("btn-import").addEventListener("click", () => {
      fileInput.value = "";
      fileInput.click();
    });
    fileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      importSaveFile(file);
    });

    // Confirmação
    getEl("cf-ok").addEventListener("click", confirmDialogOk);

    // Teclado
    if (win) win.addEventListener("keydown", handleKeyDown);
  }

  return {
    bindEvents,
    handleKeyDown,
    exportSave,
    importSaveFile,
    syncMapColorUI,
  };
}

export default createEvents;
