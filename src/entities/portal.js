/**
 * Xandre — src/entities/portal.js
 * PR 31 (Frente 3 — Portal interdimensional)
 *
 * O portal é uma área de ocupação compartilhada: aceita vários
 * tokens ao mesmo tempo, SEM limite artificial (não copia a
 * lógica de assentos/cap dos veículos — ver `boardCar`, que
 * limita por `VEHICLE_SPEC[car.type].cap`).
 *
 * O que vive aqui:
 * - `portalFeatures(d, t)` — VFX puro: raios, partículas e
 *   energia interna de UM portal num instante `t` (segundos).
 *   O tick global (`tickPortal`) só agrega os portais e escreve
 *   numa ÚNICA fonte MapLibre (`portal-source`), no mesmo
 *   padrão de `tickFire`/`tickSmoke` (PR 3): sem sistema
 *   paralelo de renderização, sem tick por portal, com
 *   coalescing por `setInterval` (100 ms, no `main.js`).
 * - `boardPortal`/`exitPortal`/`releasePortalOccupants`/
 *   `onPortalClicked`/`pickPortal` — o gesto de embarque é o
 *   MESMO dos veículos (selecionar tokens e clicar no portal),
 *   porque é o gesto que o mestre já conhece; a saída é a
 *   mesma (selecionar o ocupante e clicar fora). O token dentro
 *   fica com `t.inPortal = portal.id` (campo no token, como
 *   `t.inCar`), viaja no save/broadcast como qualquer campo do
 *   token e some do mapa (marcador escondido, como no carro) —
 *   os ocupantes aparecem como fichinhas sobre o portal
 *   (`syncPortalBadges`, mesmo padrão de `syncCarBadges`).
 * - Mover o portal leva os ocupantes junto: `tokenPosition`
 *   (geo.js) deriva a posição do portal, e o `tickPortal`
 *   mantém `col`/`row` dos ocupantes na célula do portal (como
 *   o `driveStep` faz com os passageiros do carro). Apagar o
 *   portal solta os ocupantes ao redor dele (`build.js` chama
 *   `releasePortalOccupants`, como faz com `releasePassengers`
 *   para veículos).
 *
 * Dependências de fora — todas hooks com default no-op, no
 * mesmo padrão de `vehicles.js`:
 * - `syncTokenMarkers`, `selectObject` (via `gizmo` quando
 *   passado, senão `hooks.selectObject`), `persistState`,
 *   `drawMinimap`, `setStatus`, `notify`, `hitFootprint`,
 *   `createBadgeMarker`, `getZoom`, `portalSource`.
 * - `applyFogCircle`/`refreshFog` vêm de `fog` (PR 2) quando
 *   passado, senão de `hooks.*`/das funções puras.
 * - `updatePoleLighting` vem de `poles` quando passado, senão
 *   de `hooks.updatePoleLighting`.
 * - `requestAnimationFrame`/relógio: não há loop próprio — o
 *   tick é agendado pelo `main.js` (um `setInterval` global).
 */

"use strict";

import { clamp, escapeHTML, initials } from "../core/utils.js";
import { mulberry32 } from "../core/rng.js";
import { tokenPosition, effVision } from "../core/geo.js";
import { applyFogCircle as applyFogCirclePure } from "../map/fog.js";
import { EMPTY_FC } from "../map/geojson.js";
import { isPortal } from "./specs.js";
import {
  getObject, fcOf, placeRing, portalFxSettings, ellipsePts,
} from "./objects.js";

/** Teto de feições de VFX por tick, no total (fumaça: SMOKE_MAX = 40). */
export const PORTAL_FX_MAX = 60;
/** Zoom mínimo para o VFX aparecer (chamas: 15; o portal é maior e aparece de mais longe). */
export const PORTAL_MIN_ZOOM = 14;
/** Espiral de células livres ao redor do alvo (mesma do `exitCar`, sem importar veículos). */
export const PORTAL_SPIRAL = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];

