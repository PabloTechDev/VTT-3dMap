/**
 * Xandre — src/camera/sync.js
 * PR 7 (main.js: init do mapa + câmera/sync + bootstrap)
 *
 * Sincronização entre as abas (mestre ↔ jogadores), extraída
 * VERBATIM da seção 12b de `mapa3d.js` (linhas 5547–5893):
 * `sendSync`, `broadcastStateNow`, `broadcastStateSoon`
 * (debounce de 120 ms, original), `sendCam`, `sendCars`,
 * `openPlayersTab`, `onSyncMessage`, `applyRemoteState`,
 * `applyRemoteCam`, `applyRemoteCars`.
 *
 * Mensagens (formato original — `t`, não `type`):
 * - `{ t: "state", payload, camMode }` — estado completo;
 * - `{ t: "cam", cam, mode, live }` — câmera dos jogadores
 *   (PR 23: `cam.interior` é o id do pai quando a câmera foi
 *   definida dentro de um interior — ver
 *   `alignInteriorWithPlayerCam`);
 * - `{ t: "cars", cars: [{ id, cx, cy, rot }] }` — carros;
 * - `{ t: "hello" }` — a aba dos jogadores anuncia que abriu
 *   (tratado em `bindCamEvents`, em `camera.js`).
 *
 * O que era global virou argumento/closure de
 * `createSync({ state, geo, region, runtime, env, hooks, deps, getStore, camRuntime })`:
 * - `state`/`geo`/`region` (PR 1): `env.playersMode` (PR 1,
 *   `resolveEnv`) é o `PLAYERS_MODE` do original; `env.roomParam`
 *   é o `ROOM_PARAM`.
 * - `runtime.syncChan` (PR 1) é o `BroadcastChannel` aberto
 *   AQUI — no `createRuntime` do PR 1 ele só foi declarado
 *   (`null`), como documentado lá. `createSync()` abre o canal
 *   `SYNC_CHANNEL` (`"jojo_vtt_sync_v1"`) e registra
 *   `onSyncMessage` nele. Em Node/teste, sem `BroadcastChannel`
 *   (nem global, nem injetado em `hooks.BroadcastChannel`), o
 *   canal vira no-op: `runtime.syncChan` fica `null`, `sendSync`
 *   só tenta a nuvem, e nada lança — divergência intencional
 *   documentada (o original lançaria `ReferenceError` fora do
 *   navegador).
 * - `getStore()` é um thunk para o `store` do PR 1 (criado
 *   DEPOIS do sync no `main.js`): `applyPayload`,
 *   `sanitizeCam` e `buildSavePayload` são lidos na hora da
 *   chamada, nunca na criação.
 * - `deps` é a caixa mutável do `main.js` (PR 4): `chrome`
 *   (applyViewModeUI/applyLayersUI), `wind` (applyMapLight),
 *   `fog` (refreshFog), `tokens` (syncTokenMarkers), `pins`
 *   (buildPinMarkers), `drawings` (afterPayloadBuild),
 *   `vehicles` (refreshCars/syncCarBadges/emitSmoke), `camera`
 *   (`camToJump`).
 * - `camRuntime` é a caixa mutável COMPARTILHADA com
 *   `createCamera()` (`src/camera/camera.js`): `chaseOn`,
 *   `playersGotFirst`, `lastRemoteSmoke` eram globais da
 *   seção 12b e são lidos/escritos pelos dois lados
 *   (`applyRemoteState`/`applyRemoteCam` desligam o chase;
 *   `applyRemoteCars` marca a fumaça remota). Sem ela, cada
 *   factory cria a sua — o `main.js` sempre passa a mesma.
 * - Nuvem (seção 12e): `cloud`/`cloudSend` ainda não migraram;
 *   são `hooks.cloud` (`{ room, master }`) e
 *   `hooks.cloudSend` (função). Sem eles, `sendSync` só usa o
 *   canal local — o PR do online os ligará.
 * - `notify` chega por `hooks` (o `main.js` o liga ao
 *   `showToast` do PR 6). `performance.now()` é
 *   `hooks.now` quando injetado (testes com relógio falso).
 *
 * INVARIANTE: a aba dos jogadores NUNCA grava o save — o
 * `state.viewMode` é `"player"` (PR 1) e `persistState()`
 * retorna sem gravar quando ele está ativo; `onSyncMessage`
 * e `applyRemoteState` não chamam `persistState` em nenhum
 * caminho.
 */

"use strict";

