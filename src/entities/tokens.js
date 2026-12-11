/**
 * Xandre — src/entities/tokens.js
 * PR 4 (Tokens + Pins)
 *
 * Tokens, extraídos VERBATIM da seção 7 de `mapa3d.js`
 * (linhas 3392–3864): `getSelectedToken`,
 * `isTokenVisibleToPlayers`, `tokenSignature`,
 * `createTokenElement`, `syncTokenMarkers`,
 * `updateTokenVisibility`, `selectToken`, `deselectToken`,
 * `pushHistory`/`updateHistoryButtons`/`applyMoveAction`/
 * `undoMove`/`redoMove` (em `src/core/history.js`),
 * `updateStandRange`, `moveTokenToCell`, `deleteToken`,
 * `focusToken`, `setTokenPreview`, `openTokenDialog`,
 * `fileToDataURL`, `saveTokenFromForm`.
 *
 * O que era global virou argumento/closure de
 * `createTokens({ state, geo, region, runtime, fog, poles,
 * vehicles, store, hooks })`:
 * - `state.tokens`/`state.selectedTokenId`/`selectedTokenIds`
 *   são lidos e MUTADOS, como no original.
 * - `tokenMarkers` é o Map do `createRuntime()` (PR 1): runtime,
 *   NUNCA vai para o save. `tokenDraft` também vive no runtime.
 * - `map`/`mapLoaded` vêm de `runtime` (PR 1) ou de `hooks.map`.
 * - `applyFogCircle`/`refreshFog` vêm de `fog` (PR 2,
 *   `createFog()`) quando passado, senão das funções puras de
 *   `src/map/fog.js` / de `hooks.refreshFog`.
 * - `updatePoleLighting` vem de `poles` (PR 3) ou de
 *   `hooks.updatePoleLighting`.
 * - `persistState` vem de `store` (PR 1, `createStore()`) ou de
 *   `hooks.persistState`.
 * - `getSelectedTokens`/`isTokenSelected`/
 *   `refreshTokenSelectionUI`/`selectedCar` vêm de `vehicles`
 *   (PR 3, `createVehicles()`) quando passado, senão de hooks
 *   com o mesmo nome, senão de um fallback interno que opera
 *   só sobre o `state` (mesma leitura do original).
 *
 * Dependências de fora do PR 4 — todas hooks com default no-op,
 * ligadas nos PRs futuros (ver `docs/PR4.md`):
 * - PR 5 (UI): `renderTokenList`, `selectObject`,
 *   `clearHoverHelpers`, `setStatus`, `showToast` (→ `notify`),
 *   `drawMinimap`, `renderInitiative`, `openConfirm` (não usado
 *   aqui; pins usam), `getEl` (default: `$` do utils).
 * - PR 7 (mapa/câmera): `drawVisionFogSoon`, `map` real e
 *   `createMarker` (default: `maplibregl.Marker` global quando
 *   existe; sem ele, o marcador é ignorado e só a lógica roda).
 * - PR 6/7 (online): nada aqui — tokens não falam com a rede.
 * - `requestAnimationFrame`/`cancelAnimationFrame` e o relógio:
 *   `hooks.requestAnimationFrame`, `hooks.cancelAnimationFrame`,
 *   `hooks.now` (default `performance.now()`), para os testes
 *   dirigirem a animação de 230 ms sem RAF real.
 * - O `document` para criar elementos: `hooks.document`
 *   (default: o `document` global quando existe; sem ele, as
 *   funções de DOM devolvem `null`/não fazem nada).
 *
 * Os hooks de sincronização (`refreshFog`, `updatePoleLighting`,
 * `persistState`, `renderTokenList`, `selectObject`) são lidos
 * do objeto `hooks` a cada chamada — não fotografados na
 * criação — para o `main.js` (PR 7) poder ligá-los depois, como
 * o PR 3 faz com `hooks.refreshCars`. É isso que destrava o
 * `moveTokenToCell` esperado por `vehicles.groupMoveBy()` e o
 * `pushHistory` esperado por `vehicles` e `drawings`.
 *
 * SEM DADOS: as seções 7–8 não têm nenhuma referência a dados
 * (o mestre usa dados físicos, como já registrado no PR 1).
 * Nada foi reintroduzido.
 */

