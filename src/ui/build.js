/**
 * Xandre — src/ui/build.js
 * PR 5 (UI de construção/edição + Seção 9)
 *
 * Construção de estruturas, extraída VERBATIM da seção 5a de
 * `mapa3d.js` (linhas 1828–1930, 1931–1977, 2341–2575 e
 * 2576–2687, `bindBuildEvents`): `makeShape`, `makeWallObj`,
 * `wallLenM`, `placePointObject`, `deleteObject`,
 * `deleteSelectedObjects`, `duplicateSelected`, `setDrawMode`,
 * `cancelBuildDrag`, `beginDraw`, `updateDraw`, `finishDraw`,
 * `updateBuildHover`, `handleBuildClick`, `handleBuildKey`,
 * `syncBuildUI` e `bindBuildEvents`.
 *
 * O que era global virou argumento/closure de
 * `createBuild({ state, geo, runtime, drawings, poles, vehicles,
 * gizmo, store, hooks })`:
 * - `makeShape`/`makeWallObj`/`wallLenM` são funções puras e
 *   exportadas (o id novo e o aleatório entram por injeção).
 * - `viewRot()` vive em `gizmo.js` (PR 5); aqui ele é lido de
 *   `gizmo.viewRot` quando o factory do gizmo é passado, senão
 *   de `hooks.viewRot`, senão do mapa (`hooks.map`/`runtime.map`).
 * - `selectObject`/`setObjSelection`/`pickObject`/`setObjHover`/
 *   `clearHoverHelpers` vivem no gizmo / no hover (PR 5): são
 *   lidos de `gizmo` (caixa mutável, preenchida pelo `main.js`
 *   depois — mesmo padrão de `vehiclesBox` no PR 4) ou de
 *   `hooks.*`, a cada chamada, nunca fotografados na criação.
 * - `refreshDrawings()` vem de `drawings` (PR 3) ou de
 *   `hooks.refreshDrawings`; `updatePoleLighting()` de `poles`
 *   (PR 3) ou de `hooks.updatePoleLighting`; `releasePassengers`
 *   de `vehicles` (PR 3) ou de `hooks.releasePassengers`.
 * - `persistState()` vem de `store` (PR 1, `createStore()`) ou
 *   de `hooks.persistState`; `persistSoon()` é o do `store` —
 *   NÃO é duplicado aqui (o `persistSoon` local das linhas
 *   2334–2337 do original já vivia no PR 1).
 * - `setStatus`/`showToast` (→ `notify`) são hooks (PR 6).
 * - `setTokenSelection`/`finishBoxSelect`/`driveKeys` vêm de
 *   `vehicles` (PR 3) ou de `hooks.*`.
 * - `document`/`window` passam por `hooks.document`/
 *   `hooks.window` (default: os globais quando existem; sem
 *   eles, `bindBuildEvents` não faz nada) e o relógio por
 *   `hooks.now` (default `performance.now()`).
 *
 * PR 21 (Entrar na Estrutura): `createBuild` aceita
 * `interiors` (o factory de `src/entities/interiors.js`, ou
 * `hooks.interiors`). Dentro de um interior, `placePointObject`
 * / `finishDraw` / `duplicateSelected` guardam o desenho novo
 * como FILHO do pai aberto (`addDrawing` → `interiors.addChild`)
 * em vez de empurrá-lo para `state.drawings`; o teto passa a
 * ser contado com `countObjects()` (pais + filhos). `Esc` sai
 * do interior antes de deselecionar, e `deleteObject` apaga
 * também filhos (e fecha o interior ao apagar o pai aberto).
 * `bindBuildEvents` liga `#btn-enter-interior` /
 * `#btn-exit-interior` (ver `mapa3d.html`).
 *
 * A caixa de seleção de estruturas (`boxSel` com `objs: true`)
 * era UM global compartilhado com a caixa de tokens do PR 3
 * (`vehicles.js`): este factory guarda a sua própria caixa e
 * expõe `updateBoxSelect`/`finishBoxSelect` para ela — o
 * `handleMouseMove`/`finishMeasure` do hover (PR 5) drena as
 * duas caixas, nesta ordem: veículos, depois construção. Só uma
 * das duas está ativa por vez, como no original.
 */

"use strict";

import { clamp, $ } from "../core/utils.js";
import { createHistory, cloneDrawings } from "../core/history.js";
import {
  CELL_METERS,
  METERS_PER_DEG_LAT,
  METERS_PER_DEG_LON,
} from "../config/constants.js";
import {
  BUILD_STATUS,
  MAX_OBJECTS,
  MIN_HALF,
  OBJ_COLOR,
  OBJ_DEF_H,
  OBJ_LABEL,
  OBJ_CATEGORY,
  PATH_MODES,
  POINT_MODES,
  SHAPE_MODES,
  VEHICLE_SPEC,
  isVehicle,
  setVehicleScale,
} from "../entities/specs.js";
import {
  getObject as getObjectFromState,
  newObjId as newObjIdDefault,
  poleRadius,
  portalFxSettings,
} from "../entities/objects.js";
import { countObjects, removeChildFromState, syncAfterMove, syncChildrenAbsolute, findParentOf } from "../entities/interiors.js";

/**
 * PR 47 — busca na aba de construção: normaliza para comparar
 * sem acento/caixa ("onibus" acha "Ponto de ônibus", "galpao"
 * acha "Galpão industrial"). Pura.
 */
