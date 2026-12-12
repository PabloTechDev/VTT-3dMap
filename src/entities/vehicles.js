/**
 * Xandre — src/entities/vehicles.js
 * PR 3 (Entidades: estruturas, postes e veículos)
 *
 * Carros e multi-seleção de tokens, extraídos VERBATIM da
 * seção 5b de `mapa3d.js` (linhas 2688–3197).
 *
 * O que era global virou argumento/closure de
 * `createVehicles({ state, geo, runtime, poleRuntime, fog, hooks })`:
 * - Runtime (NUNCA salvo): `driveKeys`, `carBadges`, `lastPuff`,
 *   `puffs`, `driveRAF`, `driveLast`, `driveRender`, `driveEmit`,
 *   `driveCell`, `driveDirty`, `smokeHad`, `faultyWarn`, `boxSel`,
 *   `fire` — todos dentro do factory.
 * - `state.tokens`/`state.drawings` são lidos e MUTADOS, como no
 *   original (embarcar/desembarcar/dirigir mudam o estado).
 * - `map`/`mapLoaded`/`tokenMarkers` vêm de `runtime` (PR 1).
 * - `applyFogCircle`/`refreshFog` vêm de `fog` (PR 2,
 *   `createFog()`) quando passado, senão de
 *   `hooks.applyFogCircle`/`hooks.refreshFog`.
 *
 * Dependências de fora do PR 3 — todas hooks com default no-op,
 * ligadas nos PRs futuros (ver `docs/PR3.md`):
 * - PR 4 (tokens): `moveTokenToCell`, `pushHistory`,
 *   `getSelectedToken`, `syncTokenMarkers`, `renderTokenList`,
 *   `updateStandRange`, `selectToken`, `isTokenVisibleToPlayers`.
 * - PR 5 (UI): `selectObject`, `setObjSelection`,
 *   `refreshSelectionOutline`, `positionWheel`, `updateObjPanel`,
 *   `setStatus`, `showToast` (→ `hooks.notify`), `drawMinimap`,
 *   `hitFootprint` (fallback de `pickCar`).
 * - PR 6/7 (online/câmera): `sendCars`, `drawVisionFogSoon`,
 *   `broadcastStateSoon`, `renderCamCars`.
 * - PR 31 (portal): `exitPortal` (ocupantes do portal saem
 *   pelo mesmo gesto de clique fora; provedor no `main.js`).
 * - PR 1 (store): `persistState` (→ `hooks.persistState`).
 * - `updatePoleLighting` → `hooks.updatePoleLighting`
 *   (poles.js, ligado no PR 7) ou `poles` passado ao factory.
 * - `refreshCars` precisa de `cachedFeatures` (drawings.js):
 *   `hooks.cachedFeatures`, senão usa `objectFeatures()` sem
 *   cache (mesmo resultado, só sem o cache).
 * - `requestAnimationFrame`/`cancelAnimationFrame` e o relógio:
 *   `hooks.requestAnimationFrame`, `hooks.cancelAnimationFrame`,
 *   `hooks.now` (default `performance.now()`), para os testes
 *   dirigirem com um relógio falso sem RAF real. O passo de um
 *   frame é `driveStep(now)` — exportado/testável; `driveLoop()`
 *   só agenda o próximo frame.
 *
 * `syncCarBadges()` cria marcadores MapLibre com
 * `document.createElement` e `maplibregl.Marker` no original.
 * Aqui a criação passa por `hooks.createBadgeMarker(car, el)`
 * (default: usa o `maplibregl` global quando existe, senão
 * devolve `null` e o badge é ignorado). A assinatura do badge
 * (`sig`) é pura e está em `carBadgeSig()` — testável sem DOM.
 */

"use strict";

import { clamp, $, escapeHTML, initials, validImage } from "../core/utils.js";
import { METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../config/constants.js";
import { tokenPosition, effVision } from "../core/geo.js";
import { applyFogCircle as applyFogCirclePure } from "../map/fog.js";
import { VEHICLE_SPEC, isVehicle } from "./specs.js";
import { driveCommand, normalizeAngle, vehicleDriver } from "./player-move.js";
import {
  getObject, fcOf, objectFeatures, vehicleBeams, tickFire, localToLngLat as localToLngLatFn,
} from "./objects.js";

export const SMOKE_LIFE = 1700; // ms
export const SMOKE_MAX = 40; // total na cena, para não pesar
export const SPIRAL = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];
// PR 41: W/S/A/D dirigem como um automóvel real em relação
// à frente do veículo (W avança, S recua, A gira 90° à
// esquerda avançando, D gira 90° à direita avançando), nunca
// em relação ao norte do mapa e nunca deslizando de lado.
// Aqui fica o conjunto de teclas aceitas (setas valem como
// WASD); o comando puro sai de `driveCommand` (player-move).
export const DRIVE_KEYS = {
  w: "w", arrowup: "w", s: "s", arrowdown: "s",
  a: "a", arrowleft: "a", d: "d", arrowright: "d",
};

export const mixHex = (a, b, t) => {
  const f = (i) => Math.round(a[i] + (b[i] - a[i]) * t);
  return `rgb(${f(0)},${f(1)},${f(2)})`;
};

/**
 * Solta uma partícula de fumaça. Pura exceto pelo `Math.random`
 * (injetável por `randomFn`) e pelo array `puffs` passado.
 * `mode`: "rear" (escapamento) ou "front" (capô, com defeito).
 */
