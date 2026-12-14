/**
 * Xandre — src/ui/gizmo.js
 * PR 5 (UI de construção/edição + Seção 9)
 *
 * Seleção, hover, gizmo (alças de tamanho/altura), roda de giro
 * e painel da estrutura, extraídos VERBATIM da seção 5a de
 * `mapa3d.js` (linhas 1824, 1978–2340): `viewRot`,
 * `hitFootprint`, `pickObject`, `setObjHover`, `pointerLngLat`,
 * `currentPPM`, `selectedObjects`, `setObjSelection`,
 * `selectObject`, `refreshSelectionOutline`, `clearGizmo`,
 * `buildGizmo`, `positionGizmo`, `afterObjectChange`,
 * `afterObjectsChange`, `attachGizmoDrag`, `groupCenter`,
 * `openWheel`, `closeWheel`, `toggleWheel`, `positionWheel`,
 * `bindWheel`, `setIfIdle`, `updateObjPanel`.
 *
 * O que era global virou argumento/closure de
 * `createGizmo({ state, geo, runtime, drawings, poles, store,
 * hooks })`:
 * - `hoverKey`, `gizmo`, `gizmoId` vivem dentro do factory.
 * - `viewRot(map)` é pura sobre o mapa (bearing) e exportada;
 *   o factory usa `hooks.map`/`runtime.map`.
 * - `hitFootprint(d, lng, lat)` é pura e exportada (só
 *   geometria local); `pickObject` usa o mapa e é método do
 *   factory.
 * - `refreshDrawings()` vem de `drawings` (PR 3);
 *   `updatePoleLighting()` de `poles` (PR 3);
 *   `persistState()` de `store` (PR 1) ou de
 *   `hooks.persistState`.
 * - `setStatus` é hook (PR 6); `notify` é hook (PR 6).
 * - Marcadores do gizmo: `hooks.createMarker(el, opts)`
 *   (default: `maplibregl.Marker` global quando existe; sem
 *   ele, a alça não é criada mas a lógica roda — mesmo padrão
 *   de `createMarker` no PR 4). Elementos DOM: `hooks.document`
 *   (default: o `document` global quando existe).
 * - `map.getCanvas()`/`map.project()`/`map.unproject()` passam
 *   por `hooks.map`/`runtime.map`, como nos PRs anteriores.
 *
 * DIVERGÊNCIA INTENCIONAL (documentada): no original,
 * `afterPayloadBuild()` (PR 3, `drawings.js`) fazia
 * `gizmoId = null` E chamava `clearGizmo()`. Aqui `clearGizmo()`
 * também zera `gizmoId` — `buildGizmo()` o rederiva da seleção
 * de qualquer forma, então o efeito observável é idêntico.
 *
 * PR 18 (alças de redimensionamento): `buildGizmo()` agora
 * posiciona e anexa cada marcador ao mapa (`setLngLat` +
 * `addTo`), como pins/tokens/câmera já faziam. Antes ele só
 * construía o marcador via `hooks.createMarker` — que no
 * `main.js` só faz `new Marker({ element, ...opts })` — e
 * passava `lngLat` no construtor, que o MapLibre ignora
 * (`MarkerOptions` não tem `lngLat`); sem `addTo`, as alças
 * nunca entravam no DOM e o redimensionamento "sumiu". O
 * fallback local já fazia os dois passos; agora o caminho do
 * hook também faz. `positionGizmo()` ignora marcadores
 * `null` (sem MapLibre, a lógica roda sem alça, como o
 * cabeçalho já prometia).
 *
 * PR 21: `pickObject` (reserva sem `queryRenderedFeatures`) e
 * `getObject` acham também filhos dentro de um interior, e
 * `updateObjPanel` mostra/esconde o botão "Entrar"
 * (`#btn-enter-interior`) — só para um pai selecionado fora
 * de um interior. O clique é ligado em `build.js`.
 */

"use strict";