export function normalizeBuildSearch(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Uma construção bate com a busca? Compara nome exibido, id e
 * categoria; cada palavra digitada precisa aparecer (então
 * "ponto onibus" e "onibus ponto" acham o mesmo botão).
 * Busca vazia mostra tudo. Pura.
 */
export function buildMatchesSearch({ label, id, category } = {}, query) {
  const terms = normalizeBuildSearch(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = normalizeBuildSearch(`${label || ""} ${id || ""} ${category || ""}`);
  return terms.every((term) => haystack.includes(term));
}

/**
 * Cria uma forma arrastada (retângulo/círculo/triângulo/prédio).
 * Pura — o id e o aleatório entram por injeção para os testes
 * não dependerem de `Date.now()`/`Math.random()`.
 * O arrasto é medido nos eixos da tela (giro = câmera), não nos
 * eixos leste/norte.
 */
export function makeShape(type, a, b, preview = false, rot = 0, opts = {}) {
  const newObjId = opts.newObjId || newObjIdDefault;
  const randomFn = opts.random || Math.random;
  const dxm = (b[0] - a[0]) * METERS_PER_DEG_LON,
    dym = (b[1] - a[1]) * METERS_PER_DEG_LAT;
  const o = {
    id: preview ? "preview" : newObjId(),
    type,
    rot,
    fx: 1,
    fy: 1,
    // PR 20: a altura padrão vem do registro (OBJ_DEF_H) — antes
    // era 24 só para "building" e 12 para o resto, então uma loja
    // ou um sobrado arrastados nasciam com 12 m. Formas livres
    // (rect/circle/triangle) não têm altura padrão e caem no 12.
    height: OBJ_DEF_H[type] ?? 12,
    color: OBJ_COLOR[type],
  };
  if (type === "building") o.seed = Math.floor(randomFn() * 4294967295);
  if (type === "circle") {
    const r = Math.hypot(dxm, dym);
    Object.assign(o, { cx: a[0], cy: a[1], hx: r, hy: r });
  } else {
    const c = Math.cos(rot),
      sn = Math.sin(rot);
    const u = dxm * c + dym * sn,
      v = -dxm * sn + dym * c;
    Object.assign(o, {
      cx: (a[0] + b[0]) / 2,
      cy: (a[1] + b[1]) / 2,
      hx: Math.abs(u) / 2,
      hy: Math.abs(v) / 2,
      fx: u >= 0 ? 1 : -1,
      fy: v >= 0 ? 1 : -1,
    });
  }
  return o;
}

/**
 * Muro/cerca a partir do caminho do mouse (lng/lat): o centro é
 * o meio da caixa; os pontos ficam em metros locais. Pura.
 */
export function makeWallObj(path, preview = false, opts = {}) {
  const newObjId = opts.newObjId || newObjIdDefault;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of path) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const pts = path.map(([x, y]) => [(x - cx) * METERS_PER_DEG_LON, (y - cy) * METERS_PER_DEG_LAT]);
  return {
    id: preview ? "preview" : newObjId(),
    type: "wall", cx, cy, rot: 0, fx: 1, fy: 1,
    hx: Math.max(MIN_HALF, ...pts.map((q) => Math.abs(q[0]))),
    hy: Math.max(MIN_HALF, ...pts.map((q) => Math.abs(q[1]))),
    height: OBJ_DEF_H.wall, color: OBJ_COLOR.wall, w: 1.2, alpha: 0, pts,
  };
}

/** Comprimento de um caminho em metros. Pura. */
export const wallLenM = (path) => {
  let s = 0;
  for (let i = 1; i < path.length; i++)
    s += Math.hypot((path[i][0] - path[i - 1][0]) * METERS_PER_DEG_LON, (path[i][1] - path[i - 1][1]) * METERS_PER_DEG_LAT);
  return s;
};

export function createBuild({
  state,
  geo,
  runtime = {},
  drawings = null,
  poles = null,
  vehicles = null,
  portal = null,
  gizmo = null,
  store = null,
  interiors = null,
  hooks = {},
} = {}) {
  if (!state || !geo) {
    throw new Error("createBuild({ state, geo }): state e geo são obrigatórios.");
  }

  // --- resolvers (lidos a cada chamada; ver cabeçalho) -------------------
  const nowFn =
    hooks.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const setTimeoutFn = hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const notify =
    hooks.notify || ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const setStatus = hooks.setStatus || (() => {});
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
  const getObject = (id) => getObjectFromState(state, id);
  const newObjId = hooks.newObjId || newObjIdDefault;
  const randomFn = hooks.random || Math.random;
  const viewRot = () => {
    if (gizmo && typeof gizmo.viewRot === "function") return gizmo.viewRot();
    if (typeof hooks.viewRot === "function") return hooks.viewRot();
    const m = map();
    if (m && typeof m.getBearing === "function") {
      const r = -(m.getBearing() * Math.PI) / 180;
      return Math.atan2(Math.sin(r), Math.cos(r));
    }
    return 0;
  };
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
  const persistSoon = () => {
    if (store && typeof store.persistSoon === "function") return store.persistSoon();
    if (typeof hooks.persistSoon === "function") return hooks.persistSoon();
    persistState();
  };
  const releasePassengers = (car) => {
    if (vehicles && typeof vehicles.releasePassengers === "function") return vehicles.releasePassengers(car);
    if (typeof hooks.releasePassengers === "function") return hooks.releasePassengers(car);
  };
  // PR 31 — apagar o portal solta os ocupantes ao redor dele
  // (mesmo padrão do veículo acima; o `portal` chega por
  // parâmetro, como `vehicles`).
  const releasePortalOccupants = (p) => {
    if (portal && typeof portal.releasePortalOccupants === "function") return portal.releasePortalOccupants(p);
    if (typeof hooks.releasePortalOccupants === "function") return hooks.releasePortalOccupants(p);
  };
  // PR 24 — desfazer de estruturas: esta instância só EMPILHA
  // (as pilhas vivem no `state`, então o `tokens.undoMove()` —
  // botão e Ctrl+Z — vê as mesmas ações; ver `history.js`).
  // Os botões são resolvidos por `hooks.undoEl`/`hooks.redoEl`
  // ou pelo `document`, como no PR 4.
  const history = createHistory({ state, hooks });
  /** Empilha o estado dos desenhos de antes da mutação (nada empilha se nada mudou). */
  const recordDrawings = (before) => history.pushDrawingsHistory(before);
  // PR 21 — interior: o factory do interior chega por parâmetro
  // (o `main.js` passa) ou por `hooks.interiors`; lido a cada
  // chamada, como os outros módulos. Sem ele, tudo cai na cidade.
  const interiorsApi = () => interiors || hooks.interiors || null;
  const isInsideInterior = () => {
    const api = interiorsApi();
    return !!api && typeof api.isInside === "function" && api.isInside();
  };
  /**
   * Guarda um desenho novo: dentro de um interior ele vira FILHO
   * do pai aberto (`interiors.addChild`); fora, vai para a cidade
   * (`state.drawings`). Devolve `false` quando o teto global
   * (pais + filhos) não deixa entrar — quem chama avisa.
   */
  const addDrawing = (o) => {
    const api = interiorsApi();
    if (api && typeof api.isInside === "function" && api.isInside()) {
      const res = api.addChild(o);
      return !!res.ok;
    }
    state.drawings.push(o);
    return true;
  };
  const selectObject = (id) => {
    if (gizmo && typeof gizmo.selectObject === "function") return gizmo.selectObject(id);
    if (typeof hooks.selectObject === "function") return hooks.selectObject(id);
  };
  const setObjSelection = (ids, primary = null) => {
    if (gizmo && typeof gizmo.setObjSelection === "function") return gizmo.setObjSelection(ids, primary);
    if (typeof hooks.setObjSelection === "function") return hooks.setObjSelection(ids, primary);
  };
  const selectedObjects = () => {
    if (gizmo && typeof gizmo.selectedObjects === "function") return gizmo.selectedObjects();
    if (typeof hooks.selectedObjects === "function") return hooks.selectedObjects();
    return state.selectedObjectIds.map(getObject).filter(Boolean);
  };
  const pickObject = (point, lngLat) => {
    if (gizmo && typeof gizmo.pickObject === "function") return gizmo.pickObject(point, lngLat);
    if (typeof hooks.pickObject === "function") return hooks.pickObject(point, lngLat);
    return null;
  };
  const setObjHover = (d, mode) => {
    if (gizmo && typeof gizmo.setObjHover === "function") return gizmo.setObjHover(d, mode);
    if (typeof hooks.setObjHover === "function") return hooks.setObjHover(d, mode);
  };
  const clearHoverHelpers = () => {
    if (typeof hooks.clearHoverHelpers === "function") return hooks.clearHoverHelpers();
  };
  const setTokenSelection = (ids) => {
    if (vehicles && typeof vehicles.setTokenSelection === "function") return vehicles.setTokenSelection(ids);
    if (typeof hooks.setTokenSelection === "function") return hooks.setTokenSelection(ids);
  };
  const finishBoxSelectTokens = () => {
    if (vehicles && typeof vehicles.finishBoxSelect === "function") return vehicles.finishBoxSelect();
    if (typeof hooks.finishBoxSelect === "function") return hooks.finishBoxSelect();
    return false;
  };
  const driveKeysSet = () => {
    if (vehicles && vehicles._debug && vehicles._debug.driveKeys) return vehicles._debug.driveKeys;
    if (hooks.driveKeys instanceof Set) return hooks.driveKeys;
    return null;
  };

  // --- caixa de seleção de estruturas (ver cabeçalho) --------------------
  let boxSel = null;
  function updateBoxSelect(e) {
    if (!boxSel) return false;
    boxSel.x1 = e.originalEvent.clientX;
    boxSel.y1 = e.originalEvent.clientY;
    const el = hooks.selBoxEl !== undefined ? hooks.selBoxEl : doc ? getEl("sel-box") : null;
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
    const el = hooks.selBoxEl !== undefined ? hooks.selBoxEl : doc ? getEl("sel-box") : null;
    if (el) el.hidden = true;
    const m = map();
    if (m && m.dragPan) m.dragPan.enable();
    const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
    const y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
    if (x1 - x0 < 5 && y1 - y0 < 5) return true; // foi só um clique
    if (!m || typeof m.getCanvas !== "function") return true;
    const r = m.getCanvas().getBoundingClientRect();
    // PR 29 — em modo de edição, a caixa varre pai + filhos
    // (visíveis lá dentro) MENOS o pai travado; fora do modo,
    // a lista-fonte continua sendo `state.drawings`.
    const api = interiorsApi();
    const editing =
      !!api && typeof api.isEditingInterior === "function" && api.isEditingInterior();
    const source =
      editing && api && typeof api.visibleDrawings === "function"
        ? api.visibleDrawings().filter((d) => d.id !== api.activeParentId())
        : state.drawings;
    const oids = source
      .filter((d) => {
        const p = m.project([d.cx, d.cy]);
        const x = r.left + p.x,
          y = r.top + p.y;
        return x >= x0 && x <= x1 && y >= y0 && y <= y1;
      })
      .map((d) => d.id);
    setObjSelection(oids);
    if (!oids.length) setStatus("Nenhuma estrutura dentro da caixa.");
    return true;
  }

  // --- criação / remoção / duplicação --------------------------------------
  function placePointObject(type, lngLat) {
    // PR 21: o teto é GLOBAL (pais + filhos do interior).
    if (countObjects(state.drawings) >= MAX_OBJECTS) {
      notify(`Limite de ${MAX_OBJECTS} estruturas atingido.`, "warn");
      return;
    }
    // PR 29 — veículo como filho não renderiza lá dentro: recusar
    // com toast antes de criar (o `addChild` também recusaria,
    // mas com a mensagem genérica de teto).
    if (isInsideInterior() && VEHICLE_SPEC[type]) {
      notify("Veículos não entram no interior (não renderizam lá dentro).", "warn");
      return;
    }
    const [cx, cy] = geo.clampLngLat(lngLat.lng, lngLat.lat);
    const o = {
      id: newObjId(),
      type,
      cx,
      cy,
      rot: ["rock", "tree", "palm", "grassL", "grassM", "grassH", "campfire"].includes(type)
        ? randomFn() * Math.PI * 2
        : type === "hut" ? viewRot() : 0,
      fx: 1,
      fy: 1,
      height: OBJ_DEF_H[type],
      color: OBJ_COLOR[type],
      alpha: 0,
    };
    if (type === "pole") {
      o.faulty = state.poleFaulty;
      o.hx = o.hy = poleRadius(o);
    } else if (VEHICLE_SPEC[type]) {
      o.hx = VEHICLE_SPEC[type].hx;
      o.hy = VEHICLE_SPEC[type].hy;
      o.faulty = state.vehFaulty;
      o.lights = state.vehLights;
    } else if (type === "hut") {
      o.hx = 3.5;
      o.hy = 3;
    } else if (type === "campfire") {
      o.hx = o.hy = 1.3;
      o.seed = Math.floor(randomFn() * 4294967295);
    } else if (type === "quiosque") {
      // PR 20: 4,4 m de lado — o padrão 4×4 (8 m) engoliria a praça
      o.hx = o.hy = 2.2;
    } else if (type === "ponto-de-onibus") {
      // PR 20: abrigo comprido e raso (5 × 2,4 m), não quadrado
      o.hx = 2.5;
      o.hy = 1.2;
    } else if (type === "caixa-dagua") {
      // PR 20: tanque de ~2 m de diâmetro sobre os pés
      o.hx = o.hy = 1.5;
    } else if (type === "armario-duas-portas") {
      // PR 29: armário de ~1,8 × 0,9 m (a profundidade vira 0,75 m
      // no reload — clamp MIN_HALF; ver `docs/PR29.md`)
      o.hx = 0.9;
      o.hy = 0.45;
    } else if (type === "carteira-escolar") {
      // PR 29: carteira de ~1,4 × 1 m (idem, piso de 1,5 × 1,5 m)
      o.hx = 0.7;
      o.hy = 0.5;
    } else if (type === "mesa") {
      // PR 29: mesa de ~1,8 × 1,2 m (idem)
      o.hx = 0.9;
      o.hy = 0.6;
    } else if (type === "janela") {
      // PR 29: janela fina de ~1,2 m (vira 1,5 × 1,5 m no reload;
      // prop de parede, ver `docs/PR29.md`)
      o.hx = 0.6;
      o.hy = 0.1;
    } else if (type === "torre-de-vigia") {
      // PR 30: torre de ~3 × 3 m (o padrão 4×4 a engoliria)
      o.hx = o.hy = 1.5;
    } else if (type === "semaforo") {
      // PR 30: poste fino de ~1 × 1 m (vira 1,5 × 1,5 m no
      // reload — clamp MIN_HALF; ver `docs/PR29.md`)
      o.hx = o.hy = 0.5;
    } else if (type === "banco-publico") {
      // PR 30: banco de ~2,4 × 1 m
      o.hx = 1.2;
      o.hy = 0.5;
    } else if (type === "lixeira") {
      // PR 30: lixeira de ~1,2 × 1,2 m
      o.hx = o.hy = 0.6;
    } else if (type === "orelhao") {
      // PR 30: orelhão de ~1,6 × 1,6 m
      o.hx = o.hy = 0.8;
    } else if (type === "hidrante") {
      // PR 30: hidrante de ~1 × 1 m
      o.hx = o.hy = 0.5;
    } else if (type === "barraca-de-rua") {
      // PR 30: barraca de feira de ~4 × 3 m
      o.hx = 2;
      o.hy = 1.5;
    } else if (type === "cacamba-de-entulho") {
      // PR 30: caçamba de ~3,6 × 2,4 m
      o.hx = 1.8;
      o.hy = 1.2;
    } else if (type === "vaso-de-planta") {
      // PR 30: vaso de ~1 × 1 m
      o.hx = o.hy = 0.5;
    } else if (type === "totem-excentrico") {
      // PR 30: totem de ~2,4 × 2,4 m
      o.hx = o.hy = 1.2;
    } else if (type === "maquina-desconhecida") {
      // PR 30: máquina de ~4 × 3 m
      o.hx = 2;
      o.hy = 1.5;
    } else if (type === "monumento-impossivel") {
      // PR 30: monumento de ~4 × 4 m
      o.hx = o.hy = 2;
    } else if (type === "escultura-absurda") {
      // PR 30: escultura de ~3 × 3 m
      o.hx = o.hy = 1.5;
    } else if (type === "caixa-de-correio") {
      // PR 30: caixa de correio de ~1 × 0,8 m
      o.hx = 0.5;
      o.hy = 0.4;
    } else if (type === "padaria") {
      // PR 30: padaria de bairro de ~5 × 5 m (point, não shape
      // como a loja — colocada por clique)
      o.hx = o.hy = 2.5;
    } else if (type === "portal-interdimensional") {
      // PR 31: anel de ~9 m de diâmetro (raio 4,5 m)
      o.hx = o.hy = 4.5;
    } else {
      o.hx = o.hy = { tree: 8, palm: 4.5, grassL: 3, grassM: 3, grassH: 3 }[type] || 4;
      o.seed = Math.floor(randomFn() * 4294967295);
    }
    // PR 31: o portal nasce com os campos de cor/intensidade
    // materializados (defaults derivados de `color`) — o objeto
    // criado aqui não passa pelo `sanitizeObject`.
    if (type === "portal-interdimensional") {
      const s = portalFxSettings(o);
      o.portalColor2 = s.color2;
      o.portalBoltColor = s.bolt;
      o.portalParticleColor = s.particle;
      o.portalGlow = s.glow;
      o.portalFx = s.fx;
    }
    // PR 21: dentro de um interior, o objeto novo vira filho do
    // pai aberto (e `addChild` pode recusar pelo teto global).
    // PR 24: o snapshot é tirado ANTES de guardar — o desfazer
    // apaga o objeto criado (dentro ou fora do interior).
    const before = cloneDrawings(state.drawings);
    if (!addDrawing(o)) {
      notify(`Limite de ${MAX_OBJECTS} estruturas atingido.`, "warn");
      return;
    }
    refreshDrawings();
    selectObject(o.id);
    updatePoleLighting();
    persistState();
    recordDrawings(before);
  }

  function deleteObject(id, quiet = false, opts = {}) {
    // PR 29 — modo de edição: o pai travado não pode ser apagado
    // lá de dentro (nem por Delete, nem pelo modo erase, que passa
    // por aqui). O filho continua apagável.
    const api0 = interiorsApi();
    if (
      api0 && typeof api0.isParentLocked === "function" && api0.isParentLocked(id)
    ) {
      notify("O pai está travado enquanto você edita o interior — conclua a edição para apagá-lo.", "warn");
      return;
    }
    // PR 24: o snapshot é tirado antes de apagar — o desfazer
    // restaura o objeto (pai ou filho de interior) inteiro.
    const before = cloneDrawings(state.drawings);
    // PR 21: apagar o pai do interior aberto fecha o interior
    // primeiro (a sessão é restaurada para a cidade).
    if (isInsideInterior()) {
      const api = interiorsApi();
      if (api && typeof api.activeParentId === "function" && api.activeParentId() === id)
        api.exitInterior();
    }
    const i = state.drawings.findIndex((d) => d.id === id);
    if (i === -1) {
      // PR 21: pode ser um filho dentro de um interior.
      const removedChild = removeChildFromState(state, id);
      if (!removedChild) return;
      // PR 31: portal filho apagado também solta os ocupantes.
      if (removedChild.type === "portal-interdimensional") releasePortalOccupants(removedChild);
      if (state.selectedObjectIds.includes(id))
        setObjSelection(state.selectedObjectIds.filter((x) => x !== id));
      setObjHover(null);
      refreshDrawings();
      persistState();
      if (!opts.noHistory) recordDrawings(before);
      if (!quiet) notify(`${OBJ_LABEL[removedChild.type]} removido.`, "warn");
      return;
    }
    const [removed] = state.drawings.splice(i, 1);
    const pr = poles && poles.poleRuntime ? poles.poleRuntime : drawings ? drawings.poleRuntime : null;
    if (pr) pr.delete(id);
    if (isVehicle(removed)) releasePassengers(removed);
    // PR 31: apagar o portal solta os ocupantes ao redor dele
    // (senão ficariam órfãos — o save os devolveria ao mapa no
    // reload, mas a sessão atual os deixaria escondidos).
    if (removed.type === "portal-interdimensional") releasePortalOccupants(removed);
    if (state.selectedObjectIds.includes(id))
      setObjSelection(state.selectedObjectIds.filter((x) => x !== id));
    setObjHover(null);
    refreshDrawings();
    updatePoleLighting();
    persistState();
    if (!opts.noHistory) recordDrawings(before);
    if (!quiet) notify(`${OBJ_LABEL[removed.type]} removido.`, "warn");
  }
  function deleteSelectedObjects() {
    const ids = state.selectedObjectIds.slice();
    if (!ids.length) return;
    // PR 24: apagar vários de uma vez é UMA ação no histórico
    // (um Ctrl+Z traz todas de volta) — cada `deleteObject`
    // recebe `noHistory` e o lote empilha uma vez só.
    const before = cloneDrawings(state.drawings);
    ids.forEach((id) => deleteObject(id, true, { noHistory: true }));
    recordDrawings(before);
    notify(ids.length === 1 ? "Estrutura removida." : `${ids.length} estruturas removidas.`, "warn");
  }
  /** Ctrl+D: duplica as estruturas selecionadas (ao lado, para a direita/baixo da tela) e passa a seleção para as cópias. */
  function duplicateSelected() {
    const ds = selectedObjects();
    if (!ds.length) return;
    // PR 21: o teto é GLOBAL (pais + filhos do interior).
    if (countObjects(state.drawings) + countObjects(ds) > MAX_OBJECTS) {
      notify(`Limite de ${MAX_OBJECTS} estruturas atingido.`, "warn");
      return;
    }
    const ext = Math.max(...ds.map((d) => Math.max(d.hx, d.hy)));
    const off = clamp(ext * 2.2, 5, 60);
    const ang = viewRot() - Math.PI / 4; // direita + baixo na tela
    const dx = (Math.cos(ang) * off) / METERS_PER_DEG_LON,
      dy = (Math.sin(ang) * off) / METERS_PER_DEG_LAT;
    const copies = ds.map((d, i) => {
      const c = { ...d, id: `${newObjId()}-${i}`, cx: d.cx + dx, cy: d.cy + dy };
      if (d.pts) c.pts = d.pts.map((q) => q.slice());
      // PR 21: duplicar um pai leva os filhos junto, com ids
      // novos (sem compartilhar o array com o original).
      if (Array.isArray(d.children))
        c.children = d.children.map((ch, j) => ({
          ...ch,
          id: `${newObjId()}-${i}-${j}`,
          pts: Array.isArray(ch.pts) ? ch.pts.map((q) => q.slice()) : ch.pts,
        }));
      return c;
    });
    // PR 25: a cópia do pai leva os filhos na posição relativa
    // certa — as absolutas copiadas são as do original (velhas)
    // e as locais são as certas: rederiva as absolutas a partir
    // das locais, antes de guardar. A cópia de um FILHO tem o
    // problema inverso (absoluta nova, local velha): apaga a
    // local para o `addChild` a recalcular a partir da absoluta
    // nova (o `sanitizeObject` deriva a local na leitura).
    copies.forEach((c, i) => {
      if (findParentOf(state, ds[i].id)) {
        delete c.lx;
        delete c.ly;
        delete c.lrot;
      }
      if (Array.isArray(c.children)) syncChildrenAbsolute(c);
    });
    // PR 21: dentro de um interior, as cópias viram filhas do
    // pai aberto; fora, vão para a cidade, como antes. Exceção:
    // a cópia do PRÓPRIO pai do interior aberto vai para a
    // cidade — uma casa dentro dela mesma não faz sentido.
    const api = interiorsApi();
    const parentId =
      api && typeof api.activeParentId === "function" ? api.activeParentId() : null;
    // PR 24: duplicar é uma ação só no histórico — o desfazer
    // apaga todas as cópias de uma vez.
    const before = cloneDrawings(state.drawings);
    copies.forEach((c, i) => {
      if (parentId && ds[i].id === parentId) state.drawings.push(c);
      else addDrawing(c);
    });
    refreshDrawings();
    setObjSelection(copies.map((c) => c.id));
    if (copies.some((c) => c.type === "pole")) updatePoleLighting();
    persistState();
    recordDrawings(before);
    notify(copies.length === 1 ? "Estrutura duplicada." : `${copies.length} estruturas duplicadas.`, "ok");
  }

  // --- modos de construção e interação com o mouse -------------------------
  function setDrawMode(mode) {
    state.drawMode = state.drawMode === mode ? null : mode;
    state.spaceHeld = false;
    cancelBuildDrag();
    if (state.drawMode === "erase" || !state.drawMode) selectObject(null);
    clearHoverHelpers();
    setObjHover(null);
    if (doc) {
      doc
        .querySelectorAll("[data-draw]")
        .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.draw === state.drawMode)));
    }
    const m = getEl("map");
    if (m) {
      m.classList.toggle("cursor-build", !!state.drawMode && state.drawMode !== "select" && state.drawMode !== "erase");
      m.classList.toggle("cursor-erase", state.drawMode === "erase");
      m.classList.remove("cursor-pick");
      m.classList.remove("cursor-space-pan");
    }
    setStatus(state.drawMode ? BUILD_STATUS[state.drawMode] : "Construção desligada.");
  }

  function cancelBuildDrag() {
    if (state.drawStart || state.drawPath) {
      state.drawStart = null;
      state.drawPath = null;
      refreshDrawings();
    }
    if (state.moveDrag) {
      const md = state.moveDrag;
      state.moveDrag = null;
      persistState();
      updatePoleLighting();
      // PR 24: o arrasto pode ter terminado fora do mapa (sem
      // `finishDraw`) — se a posição mudou, o movimento é real e
      // entra no histórico. O `pushDrawingsHistory` ignora o
      // clique puro (nada mudou).
      if (md.before) recordDrawings(md.before);
    }
    const m = map();
    if (m && !runtime.measureStart) m.dragPan.enable();
  }

  /** Só o botão ESQUERDO cria/move. O direito continua girando a câmera. */
  function beginDraw(e) {
    const oe = e.originalEvent;
    if (!state.drawMode || state.placing) return false;
    if (oe.button !== 0 || oe.altKey || state.spaceHeld) return false;
    if ((oe.ctrlKey || oe.metaKey) && state.drawMode !== "select") return false;
    if (PATH_MODES.includes(state.drawMode)) {
      state.drawPath = [[e.lngLat.lng, e.lngLat.lat]];
      map().dragPan.disable();
      return true;
    }
    if (SHAPE_MODES.includes(state.drawMode)) {
      state.drawStart = [e.lngLat.lng, e.lngLat.lat];
      state.drawRot = viewRot(); // a forma nasce alinhada com a tela
      map().dragPan.disable();
      return true;
    }
    if (state.drawMode === "select") {
      const additive = oe.shiftKey || oe.ctrlKey || oe.metaKey;
      const o = pickObject(e.point, e.lngLat);
      if (!o) {
        if (oe.shiftKey) {
          // Shift + arrastar no vazio: caixa de seleção de estruturas
          boxSel = { x0: oe.clientX, y0: oe.clientY, x1: oe.clientX, y1: oe.clientY, objs: true };
          map().dragPan.disable();
          return true;
        }
        return false;
      }
      let collapse = false;
      if (additive) {
        if (state.selectedObjectIds.includes(o.id)) {
          setObjSelection(state.selectedObjectIds.filter((x) => x !== o.id));
          return true; // tirou da seleção: sem arrasto
        }
        setObjSelection([...state.selectedObjectIds, o.id], o.id);
      } else if (!state.selectedObjectIds.includes(o.id)) selectObject(o.id);
      else collapse = state.selectedObjectIds.length > 1; // clique simples num do grupo vira seleção única
      state.moveDrag = {
        items: selectedObjects().map((d) => ({ id: d.id, dx: d.cx - e.lngLat.lng, dy: d.cy - e.lngLat.lat })),
        px: e.point.x,
        py: e.point.y,
        moved: false,
        collapse,
        id0: o.id,
        // PR 24: snapshot de antes do arrasto — o `finishDraw` /
        // `cancelBuildDrag` empilha o movimento a partir dele.
        before: cloneDrawings(state.drawings),
      };
      map().dragPan.disable();
      return true;
    }
    return false;
  }
  function updateDraw(e) {
    if (state.moveDrag) {
      const md = state.moveDrag;
      if (!md.moved && Math.hypot(e.point.x - md.px, e.point.y - md.py) > 3) md.moved = true;
      const moved = [];
      for (const it of md.items) {
        const d = getObject(it.id);
        if (!d) continue;
        d.cx = e.lngLat.lng + it.dx;
        d.cy = e.lngLat.lat + it.dy;
        moved.push(d);
      }
      if (moved.length) {
        // PR 25: o pai arrastado leva os filhos junto (e o filho
        // arrastado direto atualiza as suas locais) — antes do
        // redesenho, para o arrasto já mostrar tudo no lugar.
        syncAfterMove(state, moved);
        if (gizmo && typeof gizmo.afterObjectsChange === "function") gizmo.afterObjectsChange(moved);
        else if (typeof hooks.afterObjectsChange === "function") hooks.afterObjectsChange(moved);
      }
      return true;
    }
    if (state.drawPath) {
      const last = state.drawPath[state.drawPath.length - 1];
      const dm = Math.hypot((e.lngLat.lng - last[0]) * METERS_PER_DEG_LON, (e.lngLat.lat - last[1]) * METERS_PER_DEG_LAT);
      if (dm >= 2.5 && state.drawPath.length < 150) state.drawPath.push([e.lngLat.lng, e.lngLat.lat]);
      const shown = dm >= 0.5 && dm < 2.5 ? [...state.drawPath, [e.lngLat.lng, e.lngLat.lat]] : state.drawPath;
      if (shown.length >= 2) refreshDrawings(makeWallObj(shown, true, { newObjId, random: randomFn }));
      return true;
    }
    if (!state.drawStart) return false;
    refreshDrawings(makeShape(state.drawMode, state.drawStart, [e.lngLat.lng, e.lngLat.lat], true, state.drawRot, { newObjId, random: randomFn }));
    return true;
  }
  function finishDraw(e) {
    if (state.moveDrag) {
      const md = state.moveDrag;
      state.moveDrag = null;
      map().dragPan.enable();
      if (!md.moved && md.collapse) selectObject(md.id0);
      persistState();
      updatePoleLighting();
      // PR 24: o movimento entra no histórico — o `pushDrawingsHistory`
      // ignora o clique puro (nada mudou) pelo diff do snapshot.
      if (md.before) recordDrawings(md.before);
      return true;
    }
    if (state.drawPath) {
      const path = state.drawPath;
      state.drawPath = null;
      map().dragPan.enable();
      const end = [e.lngLat.lng, e.lngLat.lat];
      const last = path[path.length - 1];
      if (Math.hypot((end[0] - last[0]) * METERS_PER_DEG_LON, (end[1] - last[1]) * METERS_PER_DEG_LAT) >= 0.5 && path.length < 150) path.push(end);
      if (path.length >= 2 && wallLenM(path) >= 2 && countObjects(state.drawings) < MAX_OBJECTS) {
        const o = makeWallObj(path, false, { newObjId, random: randomFn });
        // PR 21: dentro de um interior, o muro vira filho do pai aberto.
        // PR 24: snapshot antes de guardar — o desfazer apaga o muro.
        const before = cloneDrawings(state.drawings);
        if (!addDrawing(o)) notify(`Limite de ${MAX_OBJECTS} estruturas atingido.`, "warn");
        else {
          refreshDrawings();
          selectObject(o.id);
          persistState();
          recordDrawings(before);
        }
      } else refreshDrawings();
      return true;
    }
    if (!state.drawStart) return false;
    const a = state.drawStart,
      b = [e.lngLat.lng, e.lngLat.lat];
    state.drawStart = null;
    map().dragPan.enable();
    const o = makeShape(state.drawMode, a, b, false, state.drawRot, { newObjId, random: randomFn });
    const big = state.drawMode === "circle" ? o.hx > MIN_HALF : o.hx > MIN_HALF / 2 && o.hy > MIN_HALF / 2;
    // PR 21: o teto é GLOBAL (pais + filhos); dentro de um
    // interior, a forma vira filha do pai aberto.
    if (big && countObjects(state.drawings) < MAX_OBJECTS) {
      o.hx = Math.max(o.hx, MIN_HALF);
      o.hy = Math.max(o.hy, MIN_HALF);
      // PR 24: snapshot antes de guardar — o desfazer apaga a forma.
      const before = cloneDrawings(state.drawings);
      if (!addDrawing(o)) notify(`Limite de ${MAX_OBJECTS} estruturas atingido.`, "warn");
      else {
        refreshDrawings();
        selectObject(o.id);
        persistState();
        recordDrawings(before);
      }
    } else refreshDrawings();
    return true;
  }

  let hoverLast = 0;
  function updateBuildHover(e) {
    const mode = state.drawMode;
    if (mode !== "select" && mode !== "erase") return;
    const nowT = nowFn();
    if (nowT - hoverLast < 45) return; // limita a consulta (pesada) a ~20x por segundo
    hoverLast = nowT;
    const o = pickObject(e.point, e.lngLat);
    setObjHover(o, mode);
    const m = getEl("map");
    if (m) m.classList.toggle("cursor-pick", !!o);
  }
  function handleBuildClick(e) {
    // PR 46: com Espaço segurado o clique é da câmera (pan),
    // nunca posiciona/apaga/seleciona.
    if (state.spaceHeld) return;
    const mode = state.drawMode;
    if (mode === "select") {
      const oe = e.originalEvent;
      if (oe && (oe.shiftKey || oe.ctrlKey || oe.metaKey)) return; // soma/tira já tratado no mousedown
      const o = pickObject(e.point, e.lngLat);
      selectObject(o ? o.id : null);
    } else if (mode === "erase") {
      const o = pickObject(e.point, e.lngLat);
      if (o) deleteObject(o.id);
    } else if (POINT_MODES.includes(mode)) placePointObject(mode, e.lngLat);
  }

  /** Atalhos: V selecionar · R roda de giro · Delete apagar · Esc sair · Espaço move a câmera. */
  function handleBuildKey(e) {
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && key === "d" && (state.drawMode || state.selectedObjectIds.length)) {
      e.preventDefault(); // não deixa o navegador salvar a página nos favoritos
      if (state.selectedObjectIds.length) duplicateSelected();
      else notify("Selecione uma ou mais estruturas para duplicar (Ctrl+D).", "warn");
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (key === " " && state.drawMode) {
      // PR 46: segurar Espaço com uma construção selecionada =
      // mover a câmera arrastando, sem posicionar nada (o
      // `beginDraw` e o clique já respeitam `spaceHeld`).
      // preventDefault: sem rolar a página e sem "clicar" no
      // botão focado; cursor grab indica o modo.
      e.preventDefault();
      if (doc && doc.activeElement && doc.activeElement.tagName === "BUTTON")
        doc.activeElement.blur();
      if (!state.spaceHeld) {
        state.spaceHeld = true;
        const mEl = getEl("map");
        if (mEl) mEl.classList.add("cursor-space-pan");
        const m = map();
        if (m && m.dragPan) m.dragPan.enable();
      }
      return true;
    }
    if (key === "v") {
      if (state.drawMode !== "select") setDrawMode("select");
      return true;
    }
    if (key === "r" && state.selectedObjectIds.length) {
      if (gizmo && typeof gizmo.toggleWheel === "function") gizmo.toggleWheel();
      else if (typeof hooks.toggleWheel === "function") hooks.toggleWheel();
      return true;
    }
    // PR 29 — eixo Z: PageUp/PageDown elevam/afundam os
    // selecionados (±1 m, Shift ±5 m), com histórico (Ctrl+Z volta).
    if ((key === "pageup" || key === "pagedown") && state.selectedObjectIds.length) {
      const delta = (key === "pageup" ? 1 : -1) * (e.shiftKey ? 5 : 1);
      const before = cloneDrawings(state.drawings);
      for (const d of selectedObjects())
        d.zOffset = clamp((d.zOffset || 0) + delta, -300, 300);
      const ds = selectedObjects();
      if (gizmo && typeof gizmo.afterObjectsChange === "function") gizmo.afterObjectsChange(ds);
      else if (typeof hooks.afterObjectsChange === "function") hooks.afterObjectsChange(ds);
      persistState();
      recordDrawings(before);
      return true;
    }
    if ((key === "delete" || key === "backspace") && state.selectedObjectIds.length) {
      e.preventDefault();
      deleteSelectedObjects();
      return true;
    }
    if (key === "escape") {
      // PR 29 — Esc em dois níveis: o 1º sai SÓ do modo de edição
      // (fica dentro do interior); o 2º sai do interior.
      const api = interiorsApi();
      if (api && typeof api.isEditingInterior === "function" && api.isEditingInterior()) {
        if (typeof api.exitEditMode === "function") api.exitEditMode();
        return true;
      }
      // PR 21: Esc dentro de um interior sai dele antes de
      // qualquer outra coisa (a câmera e a seleção voltam).
      if (isInsideInterior()) {
        if (api && typeof api.exitInterior === "function") api.exitInterior();
        return true;
      }
      const wheelOpen = gizmo && typeof gizmo.isWheelOpen === "function" ? gizmo.isWheelOpen() : state.wheelOpen;
      if (wheelOpen) {
        if (gizmo && typeof gizmo.closeWheel === "function") gizmo.closeWheel();
        else if (typeof hooks.closeWheel === "function") hooks.closeWheel();
      } else if (state.selectedObjectIds.length) selectObject(null);
      else if (state.drawMode) setDrawMode(state.drawMode);
      else return false;
      return true;
    }
    return false;
  }

  function syncBuildUI() {
    const setChecked = (id, value) => {
      const el = getEl(id);
      if (el) el.checked = value;
    };
    setChecked("chk-pole-faulty", state.poleFaulty);
    setChecked("chk-veh-faulty", state.vehFaulty);
    setChecked("chk-veh-lights", state.vehLights);
  }

  /**
   * PR 47 — filtra a grade de construção pela busca: esconde os
   * botões que não batem (nome/id/categoria, sem acento/caixa),
   * mostra o estado vazio quando nada bate e o botão de limpar
   * quando há texto. NÃO mexe em drawMode/aria-pressed: a
   * construção selecionada continua selecionada mesmo filtrada
   * para fora da lista. Devolve quantos botões ficaram visíveis.
   */
  function filterBuildGrid(query) {
    if (!doc) return 0;
    let visible = 0;
    doc.querySelectorAll("[data-draw]").forEach((b) => {
      const id = b.dataset ? b.dataset.draw : "";
      const label = (b.textContent || "").trim() || OBJ_LABEL[id] || id;
      const show = buildMatchesSearch(
        { label, id, category: OBJ_CATEGORY[id] || "ferramenta" },
        query,
      );
      b.hidden = !show;
      if (show) visible++;
    });
    const empty = getEl("build-search-empty");
    if (empty) {
      empty.hidden = visible > 0;
      if (!visible)
        empty.textContent = `Nenhuma construção encontrada para “${String(query || "").trim()}”.`;
    }
    const clear = getEl("build-search-clear");
    if (clear) clear.hidden = !String(query || "").trim();
    return visible;
  }

  function bindBuildEvents() {
    if (!doc || !win) return;
    doc
      .querySelectorAll("[data-draw]")
      .forEach((b) => b.addEventListener("click", () => setDrawMode(b.dataset.draw)));
    // PR 47 — lupa da construção: filtra conforme digita.
    // O campo é um <input>, então a guarda de foco em texto do
    // teclado global (events.js) já devolve o Espaço à digitação
    // — ele não arma o pan do PR 46 aqui dentro.
    const search = getEl("build-search");
    if (search) search.addEventListener("input", () => filterBuildGrid(search.value));
    const searchClear = getEl("build-search-clear");
    if (searchClear)
      searchClear.addEventListener("click", () => {
        if (search) {
          search.value = "";
          if (typeof search.focus === "function") search.focus();
        }
        filterBuildGrid("");
      });
    const on = (id, event, fn) => {
      const el = getEl(id);
      if (el) el.addEventListener(event, fn);
    };
    on("chk-pole-faulty", "change", (e) => {
      state.poleFaulty = e.target.checked;
      persistState();
    });

    const withObj = (fn) => () => {
      selectedObjects().forEach(fn);
    };
    on("obj-color", "input", withObj((d) => {
      d.color = getEl("obj-color").value;
      refreshDrawings();
      persistSoon();
    }));
    on("obj-height", "change", withObj((d) => {
      if (isVehicle(d)) return;
      d.height = clamp(Number(getEl("obj-height").value) || d.height, 0.5, 300);
      if (d.type === "pole") d.hx = d.hy = poleRadius(d);
      if (gizmo && typeof gizmo.afterObjectChange === "function") gizmo.afterObjectChange(d);
      else if (typeof hooks.afterObjectChange === "function") hooks.afterObjectChange(d);
      persistState();
    }));
    // PR 29 — eixo Z: campo Elevação no painel (ao lado de Altura).
    // Vale para veículos também (o `zOffset` não é forçado pelo
    // spec). Como a altura, não empilha no histórico (lacuna
    // herdada da altura — ver `docs/PR29.md`).
    on("obj-z", "change", withObj((d) => {
      d.zOffset = clamp(Number(getEl("obj-z").value) || 0, -300, 300);
      if (gizmo && typeof gizmo.afterObjectChange === "function") gizmo.afterObjectChange(d);
      else if (typeof hooks.afterObjectChange === "function") hooks.afterObjectChange(d);
      persistState();
    }));
    on("obj-rot", "change", withObj((d) => {
      const r = ((Number(getEl("obj-rot").value) || 0) * Math.PI) / 180;
      d.rot = Math.atan2(Math.sin(r), Math.cos(r));
      // PR 25: girar o pai pelo painel leva os filhos junto (e
      // girar o filho direto atualiza as locais dele).
      syncAfterMove(state, [d]);
      if (gizmo && typeof gizmo.afterObjectChange === "function") gizmo.afterObjectChange(d);
      else if (typeof hooks.afterObjectChange === "function") hooks.afterObjectChange(d);
      persistState();
    }));
    on("obj-faulty", "change", withObj((d) => {
      d.faulty = getEl("obj-faulty").checked;
      const pr = poles && poles.poleRuntime ? poles.poleRuntime : drawings ? drawings.poleRuntime : null;
      if (pr) pr.delete(d.id);
      if (isVehicle(d)) refreshDrawings();
      if (poles && typeof poles.refreshPoleVisuals === "function") poles.refreshPoleVisuals();
      else if (typeof hooks.refreshPoleVisuals === "function") hooks.refreshPoleVisuals();
      updatePoleLighting();
      persistState();
    }));
    on("obj-lights", "change", withObj((d) => {
      if (!isVehicle(d)) return;
      d.lights = getEl("obj-lights").checked;
      refreshDrawings();
      persistState();
    }));
    // PR 46 — tamanho do veículo: slider com prévia ao vivo
    // (`input`) e UMA entrada no histórico ao soltar (`change`),
    // para o Ctrl+Z voltar ao tamanho anterior de uma vez.
    let vehScaleBefore = null;
    on("obj-scale", "input", () => {
      const scale = Number(getEl("obj-scale").value) || 1;
      const out = getEl("obj-scale-out");
      if (out) out.textContent = `${Math.round(scale * 100)}%`;
      const vehs = selectedObjects().filter((d) => isVehicle(d));
      if (!vehs.length) return;
      if (!vehScaleBefore) vehScaleBefore = cloneDrawings(state.drawings);
      vehs.forEach((d) => setVehicleScale(d, scale));
      refreshDrawings();
      if (gizmo && typeof gizmo.afterObjectsChange === "function") gizmo.afterObjectsChange(vehs);
      persistSoon();
    });
    on("obj-scale", "change", () => {
      if (vehScaleBefore) recordDrawings(vehScaleBefore);
      vehScaleBefore = null;
      persistState();
    });
    on("obj-alpha", "input", withObj((d) => {
      if (isVehicle(d) || d.type === "pole") return;
      d.alpha = Number(getEl("obj-alpha").value) || 0;
      const out = getEl("obj-alpha-out");
      if (out) out.textContent = `${d.alpha}%`;
      refreshDrawings();
      persistSoon();
    }));
    // PR 31 — cores do portal (só aparecem no painel quando a
    // seleção é só portais; ver `gizmo.updateObjPanel`). As cores
    // entram na geometria (refreshDrawings, com o cache invalidado
    // pelo `objSig`); as intensidades só afetam o VFX — o tick lê
    // do desenho a cada 100 ms, sem refresh.
    on("portal-color2", "input", withObj((d) => {
      if (d.type !== "portal-interdimensional") return;
      d.portalColor2 = getEl("portal-color2").value;
      refreshDrawings();
      persistSoon();
    }));
    on("portal-bolt-color", "input", withObj((d) => {
      if (d.type !== "portal-interdimensional") return;
      d.portalBoltColor = getEl("portal-bolt-color").value;
      refreshDrawings();
      persistSoon();
    }));
    on("portal-particle-color", "input", withObj((d) => {
      if (d.type !== "portal-interdimensional") return;
      d.portalParticleColor = getEl("portal-particle-color").value;
      refreshDrawings();
      persistSoon();
    }));
    on("portal-glow", "input", withObj((d) => {
      if (d.type !== "portal-interdimensional") return;
      d.portalGlow = clamp(Number(getEl("portal-glow").value) || 0, 0, 100) / 100;
      const out = getEl("portal-glow-out");
      if (out) out.textContent = `${Math.round(d.portalGlow * 100)}%`;
      persistSoon();
    }));
    on("portal-fx", "input", withObj((d) => {
      if (d.type !== "portal-interdimensional") return;
      d.portalFx = clamp(Number(getEl("portal-fx").value) || 0, 0, 100) / 100;
      const out = getEl("portal-fx-out");
      if (out) out.textContent = `${Math.round(d.portalFx * 100)}%`;
      persistSoon();
    }));
    on("obj-thick", "change", withObj((d) => {
      if (d.type !== "wall") return;
      d.w = clamp(Number(getEl("obj-thick").value) || d.w, 0.3, 8);
      if (gizmo && typeof gizmo.afterObjectChange === "function") gizmo.afterObjectChange(d);
      else if (typeof hooks.afterObjectChange === "function") hooks.afterObjectChange(d);
      persistState();
    }));
    on("chk-veh-faulty", "change", (e) => {
      state.vehFaulty = e.target.checked;
      persistState();
    });
    on("chk-veh-lights", "change", (e) => {
      state.vehLights = e.target.checked;
      persistState();
    });
    on("btn-obj-rotate", "click", () => {
      if (gizmo && typeof gizmo.toggleWheel === "function") gizmo.toggleWheel();
      else if (typeof hooks.toggleWheel === "function") hooks.toggleWheel();
    });
    on("btn-obj-delete", "click", deleteSelectedObjects);
    // PR 21 — entrar/sair do interior (ver `mapa3d.html`:
    // `#btn-enter-interior` no painel da estrutura e
    // `#btn-exit-interior` na barra do interior). O `on` é
    // guardado (sem o elemento, não liga nada) e o factory do
    // interior chega por parâmetro ou por `hooks.interiors`.
    on("btn-enter-interior", "click", () => {
      const api = interiorsApi();
      if (api && typeof api.enterInteriorFromSelection === "function") {
        const res = api.enterInteriorFromSelection();
        if (!res.ok && res.reason === "not-enterable")
          notify("Veículos não têm interior (por enquanto).", "warn");
        else if (!res.ok) notify("Selecione uma estrutura para entrar.", "warn");
      } else if (typeof hooks.enterInterior === "function") hooks.enterInterior(state.selectedObjectId);
    });
    on("btn-exit-interior", "click", () => {
      const api = interiorsApi();
      if (api && typeof api.exitInterior === "function") api.exitInterior();
      else if (typeof hooks.exitInterior === "function") hooks.exitInterior();
    });
    // PR 29 — modo de edição de interiores (ver `mapa3d.html`:
    // `#btn-edit-interior` no painel da estrutura e
    // `#btn-exit-edit-interior` na barra do interior).
    on("btn-edit-interior", "click", () => {
      const api = interiorsApi();
      if (api && typeof api.enterEditInteriorFromSelection === "function") {
        const res = api.enterEditInteriorFromSelection();
        if (!res.ok && res.reason === "not-enterable")
          notify("Veículos não têm interior (por enquanto).", "warn");
        else if (!res.ok) notify("Selecione uma estrutura para entrar.", "warn");
      } else if (typeof hooks.enterInterior === "function") hooks.enterInterior(state.selectedObjectId);
    });
    on("btn-exit-edit-interior", "click", () => {
      const api = interiorsApi();
      if (api && typeof api.exitEditMode === "function") api.exitEditMode();
    });
    if (gizmo && typeof gizmo.bindWheel === "function") gizmo.bindWheel();
    else if (typeof hooks.bindWheel === "function") hooks.bindWheel();

    win.addEventListener("keyup", (e) => {
      if (e.key === " ") {
        state.spaceHeld = false;
        const mEl = getEl("map");
        if (mEl) mEl.classList.remove("cursor-space-pan");
      }
      // PR 41: soltar passa pelo vehicles para a transição de
      // giro ser registrada (soltar D com A segurado pede o
      // giro à esquerda). Fallback antigo sem o método.
      if (vehicles && typeof vehicles.releaseDriveKey === "function") {
        vehicles.releaseDriveKey(e.key);
      } else {
        const dk = driveKeysSet();
        if (dk) {
          dk.delete(e.key.toLowerCase());
          const norm = { arrowup: "w", arrowdown: "s", arrowleft: "a", arrowright: "d" }[e.key.toLowerCase()];
          if (norm) dk.delete(norm);
        }
      }
    });
    win.addEventListener("blur", () => {
      state.spaceHeld = false;
      const mEl = getEl("map");
      if (mEl) mEl.classList.remove("cursor-space-pan");
      if (vehicles && typeof vehicles.releaseAllDriveKeys === "function") vehicles.releaseAllDriveKeys();
      else {
        const dk = driveKeysSet();
        if (dk) dk.clear();
      }
    });
    on("btn-select-players", "click", () => {
      const ids = state.tokens.filter((t) => t.type === "player" && !t.inCar).map((t) => t.id);
      setTokenSelection(ids);
      if (!ids.length) notify("Nenhum jogador fora do carro.", "warn");
    });
    // Se soltar o botão fora do mapa, não deixa um arrasto "preso".
    win.addEventListener("mouseup", () =>
      setTimeoutFn(() => {
        if (state.drawStart || state.drawPath || state.moveDrag) cancelBuildDrag();
        if (boxSel) finishBoxSelect();
        else finishBoxSelectTokens();
      }, 60),
    );
  }

  return {
    makeShape: (type, a, b, preview, rot) => makeShape(type, a, b, preview, rot, { newObjId, random: randomFn }),
    makeWallObj: (path, preview) => makeWallObj(path, preview, { newObjId, random: randomFn }),
    wallLenM,
    placePointObject,
    deleteObject,
    deleteSelectedObjects,
    duplicateSelected,
    setDrawMode,
    cancelBuildDrag,
    beginDraw,
    updateDraw,
    finishDraw,
    updateBuildHover,
    handleBuildClick,
    handleBuildKey,
    filterBuildGrid,
    syncBuildUI,
    bindBuildEvents,
    updateBoxSelect,
    finishBoxSelect,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get boxSel() { return boxSel; },
      get hoverLast() { return hoverLast; },
    },
  };
}

export default createBuild;