export function emitSmoke(obj, now, puffs, mode = "rear", randomFn = Math.random) {
  const spec = VEHICLE_SPEC[obj.type];
  if (spec && spec.smoke === false) return false; // bicicleta não solta fumaça
  if (puffs.length >= SMOKE_MAX) puffs.shift();
  let u, v, h0 = 0.2, k = 1, dark = false;
  const rj = (a) => (randomFn() - 0.5) * a;
  if (obj.type === "campfire") {
    u = rj(0.4); v = rj(0.4); h0 = 1.3; k = 0.9; dark = true;
  } else if (mode === "front") {
    // veículo com defeito: fumaça escura saindo da frente (capô)
    u = obj.hx * 0.85; v = rj(0.8); dark = true;
    h0 = obj.type === "metro" ? 2 : obj.type === "bus" ? 1.6 : 1.2;
    k = obj.type === "car" ? 1 : 1.3;
  } else if (obj.type === "metro") {
    u = -obj.hx + 3; v = rj(0.6); h0 = 3.7; k = 1.4; // do último vagão
  } else {
    u = -obj.hx * 0.95; v = rj(0.4); k = obj.type === "bus" ? 1.3 : 1;
  }
  const [lng, lat] = localToLngLatFn(obj, u, v);
  puffs.push({ lng, lat, born: now, dx: rj(1.6), dy: rj(1.6), h0, k, dark });
  return true;
}

/** Assinatura de um badge de passageiros (para não recriar o DOM à toa). */
export function carBadgeSig(pass, isTokenSelected, photo) {
  return pass.map((t) => `${t.id}:${t.color}:${t.name}:${t.ownerUid || ""}:${isTokenSelected(t.id) ? 1 : 0}:${photo && validImage(t.image) ? t.image.length : 0}`).join("|");
}