import { clamp, $ } from "../core/utils.js";
import { createHistory, cloneDrawings } from "../core/history.js";
import { METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../config/constants.js";
import {
  BUILD_STATUS,
  MIN_HALF,
  OBJ_LABEL,
  PICK_LAYERS,
  WHEEL_R,
  isVehicle,
  vehicleScale,
} from "../entities/specs.js";
import {
  getObject as getObjectFromState,
  lngLatToLocal,
  localToLngLat,
  lineFC,
  outlineRing,
  poleRadius,
  portalFxSettings,
  rotDeg,
  hasTilt,
  tiltOf,
  normalizeTilt,
  outlinePts,
} from "../entities/objects.js";
import {
  flattenDrawings,
  findParentOf,
  syncAfterMove,
  syncChildLocal,
  snapshotChildrenLocal,
  scaleChildrenFromSnapshot,
} from "../entities/interiors.js";
import { EMPTY_FC } from "../map/geojson.js";

/**
 * Giro da câmera em radianos (0 = norte para cima), normalizado
 * para [-π, π]. Pura sobre o mapa.
 */
export function viewRot(map) {
  if (!map || typeof map.getBearing !== "function") return 0;
  const r = -(map.getBearing() * Math.PI) / 180;
  return Math.atan2(Math.sin(r), Math.cos(r));
}

/** Centro médio de um grupo de estruturas. Pura. */
export function groupCenter(ds) {
  let sx = 0,
    sy = 0;
  ds.forEach((d) => {
    sx += d.cx;
    sy += d.cy;
  });
  return [sx / ds.length, sy / ds.length];
}

/** O ponto (lng, lat) cai dentro da pegada da estrutura? Pura. */
export function hitFootprint(d, lng, lat) {
  const [u, v] = lngLatToLocal(d, lng, lat);
  // PR 64: estrutura tombada — o clique vale na silhueta
  // projetada (casco do volume girado), não na pegada de pé:
  // prédio deitado é clicável onde ele está deitado.
  if (hasTilt(d) && d.type !== "wall") {
    const pts = outlinePts(d);
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  if (d.type === "pole") {
    const r = Math.max(poleRadius(d) * 3, 2.5);
    return u * u + v * v <= r * r;
  }
  if (isVehicle(d))
    return Math.abs(u) <= d.hx + 1.5 && Math.abs(v) <= d.hy + 1.5;
  if (d.type === "wall") {
    const hw = (d.w || 1.2) / 2 + 1;
    for (let i = 0; i < d.pts.length - 1; i++) {
      const [x1, y1] = d.pts[i], [x2, y2] = d.pts[i + 1];
      const ex = x2 - x1, ey = y2 - y1, l2 = ex * ex + ey * ey || 1e-9;
      const t = clamp(((u - x1) * ex + (v - y1) * ey) / l2, 0, 1);
      if (Math.hypot(u - (x1 + ex * t), v - (y1 + ey * t)) <= hw) return true;
    }
    return false;
  }
  if (["circle", "rock", "tree", "palm", "campfire", "grassL", "grassM", "grassH"].includes(d.type))
    return (u * u) / (d.hx * d.hx) + (v * v) / (d.hy * d.hy) <= 1;
  return Math.abs(u) <= d.hx && Math.abs(v) <= d.hy;
}

export function createGizmo({
  state,
  geo,
  runtime = {},
  drawings = null,
  poles = null,
  store = null,
  hooks = {},
} = {}) {
  if (!state || !geo) {
    throw new Error("createGizmo({ state, geo }): state e geo são obrigatórios.");
  }

  // --- resolvers (lidos a cada chamada; ver cabeçalho) -------------------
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
  const refreshDrawings = (preview = null) => {
    if (drawings && typeof drawings.refreshDrawings === "function") return drawings.refreshDrawings(preview);
    if (typeof hooks.refreshDrawings === "function") return hooks.refreshDrawings(preview);
  };
  const updatePoleLighting = () => {
    if (poles && typeof poles.updatePoleLighting === "function") return poles.updatePoleLighting();
    if (typeof hooks.updatePoleLighting === "function") return hooks.updatePoleLighting();
  };
  const persistState = () => {
    if (store && typeof store.persistState === "function") return store.persistState();
    if (typeof hooks.persistState === "function") return hooks.persistState();
  };
  const createMarker = hooks.createMarker || ((el, opts) => {
    if (typeof maplibregl !== "undefined" && maplibregl.Marker) {
      return new maplibregl.Marker({ element: el, anchor: opts.anchor }).setLngLat(opts.lngLat).addTo(map());
    }
    return null;
  });
  // PR 24 — desfazer de estruturas: esta instância só EMPILHA
  // (as pilhas vivem no `state`; o desfazer chega pelo
  // `tokens.undoMove()` — botão e Ctrl+Z — ver `history.js`).
  const history = createHistory({ state, hooks });

  // --- estado do gizmo (runtime, nunca salvo) -----------------------------
  let hoverKey = "";
  let gizmo = [];
  let gizmoId = null;

  function pickObject(point, lngLat) {
    const m = map();
    // PR 29 — modo de edição: o pai ativo nunca é devolvido (nem
    // pelo `queryRenderedFeatures`, nem pelo fallback) — o clique
    // no chão do interior não seleciona o pai.
    const editing =
      typeof hooks.isEditingInterior === "function" && hooks.isEditingInterior();
    const lockedId =
      editing && typeof hooks.interiorParent === "function"
        ? (hooks.interiorParent() || {}).id
        : null;
    if (m && typeof m.getLayer === "function") {
      const layers = PICK_LAYERS.filter((id) => m.getLayer(id));
      if (layers.length) {
        try {
          const feats = m.queryRenderedFeatures(
            [[point.x - 6, point.y - 6], [point.x + 6, point.y + 6]],
            { layers },
          );
          for (const f of feats) {
            const o = getObject(f.properties && f.properties.id);
            if (o && o.id !== lockedId) return o;
          }
        } catch (_) {}
      }
    }
    for (let i = state.drawings.length - 1; i >= 0; i--) {
      const d = state.drawings[i];
      if (d.id === lockedId) continue;
      if (hitFootprint(d, lngLat.lng, lngLat.lat)) return d;
    }
    // PR 21: o clique de reserva também acha filhos dentro de
    // um interior (a camada de desenho já traz os filhos, mas o
    // `queryRenderedFeatures` pode não existir no mapa falso).
    const flat = flattenDrawings(state.drawings);
    for (let i = flat.length - 1; i >= 0; i--) {
      if (flat[i].id === lockedId) continue;
      if (hitFootprint(flat[i], lngLat.lng, lngLat.lat)) return flat[i];
    }
    return null;
  }

  function setObjHover(d, mode) {
    const key = d ? `${d.id}|${mode}` : "";
    if (key === hoverKey) return;
    hoverKey = key;
    if (!mapLoaded()) return;
    const m = map();
    const src = m && typeof m.getSource === "function" ? m.getSource("obj-hover-source") : null;
    if (!src) return;
    if (d) {
      m.setPaintProperty("obj-hover-line", "line-color", mode === "erase" ? "#ef4444" : "#000000");
      src.setData(lineFC(outlineRing(d)));
    } else src.setData(EMPTY_FC);
  }

  // ---------- seleção, alças de tamanho e roda de giro ----------
  const pointerLngLat = (ev) => {
    const m = map();
    const r = m.getCanvas().getBoundingClientRect();
    return m.unproject([ev.clientX - r.left, ev.clientY - r.top]);
  };
  function currentPPM() {
    const m = map();
    const mpp =
      (78271.517 * Math.cos((m.getCenter().lat * Math.PI) / 180)) / Math.pow(2, m.getZoom());
    return 1 / mpp;
  }

  const selectedObjects = () => state.selectedObjectIds.map(getObject).filter(Boolean);
  /** Define a seleção de estruturas (uma ou várias). O "primário" é o último clicado. */
  function setObjSelection(ids, primary = null) {
    let list = [...new Set(ids)].filter((id) => getObject(id));
    // PR 29 — modo de edição: o pai ativo é filtrado da seleção
    // (ponto único — clique, caixa, duplicação e painel passam aqui).
    if (typeof hooks.isEditingInterior === "function" && hooks.isEditingInterior()
      && typeof hooks.interiorParent === "function") {
      const locked = (hooks.interiorParent() || {}).id;
      if (locked) list = list.filter((id) => id !== locked);
    }
    const prim = primary && list.includes(primary) ? primary : list.length ? list[list.length - 1] : null;
    const same =
      list.length === state.selectedObjectIds.length &&
      list.every((id, i) => id === state.selectedObjectIds[i]) &&
      prim === state.selectedObjectId;
    const wantGizmo = list.length === 1 ? prim : null;
    if (same && gizmoId === wantGizmo) return;
    state.selectedObjectIds = list;
    state.selectedObjectId = prim;
    closeWheel();
    buildGizmo();
    refreshSelectionOutline();
    updateObjPanel();
    if (list.length > 1) setStatus(`${list.length} estruturas selecionadas · arraste para mover juntas · Ctrl+D duplica · R gira o grupo · Delete apaga.`);
  }
  function selectObject(id) {
    setObjSelection(id && getObject(id) ? [id] : []);
  }

  function refreshSelectionOutline() {
    if (!mapLoaded()) return;
    const m = map();
    const src = m && typeof m.getSource === "function" ? m.getSource("selected-source") : null;
    if (!src) return;
    const ds = selectedObjects();
    src.setData(
      ds.length
        ? { type: "FeatureCollection", features: ds.flatMap((d) => lineFC(outlineRing(d)).features) }
        : EMPTY_FC,
    );
  }

  function clearGizmo() {
    gizmo.forEach((g) => g.marker && g.marker.remove());
    gizmo = [];
    gizmoId = null; // ver divergência no cabeçalho
  }
  function buildGizmo() {
    clearGizmo();
    gizmoId = state.selectedObjectIds.length === 1 ? state.selectedObjectId : null;
    const d = gizmoId ? getObject(gizmoId) : null;
    if (!d || !mapLoaded()) return;
    // PR 29 — defesa em profundidade: o pai travado nunca ganha
    // alças, mesmo que a seleção tenha escapado do filtro.
    if (typeof hooks.isEditingInterior === "function" && hooks.isEditingInterior()
      && typeof hooks.interiorParent === "function"
      && (hooks.interiorParent() || {}).id === d.id) {
      clearGizmo();
      return;
    }
    const defs = [];
    if (d.type !== "pole" && d.type !== "wall" && !isVehicle(d))
      defs.push(
        { kind: "edge", axis: "x", side: 1 },
        { kind: "edge", axis: "x", side: -1 },
        { kind: "edge", axis: "y", side: 1 },
        { kind: "edge", axis: "y", side: -1 },
      );
    if (!isVehicle(d)) defs.push({ kind: "height" });
    // PR 29 — eixo Z: alça de elevação (⇕), para TODOS os tipos
    // (veículo incluso — o `zOffset` não é forçado pelo spec, ao
    // contrário da altura). Mesmo `createMarker` + `setLngLat` +
    // `addTo` da PR 18.
    defs.push({ kind: "elevate" });
    // PR 64 — giro vertical: alças de tombar para frente/trás
    // (pitch, arrastar vertical) e para o lado (roll, arrastar
    // horizontal), para todos os tipos (veículo incluso —
    // capotar um carro é cena de RPG). Shift = passos de 15°.
    defs.push({ kind: "pitch" }, { kind: "roll" });
    for (const def of defs) {
      if (!doc) continue;
      const el = doc.createElement("div");
      if (def.kind === "height") {
        el.className = "gz gz-height";
        el.title = "Arraste para cima/baixo para mudar a altura";
        el.innerHTML = '<span class="gz-h-inner">▲</span>';
      } else if (def.kind === "elevate") {
        el.className = "gz gz-elevate";
        el.title = "Arraste para cima/baixo para elevar ou afundar a estrutura";
        el.innerHTML = '<span class="gz-e-inner">⇕</span>';
      } else if (def.kind === "pitch") {
        el.className = "gz gz-pitch";
        el.title = "Arraste para cima/baixo para tombar para frente/trás (Shift: 15°)";
        el.innerHTML = '<span class="gz-p-inner">⤴</span>';
      } else if (def.kind === "roll") {
        el.className = "gz gz-roll";
        el.title = "Arraste para os lados para tombar para o lado (Shift: 15°)";
        el.innerHTML = '<span class="gz-r-inner">⤵</span>';
      } else {
        el.className = "gz gz-edge";
        el.title = "Arraste para esticar este lado";
      }
      def.el = el;
      def.marker = createMarker(el, { anchor: "center", lngLat: [d.cx, d.cy] });
      // PR 18: `createMarker` só CONSTRÓI o marcador — quem
      // posiciona e anexa ao mapa é o chamador (pins, tokens e
      // câmera fazem `setLngLat(...).addTo(map)`; o fallback
      // local deste arquivo também). Sem estes dois passos as
      // alças nunca entram no DOM (o construtor do MapLibre
      // ignora `lngLat` e nada chama `addTo`).
      if (def.marker) {
        if (typeof def.marker.setLngLat === "function") def.marker.setLngLat([d.cx, d.cy]);
        if (typeof def.marker.addTo === "function") def.marker.addTo(map());
      }
      gizmo.push(def);
      attachGizmoDrag(def);
    }
    positionGizmo();
  }
  function positionGizmo() {
    const d = getObject(state.selectedObjectId);
    const m = map();
    if (!d || !gizmo.length || !m) return;
    const sp = Math.sin((m.getPitch() * Math.PI) / 180);
    const ppm = currentPPM();
    for (const g of gizmo) {
      if (!g.marker) continue; // PR 18: sem MapLibre, sem alça — a lógica roda
      if (g.kind === "edge") {
        g.marker.setLngLat(
          localToLngLat(d, g.axis === "x" ? g.side * d.hx : 0, g.axis === "y" ? g.side * d.hy : 0),
        );
      } else {
        g.marker.setLngLat([d.cx, d.cy]);
        // PR 29 — a alça de elevação flutua acima do topo ELEVADO
        // (altura + zOffset), com +40 px para não cobrir a alça ▲.
        const top = g.kind === "elevate" ? d.height + (d.zOffset || 0) : d.height;
        const extra = g.kind === "elevate" ? 40 : 0;
        const off = Math.min(700, top * ppm * sp + 22 + extra);
        // PR 64: pitch/roll flanqueiam a alça de altura.
        const side = g.kind === "pitch" ? 48 : g.kind === "roll" ? -48 : 0;
        if (g.el && g.el.firstChild)
          g.el.firstChild.style.transform = `translate(${side}px, ${-off}px)`;
      }
    }
  }

  function afterObjectChange(d) {
    afterObjectsChange([d]);
  }
  function afterObjectsChange(ds) {
    refreshDrawings();
    refreshSelectionOutline();
    positionGizmo();
    positionWheel();
    updateObjPanel();
    if (ds.some((d) => d.type === "pole")) updatePoleLighting();
  }

  function attachGizmoDrag(g) {
    const el = g.el;
    if (!el || typeof el.addEventListener !== "function") return;
    el.addEventListener("mousedown", (e) => e.stopPropagation());
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const d = getObject(state.selectedObjectId);
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      if (typeof el.setPointerCapture === "function") el.setPointerCapture(e.pointerId);
      const snap = { cx: d.cx, cy: d.cy, hx: d.hx, hy: d.hy, rot: d.rot, height: d.height, zOffset: d.zOffset || 0, pitch: d.pitch || 0, roll: d.roll || 0 };
      // PR 25: foto das locais dos filhos no início do arrasto —
      // o redimensionamento escala a partir dela (nunca acumula
      // evento a evento); sem filhos, a lista é vazia.
      const childSnap = snapshotChildrenLocal(d);
      // PR 24: snapshot de antes do arrasto — soltar empilha o
      // redimensionamento (o diff ignora o clique sem arrasto).
      const before = cloneDrawings(state.drawings);
      const startY = e.clientY;
      const startX = e.clientX;
      const move = (ev) => {
        if (g.kind === "height") {
          const m = map();
          const sp = Math.max(Math.sin((m.getPitch() * Math.PI) / 180), 0.35);
          d.height = clamp(Math.round((snap.height + (startY - ev.clientY) / (currentPPM() * sp)) * 10) / 10, 0.5, 300);
          if (d.type === "pole") d.hx = d.hy = poleRadius(d);
        } else if (g.kind === "pitch" || g.kind === "roll") {
          // PR 64: 0,5° por px arrastado (pitch vertical,
          // roll horizontal), clamp ±180°; Shift trava em
          // passos de 15°, como a roda de giro. Zero apaga o
          // campo (save volta ao formato de sempre).
          const field = g.kind;
          const deltaPx = field === "pitch" ? startY - ev.clientY : ev.clientX - startX;
          let value = snap[field] + (deltaPx * 0.5 * Math.PI) / 180;
          if (ev.shiftKey) {
            const st = Math.PI / 12;
            value = Math.round(value / st) * st;
          }
          value = normalizeTilt(value);
          if (value) d[field] = value;
          else delete d[field];
        } else if (g.kind === "elevate") {
          // PR 29 — eixo Z: mesma matemática da alça de altura, mas
          // escreve `zOffset` (clamp -300..300, 1 casa). Elevação
          // não mexe em posição XY: nada a sincronizar (como a altura).
          const m = map();
          const sp = Math.max(Math.sin((m.getPitch() * Math.PI) / 180), 0.35);
          d.zOffset = clamp(Math.round((snap.zOffset + (startY - ev.clientY) / (currentPPM() * sp)) * 10) / 10, -300, 300);
        } else {
          const ll = pointerLngLat(ev);
          const [u, v] = lngLatToLocal(snap, ll.lng, ll.lat);
          const p = g.axis === "x" ? u : v;
          const half = g.axis === "x" ? snap.hx : snap.hy;
          const o = -g.side * half; // a borda oposta fica parada
          const edge = o + g.side * Math.max(2 * MIN_HALF, g.side * (p - o));
          const newHalf = (g.side * (edge - o)) / 2;
          const shift = (edge + o) / 2;
          const c = Math.cos(snap.rot),
            s = Math.sin(snap.rot);
          const du = g.axis === "x" ? shift : 0,
            dv = g.axis === "y" ? shift : 0;
          d.cx = snap.cx + (du * c - dv * s) / METERS_PER_DEG_LON;
          d.cy = snap.cy + (du * s + dv * c) / METERS_PER_DEG_LAT;
          if (g.axis === "x") d.hx = newHalf;
          else d.hy = newHalf;
        }
        // PR 25: a borda move o centro e/ou o tamanho — o filho
        // redimensionado direto atualiza as suas locais; o pai
        // redimensionado leva os filhos junto, com escala
        // proporcional ao tamanho novo (a partir da foto do
        // início do arrasto). Altura não mexe em posição: nada a
        // sincronizar nesse caso.
        if (g.kind === "edge") {
          const parent = findParentOf(state, d.id);
          if (parent) syncChildLocal(parent, d);
          if (Array.isArray(d.children) && d.children.length)
            scaleChildrenFromSnapshot(d, childSnap, snap.hx, snap.hy);
        }
        afterObjectChange(d);
      };
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
        persistState();
        updatePoleLighting();
        // PR 24: redimensionar / mudar a altura entra no histórico.
        history.pushDrawingsHistory(before);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    });
  }

  // ---------- roda de giro (tecla R) ----------
  function openWheel() {
    if (!selectedObjects().length) return;
    state.wheelOpen = true;
    const w = getEl("rot-wheel");
    if (w) w.hidden = false;
    positionWheel();
  }
  function closeWheel() {
    state.wheelOpen = false;
    const w = getEl("rot-wheel");
    if (w) w.hidden = true;
  }
  function toggleWheel() {
    if (state.wheelOpen) closeWheel();
    else openWheel();
  }
  function isWheelOpen() {
    return !!state.wheelOpen;
  }
  function positionWheel() {
    const m = map();
    if (!state.wheelOpen || !m) return;
    const ds = selectedObjects();
    const d = getObject(state.selectedObjectId) || ds[0];
    if (!d) {
      closeWheel();
      return;
    }
    const cen = groupCenter(ds);
    const r = m.getCanvas().getBoundingClientRect();
    const p = m.project(cen);
    const w = getEl("rot-wheel");
    if (!w) return;
    w.style.left = `${r.left + p.x}px`;
    w.style.top = `${r.top + p.y}px`;
    // o "braço" aponta para onde a frente do objeto está na tela
    const q = m.project(localToLngLat({ ...d, cx: cen[0], cy: cen[1] }, 20, 0));
    let vx = q.x - p.x,
      vy = q.y - p.y;
    const len = Math.hypot(vx, vy) || 1;
    vx = (vx / len) * WHEEL_R;
    vy = (vy / len) * WHEEL_R;
    const knob = getEl("rw-knob");
    const arm = getEl("rw-arm");
    const text = getEl("rw-text");
    if (knob) {
      knob.setAttribute("cx", vx.toFixed(1));
      knob.setAttribute("cy", vy.toFixed(1));
    }
    if (arm) {
      arm.setAttribute("x2", vx.toFixed(1));
      arm.setAttribute("y2", vy.toFixed(1));
    }
    let deg = Math.round(rotDeg(d)) % 360;
    if (deg < 0) deg += 360;
    if (text) text.textContent = `${deg}°`;
  }
  function bindWheel() {
    const hit = getEl("rw-hit");
    if (!hit || typeof hit.addEventListener !== "function") return;
    hit.addEventListener("mousedown", (e) => e.stopPropagation());
    hit.addEventListener("pointerdown", (e) => {
      const ds = selectedObjects();
      if (!ds.length || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (typeof hit.setPointerCapture === "function") hit.setPointerCapture(e.pointerId);
      const cen = groupCenter(ds);
      // PR 24: snapshot de antes do giro — soltar empilha a
      // rotação (o diff ignora o clique sem giro).
      const before = cloneDrawings(state.drawings);
      const ang = (ev) => {
        const ll = pointerLngLat(ev);
        return Math.atan2((ll.lat - cen[1]) * METERS_PER_DEG_LAT, (ll.lng - cen[0]) * METERS_PER_DEG_LON);
      };
      const a0 = ang(e);
      const snaps = ds.map((d) => ({ d, cx: d.cx, cy: d.cy, rot: d.rot }));
      const move = (ev) => {
        let delta = ang(ev) - a0;
        if (ev.shiftKey) {
          const st = Math.PI / 12; // Shift: passos de 15°
          delta =
            snaps.length === 1
              ? Math.round((snaps[0].rot + delta) / st) * st - snaps[0].rot
              : Math.round(delta / st) * st;
        }
        const c = Math.cos(delta),
          sn = Math.sin(delta);
        for (const sp of snaps) {
          // o grupo gira em torno do centro comum (uma só estrutura gira em torno de si)
          const ox = (sp.cx - cen[0]) * METERS_PER_DEG_LON,
            oy = (sp.cy - cen[1]) * METERS_PER_DEG_LAT;
          sp.d.cx = cen[0] + (ox * c - oy * sn) / METERS_PER_DEG_LON;
          sp.d.cy = cen[1] + (ox * sn + oy * c) / METERS_PER_DEG_LAT;
          const r = sp.rot + delta;
          sp.d.rot = Math.atan2(Math.sin(r), Math.cos(r));
        }
        // PR 25: o giro do grupo leva os filhos dos pais girados
        // (menos os filhos que também estão no grupo — eles já
        // foram girados direto) e atualiza as locais dos filhos
        // girados direto.
        syncAfterMove(state, ds);
        afterObjectsChange(ds);
      };
      const up = () => {
        hit.removeEventListener("pointermove", move);
        hit.removeEventListener("pointerup", up);
        hit.removeEventListener("pointercancel", up);
        persistState();
        // PR 24: girar (uma ou várias) entra no histórico.
        history.pushDrawingsHistory(before);
      };
      hit.addEventListener("pointermove", move);
      hit.addEventListener("pointerup", up);
      hit.addEventListener("pointercancel", up);
    });
  }

  // ---------- painel da estrutura selecionada ----------
  function setIfIdle(id, value) {
    const el = getEl(id);
    if (el && (!doc || doc.activeElement !== el)) el.value = value;
  }
  function updateObjPanel() {
    const ds = selectedObjects();
    const panel = getEl("obj-panel");
    if (panel) panel.hidden = !ds.length;
    if (!ds.length) return;
    const d = getObject(state.selectedObjectId) || ds[0];
    const multi = ds.length > 1;
    const title = getEl("obj-title");
    if (title) title.textContent = multi ? `${ds.length} estruturas` : OBJ_LABEL[d.type];
    setIfIdle("obj-color", d.color);
    setIfIdle("obj-height", Math.round(d.height * 10) / 10);
    // PR 29 — eixo Z: o campo de elevação espelha a altura, mas
    // NÃO é escondido para veículos (o `zOffset` não é forçado).
    setIfIdle("obj-z", Math.round((d.zOffset || 0) * 10) / 10);
    const heightEl = getEl("obj-height");
    if (heightEl && heightEl.closest) {
      const label = heightEl.closest("label");
      if (label) label.hidden = ds.every((x) => isVehicle(x));
    }
    const noAlpha = ds.some((x) => isVehicle(x) || x.type === "pole");
    const alphaEl = getEl("obj-alpha");
    if (alphaEl && alphaEl.closest) {
      const label = alphaEl.closest("label");
      if (label) label.hidden = noAlpha;
    }
    setIfIdle("obj-alpha", d.alpha || 0);
    const alphaOut = getEl("obj-alpha-out");
    if (alphaOut) alphaOut.textContent = `${d.alpha || 0}%`;
    const allWalls = ds.every((x) => x.type === "wall");
    const thickWrap = getEl("obj-thick-wrap");
    if (thickWrap) thickWrap.hidden = !allWalls;
    if (allWalls) setIfIdle("obj-thick", Math.round((d.w || 1.2) * 10) / 10);
    const allVeh = ds.every((x) => isVehicle(x));
    const lightsWrap = getEl("obj-lights-wrap");
    if (lightsWrap) lightsWrap.hidden = !allVeh;
    const lightsEl = getEl("obj-lights");
    if (lightsEl) lightsEl.checked = allVeh && ds.every((x) => x.lights);
    // PR 46: slider de tamanho só para veículos (0,4×–3×).
    const scaleWrap = getEl("obj-scale-wrap");
    if (scaleWrap) scaleWrap.hidden = !allVeh;
    if (allVeh) {
      setIfIdle("obj-scale", vehicleScale(d));
      const scaleOut = getEl("obj-scale-out");
      if (scaleOut) scaleOut.textContent = `${Math.round(vehicleScale(d) * 100)}%`;
    }
    setIfIdle("obj-rot", Math.round(rotDeg(d)));
    // PR 64: campos do giro vertical em graus (pitch/roll).
    const tilt = tiltOf(d);
    setIfIdle("obj-pitch", Math.round((tilt.pitch * 180) / Math.PI));
    setIfIdle("obj-roll", Math.round((tilt.roll * 180) / Math.PI));
    const rotEl = getEl("obj-rot");
    if (rotEl && rotEl.closest) {
      const label = rotEl.closest("label");
      if (label) label.hidden = multi; // no grupo, o giro é pela roda (R)
    }
    const allDefect = ds.every((x) => x.type === "pole" || isVehicle(x));
    const faultyWrap = getEl("obj-faulty-wrap");
    if (faultyWrap) faultyWrap.hidden = !allDefect;
    const faultyEl = getEl("obj-faulty");
    if (faultyEl) faultyEl.checked = allDefect && ds.every((x) => x.faulty);
    // PR 52: "Poste aceso" só quando toda a seleção é poste;
    // marcado quando todos estão acesos (lit !== false).
    const allPoles = ds.every((x) => x.type === "pole");
    const litWrap = getEl("obj-pole-lit-wrap");
    if (litWrap) litWrap.hidden = !allPoles;
    const litEl = getEl("obj-pole-lit");
    if (litEl) litEl.checked = allPoles && ds.every((x) => x.lit !== false);
    // PR 31 — campos do portal: só quando TODA a seleção é
    // portal (um ou vários); os valores vêm de
    // `portalFxSettings` (defaults derivados de `color` quando o
    // desenho ainda não tem os campos — save antigo).
    const portalWrap = getEl("portal-fields");
    const allPortal = ds.every((x) => x.type === "portal-interdimensional");
    if (portalWrap) portalWrap.hidden = !allPortal;
    if (allPortal) {
      const s = portalFxSettings(d);
      setIfIdle("portal-color2", s.color2);
      setIfIdle("portal-bolt-color", s.bolt);
      setIfIdle("portal-particle-color", s.particle);
      setIfIdle("portal-glow", Math.round(s.glow * 100));
      setIfIdle("portal-fx", Math.round(s.fx * 100));
      const glowOut = getEl("portal-glow-out");
      if (glowOut) glowOut.textContent = `${Math.round(s.glow * 100)}%`;
      const fxOut = getEl("portal-fx-out");
      if (fxOut) fxOut.textContent = `${Math.round(s.fx * 100)}%`;
    }
    // PR 21 — botão "Entrar": só com UMA estrutura selecionada,
    // que seja pai de nível superior e possa ser entrada
    // (qualquer desenho, menos veículo), e só fora de um
    // interior (dentro, o painel é dos filhos). O clique é
    // ligado em `build.js` (`bindBuildEvents`).
    const enterBtn = getEl("btn-enter-interior");
    if (enterBtn) {
      const inside =
        typeof hooks.isInsideInterior === "function" ? hooks.isInsideInterior() : false;
      const canEnter =
        typeof hooks.canEnterInterior === "function"
          ? hooks.canEnterInterior(d)
          : !!d && !isVehicle(d);
      const isParent = state.drawings.some((x) => x.id === d.id);
      enterBtn.hidden = multi || inside || !isParent || !canEnter;
    }
    // PR 29 — botão "Editar interior": mesma condição de
    // visibilidade do "Entrar" (um pai selecionado, fora de um
    // interior, que pode ser entrado). O clique é ligado em
    // `build.js` (`bindBuildEvents`).
    const editBtn = getEl("btn-edit-interior");
    if (editBtn) {
      const inside =
        typeof hooks.isInsideInterior === "function" ? hooks.isInsideInterior() : false;
      const canEnter =
        typeof hooks.canEnterInterior === "function"
          ? hooks.canEnterInterior(d)
          : !!d && !isVehicle(d);
      const isParent = state.drawings.some((x) => x.id === d.id);
      editBtn.hidden = multi || inside || !isParent || !canEnter;
    }
  }

  return {
    viewRot: () => viewRot(map()),
    pickObject,
    setObjHover,
    pointerLngLat,
    currentPPM,
    selectedObjects,
    setObjSelection,
    selectObject,
    refreshSelectionOutline,
    clearGizmo,
    buildGizmo,
    positionGizmo,
    afterObjectChange,
    afterObjectsChange,
    attachGizmoDrag,
    openWheel,
    closeWheel,
    toggleWheel,
    isWheelOpen,
    positionWheel,
    bindWheel,
    setIfIdle,
    updateObjPanel,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get hoverKey() { return hoverKey; },
      get gizmo() { return gizmo; },
      get gizmoId() { return gizmoId; },
    },
  };
}

export default createGizmo;