import { SYNC_CHANNEL } from "../config/constants.js";
import { getObject } from "../entities/objects.js";
import { isVehicle } from "../entities/specs.js";
import { findParentOf } from "../entities/interiors.js";
import { CHASE, CHASE_TYPE } from "./camera.js";

export { SYNC_CHANNEL, CHASE, CHASE_TYPE };
/** Debounce original de `broadcastStateSoon` (seção 12b). */
export const SYNC_DEBOUNCE_MS = 120;
/** Atraso original de `openPlayersTab` até o primeiro envio. */
export const PLAYERS_TAB_FIRST_SYNC_MS = 1200;

export function createSync({ state, geo, region, runtime = {}, env = {}, hooks = {}, deps = {}, getStore = null, camRuntime = null } = {}) {
  if (!state || !geo) {
    throw new Error("createSync({ state, geo }): state e geo são obrigatórios.");
  }
  if (!region) {
    throw new Error("createSync({ state, geo, region }): region é obrigatória.");
  }
  const playersMode = !!env.playersMode;
  const notify = hooks.notify || (() => {});
  const setTimeoutFn = hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimeoutFn = hooks.clearTimeout || ((id) => clearTimeout(id));
  const nowFn = hooks.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const store = () => (typeof getStore === "function" ? getStore() : null);
  const cam = camRuntime || { chaseOn: false, playersGotFirst: false, lastRemoteSmoke: 0 };
  const cloud = () => hooks.cloud || null;
  const cloudSend = (msg) => {
    const c = cloud();
    if (c && c.room && c.master && typeof hooks.cloudSend === "function") hooks.cloudSend(msg);
  };

  let syncTimer = null;

  // --- canal entre abas ------------------------------------------------
  const BC =
    hooks.BroadcastChannel !== undefined
      ? hooks.BroadcastChannel
      : typeof BroadcastChannel !== "undefined"
        ? BroadcastChannel
        : null;
  if (BC) {
    try {
      runtime.syncChan = new BC(SYNC_CHANNEL);
      runtime.syncChan.onmessage = onSyncMessage;
    } catch (err) {
      // Sem BroadcastChannel utilizável (ex.: Node sem injeção):
      // o sync vira no-op local e só a nuvem (se houver) envia.
      runtime.syncChan = null;
      if (typeof hooks.warn === "function") hooks.warn("BroadcastChannel indisponível; sync entre abas desativado.", err);
    }
  } else {
    runtime.syncChan = null;
  }

  // ---------- envio (mestre → jogadores) ----------
  function sendSync(msg) {
    if (playersMode) return;
    const c = cloud();
    if (c && c.room && c.master) cloudSend(msg);
    if (!runtime.syncChan) return;
    try {
      runtime.syncChan.postMessage(msg);
    } catch (err) {
      console.warn("Falha ao sincronizar com a aba dos jogadores:", err);
    }
  }
  function broadcastStateNow() {
    const s = store();
    if (!s) return;
    sendSync({ t: "state", payload: s.buildSavePayload(), camMode: state.camMode });
  }
  function broadcastStateSoon() {
    const c = cloud();
    if (playersMode || (!runtime.syncChan && !(c && c.room && c.master))) return;
    clearTimeoutFn(syncTimer);
    syncTimer = setTimeoutFn(broadcastStateNow, SYNC_DEBOUNCE_MS);
  }
  function sendCam(live) {
    sendSync({ t: "cam", cam: state.playerCam, mode: state.camMode, live: !!live });
  }
  function sendCars(car) {
    sendSync({ t: "cars", cars: [{ id: car.id, cx: car.cx, cy: car.cy, rot: car.rot }] });
  }

  /**
   * PR 23 — a sessão de interior da aba dos jogadores DERIVA da
   * câmera dos jogadores (`state.playerCam.interior`, id do pai):
   * o mestre define a câmera lá dentro, os jogadores entram no
   * mesmo interior; a câmera volta para a cidade, eles saem. É a
   * mudança mínima que faltava para o item 1 — a sessão continua
   * local por aba (`runtime.activeInterior`, PR 21), só passa a
   * ser guiada pelo `playerCam`, que já viaja no `state` e no
   * `cam` (local e Firebase). Sem os hooks de interior (uso
   * isolado), não faz nada. Idempotente: entrar no mesmo pai
   * de novo é no-op (`enterInterior` retorna `already`), e sair
   * de fora também — pode rodar a cada `cam` ao vivo sem custo.
   * Com câmera de veículo (`camMode !== "free"`), o chase assume
   * e o interior sai (a câmera do carro é da cidade).
   */
  function alignInteriorWithPlayerCam() {
    if (!playersMode) return;
    if (state.camMode !== "free") {
      if (typeof hooks.exitInterior === "function") hooks.exitInterior();
      return;
    }
    const interiorId =
      state.playerCam && typeof state.playerCam.interior === "string"
        ? state.playerCam.interior
        : null;
    if (interiorId) {
      if (typeof hooks.enterInterior === "function") hooks.enterInterior(interiorId);
    } else if (typeof hooks.exitInterior === "function") {
      hooks.exitInterior();
    }
  }

  // ---------- mestre: câmera dos jogadores ----------
  function openPlayersTab() {
    const loc = hooks.location || (typeof location !== "undefined" ? location : null);
    const win = hooks.window || (typeof window !== "undefined" ? window : null);
    if (!loc || !win || typeof win.open !== "function") {
      notify("Não foi possível abrir a aba dos jogadores neste ambiente.", "warn");
      return;
    }
    const u = new URL(loc.href);
    u.search = "?view=players&local=1" + (env.roomParam ? `&room=${env.roomParam}` : ""); // local=1: aba espelhada deste navegador (não é a entrada online)
    u.hash = "";
    const w = win.open(u.toString(), "jojo_vtt_players");
    if (!w) notify("O navegador bloqueou a nova aba. Permita pop-ups para esta página.", "warn");
    else setTimeoutFn(broadcastStateNow, PLAYERS_TAB_FIRST_SYNC_MS);
  }

  // ---------- jogadores: recebimento ----------
  function onSyncMessage(ev) {
    const m = ev.data;
    if (!m || typeof m !== "object") return;
    if (m.t === "state") applyRemoteState(m);
    else if (m.t === "cam") applyRemoteCam(m);
    else if (m.t === "cars") applyRemoteCars(m);
  }

  function applyRemoteState(m) {
    const s = store();
    if (!s) return;
    try {
      // PR 40: movimento otimista do próprio jogador não volta
      // para trás com broadcast atrasado (moveSeq pendente).
      if (typeof hooks.reconcileLocalMove === "function") hooks.reconcileLocalMove(m.payload);
      s.applyPayload(m.payload);
    } catch (err) {
      console.warn("Estado recebido inválido:", err);
      return;
    }
    state.viewMode = "player";
    state.selectedTokenId = null;
    state.selectedTokenIds = [];
    state.selectedObjectId = null;
    state.selectedObjectIds = [];
    const prevMode = state.camMode;
    state.camMode = m.camMode || "free";
    if (prevMode !== "free" && state.camMode === "free") cam.chaseOn = false;
    if (runtime.mapLoaded) {
      if (deps.chrome && typeof deps.chrome.applyViewModeUI === "function") deps.chrome.applyViewModeUI();
      if (deps.chrome && typeof deps.chrome.applyLayersUI === "function") deps.chrome.applyLayersUI();
      if (deps.wind && typeof deps.wind.applyMapLight === "function") deps.wind.applyMapLight();
      // PR 46: a paleta do mestre chega em settings — reaplica
      // o terreno na aba dos jogadores junto da luz.
      if (deps.mapApp && typeof deps.mapApp.applyMapPalette === "function") deps.mapApp.applyMapPalette();
      // PR 56: o tempo do mestre chega em settings — jogador vê a mesma chuva.
      if (deps.weather && typeof deps.weather.applyWeather === "function") deps.weather.applyWeather();
      if (deps.fog && typeof deps.fog.refreshFog === "function") deps.fog.refreshFog();
      if (deps.tokens && typeof deps.tokens.syncTokenMarkers === "function") deps.tokens.syncTokenMarkers();
      if (deps.pins && typeof deps.pins.buildPinMarkers === "function") deps.pins.buildPinMarkers();
      if (deps.drawings && typeof deps.drawings.afterPayloadBuild === "function") deps.drawings.afterPayloadBuild();
      // PR 23: o `payload` traz `settings.playerCam` (com
      // `interior`, quando a câmera foi definida lá dentro) — a
      // aba dos jogadores entra/sai do interior junto com ele.
      alignInteriorWithPlayerCam();
    }
    // PR 40: vínculo/papel podem ter mudado — joystick e status
    // do jogador acompanham o estado recebido, mesmo se o mapa
    // ainda não terminou de carregar.
    if (deps.movement && typeof deps.movement.refreshUI === "function") deps.movement.refreshUI();
    if (!cam.playersGotFirst && runtime.map) {
      cam.playersGotFirst = true;
      if (state.camMode === "free") {
        const jump = deps.camera && typeof deps.camera.camToJump === "function"
          ? deps.camera.camToJump(state.playerCam)
          : { center: state.playerCam.center, zoom: state.playerCam.zoom, pitch: state.playerCam.pitch, bearing: state.playerCam.bearing };
        runtime.map.jumpTo(jump);
      }
    }
  }

  function applyRemoteCam(m) {
    const s = store();
    if (!s) return;
    if (m.cam) state.playerCam = s.sanitizeCam(m.cam);
    const prev = state.camMode;
    state.camMode = m.mode || "free";
    cam.playersGotFirst = true;
    if (!runtime.map) return;
    // PR 23: a câmera nova pode ser de um interior (entra nele)
    // ou da cidade (sai dele) — ou de um veículo (o chase assume
    // e o interior sai). Antes do salto, para o salto pousar no
    // contexto certo.
    alignInteriorWithPlayerCam();
    if (state.camMode !== "free") return; // o loop da câmera do carro assume
    if (prev !== "free") cam.chaseOn = false;
    if (m.live) {
      if (m.smooth) runtime.map.easeTo({ ...camToJumpLocal(state.playerCam), duration: 160, easing: (t) => t });
      else runtime.map.jumpTo(camToJumpLocal(state.playerCam));
    } else runtime.map.easeTo({ ...camToJumpLocal(state.playerCam), duration: 900 });
  }

  function applyRemoteCars(m) {
    if (!Array.isArray(m.cars)) return;
    const now = nowFn();
    let any = false;
    for (const c of m.cars) {
      const car = getObject(state, c.id);
      if (!isVehicle(car)) continue;
      // PR 55: veículo guardado num interior não anda pela
      // rua — a posição dele é relativa ao pai e só muda com
      // o pai (broadcast de estado). Um `cars` com ele dentro
      // não pode soltar o acoplamento (cx/cy sem lx/ly).
      if (findParentOf(state, car.id)) continue;
      // PR 40: o piloto dirigindo otimista no próprio aparelho
      // não é puxado para trás pela posição (atrasada) do
      // mestre; ao soltar as teclas, o próximo cars/state
      // converge para a posição autoritativa.
      if (typeof hooks.isLocallyDriving === "function" && hooks.isLocallyDriving(c.id)) continue;
      const moved = car.cx !== c.cx || car.cy !== c.cy;
      car.cx = c.cx;
      car.cy = c.cy;
      car.rot = c.rot;
      any = true;
      if (moved && now - cam.lastRemoteSmoke > 150) {
        cam.lastRemoteSmoke = now;
        if (deps.vehicles && typeof deps.vehicles.emitSmoke === "function") deps.vehicles.emitSmoke(car, now);
      }
    }
    if (!any || !runtime.mapLoaded) return;
    if (deps.vehicles && typeof deps.vehicles.refreshCars === "function") deps.vehicles.refreshCars();
    if (deps.vehicles && typeof deps.vehicles.syncCarBadges === "function") deps.vehicles.syncCarBadges();
    if (typeof hooks.drawVisionFogSoon === "function") hooks.drawVisionFogSoon();
  }

  /** `camToJump` local (mesma fórmula da `camera.js`); o sync
   *  não importa a câmera para não criar ciclo entre módulos. */
  function camToJumpLocal(c) {
    return deps.camera && typeof deps.camera.camToJump === "function"
      ? deps.camera.camToJump(c)
      : { center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing };
  }

  return {
    sendSync,
    broadcastStateNow,
    broadcastStateSoon,
    sendCam,
    sendCars,
    openPlayersTab,
    onSyncMessage,
    applyRemoteState,
    applyRemoteCam,
    applyRemoteCars,
    SYNC_CHANNEL,
    SYNC_DEBOUNCE_MS,
    PLAYERS_TAB_FIRST_SYNC_MS,
    // Caixa compartilhada com a câmera (ver `camRuntime` acima).
    camRuntime: cam,
    // `playersGotFirst` é lido pelo `map.js` (seção 10) e pela
    // câmera; exposto como getter para sempre refletir a caixa.
    get playersGotFirst() { return cam.playersGotFirst; },
    // Introspecção para testes (não faz parte da API do sync).
    _debug: {
      get playersGotFirst() { return cam.playersGotFirst; },
      set playersGotFirst(v) { cam.playersGotFirst = v; },
      get syncChan() { return runtime.syncChan; },
      get channelAvailable() { return !!runtime.syncChan; },
      get syncTimer() { return syncTimer; },
    },
  };
}

export default createSync;