"use strict";

import { clamp, $, initials, validImage } from "../core/utils.js";
import { SIZE_METERS as SIZE_METERS_CFG, CELL_METERS as CELL_METERS_CFG } from "../config/constants.js";
import { tokenPosition, effVision } from "../core/geo.js";
import { applyFogCircle as applyFogCirclePure } from "../map/fog.js";
import { isCellInFov } from "../map/vision-fog.js";
import { circlePolygon as circlePolygonTrees } from "../map/trees.js";
import { getObject as getObjectFromState } from "./objects.js";
import { isVehicle } from "./specs.js";
import { createHistory } from "../core/history.js";
import { assignTokenOwner } from "./player-move.js";

/** Assinatura de um token (para não recriar o marcador à toa). */
export function tokenSignature(t) {
  // PR 40: ownerUid entra na assinatura — vincular/desvincular
  // recria o marcador com a classe `mine` certa no jogador.
  return [t.name, t.stand, t.color, t.size, t.image, t.ownerUid || ""].join("|");
}

/** Token selecionado (ou `null`). Pura. */
export function getSelectedToken(state) {
  return state.tokens.find((t) => t.id === state.selectedTokenId) || null;
}

/**
 * Um token é visível para os jogadores se for jogador, se a
 * célula já foi explorada, ou se um poste a ilumina (`poleLit`).
 * Pura — `poleLit` é o array do runtime (PR 1).
 */
/**
 * Um token é visível para os jogadores? (PR 4, atualizada no PR 19.)
 * - jogador: sempre;
 * - célula iluminada por poste aceso (`poleLit`): sim;
 * - PR 19: dentro do campo de visão ATUAL de algum jogador
 *   (`isCellInFov`): sim — a visibilidade é função da posição
 *   atual dos tokens, sem memória permanente de descoberta.
 *   Antes, bastava a célula estar em `explored` (revelada uma
 *   vez, visível para sempre); isso contradiz o FOV dinâmico —
 *   o jogador veria o terreno de B limpo na névoa, mas não o
 *   inimigo parado nele. Ver `docs/PR19.md`.
 * `opts.tokenPosition` resolve a posição real (token dentro de
 * veículo usa a posição do veículo); sem ele, vale o centro da
 * célula (`geo.tokenPosition` sem `getObject`).
 */
export function isTokenVisibleToPlayers(state, geo, token, poleLit, opts = {}) {
  if (token.type === "player") return true;
  let col = token.col,
    row = token.row;
  if (typeof opts.tokenPosition === "function") {
    const [lng, lat] = opts.tokenPosition(token);
    const cell = geo.lngLatToCell(lng, lat);
    if (cell) {
      col = cell.col;
      row = cell.row;
    }
  }
  return (
    (poleLit ? poleLit[geo.cellIndex(col, row)] === 1 : false) ||
    isCellInFov(state, geo, col, row, opts)
  );
}

/**
 * Tamanho final de uma imagem redimensionada para caber em
 * `maxSide` (o maior lado vira `maxSide`, proporção mantida,
 * mínimo 1 px). Pura — a matemática de `fileToDataURL`.
 */
export function resizeImageSize(width, height, maxSide = 320) {
  const k = Math.min(1, maxSide / Math.max(width, height));
  return {
    w: Math.max(1, Math.round(width * k)),
    h: Math.max(1, Math.round(height * k)),
  };
}

/**
 * Lê um arquivo de imagem e devolve um PNG redimensionado
 * (maior lado 320 px) como data URL. `FileReader`/`Image`/
 * criação de canvas são injetáveis para os testes usarem stubs;
 * sem eles, usa os globais do navegador e lança erro claro se
 * não existirem (Node sem injeção).
 */
