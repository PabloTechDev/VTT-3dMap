/**
 * Xandre — src/camera/camera.js
 * PR 7 (main.js: init do mapa + câmera/sync + bootstrap)
 *
 * Câmera dos jogadores e câmera em 3ª pessoa do carro, extraída
 * VERBATIM da seção 12b de `mapa3d.js` (linhas 5547–5893):
 * `CHASE`, `CHASE_TYPE`, `camToJump`, `currentMapCam`,
 * `setCamControl`, `onControlledMove`, `setPlayerCamHere`,
 * `setCamMode`, `renderCamCars`, `renderCamUI`,
 * `updatePcamMarker`, `bindCamEvents`, `chaseTick`,
 * `playersKeys`.
 *
 * O que era global virou argumento/closure de
 * `createCamera({ state, geo, region, runtime, env, hooks, deps, camRuntime })`:
 * - `state`/`geo`/`region` (PR 1): `env.playersMode` é o
 *   `PLAYERS_MODE` do original.
 * - `runtime.map` / `runtime.mapLoaded` (PR 1): o mapa criado
 *   por `initMap` (PR 7, `src/map/map.js`).
 * - `deps` é a caixa mutável do `main.js` (PR 4): `sync`
 *   (`sendCam`, `broadcastStateNow`, `openPlayersTab`) e
 *   `store` (`persistSoon`) são lidos A CADA CHAMADA, nunca
 *   na criação — o `main.js` preenche a caixa depois.
 * - `camRuntime` é a caixa mutável COMPARTILHADA com
 *   `createSync()` (`src/camera/sync.js`): `gmCamBackup`,
 *   `camSendRAF`, `pcamMarker`, `chaseOn`, `chaseCur`,
 *   `chaseStart`, `chaseLast`, `lastRemoteSmoke` eram globais
 *   da seção 12b. Sem ela, cada factory cria a sua — o
 *   `main.js` sempre passa a mesma.
 * - `maplibregl.Marker` é injetado: `hooks.mapLib.Marker`
 *   (via `ctx.mapLib` no `main.js`) ou `hooks.createMarker`
 *   (testes). Sem nenhum dos dois, `updatePcamMarker` não
 *   cria o marcador em vez de lançar `ReferenceError`.
 * - `requestAnimationFrame` é `hooks.requestAnimationFrame`
 *   quando injetado (testes), senão o global do navegador.
 * - `phoneToggle` / `phoneEscape` (seção 12c, celular) ainda
 *   não migraram: são `hooks.phoneToggle` / `hooks.phoneEscape`
 *   (no-op por padrão; o PR do celular os ligará). Sem eles,
 *   `playersKeys` ignora `p` / `Escape` em vez de lançar.
 * - `notify` / `setStatus` chegam por `hooks` (o `main.js`
 *   os liga ao `showToast` do PR 6 e ao `setStatus` do PR 6).
 *
 * Tempos e constantes originais, sem arredondar: `CHASE`
 * (`zoom 20.7, pitch 66, ahead 16, posRate 6, angRate 3.2`),
 * `CHASE_TYPE` (bus/metro/bike), rampa de entrada de 1.200 ms,
 * `easeTo` de 700 ms ao soltar o controle.
 */

"use strict";