const hexToRgb = (hex) => {
  const n = parseInt(String(hex).slice(1), 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [123, 92, 255];
};
const mixHex = (a, b, t) => {
  const x = hexToRgb(a), y = hexToRgb(b);
  const f = (i) => Math.round(x[i] + (y[i] - x[i]) * clamp(t, 0, 1));
  return `rgb(${f(0)},${f(1)},${f(2)})`;
};

const hashId = (id) => {
  let h = 0;
  const s = String(id || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

/** Todos os portais, no nível superior ou dentro de interiores. Pura. */
export function collectPortals(drawings) {
  const out = [];
  const walk = (list) => {
    for (const d of list || []) {
      if (isPortal(d)) out.push(d);
      if (Array.isArray(d.children)) walk(d.children);
    }
  };
  walk(drawings);
  return out;
}

/** Polígono fino (faixa) ao longo de uma polilinha, em metros locais. */
function stripPolygon(pts, w) {
  const hw = w / 2;
  const left = [], right = [];
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    const [px, py] = pts[Math.max(0, i - 1)];
    const [nx, ny] = pts[Math.min(pts.length - 1, i + 1)];
    const dx = nx - px, dy = ny - py, len = Math.hypot(dx, dy) || 1;
    const ox = (-dy / len) * hw, oy = (dx / len) * hw;
    left.push([x + ox, y + oy]);
    right.push([x - ox, y - oy]);
  }
  return [...left, ...right.reverse()];
}

const polar = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
const hexPts = (cx, cy, r) => ellipsePts(r, r, 6).map(([u, v]) => [u + cx, v + cy]);

/**
 * VFX de UM portal num instante `t` (segundos). Puro: devolve as
 * feições GeoJSON (polígonos extrudados) para a `portal-source`.
 *
 * - Raios: arcos finos regenerados a cada 100 ms com seed por
 *   tempo (`floor(t*10)`), das bordas do anel para fora e de
 *   volta — nunca se repetem entre ticks.
 * - Partículas: pontos luminosos orbitando o anel, faíscas que
 *   se desprendem para fora e pontos atraídos ao centro.
 * - Energia interna: 3 discos em alturas diferentes, com raio e
 *   altura pulsando em velocidades diferentes (profundidade).
 * - Brilho: halo no chão ao redor do anel, com intensidade
 *   variando no tempo (`portalGlow` escala o brilho).
 * As contagens escalam com `portalFx` (0 = sem raios/partículas).
 */
export function portalFeatures(d, t) {
  const s = portalFxSettings(d);
  const R = Math.max(d.hx, d.hy),
    H = d.height;
  const fx = s.fx,
    glow = s.glow;
  const out = [];
  const feat = (pts, base, height, color) => ({
    type: "Feature",
    properties: { color, base, height },
    geometry: { type: "Polygon", coordinates: [placeRing(d, pts)] },
  });

  // Raios: regenerados a cada 100 ms (seed = tempo + id).
  const rng = mulberry32(((Math.floor(t * 10) * 7919) ^ hashId(d.id)) >>> 0);
  const nBolts = Math.round(4 * fx);
  for (let k = 0; k < nBolts; k++) {
    const a0 = rng() * Math.PI * 2;
    const a1 = a0 + (rng() - 0.5) * 1.1;
    const pts = [
      polar(R * 0.95, a0),
      polar(R * 1.1, a0 + (rng() - 0.5) * 0.3),
      polar(R * 1.35, a0 + (rng() - 0.5) * 0.5),
      polar(R * (1.35 + rng() * 0.35), a0 + (rng() - 0.5) * 0.4),
      polar(R * 0.95, a1),
    ];
    const h = 0.5 + rng() * (H - 1);
    out.push(feat(stripPolygon(pts, 0.14), h, h + 0.35, mixHex(s.bolt, "#ffffff", glow * 0.25)));
  }

  // Partículas: órbita, faísca para fora, atração ao centro.
  const nParts = Math.round(14 * fx);
  for (let k = 0; k < nParts; k++) {
    const kind = k % 3;
    const ph = (hashId(d.id) + k * 2654435761) % 1000 / 1000 * Math.PI * 2;
    let x, y, h;
    if (kind === 0) {
      // órbita ao redor do anel
      const a = ph + t * (0.6 + (k % 5) * 0.15);
      const r = R * (0.85 + 0.3 * Math.sin(t * 0.8 + ph));
      [x, y] = polar(r, a);
      h = H * (0.2 + 0.6 * ((ph / (Math.PI * 2) + t * 0.05) % 1));
    } else if (kind === 1) {
      // faísca que se desprende para fora
      const a = ph + t * 0.2;
      const f = (t * 0.35 + ph / (Math.PI * 2)) % 1;
      [x, y] = polar(R * (0.9 + f * 0.9), a);
      h = H * (0.1 + 0.8 * f);
    } else {
      // ponto atraído ao centro (entra na abertura)
      const a = ph - t * 0.9;
      const f = (t * 0.25 + ph / (Math.PI * 2)) % 1;
      [x, y] = polar(R * (1.2 - 0.9 * f), a);
      h = H * (0.3 + 0.4 * Math.sin(t + ph));
    }
    const r = 0.22 + 0.1 * Math.sin(t * 5 + ph);
    out.push(feat(hexPts(x, y, r), h, h + 0.35, mixHex(s.particle, "#ffffff", glow * 0.2)));
  }

  // Energia interna: 3 discos em alturas diferentes, pulsando
  // em velocidades diferentes (a profundidade do portal).
  for (let k = 0; k < 3; k++) {
    const r = R * (0.7 - 0.18 * k) * (1 + 0.05 * Math.sin(t * 2 + k * 1.7));
    const base = H * (0.25 + 0.25 * k) + 0.12 * Math.sin(t * 3 + k);
    const color = mixHex(s.color, s.color2, 0.5 + 0.5 * Math.sin(t * 1.5 + k));
    out.push(feat(ellipsePts(r, r, 16), base, base + 0.3, color));
  }

  // Brilho nas bordas: halo no chão ao redor do anel.
  if (glow > 0.01) {
    for (let k = 0; k < 8; k++) {
      const a0 = (k * Math.PI * 2) / 8,
        a1 = ((k + 1) * Math.PI * 2) / 8;
      const pts = [];
      for (let i = 0; i <= 3; i++) {
        const a = a0 + ((a1 - a0) * i) / 3;
        pts.push(polar(R * 1.25, a));
      }
      for (let i = 3; i >= 0; i--) {
        const a = a0 + ((a1 - a0) * i) / 3;
        pts.push(polar(R * 1.05, a));
      }
      out.push(feat(pts, 0, 0.18, mixHex(s.color, "#ffffff", glow * (0.4 + 0.3 * Math.sin(t * 2 + k)))));
    }
  }
  return out;
}

export function createPortal({ state, geo, runtime = {}, fog = null, poles = null, gizmo = null, hooks = {} } = {}) {
  if (!state || !geo) {
    throw new Error("createPortal({ state, geo }): state e geo são obrigatórios.");
  }
  const nowFn = hooks.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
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
  const selectObject = (id) => {
    if (gizmo && typeof gizmo.selectObject === "function") return gizmo.selectObject(id);
    if (typeof hooks.selectObject === "function") return hooks.selectObject(id);
  };
  const selectToken = (id, additive) => {
    if (typeof hooks.selectToken === "function") return hooks.selectToken(id, additive);
  };

  // --- runtime (nunca salvo) ---------------------------------------------
  const portalBadges = new Map();
  let portalHad = false;

  const portals = () => collectPortals(state.drawings);
  const portalOccupants = (portal) => state.tokens.filter((t) => t.inPortal === portal.id);

  function getSelectedTokens() {
    if (state.selectedTokenId && !state.selectedTokenIds.includes(state.selectedTokenId))
      state.selectedTokenIds = [state.selectedTokenId];
    if (!state.selectedTokenId) state.selectedTokenIds = [];
    return state.selectedTokenIds
      .map((id) => state.tokens.find((t) => t.id === id))
      .filter(Boolean);
  }
  const isTokenSelected = (id) => getSelectedTokens().some((t) => t.id === id);

  function pickPortal(point, lngLat) {
    const map = hooks.map || runtime.map;
    if (map && typeof map.getLayer === "function" && map.getLayer("props-3d")) {
      try {
        const feats = map.queryRenderedFeatures(
          [[point.x - 8, point.y - 8], [point.x + 8, point.y + 8]],
          { layers: ["props-3d"] },
        );
        for (const f of feats) {
          const o = getObjectHere(f.properties && f.properties.id);
          if (o && isPortal(o)) return o;
        }
      } catch (_) {}
    }
    const hitFootprint = hooks.hitFootprint || (() => false);
    for (const d of portals())
      if (hitFootprint(d, lngLat.lng, lngLat.lat)) return d;
    return null;
  }

  // ---------- entrar e sair do portal (sem cap) ----------
  function boardPortal(tokens, portal) {
    const going = tokens.filter((t) => !t.inCar && !t.inPortal);
    if (!going.length) return;
    const cell = geo.lngLatToCell(portal.cx, portal.cy) || geo.clampCell(0, 0);
    going.forEach((t) => {
      t.inPortal = portal.id;
      t.freeCoords = null;
      t.col = cell.col;
      t.row = cell.row;
    });
    state.selectedTokenId = null;
    state.selectedTokenIds = [];
    if (typeof hooks.syncTokenMarkers === "function") hooks.syncTokenMarkers();
    syncPortalBadges();
    selectObject(portal.id);
    persistState();
    drawMinimap();
    const msg = going.length > 1
      ? `${going.length} tokens entraram no portal interdimensional.`
      : `${going[0].name} entrou no portal interdimensional.`;
    setStatus(`${msg} Selecione um ocupante e clique fora para sair.`);
    notify(msg, "ok");
  }

  function exitPortal(tokens, cell, lngLat) {
    const used = new Set();
    tokens.forEach((t, i) => {
      let c = geo.clampCell(cell.col, cell.row);
      for (const [dc, dr] of PORTAL_SPIRAL) {
        const cc = geo.clampCell(cell.col + dc, cell.row + dr);
        const k = geo.cellIndex(cc.col, cc.row);
        const busy = state.tokens.some((o) => o !== t && !o.inCar && !o.inPortal && o.col === cc.col && o.row === cc.row);
        if (!used.has(k) && !busy) {
          c = cc;
          used.add(k);
          break;
        }
      }
      t.inPortal = null;
      t.col = c.col;
      t.row = c.row;
      t.freeCoords = state.snapToGrid ? null : i === 0 ? geo.clampLngLat(lngLat.lng, lngLat.lat) : geo.cellToCenter(c.col, c.row);
      const entry = (runtime.tokenMarkers || new Map()).get(t.id);
      if (entry) entry.marker.setLngLat(tokenPos(t));
      if (t.type === "player" && t.vision > 0) applyFog(t.col, t.row, effVision(t, state.lightPreset), 1);
    });
    refreshFog();
    if (typeof hooks.syncTokenMarkers === "function") hooks.syncTokenMarkers();
    syncPortalBadges();
    persistState();
    drawMinimap();
    notify(tokens.length > 1 ? `${tokens.length} saíram do portal.` : `${tokens[0].name} saiu do portal.`, "ok");
  }

  function releasePortalOccupants(portal) {
    const pass = portalOccupants(portal);
    if (!pass.length) return;
    const cell = geo.lngLatToCell(portal.cx, portal.cy) || geo.clampCell(0, 0);
    exitPortal(pass, cell, { lng: portal.cx, lat: portal.cy });
  }

  function onPortalClicked(portal) {
    const going = getSelectedTokens().filter((t) => !t.inCar && !t.inPortal);
    if (going.length) boardPortal(going, portal);
    else {
      selectObject(portal.id);
      const n = portalOccupants(portal).length;
      setStatus(
        n
          ? `Portal interdimensional: ${n} ${n > 1 ? "tokens" : "token"} dentro · clique num ocupante para selecionar quem sai.`
          : "Portal interdimensional selecionado: selecione tokens e clique nele para entrar.",
      );
    }
  }

  /** Fichinhas dos ocupantes sobre o portal: clique para selecionar quem vai sair. */
  function portalBadgeSig(pass) {
    return pass.map((t) => `${t.id}:${t.color}:${t.name}:${isTokenSelected(t.id) ? 1 : 0}`).join("|");
  }
  function syncPortalBadges() {
    if (!runtime.mapLoaded) return;
    const map = hooks.map || runtime.map;
    if (!map) return;
    const live = new Set();
    for (const portal of portals()) {
      const pass = portalOccupants(portal);
      if (!pass.length) continue;
      live.add(portal.id);
      const sig = portalBadgeSig(pass);
      let b = portalBadges.get(portal.id);
      if (!b) {
        const createBadgeMarker = hooks.createBadgeMarker || null;
        let marker = null;
        let el = null;
        const doc = hooks.document || (typeof document !== "undefined" ? document : null);
        if (createBadgeMarker && doc) {
          el = doc.createElement("div");
          el.className = "car-badge";
          marker = createBadgeMarker(portal, el);
        } else if (doc && typeof maplibregl !== "undefined") {
          el = doc.createElement("div");
          el.className = "car-badge";
          el.addEventListener("mousedown", (ev) => ev.stopPropagation());
          el.addEventListener("click", (ev) => {
            ev.stopPropagation();
            runtime.lastMarkerClickTime = nowFn();
            const chip = ev.target.closest("[data-tk]");
            if (chip) selectToken(chip.dataset.tk, ev.shiftKey || ev.ctrlKey || ev.metaKey);
          });
          marker = new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -16] })
            .setLngLat([portal.cx, portal.cy])
            .addTo(map);
        }
        if (!marker) continue; // sem DOM/MapLibre (Node/testes): o badge não existe, mas o `live` já foi marcado
        b = { marker, el, sig: "" };
        portalBadges.set(portal.id, b);
        if (runtime.badgeMarkers) runtime.badgeMarkers.set(portal.id, b); // PR 60
      }
      if (b.sig !== sig) {
        b.sig = sig;
        if (b.el) {
          b.el.innerHTML = pass
            .map((t) => `<button type="button" class="cb-chip${isTokenSelected(t.id) ? " selected" : ""}" data-tk="${escapeHTML(t.id)}" style="--c:${t.color}" title="${escapeHTML(t.name)}: clique para selecionar, depois clique fora do portal para sair">${escapeHTML(initials(t.name))}</button>`)
            .join("");
        }
      }
      b.marker.setLngLat([portal.cx, portal.cy]);
    }
    for (const [id, b] of portalBadges)
      if (!live.has(id)) {
        b.marker.remove();
        portalBadges.delete(id);
        if (runtime.badgeMarkers) runtime.badgeMarkers.delete(id); // PR 60
      }
  }

  /**
   * Ocupantes acompanham o portal: a célula deles é a do
   * portal (como o `driveStep` faz com os passageiros do
   * carro) — sem isto, a névoa/visão usaria a célula velha.
   * Roda em todo tick VISÍVEL, antes dos portões visuais de
   * zoom: afastado ou recém-voltado de aba oculta, a célula
   * nunca fica dessincronizada (PR 42).
   */
  function syncPortalOccupants(list) {
    for (const p of list) {
      const cell = geo.lngLatToCell(p.cx, p.cy);
      if (!cell) continue;
      for (const tok of portalOccupants(p)) {
        if (tok.col !== cell.col || tok.row !== cell.row) {
          tok.col = cell.col;
          tok.row = cell.row;
        }
      }
    }
  }

  // ---------- VFX (um tick global, uma única fonte) ----------
  function tickPortal(now) {
    if (!runtime.mapLoaded) return;
    // PR 42: aba oculta não anima VFX nem varre os drawings.
    // A sincronização da célula dos ocupantes é refeita no
    // primeiro tick visível ao voltar (syncPortalOccupants
    // abaixo, antes do portão de zoom) — ocupante não fica
    // dessincronizado depois de aba oculta.
    if (doc && doc.hidden) return;
    const map = hooks.map || runtime.map;
    if (!map) return;
    const list = portals();
    syncPortalOccupants(list);
    const src = hooks.portalSource || (map && typeof map.getSource === "function" ? map.getSource("portal-source") : null);
    if (!src) return;
    const zoom = hooks.getZoom ? hooks.getZoom() : map && typeof map.getZoom === "function" ? map.getZoom() : 99;
    if (!list.length || zoom < PORTAL_MIN_ZOOM) {
      if (portalHad) {
        portalHad = false;
        src.setData(EMPTY_FC);
      }
      return;
    }
    portalHad = true;
    // PR 32: o setInterval do navegador chama sem argumento —
    // sem o `?? nowFn()`, `t` era NaN e os VFX não animavam
    // (mesmo padrão do tickSmoke, que lê o relógio por dentro).
    // O parâmetro fica para os testes injetarem o instante.
    const t = (now ?? nowFn()) / 1000;
    let feats = [];
    for (const p of list) feats.push(...portalFeatures(p, t));
    if (feats.length > PORTAL_FX_MAX) feats = feats.slice(0, PORTAL_FX_MAX);
    src.setData(fcOf(feats));
    syncPortalBadges();
  }

  return {
    portals,
    portalOccupants,
    collectPortals,
    getSelectedTokens,
    isTokenSelected,
    pickPortal,
    boardPortal,
    exitPortal,
    releasePortalOccupants,
    onPortalClicked,
    syncPortalBadges,
    tickPortal,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get portalBadges() { return portalBadges; },
      get portalHad() { return portalHad; },
    },
  };
}

export default createPortal;