export function fileToDataURL(file, opts = {}) {
  const maxSide = opts.maxSide !== undefined ? opts.maxSide : 320;
  const FileReaderCtor =
    opts.FileReader || (typeof FileReader !== "undefined" ? FileReader : null);
  const ImageCtor =
    opts.Image || (typeof Image !== "undefined" ? Image : null);
  const createCanvas =
    opts.createCanvas ||
    ((w, h) => {
      if (typeof document === "undefined") return null;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      return canvas;
    });
  if (!FileReaderCtor) throw new Error("fileToDataURL: FileReader indisponível (injete opts.FileReader).");
  if (!ImageCtor) throw new Error("fileToDataURL: Image indisponível (injete opts.Image).");
  return new Promise((resolve, reject) => {
    const reader = new FileReaderCtor();
    reader.onerror = () => reject(new Error("Falha ao ler o arquivo"));
    reader.onload = () => {
      const img = new ImageCtor();
      img.onerror = () => reject(new Error("Imagem inválida"));
      img.onload = () => {
        const { w, h } = resizeImageSize(img.width, img.height, maxSide);
        const canvas = createCanvas(w, h);
        if (!canvas) return reject(new Error("Canvas indisponível"));
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/png"));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function createTokens({
  state,
  geo,
  region,
  runtime = {},
  fog = null,
  poles = null,
  vehicles = null,
  store = null,
  hooks = {},
} = {}) {
  if (!state || !geo) {
    throw new Error("createTokens({ state, geo }): state e geo são obrigatórios.");
  }
  if (!region) {
    throw new Error("createTokens({ state, geo, region }): region é obrigatória.");
  }

  // --- resolvers (lidos a cada chamada; ver cabeçalho) -------------------
  const nowFn =
    hooks.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const raf =
    hooks.requestAnimationFrame ||
    (typeof requestAnimationFrame !== "undefined"
      ? requestAnimationFrame
      : (fn) => setTimeout(() => fn(nowFn()), 16));
  const caf =
    hooks.cancelAnimationFrame ||
    (typeof cancelAnimationFrame !== "undefined" ? cancelAnimationFrame : clearTimeout);
  const notify =
    hooks.notify || ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const setStatus = hooks.setStatus || (() => {});
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const getEl = hooks.getEl || $;
  const map = () => hooks.map || runtime.map || null;
  const mapLoaded = () => !!runtime.mapLoaded;
  const getObject = (id) => getObjectFromState(state, id);
  const tokenPos = (t) =>
    tokenPosition(geo, t, { getObject, snapToGrid: state.snapToGrid });
  const effVis = (t) =>
    typeof geo.effVision === "function"
      ? geo.effVision(t, state.lightPreset)
      : effVision(t, state.lightPreset);
  const applyFog = (cc, cr, radius, value) => {
    if (fog && typeof fog.applyFogCircle === "function") return fog.applyFogCircle(cc, cr, radius, value);
    if (typeof hooks.applyFogCircle === "function") return hooks.applyFogCircle(cc, cr, radius, value);
    return applyFogCirclePure(state, geo, cc, cr, radius, value);
  };
  const refreshFog = () => {
    if (fog && typeof fog.refreshFog === "function") return fog.refreshFog();
    if (typeof hooks.refreshFog === "function") return hooks.refreshFog();
  };
  const updatePoleLighting = () => {
    if (poles && typeof poles.updatePoleLighting === "function") return poles.updatePoleLighting();
    if (typeof hooks.updatePoleLighting === "function") return hooks.updatePoleLighting();
  };
  const persist = () => {
    if (store && typeof store.persistState === "function") return store.persistState();
    if (typeof hooks.persistState === "function") return hooks.persistState();
  };
  const renderTokenList = () => {
    if (typeof hooks.renderTokenList === "function") return hooks.renderTokenList();
  };
  const drawMinimap = () => {
    if (typeof hooks.drawMinimap === "function") return hooks.drawMinimap();
  };
  const drawVisionFogSoon = () => {
    if (typeof hooks.drawVisionFogSoon === "function") return hooks.drawVisionFogSoon();
  };
  const clearHoverHelpers = () => {
    if (typeof hooks.clearHoverHelpers === "function") return hooks.clearHoverHelpers();
  };
  const renderInitiative = () => {
    if (typeof hooks.renderInitiative === "function") return hooks.renderInitiative();
  };
  const getSelectedTokens = () => {
    if (vehicles && typeof vehicles.getSelectedTokens === "function") return vehicles.getSelectedTokens();
    if (typeof hooks.getSelectedTokens === "function") return hooks.getSelectedTokens();
    return state.selectedTokenIds
      .map((id) => state.tokens.find((t) => t.id === id))
      .filter(Boolean);
  };
  const isTokenSelected = (id) => {
    if (vehicles && typeof vehicles.isTokenSelected === "function") return vehicles.isTokenSelected(id);
    if (typeof hooks.isTokenSelected === "function") return hooks.isTokenSelected(id);
    return state.selectedTokenIds.includes(id);
  };
  const refreshTokenSelectionUI = () => {
    if (vehicles && typeof vehicles.refreshTokenSelectionUI === "function") return vehicles.refreshTokenSelectionUI();
    if (typeof hooks.refreshTokenSelectionUI === "function") return hooks.refreshTokenSelectionUI();
  };
  const selectedCar = () => {
    if (vehicles && typeof vehicles.selectedCar === "function") return vehicles.selectedCar();
    if (typeof hooks.selectedCar === "function") return hooks.selectedCar();
    if (state.selectedObjectIds.length > 1) return null;
    const d = getObject(state.selectedObjectId);
    return isVehicle(d) ? d : null;
  };
  const createMarker = hooks.createMarker || ((el, opts) => {
    if (typeof maplibregl !== "undefined" && maplibregl.Marker) {
      return new maplibregl.Marker({
        element: el,
        anchor: opts.anchor,
        draggable: opts.draggable,
      });
    }
    return null;
  });
  const mapSource = (name) => {
    if (hooks[`${name}Source`]) return hooks[`${name}Source`];
    const m = map();
    return m && typeof m.getSource === "function" ? m.getSource(name) : null;
  };

  // --- visibilidade --------------------------------------------------------
  const poleLit = runtime.poleLit || new Uint8Array(geo.cols * geo.rows);
  // PR 19: passa a posição real dos tokens (veículo incluso), para
  // a visibilidade seguir o FOV atual e não o centro da célula.
  const visibleToPlayers = (t) =>
    isTokenVisibleToPlayers(state, geo, t, poleLit, { tokenPosition: tokenPos });
  const selected = () => getSelectedToken(state);

  // --- histórico (src/core/history.js) --------------------------------------
  const history = createHistory({
    state,
    hooks: {
      ...hooks,
      syncTokenMarkers: () => syncTokenMarkers(),
      refreshFog: () => refreshFog(),
      persistState: () => persist(),
    },
  });

  // --- elemento do token ----------------------------------------------------
  function createTokenElement(token) {
    if (!doc) return null;
    const el = doc.createElement("div");
    el.className = "tk";
    el.style.setProperty("--token-color", token.color);
    el.style.setProperty("--size-m", SIZE_METERS_CFG[token.size] || 5);
    el.title = token.stand ? `${token.name} · ${token.stand}` : token.name;

    const fogEl = doc.createElement("span");
    fogEl.className = "tk-fog";
    fogEl.textContent = "Névoa";
    fogEl.hidden = true;

    const label = doc.createElement("div");
    label.className = "tk-label";
    label.textContent = token.name;

    const figure = doc.createElement("div");
    figure.className = "tk-figure";
    if (token.image) {
      const img = doc.createElement("img");
      img.alt = token.name;
      img.draggable = false;
      img.src = token.image;
      img.onerror = () => {
        const fallback = doc.createElement("div");
        fallback.className = "tk-initial";
        fallback.textContent = initials(token.name);
        img.replaceWith(fallback);
      };
      figure.appendChild(img);
    } else {
      const ini = doc.createElement("div");
      ini.className = "tk-initial";
      ini.textContent = initials(token.name);
      figure.appendChild(ini);
    }

    const base = doc.createElement("div");
    base.className = "tk-base";

    figure.appendChild(fogEl);
    el.append(label, figure, base);

    // PR 40: o próprio token do jogador é arrastável na visão
    // dele (pointer events delegados ao player-move no main.js);
    // os demais continuam sem gesto de movimento.
    if (typeof hooks.isMyToken === "function" && hooks.isMyToken(token.id)) {
      el.classList.add("mine");
      el.title = `${token.name} · seu personagem — arraste para andar`;
    }
    el.addEventListener("pointerdown", (e) => {
      if (typeof hooks.onTokenPointerDown === "function") hooks.onTokenPointerDown(token.id, e);
    });
    // MapLibre mantém marcadores HTML virados para a tela (billboard) por padrão.
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      runtime.lastMarkerClickTime = nowFn();
      selectToken(token.id, e.shiftKey || e.ctrlKey || e.metaKey);
    });
    return el;
  }

  function syncTokenMarkers() {
    const m = map();
    if (!m) return;
    const tokenMarkers = runtime.tokenMarkers || new Map();
    const ids = new Set(state.tokens.map((t) => t.id));
    for (const [id, entry] of tokenMarkers) {
      if (!ids.has(id)) {
        if (entry.anim) caf(entry.anim);
        entry.marker.remove();
        tokenMarkers.delete(id);
      }
    }

    for (const token of state.tokens) {
      const target = tokenPos(token);
      let entry = tokenMarkers.get(token.id);
      const sig = tokenSignature(token);

      if (entry && entry.sig !== sig) {
        if (entry.anim) caf(entry.anim);
        entry.marker.remove();
        tokenMarkers.delete(token.id);
        entry = null;
      }

      if (!entry) {
        const el = createTokenElement(token);
        const marker = createMarker(el, {
          anchor: "bottom",
          // PR 40: na visão do jogador só o token dele arrasta
          // pelo marcador (snap desligado); com snap, o arrasto
          // é por pointer events no elemento (player-move).
          draggable: !state.snapToGrid && (state.viewMode !== "player" || (typeof hooks.isMyToken === "function" && hooks.isMyToken(token.id))),
        });
        if (!marker) continue;
        marker.setLngLat(target);
        if (typeof marker.addTo === "function") marker.addTo(m);
        entry = { marker, el, anim: null, sig };
        marker.on("drag", () => {
          // o alcance do stand acompanha o token enquanto ele é arrastado
          if (token.id !== state.selectedTokenId) return;
          const p = marker.getLngLat();
          updateStandRange([p.lng, p.lat]);
        });
        marker.on("dragend", () => {
          if (state.snapToGrid) return;
          const p = marker.getLngLat();
          // PR 40: arrasto do jogador vira intenção para o
          // mestre validar — nunca escreve o estado direto.
          if (state.viewMode === "player" && typeof hooks.onTokenDragEnd === "function") {
            if (hooks.onTokenDragEnd(token.id, { lng: p.lng, lat: p.lat })) return;
            marker.setLngLat(tokenPos(token));
            return;
          }
          token.freeCoords = geo.clampLngLat(p.lng, p.lat);
          const cell = geo.lngLatToCell(p.lng, p.lat);
          if (cell) {
            token.col = cell.col;
            token.row = cell.row;
          }
          if (token.type === "player" && token.vision > 0) {
            applyFog(token.col, token.row, effVis(token), 1);
            refreshFog();
          }
          updateStandRange();
          updatePoleLighting();
          persist();
          drawMinimap();
        });
        tokenMarkers.set(token.id, entry);
      } else if (!entry.anim) {
        entry.marker.setLngLat(target);
      }
      entry.el.classList.toggle("selected", isTokenSelected(token.id));
      entry.el.classList.toggle("mine", typeof hooks.isMyToken === "function" && hooks.isMyToken(token.id));
      entry.marker.setDraggable(!state.snapToGrid && (state.viewMode !== "player" || (typeof hooks.isMyToken === "function" && hooks.isMyToken(token.id))));
    }

    updateTokenVisibility();
    updateStandRange();
    renderTokenList();
    updatePoleLighting();
    drawVisionFogSoon();
  }

  function updateTokenVisibility() {
    const tokenMarkers = runtime.tokenMarkers || new Map();
    for (const token of state.tokens) {
      const entry = tokenMarkers.get(token.id);
      if (!entry) continue;
      if (token.inCar || token.inPortal) {
        entry.el.style.display = "none"; // dentro do carro ou do portal
        continue;
      }
      const visible = visibleToPlayers(token);
      const badge = entry.el.querySelector(".tk-fog");
      if (state.viewMode === "player" && !visible) {
        entry.el.style.display = "none";
      } else {
        entry.el.style.display = "flex";
        if (badge) badge.hidden = visible || token.type === "player";
        entry.el.style.opacity =
          !visible && state.viewMode === "gm" ? "0.75" : "1";
      }
    }
    const sel = selected();
    if (sel && state.viewMode === "player" && !visibleToPlayers(sel)) {
      state.selectedTokenId = null;
      updateStandRange();
      renderTokenList();
    }
  }

  function selectToken(id, additive = false) {
    const token = state.tokens.find((t) => t.id === id);
    if (!token) return;
    if (state.viewMode === "player" && !visibleToPlayers(token)) return;
    if (additive) {
      const cur = getSelectedTokens().map((t) => t.id);
      const i = cur.indexOf(id);
      if (i >= 0) cur.splice(i, 1);
      else cur.push(id);
      state.selectedTokenIds = cur;
      state.selectedTokenId = cur.length ? (i >= 0 ? cur[cur.length - 1] : id) : null;
    } else {
      state.selectedTokenIds = [id];
      state.selectedTokenId = id;
    }
    if (state.selectedTokenId && selectedCar()) {
      if (typeof hooks.selectObject === "function") hooks.selectObject(null);
    }
    refreshTokenSelectionUI();
  }

  function deselectToken() {
    state.selectedTokenId = null;
    state.selectedTokenIds = [];
    refreshTokenSelectionUI();
    setStatus("Nenhum token selecionado — navegação livre.");
  }

  function updateStandRange(customLngLat = null) {
    if (!mapLoaded()) return;
    const src = mapSource("stand-range-source");
    if (!src) return;
    const token = selected();
    if (
      !token ||
      token.inCar ||
      token.inPortal ||
      (state.viewMode === "player" && !visibleToPlayers(token))
    ) {
      src.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    // acompanha a posição real do token (livre ou no centro do quadrado)
    const [lng, lat] = customLngLat || tokenPos(token);
    src.setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: circlePolygonTrees(lng, lat, token.range, 64),
          },
        },
      ],
    });
    const m = map();
    if (m && typeof m.setPaintProperty === "function") {
      m.setPaintProperty("stand-range-fill", "fill-color", token.color);
      m.setPaintProperty("stand-range-outline", "line-color", token.color);
    }
  }

  function moveTokenToCell(token, targetCol, targetRow, opts = {}) {
    const c = geo.clampCell(targetCol, targetRow);
    if (token.col === c.col && token.row === c.row) return null;

    const dx = c.col - token.col;
    const dy = c.row - token.row;
    const squares = Math.max(Math.abs(dx), Math.abs(dy));
    const meters = Math.round(Math.hypot(dx, dy) * CELL_METERS_CFG);
    const from = tokenPos(token);
    const to = geo.cellToCenter(c.col, c.row);
    const action = {
      id: token.id,
      from: { col: token.col, row: token.row },
      to: { col: c.col, row: c.row },
    };
    if (!opts.noHistory) history.pushHistory(action);

    token.col = c.col;
    token.row = c.row;
    token.freeCoords = null;

    if (token.type === "player" && token.vision > 0) {
      applyFog(token.col, token.row, effVis(token), 1);
      refreshFog();
    } else {
      updateTokenVisibility();
    }

    const tokenMarkers = runtime.tokenMarkers || new Map();
    const entry = tokenMarkers.get(token.id);
    if (entry) {
      if (entry.anim) caf(entry.anim);
      const start = nowFn();
      const dur = 230;
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const e = 1 - Math.pow(1 - t, 3);
        const pos = [
          from[0] + (to[0] - from[0]) * e,
          from[1] + (to[1] - from[1]) * e,
        ];
        entry.marker.setLngLat(pos);
        if (token.id === state.selectedTokenId) updateStandRange(pos);
        if (t < 1) entry.anim = raf(step);
        else {
          entry.anim = null;
          entry.marker.setLngLat(to);
          if (token.id === state.selectedTokenId) updateStandRange(to);
        }
      };
      entry.anim = raf(step);
    }

    clearHoverHelpers();
    updatePoleLighting();
    persist();
    renderTokenList();
    if (!opts.quiet) {
      const msg = `${token.name} andou ${squares} quad. (${meters} m)`;
      setStatus(msg);
      notify(msg);
    }
    return action;
  }

  function deleteToken(id) {
    const i = state.tokens.findIndex((t) => t.id === id);
    if (i === -1) return;
    const [removed] = state.tokens.splice(i, 1);
    if (state.selectedTokenId === id)
      state.selectedTokenId = state.tokens.length ? state.tokens[0].id : null;
    syncTokenMarkers();
    persist();
    notify(`Token "${removed.name}" removido.`, "warn");
  }

  function focusToken(id) {
    const t = state.tokens.find((x) => x.id === id);
    const m = map();
    if (!t || !m) return;
    selectToken(id);
    m.flyTo({
      center: tokenPos(t),
      zoom: Math.max(m.getZoom(), 18.5),
      pitch: 58,
      duration: 800,
    });
  }

  // ---------- Diálogo de token ----------
  function setTokenPreview(src) {
    const box = getEl("tk-preview");
    if (!box) return;
    box.textContent = "";
    if (src) {
      if (!doc) {
        box.textContent = "Sem imagem";
        return;
      }
      const img = doc.createElement("img");
      img.alt = "Prévia";
      img.src = src;
      img.onerror = () => {
        box.textContent = "Link inválido";
      };
      box.appendChild(img);
    } else {
      box.textContent = "Sem imagem";
    }
  }

  function openTokenDialog(token = null) {
    runtime.tokenDraft = {
      id: token ? token.id : null,
      image: token ? token.image : "",
    };
    const title = getEl("token-dlg-title");
    if (title) title.textContent = token ? "Editar token" : "Novo token";
    const saveBtn = getEl("btn-token-save");
    if (saveBtn) saveBtn.textContent = token ? "Salvar" : "Criar token";
    const setVal = (id, value) => {
      const el = getEl(id);
      if (el) el.value = value;
    };
    const setChecked = (id, value) => {
      const el = getEl(id);
      if (el) el.checked = value;
    };
    setVal("tk-name", token ? token.name : "");
    setVal("tk-stand", token ? token.stand : "");
    setVal("tk-type", token ? token.type : "player");
    setVal("tk-size", token ? token.size : "M");
    setVal("tk-color", token ? token.color : "#8f63d9");
    setVal("tk-range", token ? token.range : 50);
    setVal("tk-vision", token ? token.vision : 3);
    setChecked("tk-initiative", token ? token.initiative !== false : true);
    // PR 40: jogadores da sala para vincular (hooks.listRoomPlayers,
    // ligado no main.js a partir do cloud.players). O dono atual
    // aparece mesmo offline/fora da sala — vínculo não some sozinho.
    const ownerSel = getEl("tk-owner");
    if (ownerSel && doc) {
      const players = typeof hooks.listRoomPlayers === "function" ? hooks.listRoomPlayers() : [];
      ownerSel.innerHTML = "";
      const addOpt = (value, label) => {
        const o = doc.createElement("option");
        o.value = value;
        o.textContent = label;
        ownerSel.appendChild(o);
      };
      addOpt("", "Ninguém (só o mestre move)");
      const seen = new Set();
      for (const p of players) {
        if (!p || !p.uid || seen.has(p.uid)) continue;
        seen.add(p.uid);
        addOpt(p.uid, `${p.name || "Jogador"}${p.online ? "" : " (offline)"}`);
      }
      if (token && token.ownerUid && !seen.has(token.ownerUid)) {
        addOpt(token.ownerUid, "Jogador vinculado (fora da sala agora)");
      }
      ownerSel.value = token && token.ownerUid ? token.ownerUid : "";
    }
    setVal("tk-url", token && /^https?:/i.test(token.image) ? token.image : "");
    setVal("tk-file", "");
    setTokenPreview(runtime.tokenDraft.image);
    const dlg = getEl("dlg-token");
    if (dlg && typeof dlg.showModal === "function") dlg.showModal();
    const nameEl = getEl("tk-name");
    if (nameEl && typeof nameEl.focus === "function") nameEl.focus();
  }

  function saveTokenFromForm() {
    const nameEl = getEl("tk-name");
    const name = nameEl ? nameEl.value.trim() : "";
    if (!name) return;
    const draft = runtime.tokenDraft || { id: null, image: "" };
    const val = (id) => {
      const el = getEl(id);
      return el ? el.value : "";
    };
    const checked = (id) => {
      const el = getEl(id);
      return el ? !!el.checked : false;
    };
    const type = val("tk-type") === "enemy" ? "enemy" : "player";
    const data = {
      name,
      stand: val("tk-stand").trim(),
      type,
      size: SIZE_METERS_CFG[val("tk-size")] ? val("tk-size") : "M",
      color: val("tk-color") || "#8f63d9",
      range: clamp(Number(val("tk-range")) || 50, 1, 2000),
      vision: clamp(Number(val("tk-vision")) || 0, 0, 15),
      initiative: checked("tk-initiative"),
      image: validImage(draft.image) ? draft.image : "",
    };

    let token;
    if (draft.id) {
      token = state.tokens.find((t) => t.id === draft.id);
      if (!token) return;
      Object.assign(token, data);
    } else {
      const m = map();
      const center = m
        ? m.getCenter()
        : { lng: region.initialView.center[0], lat: region.initialView.center[1] };
      const cell = geo.lngLatToCell(center.lng, center.lat) || {
        col: Math.floor(geo.cols / 2),
        row: Math.floor(geo.rows / 2),
      };
      token = {
        id: `tok-${Date.now()}`,
        ...data,
        col: cell.col,
        row: cell.row,
      };
      state.tokens.push(token);
      state.selectedTokenId = token.id;
    }

    // PR 40: vínculo token↔jogador (um por jogador; revincular
    // substitui o anterior na hora). Viaja no save/broadcast.
    assignTokenOwner(state, token.id, val("tk-owner") || null);
    if (token.type === "player" && token.vision > 0)
      applyFog(token.col, token.row, effVis(token), 1);
    const dlg = getEl("dlg-token");
    if (dlg && typeof dlg.close === "function") dlg.close();
    syncTokenMarkers();
    refreshFog();
    state.initiative = state.initiative.filter((i) => i.id !== token.id);
    if (token.initiative)
      state.initiative.push({
        id: token.id,
        name: token.name,
        score: 0,
        color: token.color,
      });
    const tracker = getEl("initiative-tracker");
    if (tracker && !tracker.hidden) renderInitiative();
    persist();
    notify(
      draft.id
        ? `"${token.name}" atualizado.`
        : `"${token.name}" adicionado ao centro da tela.`,
      "ok",
    );
  }

  return {
    getSelectedToken: selected,
    isTokenVisibleToPlayers: visibleToPlayers,
    tokenSignature,
    createTokenElement,
    syncTokenMarkers,
    updateTokenVisibility,
    selectToken,
    deselectToken,
    pushHistory: history.pushHistory,
    updateHistoryButtons: history.updateHistoryButtons,
    applyMoveAction: history.applyMoveAction,
    undoMove: history.undoMove,
    redoMove: history.redoMove,
    updateStandRange,
    moveTokenToCell,
    deleteToken,
    focusToken,
    setTokenPreview,
    openTokenDialog,
    fileToDataURL: (file, maxSide) =>
      fileToDataURL(file, {
        maxSide,
        FileReader: hooks.FileReader,
        Image: hooks.Image,
        createCanvas: hooks.createCanvas,
      }),
    saveTokenFromForm,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get tokenMarkers() {
        return runtime.tokenMarkers;
      },
      get tokenDraft() {
        return runtime.tokenDraft;
      },
    },
  };
}

export default createTokens;