import { $ , escapeHTML, ic } from "../core/utils.js";
import { METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../config/constants.js";
import { getObject } from "../entities/objects.js";
import { VEHICLE_SPEC, isVehicle } from "../entities/specs.js";
import { findParentOf } from "../entities/interiors.js";

/** Constantes originais da câmera em 3ª pessoa (seção 12b). */
export const CHASE = { zoom: 20.7, pitch: 66, ahead: 16, posRate: 6, angRate: 3.2 };
// ajuste por tipo de veículo (maior = câmera mais afastada; ônibus e metrô são grandes)
export const CHASE_TYPE = {
  car: {},
  bus: { zoom: 20.1, ahead: 24 },
  metro: { zoom: 19.3, ahead: 40 },
  bike: { zoom: 21.4, ahead: 8 },
};

export function createCamera({ state, geo, region, runtime = {}, env = {}, hooks = {}, deps = {}, camRuntime = null } = {}) {
  if (!state || !geo) {
    throw new Error("createCamera({ state, geo }): state e geo são obrigatórios.");
  }
  if (!region) {
    throw new Error("createCamera({ state, geo, region }): region é obrigatória.");
  }
  const playersMode = !!env.playersMode;
  const getEl = hooks.getEl || $;
  const notify = hooks.notify || (() => {});
  const setStatus = hooks.setStatus || (() => {});
  const raf = hooks.requestAnimationFrame || ((fn) => {
    if (typeof requestAnimationFrame !== "undefined") return requestAnimationFrame(fn);
    return setTimeout(() => fn(typeof performance !== "undefined" ? performance.now() : Date.now()), 16);
  });
  const sync = () => deps.sync || null;
  const store = () => deps.store || null;
  const persistSoon = () => {
    const s = store();
    if (s && typeof s.persistSoon === "function") s.persistSoon();
    else if (typeof hooks.persistSoon === "function") hooks.persistSoon();
  };
  const sendCam = (live) => {
    const s = sync();
    if (s && typeof s.sendCam === "function") s.sendCam(live);
  };
  const cam = camRuntime || {
    gmCamBackup: null,
    camSendRAF: 0,
    pcamMarker: null,
    chaseOn: false,
    chaseCur: null,
    chaseStart: 0,
    chaseLast: 0,
    lastRemoteSmoke: 0,
    playersGotFirst: false,
  };

  const camToJump = (c) => ({ center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing });
  function currentMapCam() {
    const map = runtime.map;
    if (!map) return null;
    const c = map.getCenter();
    return { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  }

  // PR 23 — a câmera dos jogadores carrega ONDE ela foi definida:
  // dentro de um interior, ganha o marcador `interior` (id do pai),
  // e a aba dos jogadores entra nesse interior ao recebê-la (ver
  // `src/camera/sync.js`, `alignInteriorWithPlayerCam`). Fora, a
  // câmera é a de sempre, sem o campo. Lido a cada chamada.
  const isInsideInterior = () =>
    typeof hooks.isInsideInterior === "function" && hooks.isInsideInterior();
  const interiorParent = () =>
    isInsideInterior() && typeof hooks.interiorParent === "function"
      ? hooks.interiorParent()
      : null;
  function playerCamFromCurrentMap() {
    const cam = currentMapCam();
    if (!cam) return null;
    const parent = interiorParent();
    return parent ? { ...cam, interior: parent.id } : cam;
  }

  function setCamControl(on) {
    if (!runtime.mapLoaded || on === state.camControl) return;
    if (on) {
      cam.gmCamBackup = currentMapCam();
      if (state.camMode !== "free") setCamMode("free");
      // PR 23: a câmera dos jogadores estava dentro de um interior —
      // o mestre entra nele para controlar de lá (senão ele
      // controlaria a vista da cidade a partir da pegada da casa).
      if (
        state.playerCam &&
        typeof state.playerCam.interior === "string" &&
        typeof hooks.enterInterior === "function"
      )
        hooks.enterInterior(state.playerCam.interior);
      state.camControl = true;
      runtime.map.stop();
      runtime.map.jumpTo(camToJump(state.playerCam)); // entro exatamente onde os jogadores estão
      setStatus("Controlando a câmera dos jogadores: o que você enquadrar aparece para eles ao vivo.");
    } else {
      state.camControl = false;
      state.playerCam = playerCamFromCurrentMap();
      sendCam(false);
      persistSoon();
      if (cam.gmCamBackup) runtime.map.easeTo({ ...camToJump(cam.gmCamBackup), duration: 700 });
      cam.gmCamBackup = null;
      setStatus("Você voltou para a sua câmera de mestre.");
    }
    renderCamUI();
    updatePcamMarker();
  }

  function onControlledMove() {
    state.playerCam = playerCamFromCurrentMap();
    if (cam.camSendRAF) return;
    cam.camSendRAF = raf(() => {
      cam.camSendRAF = 0;
      sendCam(true);
    });
  }

  function setPlayerCamHere() {
    if (!runtime.mapLoaded) return;
    if (state.camMode !== "free") setCamMode("free");
    state.playerCam = playerCamFromCurrentMap();
    sendCam(false);
    persistSoon();
    updatePcamMarker();
    notify("Câmera dos jogadores definida na sua vista atual.", "ok");
  }

  function setCamMode(mode) {
    const car = mode === "free" ? null : getObject(state, mode);
    // PR 55: veículo guardado num interior não é câmera de
    // perseguição (a vista dele é a do interior, PR 23).
    if (mode !== "free" && (!isVehicle(car) || findParentOf(state, car.id))) mode = "free";
    if (state.camControl && mode !== "free") setCamControl(false);
    // PR 23: a câmera de um veículo é da cidade — trocar para ela
    // dentro de um interior sairia com a cidade oculta (o chase
    // levaria a câmera para o carro, mas a vista continuaria
    // isolada). Sair primeiro mantém a invariante.
    if (mode !== "free" && isInsideInterior() && typeof hooks.exitInterior === "function")
      hooks.exitInterior();
    state.camMode = mode;
    sendCam(false);
    renderCamUI();
    updatePcamMarker();
  }

  function renderCamCars() {
    if (playersMode) return;
    const box = getEl("pcam-cars");
    if (!box) return;
    const cars = state.drawings.filter((d) => isVehicle(d));
    const rows = [];
    const count = {};
    cars.forEach((car) => {
      count[car.type] = (count[car.type] || 0) + 1;
      const pass = deps.vehicles && typeof deps.vehicles.carPassengers === "function"
        ? deps.vehicles.carPassengers(car)
        : state.tokens.filter((t) => t.inCar === car.id);
      if (!pass.length) return;
      rows.push({ car, n: count[car.type], label: VEHICLE_SPEC[car.type].label, names: pass.map((t) => t.name).join(", ") });
    });
    if (state.camMode !== "free" && !rows.some((r) => r.car.id === state.camMode)) {
      state.camMode = "free"; // o carro sumiu ou ficou sem passageiros
      sendCam(false);
      updatePcamMarker();
    }
    const sig = rows.map((r) => `${r.car.id}:${r.label}${r.n}:${r.names}`).join("|") + `#${state.camMode}`;
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    if (!rows.length) {
      box.innerHTML = '<p class="hint" style="margin:0">Nenhum veículo com passageiros. Coloque um token num carro, ônibus, metrô ou bicicleta para poder mostrar a câmera dele.</p>';
      return;
    }
    box.innerHTML =
      rows
        .map((r) => {
          const on = state.camMode === r.car.id;
          return `<div class="pcam-car${on ? " is-on" : ""}">
          <div class="pcam-car-info"><b>${r.label} ${r.n}</b><small>${escapeHTML(r.names)}</small></div>
          <button type="button" class="btn btn-sm${on ? " btn-primary" : ""}" data-camcar="${escapeHTML(r.car.id)}">${on ? "Câmera ativa" : "Alternar câmera"}</button>
        </div>`;
        })
        .join("") +
      (state.camMode !== "free"
        ? '<button type="button" class="btn btn-sm btn-block" data-camcar="free">Voltar para a câmera livre</button>'
        : "");
  }

  function renderCamUI() {
    if (playersMode) return;
    const b = getEl("btn-pcam-control");
    if (b) {
      b.classList.toggle("is-active", state.camControl);
      b.setAttribute("aria-pressed", String(state.camControl));
      b.textContent = state.camControl ? "Soltar controle (voltar à minha câmera)" : "Assumir controle da câmera";
    }
    // PR 23: dentro de um interior, o botão deixa claro que a
    // câmera dos jogadores será definida LÁ DENTRO (e não na
    // cidade). O texto é reaplicado ao entrar/sair, via
    // `hooks.renderCamUI` em `interiors.js`.
    const setBtn = getEl("btn-pcam-set");
    if (setBtn)
      setBtn.textContent = isInsideInterior()
        ? "Definir câmera dos jogadores aqui (Interior)"
        : "Definir câmera dos jogadores aqui";
    const h = getEl("pcam-state");
    if (h)
      h.textContent = state.camControl
        ? "Você está controlando: mover, girar e dar zoom mudam a tela dos jogadores ao vivo."
        : state.camMode !== "free"
          ? "Os jogadores estão vendo a câmera em 3ª pessoa de um veículo."
          : "Os jogadores veem a câmera livre (marcador no mapa).";
    renderCamCars();
  }

  function updatePcamMarker() {
    if (playersMode || !runtime.mapLoaded) return;
    const show = !state.camControl && state.camMode === "free";
    if (!cam.pcamMarker) {
      const doc = hooks.document || (typeof document !== "undefined" ? document : null);
      if (!doc) return;
      const el = doc.createElement("div");
      el.className = "pcam-marker";
      el.innerHTML = `<span class="pcam-arrow"></span><span class="pcam-icon">${ic("screen")}</span><span class="pcam-tag">Jogadores</span>`;
      const MarkerClass = hooks.mapLib && hooks.mapLib.Marker ? hooks.mapLib.Marker : null;
      if (typeof hooks.createMarker === "function") {
        cam.pcamMarker = hooks.createMarker(el, { rotationAlignment: "map", pitchAlignment: "map" });
      } else if (MarkerClass) {
        cam.pcamMarker = new MarkerClass({ element: el, rotationAlignment: "map", pitchAlignment: "map" });
      } else {
        return; // sem MapLibre injetado, não há como criar o marcador
      }
      cam.pcamMarker.setLngLat(state.playerCam.center).addTo(runtime.map);
    }
    cam.pcamMarker.setLngLat(state.playerCam.center);
    cam.pcamMarker.setRotation(state.playerCam.bearing);
    cam.pcamMarker.getElement().style.display = show ? "block" : "none";
  }

  function bindCamEvents() {
    getEl("btn-pcam-open").addEventListener("click", () => {
      const s = sync();
      if (s && typeof s.openPlayersTab === "function") s.openPlayersTab();
    });
    getEl("btn-pcam-control").addEventListener("click", () => setCamControl(!state.camControl));
    getEl("btn-pcam-set").addEventListener("click", setPlayerCamHere);
    getEl("pcam-cars").addEventListener("click", (e) => {
      const b = e.target.closest("[data-camcar]");
      if (!b) return;
      const id = b.dataset.camcar;
      setCamMode(id === "free" || state.camMode === id ? "free" : id);
    });
    if (runtime.syncChan)
      runtime.syncChan.onmessage = (ev) => {
        const m = ev.data;
        if (m && m.t === "hello") {
          const s = sync();
          if (s) {
            s.broadcastStateNow();
            s.sendCam(false);
          }
        }
      };
    renderCamUI();
  }

  // ---------- jogadores: câmera em 3ª pessoa do carro ----------
  function chaseTick(now) {
    raf(chaseTick);
    const dt = Math.min(0.1, Math.max(0, (now - cam.chaseLast) / 1000));
    cam.chaseLast = now;
    if (!runtime.mapLoaded || !runtime.map) return;
    const car = state.camMode !== "free" ? getObject(state, state.camMode) : null;
    if (!isVehicle(car)) {
      cam.chaseOn = false;
      return;
    }
    const ch = { ...CHASE, ...(CHASE_TYPE[car.type] || {}) };
    if (!cam.chaseOn) {
      const c = runtime.map.getCenter();
      cam.chaseCur = { lng: c.lng, lat: c.lat, bearing: runtime.map.getBearing(), zoom: runtime.map.getZoom(), pitch: runtime.map.getPitch() };
      cam.chaseOn = true;
      cam.chaseStart = now;
      runtime.map.stop();
    }
    const heading = 90 - (car.rot * 180) / Math.PI; // rot 0 = leste; bearing 0 = norte
    const tLng = car.cx + (Math.cos(car.rot) * ch.ahead) / METERS_PER_DEG_LON;
    const tLat = car.cy + (Math.sin(car.rot) * ch.ahead) / METERS_PER_DEG_LAT;
    const ramp = 0.35 + 0.65 * Math.min(1, (now - cam.chaseStart) / 1200); // entrada mais suave
    const kp = (1 - Math.exp(-ch.posRate * dt)) * ramp;
    const ka = (1 - Math.exp(-ch.angRate * dt)) * ramp;
    cam.chaseCur.lng += (tLng - cam.chaseCur.lng) * kp;
    cam.chaseCur.lat += (tLat - cam.chaseCur.lat) * kp;
    const db = ((((heading - cam.chaseCur.bearing) % 360) + 540) % 360) - 180; // caminho mais curto
    cam.chaseCur.bearing += db * ka;
    cam.chaseCur.zoom += (ch.zoom - cam.chaseCur.zoom) * ka;
    cam.chaseCur.pitch += (ch.pitch - cam.chaseCur.pitch) * ka;
    runtime.map.jumpTo({
      center: [cam.chaseCur.lng, cam.chaseCur.lat],
      bearing: cam.chaseCur.bearing,
      zoom: cam.chaseCur.zoom,
      pitch: cam.chaseCur.pitch,
    });
  }

  function playersKeys(e) {
    const doc = hooks.document || (typeof document !== "undefined" ? document : null);
    const tag = doc && doc.activeElement ? doc.activeElement.tagName : "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    const k = e.key.toLowerCase();
    if (k === "f") {
      if (doc && doc.fullscreenElement) doc.exitFullscreen();
      else if (doc && doc.documentElement && doc.documentElement.requestFullscreen) doc.documentElement.requestFullscreen();
    } else if (k === "p") {
      if (typeof hooks.phoneToggle === "function") hooks.phoneToggle();
    } else if (k === "escape") {
      if (typeof hooks.phoneEscape === "function") hooks.phoneEscape();
    }
  }

  return {
    setCamControl,
    onControlledMove,
    setPlayerCamHere,
    setCamMode,
    renderCamCars,
    renderCamUI,
    updatePcamMarker,
    bindCamEvents,
    chaseTick,
    playersKeys,
    camToJump,
    currentMapCam,
    CHASE,
    CHASE_TYPE,
    // Caixa compartilhada com o sync (ver `camRuntime` acima).
    camRuntime: cam,
    // Introspecção para testes (não faz parte da API da câmera).
    _debug: {
      get chaseOn() { return cam.chaseOn; },
      get chaseCur() { return cam.chaseCur; },
      get gmCamBackup() { return cam.gmCamBackup; },
      get pcamMarker() { return cam.pcamMarker; },
      get camSendRAF() { return cam.camSendRAF; },
    },
  };
}

export default createCamera;