export function createVehicles({ state, geo, runtime = {}, poleRuntime = new Map(), fog = null, poles = null, hooks = {} } = {}) {
  if (!state || !geo) {
    throw new Error("createVehicles({ state, geo }): state e geo são obrigatórios.");
  }
  const nowFn = hooks.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const randomFn = hooks.random || Math.random;
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const raf = hooks.requestAnimationFrame || (typeof requestAnimationFrame !== "undefined" ? requestAnimationFrame : (fn) => setTimeout(() => fn(nowFn()), 16));
  const caf = hooks.cancelAnimationFrame || (typeof cancelAnimationFrame !== "undefined" ? cancelAnimationFrame : clearTimeout);
  const notify = hooks.notify || ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const setStatus = hooks.setStatus || (() => {});
  const persistState = hooks.persistState || (() => {});
  const drawMinimap = hooks.drawMinimap || (() => {});
  const getObjectHere = (id) => getObject(state, id);
  const tokenPos = (t) => tokenPosition(geo, t, { getObject: getObjectHere, snapToGrid: state.snapToGrid });
  const applyFog = fog
    ? (cc, cr, radius, value) => fog.applyFogCircle(cc, cr, radius, value)
    : (cc, cr, radius, value) => applyFogCirclePure(state, geo, cc, cr, radius, value);
  const refreshFog = fog
    ? () => fog.refreshFog()
    : () => { if (typeof hooks.refreshFog === "function") hooks.refreshFog(); };
  const updatePoleLighting = () => {
    if (poles && typeof poles.updatePoleLighting === "function") return poles.updatePoleLighting();
    if (typeof hooks.updatePoleLighting === "function") return hooks.updatePoleLighting();
    return false;
  };
  const cachedFeatures = hooks.cachedFeatures || ((d) => objectFeatures(d, poleRuntime));

  // --- runtime (nunca salvo) ---------------------------------------------
  const driveKeys = new Set();
  const carBadges = new Map();
  const lastPuff = new Map();
  const puffs = [];
  let driveRAF = 0, driveLast = 0, driveRender = 0, driveEmit = 0, driveCell = "", driveDirty = false;
  let smokeHad = false;
  let faultyWarn = 0;
  // PR 40: sessões de direção dos pilotos (jogadores), por
  // veículo — { keys:Set, source:uid, lastSeen }. A direção do
  // mestre continua no `driveKeys` de sempre (veículo
  // selecionado) e vence a do piloto no mesmo veículo.
  const remoteDrive = new Map();
  // PR 41: estado de giro por veículo — { source, prevKeys,
  // targetRot }. `targetRot` é a frente pedida pelo último
  // A/D (90° a partir da frente/alvo anterior); ele sobrevive
  // a soltar a tecla para um toque curto completar o giro
  // avançando em arco, e morre se o piloto sair/sumir ou se
  // outra fonte (mestre/outro piloto) assumir o veículo.
  const driveStates = new Map();
  let boardCounter = Date.now();
  let boxSel = null;
  const fire = { had: false };

  const selectedCar = () => {
    if (state.selectedObjectIds.length > 1) return null;
    const d = getObjectHere(state.selectedObjectId);
    return isVehicle(d) ? d : null; // carro, ônibus, metrô ou bicicleta
  };
  const carPassengers = (car) => state.tokens.filter((t) => t.inCar === car.id);

  function refreshCars() {
    if (!runtime.mapLoaded) return;
    const map = hooks.map || runtime.map;
    if (!map) return;
    const src = map.getSource("cars-source");
    if (!src) return;
    const feats = [],
      beams = [];
    for (const d of state.drawings) {
      if (!isVehicle(d)) continue;
      feats.push(...cachedFeatures(d));
      const b = vehicleBeams(d, poleRuntime);
      if (b) beams.push(...b);
    }
    src.setData(fcOf(feats));
    const bs = map.getSource("beams-source");
    if (bs) bs.setData(fcOf(beams));
  }

  function pickCar(point, lngLat) {
    const map = hooks.map || runtime.map;
    if (map && typeof map.getLayer === "function" && map.getLayer("cars-3d")) {
      try {
        const feats = map.queryRenderedFeatures(
          [[point.x - 8, point.y - 8], [point.x + 8, point.y + 8]],
          { layers: ["cars-3d"] },
        );
        for (const f of feats) {
          const o = getObjectHere(f.properties && f.properties.id);
          if (o && isVehicle(o)) return o;
        }
      } catch (_) {}
    }
    const hitFootprint = hooks.hitFootprint || (() => false);
    for (const d of state.drawings)
      if (isVehicle(d) && hitFootprint(d, lngLat.lng, lngLat.lat)) return d;
    return null;
  }

  // ---------- seleção de tokens (um, vários, caixa) ----------
  function getSelectedTokens() {
    if (state.selectedTokenId && !state.selectedTokenIds.includes(state.selectedTokenId))
      state.selectedTokenIds = [state.selectedTokenId];
    if (!state.selectedTokenId) state.selectedTokenIds = [];
    return state.selectedTokenIds
      .map((id) => state.tokens.find((t) => t.id === id))
      .filter(Boolean);
  }
  const isTokenSelected = (id) => getSelectedTokens().some((t) => t.id === id);

  function refreshTokenSelectionUI() {
    const tokenMarkers = runtime.tokenMarkers || new Map();
    for (const [tid, entry] of tokenMarkers)
      entry.el.classList.toggle("selected", isTokenSelected(tid));
    if (typeof hooks.updateStandRange === "function") hooks.updateStandRange();
    if (typeof hooks.renderTokenList === "function") hooks.renderTokenList();
    syncCarBadges();
    const sel = getSelectedTokens();
    if (sel.length > 1)
      setStatus(`${sel.length} tokens selecionados · clique no mapa para mover o grupo (a formação é mantida).`);
    else if (sel.length === 1) {
      const t = sel[0];
      setStatus(
        t.inCar
          ? `${t.name} está no veículo · clique fora dele para sair.`
          : t.inPortal
            ? `${t.name} está no portal · clique fora dele para sair.`
            : `${t.name} selecionado · alcance ${t.range} m`,
      );
    }
  }
  function setTokenSelection(ids) {
    state.selectedTokenIds = ids.slice();
    state.selectedTokenId = ids.length ? ids[ids.length - 1] : null;
    if (ids.length && selectedCar() && typeof hooks.selectObject === "function") hooks.selectObject(null);
    refreshTokenSelectionUI();
  }

  function beginBoxSelect(e) {
    const oe = e.originalEvent;
    if (!oe.shiftKey || oe.button !== 0 || oe.altKey || state.drawMode || state.placing) return false;
    if (state.activeTool !== "move") return false;
    boxSel = { x0: oe.clientX, y0: oe.clientY, x1: oe.clientX, y1: oe.clientY };
    const map = hooks.map || runtime.map;
    if (map && map.dragPan) map.dragPan.disable();
    return true;
  }
  function updateBoxSelect(e) {
    if (!boxSel) return false;
    boxSel.x1 = e.originalEvent.clientX;
    boxSel.y1 = e.originalEvent.clientY;
    const el = hooks.selBoxEl !== undefined ? hooks.selBoxEl : (typeof document !== "undefined" ? $("sel-box") : null);
    if (el) {
      el.hidden = false;
      el.style.left = `${Math.min(boxSel.x0, boxSel.x1)}px`;
      el.style.top = `${Math.min(boxSel.y0, boxSel.y1)}px`;
      el.style.width = `${Math.abs(boxSel.x1 - boxSel.x0)}px`;
      el.style.height = `${Math.abs(boxSel.y1 - boxSel.y0)}px`;
    }
    return true;
  }
  function finishBoxSelect() {
    if (!boxSel) return false;
    const b = boxSel;
    boxSel = null;
    const el = hooks.selBoxEl !== undefined ? hooks.selBoxEl : (typeof document !== "undefined" ? $("sel-box") : null);
    if (el) el.hidden = true;
    const map = hooks.map || runtime.map;
    if (map && map.dragPan) map.dragPan.enable();
    const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
    const y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
    if (x1 - x0 < 5 && y1 - y0 < 5) return true; // foi só um clique
    if (!map || typeof map.getCanvas !== "function") return true;
    const r = map.getCanvas().getBoundingClientRect();
    if (b.objs) {
      const oids = state.drawings
        .filter((d) => {
          const p = map.project([d.cx, d.cy]);
          const x = r.left + p.x,
            y = r.top + p.y;
          return x >= x0 && x <= x1 && y >= y0 && y <= y1;
        })
        .map((d) => d.id);
      if (typeof hooks.setObjSelection === "function") hooks.setObjSelection(oids);
      if (!oids.length) setStatus("Nenhuma estrutura dentro da caixa.");
      return true;
    }
    const isTokenVisibleToPlayers = hooks.isTokenVisibleToPlayers || (() => true);
    const ids = state.tokens
      .filter((t) => t.type === "player" && !t.inCar && !t.inPortal)
      .filter((t) => state.viewMode === "gm" || isTokenVisibleToPlayers(t))
      .filter((t) => {
        const p = map.project(tokenPos(t));
        const x = r.left + p.x, y = r.top + p.y;
        return x >= x0 && x <= x1 && y >= y0 && y <= y1;
      })
      .map((t) => t.id);
    setTokenSelection(ids);
    if (!ids.length) setStatus("Nenhum jogador dentro da caixa.");
    return true;
  }

  // ---------- movimento em grupo ----------
  function groupMoveBy(tokens, dc, dr) {
    const moveTokenToCell = hooks.moveTokenToCell;
    if (tokens.length === 1) {
      if (typeof moveTokenToCell === "function") moveTokenToCell(tokens[0], tokens[0].col + dc, tokens[0].row + dr);
      return;
    }
    if (typeof moveTokenToCell !== "function") return;
    const actions = tokens
      .map((t) => moveTokenToCell(t, t.col + dc, t.row + dr, { quiet: true, noHistory: true }))
      .filter(Boolean);
    if (actions.length) {
      if (typeof hooks.pushHistory === "function") hooks.pushHistory({ group: actions });
      const msg = `${actions.length} tokens andaram juntos`;
      setStatus(msg);
      notify(msg);
    }
  }

  function moveSelectedTokensTo(sel, cell, lngLat) {
    const inside = sel.filter((t) => t.inCar);
    const outside = sel.filter((t) => !t.inCar && !t.inPortal);
    if (inside.length) exitCar(inside, cell, lngLat);
    // PR 31 — ocupantes do portal saem pelo mesmo gesto (o
    // `exitPortal` chega por hook, ligado no `main.js`; sem ele,
    // o token fica no portal e o clique é ignorado, como o carro
    // sem o hook faria).
    const inPortal = sel.filter((t) => t.inPortal);
    if (inPortal.length && typeof hooks.exitPortal === "function") hooks.exitPortal(inPortal, cell, lngLat);
    if (!outside.length) return;
    const main = typeof hooks.getSelectedToken === "function" ? hooks.getSelectedToken() : getSelectedTokens()[0] || null;
    const primary = main && !main.inCar ? main : outside[0];
    if (state.snapToGrid) {
      groupMoveBy(outside, cell.col - primary.col, cell.row - primary.row);
      return;
    }
    const from = tokenPos(primary);
    const dlng = lngLat.lng - from[0], dlat = lngLat.lat - from[1];
    for (const t of outside) {
      const p = tokenPos(t);
      const np = geo.clampLngLat(p[0] + dlng, p[1] + dlat);
      t.freeCoords = np;
      const c = geo.lngLatToCell(np[0], np[1]);
      if (c) {
        t.col = c.col;
        t.row = c.row;
      }
      const entry = (runtime.tokenMarkers || new Map()).get(t.id);
      if (entry) entry.marker.setLngLat(np);
      if (t.type === "player" && t.vision > 0) applyFog(t.col, t.row, effVision(t, state.lightPreset), 1);
    }
    refreshFog();
    if (typeof hooks.updateStandRange === "function") hooks.updateStandRange();
    updatePoleLighting();
    persistState();
    drawMinimap();
    notify(outside.length > 1 ? `${outside.length} tokens movidos livremente.` : `${outside[0].name} movido livremente.`, "ok");
  }

  // ---------- entrar e sair do carro ----------
  function boardCar(tokens, car, opts = {}) {
    const spec = VEHICLE_SPEC[car.type];
    const free = spec.cap - carPassengers(car).length;
    if (free <= 0) {
      if (!opts.quiet) notify(`${spec.label}: lotação máxima de ${spec.cap}.`, "warn");
      return;
    }
    const going = tokens.filter((t) => !t.inCar).slice(0, free);
    const cell = geo.lngLatToCell(car.cx, car.cy) || geo.clampCell(0, 0);
    going.forEach((t) => {
      t.inCar = car.id;
      t.freeCoords = null;
      t.col = cell.col;
      t.row = cell.row;
      // PR 40: ordem de entrada — o primeiro jogador vinculado
      // a entrar é o piloto (`vehicleDriver`, player-move.js).
      t.boardedAt = ++boardCounter;
    });
    if (!opts.keepSelection) {
      state.selectedTokenId = null;
      state.selectedTokenIds = [];
      if (typeof hooks.selectObject === "function") hooks.selectObject(car.id);
    }
    if (typeof hooks.syncTokenMarkers === "function") hooks.syncTokenMarkers();
    syncCarBadges();
    persistState();
    drawMinimap();
    if (!opts.quiet) {
      const msg = `${going.length} ${spec.em} · WASD conduz · selecione um passageiro e clique fora para sair.`;
      setStatus(msg);
      notify(msg, "ok");
    }
  }

  function exitCar(tokens, cell, lngLat, opts = {}) {
    // PR 40: se o piloto sai, a sessão de direção dele morre
    // junto — o controle passa para o próximo ocupante
    // vinculado (ou fica livre) sem o carro andar sozinho.
    for (const t of tokens) {
      if (t.inCar) {
        const car = getObjectHere(t.inCar);
        const driver = vehicleDriver(state, car);
        if (driver && driver.id === t.id) {
          remoteDrive.delete(t.inCar);
          driveStates.delete(t.inCar);
        }
      }
    }
    const used = new Set();
    tokens.forEach((t, i) => {
      let c = geo.clampCell(cell.col, cell.row);
      for (const [dc, dr] of SPIRAL) {
        const cc = geo.clampCell(cell.col + dc, cell.row + dr);
        const k = geo.cellIndex(cc.col, cc.row);
        const busy = state.tokens.some((o) => o !== t && !o.inCar && o.col === cc.col && o.row === cc.row);
        if (!used.has(k) && !busy) {
          c = cc;
          used.add(k);
          break;
        }
      }
      t.inCar = null;
      t.boardedAt = null;
      t.col = c.col;
      t.row = c.row;
      t.freeCoords = state.snapToGrid ? null : i === 0 ? geo.clampLngLat(lngLat.lng, lngLat.lat) : geo.cellToCenter(c.col, c.row);
      const entry = (runtime.tokenMarkers || new Map()).get(t.id);
      if (entry) entry.marker.setLngLat(tokenPos(t));
      if (t.type === "player" && t.vision > 0) applyFog(t.col, t.row, effVision(t, state.lightPreset), 1);
    });
    refreshFog();
    if (typeof hooks.syncTokenMarkers === "function") hooks.syncTokenMarkers();
    syncCarBadges();
    persistState();
    drawMinimap();
    if (!opts.quiet) {
      notify(tokens.length > 1 ? `${tokens.length} saíram do veículo.` : `${tokens[0].name} saiu do veículo.`, "ok");
    }
  }

  function releasePassengers(car) {
    const pass = carPassengers(car);
    if (!pass.length) return;
    const cell = geo.lngLatToCell(car.cx, car.cy) || geo.clampCell(0, 0);
    exitCar(pass, cell, { lng: car.cx, lat: car.cy });
  }

  function onCarClicked(car) {
    const going = getSelectedTokens().filter((t) => !t.inCar);
    if (going.length) boardCar(going, car);
    else {
      if (typeof hooks.selectObject === "function") hooks.selectObject(car.id);
      setStatus(`${VEHICLE_SPEC[car.type].label} selecionado: use WASD para conduzir · Esc solta.`);
    }
  }

  /** Fichinhas dos passageiros em cima do carro: clique para selecionar quem vai sair. */
  function syncCarBadges() {
    if (typeof hooks.renderCamCars === "function") hooks.renderCamCars();
    if (!runtime.mapLoaded) return;
    const map = hooks.map || runtime.map;
    if (!map) return;
    const live = new Set();
    for (const car of state.drawings) {
      if (!isVehicle(car)) continue;
      const pass = carPassengers(car);
      if (!pass.length) continue;
      live.add(car.id);
      const photo = !!VEHICLE_SPEC[car.type].photo;
      const sig = carBadgeSig(pass, isTokenSelected, photo);
      let b = carBadges.get(car.id);
      if (!b) {
        const createBadgeMarker = hooks.createBadgeMarker || null;
        let marker = null;
        let el = null;
        // PR 40: os gestos da fichinha valem nos dois caminhos
        // de criação — clique seleciona (mestre) e arrastar a
        // PRÓPRIA fichinha para fora sai do veículo (jogador,
        // via `hooks.onChipPointerDown` ligado no main.js).
        const bindBadgeEl = (el) => {
          el.addEventListener("mousedown", (ev) => ev.stopPropagation());
          el.addEventListener("pointerdown", (ev) => {
            const chip = ev.target && typeof ev.target.closest === "function" ? ev.target.closest("[data-tk]") : null;
            if (chip && typeof hooks.onChipPointerDown === "function") {
              if (hooks.onChipPointerDown(chip.dataset.tk, ev)) ev.stopPropagation();
            }
          });
          el.addEventListener("click", (ev) => {
            ev.stopPropagation();
            runtime.lastMarkerClickTime = nowFn();
            const chip = ev.target.closest("[data-tk]");
            if (chip && typeof hooks.selectToken === "function") hooks.selectToken(chip.dataset.tk, ev.shiftKey || ev.ctrlKey || ev.metaKey);
          });
        };
        const doc = hooks.document || (typeof document !== "undefined" ? document : null);
        if (createBadgeMarker && doc) {
          el = doc.createElement("div");
          el.className = "car-badge";
          bindBadgeEl(el);
          marker = createBadgeMarker(car, el);
        } else if (doc && typeof maplibregl !== "undefined") {
          el = doc.createElement("div");
          el.className = "car-badge";
          bindBadgeEl(el);
          marker = new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -16] })
            .setLngLat([car.cx, car.cy])
            .addTo(map);
        }
        if (!marker) continue; // sem DOM/MapLibre (Node/testes): o badge não existe, mas o `live` já foi marcado
        b = { marker, el, sig: "" };
        carBadges.set(car.id, b);
      }
      if (b.sig !== sig) {
        b.sig = sig;
        if (b.el) {
          b.el.innerHTML = pass
            .map((t) => {
              const img = photo && validImage(t.image);
              const mine = typeof hooks.isMyToken === "function" && hooks.isMyToken(t.id);
              return `<button type="button" class="cb-chip${img ? " has-img" : ""}${isTokenSelected(t.id) ? " selected" : ""}${mine ? " mine" : ""}" data-tk="${escapeHTML(t.id)}" style="--c:${t.color}" title="${escapeHTML(t.name)}${mine ? ": arraste para fora do veículo para sair" : ": clique para selecionar, depois clique fora do veículo para sair"}">${img ? "" : escapeHTML(initials(t.name))}</button>`;
            })
            .join("");
          if (photo)
            b.el.querySelectorAll(".cb-chip.has-img").forEach((chip) => {
              const t = pass.find((x) => x.id === chip.dataset.tk);
              if (t) chip.style.backgroundImage = `url("${t.image.replace(/"/g, "%22")}")`;
            });
        }
      }
      b.marker.setLngLat([car.cx, car.cy]);
    }
    for (const [id, b] of carBadges)
      if (!live.has(id)) {
        b.marker.remove();
        carBadges.delete(id);
      }
  }

  // ---------- dirigir (PR 41: automóvel real) ----------
  // W avança seguindo a frente atual, S recua, A gira a
  // frente 90° à esquerda e continua avançando nessa direção
  // enquanto segurar, D gira 90° à direita e avança. O giro
  // é animado por `spec.turn` (rad/s, a mesma mecânica de
  // giro de antes da PR 40) ao mesmo tempo em que o veículo
  // desloca por `spec.speed` ao longo da frente instantânea
  // (arco) — sem deslocamento lateral estático e sem a
  // direção do mapa mandar em nada. Segurar A/D não gira sem
  // parar: cada comando novo pede um alvo de 90°; depois de
  // alcançá-lo, o veículo segue reto na nova frente. Um
  // toque curto também completa os 90° avançando (o alvo
  // sobrevive a soltar a tecla), e repetir o toque gira
  // outros 90°. A+D se cancelam; S+A/D recua em arco com a
  // frente girando para o lado pedido.
  // Sessões: a do mestre é o `driveKeys` de sempre sobre o
  // veículo selecionado; as dos pilotos vivem em `remoteDrive`
  // (uma por veículo, com expiração sem heartbeat). No mesmo
  // veículo, o mestre vence o piloto. Uma lógica só
  // (`driveOneCar`) para bicicleta, automóveis, piloto e
  // mestre — passageiros e câmera de perseguição acompanham
  // porque badge/chase leem posição e `rot` a cada frame.
  const REMOTE_DRIVE_TTL_MS = 1500;

  function ensureDriveLoop() {
    if (!driveRAF) {
      driveLast = nowFn();
      driveRAF = raf(driveLoop);
    }
  }

  function driveStateFor(car, source) {
    let st = driveStates.get(car.id);
    if (!st || st.source !== source) {
      st = { source, prevKeys: new Set(), targetRot: null };
      driveStates.set(car.id, st);
    }
    return st;
  }

  /**
   * Registra a transição de teclas de uma fonte e, se um giro
   * novo começou (A ou D passou a mandar sozinho), soma 90°
   * ao alvo. Chamado na entrada (tecla/intenção), não só no
   * frame: um toque mais curto que um frame não se perde.
   */
  function queueSteering(car, source, beforeKeys, afterKeys) {
    const st = driveStateFor(car, source);
    const before = driveCommand(beforeKeys).steer;
    const after = driveCommand(afterKeys).steer;
    if (after && after !== before) {
      const base = st.targetRot === null ? car.rot : st.targetRot;
      st.targetRot = normalizeAngle(base + (after * Math.PI) / 2);
    }
    st.prevKeys = new Set(afterKeys);
    if (st.targetRot !== null) ensureDriveLoop();
    return st;
  }

  function hasPendingTurn(carId) {
    const st = driveStates.get(carId);
    return !!(st && st.targetRot !== null);
  }

  function driveKey(e) {
    const k = DRIVE_KEYS[e.key.toLowerCase()];
    if (!k || !selectedCar()) return false;
    if (typeof e.preventDefault === "function") e.preventDefault();
    const veh = selectedCar();
    if (veh.faulty) {
      const nowT = nowFn();
      if (nowT - faultyWarn > 2500) {
        faultyWarn = nowT;
        notify(`${VEHICLE_SPEC[veh.type].label} com defeito: não anda.`, "warn");
      }
      return true;
    }
    // O mestre assume: a sessão do piloto deste veículo morre.
    remoteDrive.delete(veh.id);
    const before = new Set(driveKeys);
    driveKeys.add(k);
    queueSteering(veh, "gm", before, driveKeys);
    ensureDriveLoop();
    return true;
  }

  /**
   * Soltar uma tecla do mestre (keyup/blur vindos de
   * `build.js`). Soltar D com A ainda segurado faz A passar a
   * mandar sozinho — o giro de 90° à esquerda é pedido aqui.
   */
  function releaseDriveKey(key) {
    const k = DRIVE_KEYS[String(key || "").toLowerCase()];
    if (!k) return false;
    const veh = selectedCar();
    const before = new Set(driveKeys);
    driveKeys.delete(k);
    if (veh && before.has(k)) queueSteering(veh, "gm", before, driveKeys);
    return true;
  }

  function releaseAllDriveKeys() {
    driveKeys.clear();
  }

  /**
   * Sessão de direção de um piloto (intenção validada em
   * player-move.js, ou direção otimista no aparelho dele).
   * `keys` vazio encerra a sessão, mas um giro já pedido
   * completa avançando. Devolve false se o mestre está
   * dirigindo este veículo agora.
   */
  function setDriveKeys(carId, keys, opts = {}) {
    const clean = [...new Set((keys || []).filter((k) => ["w", "a", "s", "d"].includes(k)))];
    const car = getObjectHere(carId);
    const source = opts.source || null;
    if (!clean.length) {
      const prev = remoteDrive.get(carId);
      remoteDrive.delete(carId);
      if (car && isVehicle(car)) queueSteering(car, source, prev ? prev.keys : [], []);
      return true;
    }
    const gmCar = driveKeys.size ? selectedCar() : null;
    if (gmCar && gmCar.id === carId) return false;
    const prev = remoteDrive.get(carId);
    const before = prev && prev.source === source ? prev.keys : [];
    remoteDrive.set(carId, { keys: new Set(clean), source, lastSeen: nowFn() });
    if (car && isVehicle(car)) queueSteering(car, source, before, clean);
    ensureDriveLoop();
    return true;
  }

  function clearDriveSession(carId) {
    remoteDrive.delete(carId);
    driveStates.delete(carId);
  }

  function stopDrive() {
    if (driveRAF) caf(driveRAF);
    driveRAF = 0;
    if (driveDirty) {
      driveDirty = false;
      refreshCars();
      if (typeof hooks.refreshSelectionOutline === "function") hooks.refreshSelectionOutline();
      if (typeof hooks.positionWheel === "function") hooks.positionWheel();
      if (typeof hooks.updateObjPanel === "function") hooks.updateObjPanel();
      updatePoleLighting();
      syncCarBadges();
      drawMinimap();
      persistState();
    }
  }

  function driveOneCar(car, keys, dt, now, source = "gm") {
    const spec = VEHICLE_SPEC[car.type];
    const st = driveStateFor(car, source);
    const command = driveCommand(keys);
    let throttle = command.throttle;
    // Completando um giro pedido (toque curto já solto), o
    // veículo continua avançando em arco até a nova frente.
    if (!throttle && st.targetRot !== null && !(keys.has("w") && keys.has("s"))) throttle = 1;
    if (!throttle && st.targetRot === null) return false;

    const oldRot = car.rot;
    let turnStep = 0;
    if (st.targetRot !== null) {
      const diff = normalizeAngle(st.targetRot - oldRot);
      const maxStep = Math.max(0, Number(spec.turn) || 0) * dt;
      turnStep = clamp(diff, -maxStep, maxStep);
      car.rot = normalizeAngle(oldRot + turnStep);
      if (Math.abs(diff) <= Math.abs(turnStep) + 1e-12) st.targetRot = null;
    }
    // Frente média do frame: desloca ao longo do arco, nunca
    // de lado em relação à frente instantânea.
    const heading = oldRot + turnStep / 2;
    const dist = spec.speed * dt * throttle;
    const dx = Math.cos(heading);
    const dy = Math.sin(heading);
    const [lng, lat] = geo.clampLngLat(
      car.cx + (dx * dist) / METERS_PER_DEG_LON,
      car.cy + (dy * dist) / METERS_PER_DEG_LAT,
    );
    car.cx = lng;
    car.cy = lat;
    driveDirty = true;
    if (dist && now - driveEmit > 150) {
      driveEmit = now;
      emitSmoke(car, now, puffs, "rear", randomFn);
    }
    const cell = geo.lngLatToCell(lng, lat);
    const key = `${car.id}:${cell ? `${cell.col},${cell.row}` : ""}`;
    if (key !== driveCell) {
      driveCell = key;
      let fogChanged = false;
      for (const t of carPassengers(car)) {
        if (cell) {
          t.col = cell.col;
          t.row = cell.row;
        }
        if (t.type === "player" && t.vision > 0 && applyFog(t.col, t.row, effVision(t, state.lightPreset), 1)) fogChanged = true;
      }
      if (fogChanged) refreshFog();
      updatePoleLighting();
      drawMinimap();
      if (typeof hooks.broadcastStateSoon === "function") hooks.broadcastStateSoon();
    }
    return true;
  }

  /**
   * Um frame da direção (mestre + pilotos). Devolve `true` se
   * deve continuar e `false` se deve parar. `driveLoop()` só
   * agenda o próximo frame — os testes chamam `driveStep()`
   * direto, com relógio falso.
   */
  function driveStep(now) {
    const dt = clamp((now - driveLast) / 1000, 0, 0.05);
    driveLast = now;
    const active = [];
    const activeIds = new Set();
    const gmCar = driveKeys.size ? selectedCar() : null;
    if (gmCar && !gmCar.faulty) {
      active.push({ car: gmCar, keys: driveKeys, source: "gm" });
      activeIds.add(gmCar.id);
    }
    for (const [carId, session] of [...remoteDrive]) {
      if (now - session.lastSeen > REMOTE_DRIVE_TTL_MS) {
        // Piloto sumiu segurando a direção: cancela também o
        // giro pendente — veículo não anda sozinho.
        remoteDrive.delete(carId);
        driveStates.delete(carId);
        continue;
      }
      if (gmCar && gmCar.id === carId) continue; // mestre vence
      const car = getObjectHere(carId);
      if (!isVehicle(car) || car.faulty || !session.keys.size) {
        remoteDrive.delete(carId);
        if (!isVehicle(car) || car.faulty) driveStates.delete(carId);
        continue;
      }
      active.push({ car, keys: session.keys, source: session.source });
      activeIds.add(carId);
    }
    // Giros pedidos por toque curto completam mesmo sem tecla
    // segurada — desde que a fonte ainda possa dirigir: o
    // mestre sempre; o piloto, só se continua sendo o piloto.
    for (const [carId, st] of [...driveStates]) {
      if (st.targetRot === null || activeIds.has(carId)) continue;
      const car = getObjectHere(carId);
      if (!isVehicle(car) || car.faulty) {
        driveStates.delete(carId);
        continue;
      }
      if (st.source !== "gm") {
        const driver = vehicleDriver(state, car);
        if (!driver || driver.ownerUid !== st.source) {
          driveStates.delete(carId);
          continue;
        }
      }
      active.push({ car, keys: new Set(), source: st.source });
      activeIds.add(carId);
    }
    if (!active.length) {
      stopDrive();
      return false;
    }
    for (const { car, keys, source } of active) driveOneCar(car, keys, dt, now, source);
    if (now - driveRender > 33) {
      driveRender = now;
      for (const { car } of active) {
        if (typeof hooks.sendCars === "function") hooks.sendCars(car);
        const b = carBadges.get(car.id);
        if (b) b.marker.setLngLat([car.cx, car.cy]);
      }
      if (typeof hooks.drawVisionFogSoon === "function") hooks.drawVisionFogSoon();
      refreshCars();
      if (typeof hooks.refreshSelectionOutline === "function") hooks.refreshSelectionOutline();
      if (typeof hooks.positionWheel === "function") hooks.positionWheel();
    }
    return true;
  }
  function driveLoop() {
    const now = nowFn();
    if (!driveStep(now)) return;
    driveRAF = raf(driveLoop);
  }

  // ---------- fumaça (poucas partículas, uma única fonte) ----------
  function tickSmoke() {
    if (!runtime.mapLoaded) return;
    // PR 42: aba oculta não emite nem redesenha fumaça/fogo.
    // As partículas envelhecem pelo relógio (born), então ao
    // voltar as velhas expiram e o tick redesenha/limpa a fonte.
    if (doc && doc.hidden) return;
    const now = nowFn();
    tickFire({ state, runtime, hooks, fire }, now);
    // veículo parado solta só um fiozinho (com defeito: fumaça escura da frente); fogueira solta fumaça.
    // Apenas se estiver na tela e com zoom perto.
    const map = hooks.map || runtime.map;
    const zoom = hooks.getZoom ? hooks.getZoom() : map && typeof map.getZoom === "function" ? map.getZoom() : 0;
    if (zoom >= 15.5 && map && typeof map.getBounds === "function") {
      const b = map.getBounds();
      const driving = driveKeys.size ? selectedCar() : null;
      const drivingIds = new Set(remoteDrive.keys());
      if (driving) drivingIds.add(driving.id);
      for (const car of state.drawings) {
        const veh = isVehicle(car);
        if ((!veh && car.type !== "campfire") || drivingIds.has(car.id)) continue;
        if (veh && VEHICLE_SPEC[car.type].smoke === false) continue;
        const every = car.type === "campfire" ? 260 : car.faulty ? 320 : 1100;
        if (now - (lastPuff.get(car.id) || 0) < every) continue;
        if (car.cx < b.getWest() || car.cx > b.getEast() || car.cy < b.getSouth() || car.cy > b.getNorth()) continue;
        lastPuff.set(car.id, now);
        emitSmoke(car, now, puffs, car.faulty ? "front" : "rear", randomFn);
      }
    }
    for (let i = puffs.length - 1; i >= 0; i--) if (now - puffs[i].born > SMOKE_LIFE) puffs.splice(i, 1);
    if (!puffs.length && !smokeHad) return;
    smokeHad = puffs.length > 0;
    if (!map) return;
    const src = map.getSource("smoke-source");
    if (!src) return;
    src.setData({
      type: "FeatureCollection",
      features: puffs.map((p) => {
        const t = (now - p.born) / SMOKE_LIFE;
        const r = (0.35 + 1.5 * t) * (p.k || 1),
          rise = (p.h0 === undefined ? 0.2 : p.h0) + 0.7 + 3.4 * t;
        const ring = [];
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          ring.push([
            p.lng + (p.dx * t * 2 + Math.cos(a) * r) / METERS_PER_DEG_LON,
            p.lat + (p.dy * t * 2 + Math.sin(a) * r) / METERS_PER_DEG_LAT,
          ]);
        }
        ring.push(ring[0]);
        return {
          type: "Feature",
          properties: { base: rise, height: rise + r, color: p.dark ? mixHex([38, 38, 44], [175, 175, 185], t) : mixHex([92, 92, 102], [210, 210, 220], t) },
          geometry: { type: "Polygon", coordinates: [ring] },
        };
      }),
    });
  }

  return {
    selectedCar,
    carPassengers,
    refreshCars,
    pickCar,
    getSelectedTokens,
    isTokenSelected,
    refreshTokenSelectionUI,
    setTokenSelection,
    beginBoxSelect,
    updateBoxSelect,
    finishBoxSelect,
    groupMoveBy,
    moveSelectedTokensTo,
    boardCar,
    exitCar,
    releasePassengers,
    onCarClicked,
    syncCarBadges,
    driveKey,
    releaseDriveKey,
    releaseAllDriveKeys,
    hasPendingTurn,
    setDriveKeys,
    clearDriveSession,
    stopDrive,
    driveStep,
    driveLoop,
    emitSmoke: (obj, now, mode) => emitSmoke(obj, now, puffs, mode, randomFn),
    tickSmoke,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get driveKeys() { return driveKeys; },
      get remoteDrive() { return remoteDrive; },
      get driveStates() { return driveStates; },
      get carBadges() { return carBadges; },
      get lastPuff() { return lastPuff; },
      get puffs() { return puffs; },
      get driveRAF() { return driveRAF; },
      get driveDirty() { return driveDirty; },
      get boxSel() { return boxSel; },
      get fire() { return fire; },
    },
  };
}

export default createVehicles;
