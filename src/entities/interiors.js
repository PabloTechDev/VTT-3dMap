/**
 * Xandre — src/entities/interiors.js
 * PR 21 (Entrar na Estrutura — sub-cena / interior isolado)
 *
 * Ciclo mínimo completo: selecionar uma estrutura e entrar nela,
 * ver só o interior (a cidade não é renderizada junto), mover
 * tokens lá dentro normalmente, sair voltando ao estado anterior
 * (câmera e seleção) e persistir tudo no save.
 *
 * Formato (ver docs/PR21.md):
 * - O interior de uma estrutura vive DENTRO do desenho pai, no
 *   campo `children: [...]`. Cada filho é um desenho no MESMO
 *   formato dos desenhos da cidade (mesmos campos, mesmas
 *   coordenadas lng/lat, validado por `sanitizeObject` — ver
 *   `src/entities/objects.js`).
 * - PR 25 — filhos ACOPLADOS ao pai: além das absolutas
 *   (`cx`/`cy`/`rot`, que continuam existindo e são o que a
 *   renderização, o gizmo e o desfazer leem), cada filho guarda
 *   as coordenadas LOCAIS (`lx`/`ly`, em metros a partir do
 *   centro do pai, nos eixos girados dele, + `lrot`, a rotação
 *   relativa ao pai — ver `toLocalCoords` em `objects.js`). As
 *   locais são a fonte para o movimento do pai: ao mover/girar
 *   o pai, as absolutas dos filhos são rederivadas das locais
 *   (`resolveChildAbsolute` / `syncChildrenAbsolute`) e tudo
 *   dentro se move junto, mantendo as posições relativas. Ao
 *   mover/girar o filho diretamente, a absoluta nova vira
 *   local nova (`syncChildLocal`). Na leitura (`sanitizeObject`
 *   com o pai conhecido), a absoluta é a autoridade e a local
 *   é (re)derivada — é a migração de saves antigos, que só têm
 *   as absolutas (ver `docs/PR25.md`). Não há um sistema de
 *   coordenadas próprio para o interior: o interior continua
 *   sendo a pegada do pai, vista de cima, com piso escuro; os
 *   filhos são colocados dentro dessa pegada, nas coordenadas
 *   reais da cidade. Isso é o que permite reusar, sem tocar em
 *   nada, a geometria (`objectParts`), a seleção/gizmo, o
 *   movimento de tokens e o save — e é também o limite honesto
 *   do ciclo mínimo (interiores maiores que a pegada do pai
 *   ficam para depois; ver docs/PR21.md).
 * - A sessão do interior (qual pai está aberto, câmera e seleção
 *   salvas para restaurar na saída) é RUNTIME: vive em
 *   `runtime.activeInterior`, NUNCA vai para o save. O save só
 *   carrega os `children` — entrar/sair não suja o save.
 * - Teto: o `MAX_OBJECTS` (3.000) é GLOBAL e conta pais + filhos
 *   (ver `countObjects` / `enforceObjectBudget`). Um filho a mais
 *   que o teto não entra; na importação, o excesso de filhos é
 *   cortado (os mais fundos/últimos primeiro) e os pais ficam.
 * - FOV: dentro do interior a névoa de visão está DESLIGADA
 *   (visão total — o interior é pequeno e escuro; ver
 *   `shouldSuppressVisionFog` e `docs/PR21.md`). O FOV dinâmico
 *   do PR 19 continua valendo fora, na cidade.
 * - Sem gating por plano (diretriz macro): entrar é livre para
 *   qualquer estrutura; um futuro gating usaria o seam de
 *   `plans.js` (`canUse`), sem tocar neste módulo.
 *
 * Dependências injetadas (mesmo padrão dos PRs 1–4):
 * - `sanitizeObject` (PR 3) chega por `deps` no factory e por
 *   `opts` nas funções puras; sem ele, `addChildToParent` usa o
 *   importado de `objects.js` (não há ciclo: `objects.js` não
 *   importa este módulo).
 * - Mapa, câmera, redesenho e névoa chegam por `hooks` lidos a
 *   cada chamada (`hooks.map` / `runtime.map`,
 *   `hooks.applyInteriorView`, `hooks.refreshDrawings`,
 *   `hooks.drawVisionFogSoon`, `hooks.getEl`, `hooks.notify` /
 *   `hooks.setStatus`). Sem mapa, entrar/sair só mexem no
 *   estado — igual aos outros módulos sem DOM/mapa.
 * - PR 23: `hooks.renderCamUI` (a seção "Câmera dos Jogadores"
 *   muda o rótulo do botão ao entrar/sair) e
 *   `hooks.isPlayersMode` (a barra não promete Esc/Sair na aba
 *   dos jogadores) são lidos a cada chamada; sem eles, o
 *   comportamento é o do PR 21.
 * - Firebase/WebRTC: nada aqui — o interior não fala com a rede.
 *   A sessão é local por aba; o PR 23 faz a aba dos jogadores
 *   DERIVAR a sessão dela da câmera dos jogadores
 *   (`playerCam.interior`, ver `src/camera/sync.js`) — o mestre
 *   continua entrando/saindo só pela UI dele, e o save continua
 *   sem guardar "quem está dentro" (ver docs/PR21.md e
 *   docs/PR23.md).
 */

"use strict";

import { MID_LAT } from "../config/constants.js";
import { clamp } from "../core/utils.js";
import { isVehicle, MAX_OBJECTS, OBJ_LABEL } from "./specs.js";
import {
  getObject,
  lngLatToLocal,
  outlineRing,
  sanitizeObject as sanitizeObjectDefault,
  toLocalCoords,
  toAbsoluteCoords,
} from "./objects.js";

/** Cor do piso do interior (escuro, como a névoa de visão). */
export const INTERIOR_FLOOR_COLOR = "#14101f";

/** Uma estrutura pode ser entrada? Qualquer desenho, menos veículos (interior de veículo fica para depois). */
export function canEnter(d) {
  return !!d && typeof d === "object" && !isVehicle(d);
}

/** O desenho é um pai de nível superior (não um filho dentro de outro)? Só pais entram — interiores aninhados ficam para depois. */
export function isTopLevel(state, id) {
  return Array.isArray(state.drawings) && state.drawings.some((d) => d.id === id);
}

/** Pai de nível superior por id (só ele pode ser entrado; filhos não são pais). */
export function findParent(state, id) {
  if (!Array.isArray(state.drawings)) return null;
  return state.drawings.find((d) => d.id === id) || null;
}

/** Filhos de um pai (sempre um array; pai sem filhos = interior vazio). */
export function listChildren(parent) {
  return parent && Array.isArray(parent.children) ? parent.children : [];
}

/** Todos os desenhos achatados (pais + filhos, recursivo, em profundidade). */
export function flattenDrawings(drawings) {
  const out = [];
  const walk = (list) => {
    for (const d of list || []) {
      out.push(d);
      if (Array.isArray(d.children)) walk(d.children);
    }
  };
  walk(drawings);
  return out;
}

/** Contagem TOTAL de desenhos (pais + todos os filhos, recursivo) — é esta que vale para o teto. */
export function countObjects(drawings) {
  return flattenDrawings(drawings).length;
}

/**
 * Corta o excesso acima de `maxObjects` (padrão: `MAX_OBJECTS`),
 * em profundidade: tira primeiro os filhos mais fundos/últimos;
 * os pais (nível superior) só são cortados se, sozinhos, já
 * passarem do teto. Mutação no lugar, devolve a mesma lista.
 * É o que o store chama depois de sanitizar na importação.
 */
export function enforceObjectBudget(drawings, maxObjects = MAX_OBJECTS) {
  const max = Number.isFinite(Number(maxObjects)) ? Number(maxObjects) : MAX_OBJECTS;
  // PR 58: uma passada só. Antes cortava um filho por vez
  // recontando/revarrendo a árvore — O(n²) (222 ms medidos para
  // cortar 2.000 de 5.000 num import grande; ver docs/PR58.md).
  // A ordem de corte é a mesma: filhos mais fundos/últimos
  // primeiro, subárvore do último pai antes dos anteriores.
  let excess = countObjects(drawings) - max;
  const cutChildren = (list) => {
    for (let i = list.length - 1; i >= 0 && excess > 0; i--) {
      const d = list[i];
      if (!Array.isArray(d.children) || !d.children.length) continue;
      cutChildren(d.children);
      while (excess > 0 && d.children.length) {
        d.children.pop();
        excess -= 1;
      }
      if (!d.children.length) delete d.children;
    }
  };
  if (excess > 0) cutChildren(drawings);
  if (drawings.length > max) drawings.splice(max);
  return drawings;
}

/**
 * Adiciona um filho ao interior de um pai (muta o `state`).
 * O filho chega cru (formato de desenho) e é validado por
 * `sanitizeObject` em profundidade 1 — filho inválido não entra.
 * Retorna `{ ok: true, child }` ou `{ ok: false, reason }`
 * (`no-parent` | `not-enterable` | `invalid` | `budget`).
 */
export function addChildToParent(state, parentId, raw, opts = {}) {
  const parent = findParent(state, parentId);
  if (!parent) return { ok: false, reason: "no-parent" };
  if (!canEnter(parent)) return { ok: false, reason: "not-enterable" };
  // PR 55 — veículo como filho ENTRA (bicicleta no galpão,
  // caminhão na garagem): ele renderiza lá dentro pela
  // fonte de carros filtrada pela vista (`visibleVehicles`
  // em vehicles.js), persiste como qualquer filho
  // (lx/ly/lrot relativos ao pai) e não tem interior
  // próprio (`sanitizeObject` descarta `children` de
  // veículo, e `canEnter` continua recusando entrar nele).
  const sanitize = opts.sanitizeObject || sanitizeObjectDefault;
  // PR 25: o pai vai junto para o `sanitize` — é ele que
  // permite derivar as locais do filho (`lx`/`ly`/`lrot`) a
  // partir das absolutas com que o filho chega (ver
  // `sanitizeObject`, em `objects.js`).
  const child = sanitize(raw, 0, { depth: 1, parent });
  if (!child) return { ok: false, reason: "invalid" };
  const max = opts.maxObjects !== undefined ? opts.maxObjects : MAX_OBJECTS;
  if (countObjects(state.drawings) + 1 > max) return { ok: false, reason: "budget" };
  if (!Array.isArray(parent.children)) parent.children = [];
  parent.children.push(child);
  return { ok: true, child };
}

/**
 * Remove um filho (em qualquer profundidade) do interior onde
 * ele estiver. Devolve o filho removido, ou `null` se não
 * existir. Pai que fica sem filhos perde o campo `children`
 * (save limpo, igual ao de antes do PR 21).
 */
export function removeChildFromState(state, childId) {
  const walk = (list) => {
    for (const d of list || []) {
      if (!Array.isArray(d.children)) continue;
      const i = d.children.findIndex((c) => c.id === childId);
      if (i !== -1) {
        const [removed] = d.children.splice(i, 1);
        if (!d.children.length) delete d.children;
        return removed;
      }
      const deep = walk(d.children);
      if (deep) return deep;
    }
    return null;
  };
  return walk(state.drawings);
}

// ---------------------------------------------------------------------------
// PR 25 — filhos acoplados ao pai (coordenadas locais)
// ---------------------------------------------------------------------------

/**
 * O pai imediato de um desenho: o desenho de nível superior —
 * ou o filho — cujo `children` contém `id`. Devolve `null`
 * para desenhos de nível superior e para ids inexistentes.
 * Pura (só lê o `state`).
 */
export function findParentOf(state, id) {
  if (!state || !Array.isArray(state.drawings) || !id) return null;
  const walk = (list) => {
    for (const d of list || []) {
      if (Array.isArray(d.children)) {
        if (d.children.some((c) => c.id === id)) return d;
        const deep = walk(d.children);
        if (deep) return deep;
      }
    }
    return null;
  };
  return walk(state.drawings);
}

/** Coordenadas locais de um filho no referencial do pai (ver `toLocalCoords`, em `objects.js`). Pura. */
export function childLocalCoords(parent, child) {
  return toLocalCoords(parent, child.cx, child.cy, child.rot);
}

/**
 * Rederiva as absolutas de um filho a partir das locais e do
 * pai atual (muta o filho, devolve-o). É o que faz o filho
 * acompanhar o pai: as locais não mudam, as absolutas são
 * recalculadas. Filho sem locais válidas (ex.: objeto cru
 * empurrado para o estado sem passar por `sanitizeObject`)
 * ganha as locais derivadas das absolutas antes — autocura,
 * sem lançar.
 */
export function resolveChildAbsolute(parent, child) {
  if (!parent || !child) return child;
  if (!Number.isFinite(child.lx) || !Number.isFinite(child.ly) || !Number.isFinite(child.lrot)) {
    Object.assign(child, toLocalCoords(parent, child.cx, child.cy, child.rot));
  }
  Object.assign(child, toAbsoluteCoords(parent, child.lx, child.ly, child.lrot));
  return child;
}

/**
 * Resolve as absolutas de TODOS os filhos de um pai, de cima
 * para baixo (o neto resolve depois do filho, com a absoluta
 * nova dele). Muta no lugar. `exceptIds` (opcional) pula
 * filhos que foram movidos diretamente no mesmo gesto (ex.: a
 * roda gira pai + filho juntos — o filho já foi movido, e a
 * sua local já foi recalculada; resolvê-lo de novo a partir da
 * local antiga o moveria duas vezes). Os netos de um filho
 * pulado ainda são resolvidos (eles seguem a absoluta nova
 * do filho).
 */
export function syncChildrenAbsolute(parent, exceptIds = null) {
  if (!parent || !Array.isArray(parent.children)) return parent;
  for (const child of parent.children) {
    if (!exceptIds || !exceptIds.has(child.id)) resolveChildAbsolute(parent, child);
    if (Array.isArray(child.children)) syncChildrenAbsolute(child, exceptIds);
  }
  return parent;
}

/**
 * Recalcula as locais de um filho a partir da absoluta atual
 * dele (muta o filho, devolve-o). É o que se chama depois de
 * mover/girar o filho DIRETAMENTE (arrasto, roda, painel): a
 * posição nova, em absolutas, vira a local nova — e o próximo
 * movimento do pai parte dela.
 */
export function syncChildLocal(parent, child) {
  if (!parent || !child) return child;
  Object.assign(child, toLocalCoords(parent, child.cx, child.cy, child.rot));
  return child;
}

/**
 * Foto das locais dos filhos diretos de um pai (para o
 * redimensionamento: a escala é sempre calculada a partir dos
 * valores do início do arrasto, nunca acumulada evento a
 * evento). Pura (não muta nada).
 */
export function snapshotChildrenLocal(parent) {
  if (!parent || !Array.isArray(parent.children)) return [];
  return parent.children
    .filter((c) => Number.isFinite(c.lx) && Number.isFinite(c.ly))
    .map((c) => ({ id: c.id, lx: c.lx, ly: c.ly }));
}

/**
 * Redimensionamento do pai: os filhos acompanham
 * PROPORCIONALMENTE — a local de cada filho escala com o
 * tamanho do pai (a partir da foto do início do arrasto), e a
 * absoluta é rederivada. O TAMANHO do filho não muda (a mesa
 * não cresce porque a casa cresceu — só a posição relativa é
 * preservada). Muta no lugar. Filhos sem foto (sem locais, ou
 * nascidos no meio do arrasto) não escalam neste gesto.
 */
export function scaleChildrenFromSnapshot(parent, snapshot, oldHx, oldHy) {
  if (!parent || !Array.isArray(parent.children)) return parent;
  if (!Number.isFinite(oldHx) || !Number.isFinite(oldHy) || oldHx <= 0 || oldHy <= 0) return parent;
  const sx = parent.hx / oldHx,
    sy = parent.hy / oldHy;
  const byId = new Map((snapshot || []).map((s) => [s.id, s]));
  for (const child of parent.children) {
    const base = byId.get(child.id);
    if (!base) continue;
    child.lx = Math.round(base.lx * sx * 1e6) / 1e6;
    child.ly = Math.round(base.ly * sy * 1e6) / 1e6;
    resolveChildAbsolute(parent, child);
    if (Array.isArray(child.children)) syncChildrenAbsolute(child);
  }
  return parent;
}

/**
 * Ponto único de sincronização depois de mover/girar desenhos
 * DIRETAMENTE (arrasto do `build`, roda do `gizmo`, campo de
 * rotação do painel). `moved` é a lista dos desenhos que o
 * gesto mexeu. Para cada um: se é filho, a absoluta nova vira
 * local nova; se é pai, os filhos seguem (menos os que também
 * foram movidos no mesmo gesto — ver
 * `syncChildrenAbsolute`). Um desenho pode ser as duas coisas
 * (filho com netos): faz as duas.
 */
export function syncAfterMove(state, moved) {
  if (!state || !Array.isArray(moved) || !moved.length) return;
  const movedIds = new Set(moved.map((d) => d && d.id).filter(Boolean));
  for (const d of moved) {
    if (!d || typeof d !== "object") continue;
    const parent = findParentOf(state, d.id);
    if (parent) syncChildLocal(parent, d);
    if (Array.isArray(d.children) && d.children.length) syncChildrenAbsolute(d, movedIds);
  }
}

/** Piso do interior: a pegada do pai, escura — uma Feature para a camada `interior-floor` (ver `src/map/map.js`). */
export function interiorFloorFeature(parent) {
  return {
    type: "Feature",
    properties: { color: INTERIOR_FLOOR_COLOR },
    geometry: { type: "Polygon", coordinates: [outlineRing(parent)] },
  };
}

/**
 * Zoom da câmera do interior: a pegada do pai ocupa ~60% da
 * largura da tela (800 px), vista de cima. Cabana/prédio pequeno
 * → zoom 20; quarteirão de 300 m → ~17. Pura.
 */
export function interiorZoom(parent, latitude = MID_LAT) {
  const maxDim = Math.max(parent.hx, parent.hy) * 2; // metros de lado a lado
  const mpp = Math.max(0.05, maxDim / 480);
  const zoom = Math.log2((78271.517 * Math.cos((latitude * Math.PI) / 180)) / mpp);
  return clamp(Math.round(zoom * 2) / 2, 16, 20);
}

/** Câmera do interior: centrada no pai, vista superior (`pitch: 0`, norte para cima). Pura. */
export function interiorCamera(parent, opts = {}) {
  return {
    center: [parent.cx, parent.cy],
    zoom: interiorZoom(parent, opts.latitude),
    pitch: 0,
    bearing: 0,
  };
}

/**
 * Desenhos a renderizar: fora do interior, a cidade inteira;
 * dentro, SÓ o pai e os filhos dele (achatados). É isto que
 * isola a renderização — o `drawings.js` lê esta lista em vez
 * de `state.drawings` (via `hooks.visibleDrawings`).
 * Se o pai sumiu (foi apagado enquanto se estava dentro), volta
 * a cidade — a sessão é invalidada por `validateActive()`.
 */
export function visibleDrawings(state, active) {
  if (!active || !active.parentId) return state.drawings;
  const parent = findParent(state, active.parentId);
  if (!parent) return state.drawings;
  return [parent, ...flattenDrawings(listChildren(parent))];
}

/** A névoa de visão fica desligada dentro do interior (visão total lá dentro; ver o cabeçalho). */
export function shouldSuppressVisionFog(active) {
  return !!active;
}

/**
 * Camadas do mapa que somem dentro de um interior (PR 21) —
 * fonte única da lista, usada por `src/map/map.js`
 * (`applyInteriorView`). Ficam VISÍVEIS dentro: as camadas de
 * desenho (`drawings-3d`, `props-3d`, `sway-3d`, `ghost-*`,
 * cujas FONTES já só trazem pai + filhos — ver `drawings.js`),
 * o contorno de seleção/hover e o piso do interior. Some tudo
 * o resto da cidade: grade, árvores, névoas, moldura, máscara,
 * manchas do chão, brilhos/fogos/fumaça (essas fontes são
 * alimentadas a partir de `state.drawings` inteiro, então
 * escondê-las é o que impede o vazamento da cidade para
 * dentro) e as camadas da névoa de visão (`vfog-*`).
 * PR 55: `cars-3d`/`beam-glow` NÃO somem mais — a fonte de
 * carros passou a ser filtrada pela vista (`visibleVehicles`:
 * fora, só os da cidade; dentro, só os filhos do pai), então
 * o veículo guardado aparece lá dentro sem vazar a cidade.
 */
export function interiorHiddenLayers() {
  return [
    "grid-lines",
    "stand-range-fill",
    "stand-range-outline",
    "hover-cell-fill",
    "hover-cell-outline",
    "measure-line",
    "pole-glow",
    "fire-3d",
    "lamps-3d",
    "smoke-3d",
    "trees-trunks",
    "trees-canopy-lower",
    "trees-canopy-upper",
    "fog-layer",
    "world-mask-fill",
    "board-frame-glow",
    "board-frame-line",
    "ground-patches",
    "vfog-0",
    "vfog-1",
    "vfog-2",
    "vfog-3",
    "vfog-4",
    "vfog-5",
  ];
}

/**
 * O token está dentro da pegada do pai? Usa a posição real do
 * token (veículo incluso, via `tokenPosition`, como o FOV do
 * PR 19). Elipse para formas redondas, retângulo para o resto —
 * aproximação documentada: o interior é a pegada do pai.
 */
export function isTokenInsideInterior(state, geo, token, parent, opts = {}) {
  if (!parent) return false;
  const tokenPosition =
    opts.tokenPosition ||
    ((t) =>
      geo.tokenPosition(t, {
        getObject: opts.getObject || ((id) => getObject(state, id)),
        snapToGrid: state.snapToGrid,
      }));
  const [lng, lat] = tokenPosition(token);
  return isPointInsideParent(parent, lng, lat);
}

/**
 * PR 23 — o ponto (lng/lat) está dentro da pegada do pai?
 * Mesma aproximação de `isTokenInsideInterior` (elipse para
 * formas redondas, retângulo para o resto), mas para um ponto
 * qualquer — é o que `pins.js` usa para esconder, lá dentro,
 * os pins da cidade que estão fora da pegada (ver
 * `updatePinVisibility`). Pura.
 */
export function isPointInsideParent(parent, lng, lat) {
  if (!parent) return false;
  const [u, v] = lngLatToLocal(parent, lng, lat);
  if (["circle", "rock", "tree", "palm", "campfire", "grassL", "grassM", "grassH"].includes(parent.type))
    return (u * u) / (parent.hx * parent.hx) + (v * v) / (parent.hy * parent.hy) <= 1;
  return Math.abs(u) <= parent.hx && Math.abs(v) <= parent.hy;
}

/** Tokens dentro do interior (para o teste e para um futuro selo "quem está lá dentro"). */
export function tokensInInterior(state, geo, parent, opts = {}) {
  return state.tokens.filter((t) => isTokenInsideInterior(state, geo, t, parent, opts));
}

// ---------------------------------------------------------------------------
// Sessão (factory)
// ---------------------------------------------------------------------------

export function createInteriors({
  state,
  geo,
  region,
  runtime = {},
  hooks = {},
  deps = {},
} = {}) {
  if (!state || !geo) {
    throw new Error("createInteriors({ state, geo }): state e geo são obrigatórios.");
  }
  if (!region) {
    throw new Error("createInteriors({ state, geo, region }): region é obrigatória.");
  }
  const sanitize = deps.sanitizeObject || sanitizeObjectDefault;
  const maxObjects = deps.maxObjects !== undefined ? deps.maxObjects : MAX_OBJECTS;
  const notify =
    hooks.notify || ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const setStatus = hooks.setStatus || (() => {});
  const getEl = hooks.getEl || null;
  const map = () => hooks.map || runtime.map || null;
  if (runtime.activeInterior === undefined) runtime.activeInterior = null;

  const refreshDrawings = () => {
    if (deps.drawings && typeof deps.drawings.refreshDrawings === "function")
      return deps.drawings.refreshDrawings();
    if (typeof hooks.refreshDrawings === "function") return hooks.refreshDrawings();
  };
  const applyInteriorView = (active) => {
    if (typeof hooks.applyInteriorView === "function") return hooks.applyInteriorView(active);
  };
  const drawVisionFogSoon = () => {
    if (typeof hooks.drawVisionFogSoon === "function") return hooks.drawVisionFogSoon();
  };
  const persist = () => {
    if (typeof hooks.persistState === "function") return hooks.persistState();
  };

  /** Câmera atual (para guardar e restaurar na saída). */
  function readCamera() {
    if (typeof hooks.getCamera === "function") return hooks.getCamera();
    const m = map();
    if (!m) return null;
    if (typeof m.getCamera === "function") return m.getCamera();
    if (typeof m.getCenter === "function") {
      const c = m.getCenter();
      return {
        center: [c.lng, c.lat],
        zoom: typeof m.getZoom === "function" ? m.getZoom() : region.initialView.zoom,
        pitch: typeof m.getPitch === "function" ? m.getPitch() : region.initialView.pitch,
        bearing: typeof m.getBearing === "function" ? m.getBearing() : region.initialView.bearing,
      };
    }
    return null;
  }

  function restoreCamera(cam) {
    if (!cam) return;
    if (typeof hooks.restoreCamera === "function") return hooks.restoreCamera(cam);
    const m = map();
    if (!m) return;
    if (typeof m.jumpTo === "function") return m.jumpTo(cam);
    if (typeof m.flyTo === "function") return m.flyTo({ ...cam, duration: 0 });
  }

  function goToInteriorCamera(parent) {
    const cam = interiorCamera(parent);
    if (typeof hooks.goToInteriorCamera === "function") return hooks.goToInteriorCamera(parent, cam);
    const m = map();
    if (!m) return;
    if (typeof m.flyTo === "function") return m.flyTo({ ...cam, duration: 800 });
    if (typeof m.jumpTo === "function") return m.jumpTo(cam);
  }

  /** Barra "você está dentro de X · Sair" (ver `mapa3d.html`); sem DOM, não faz nada. */
  function updateInteriorBar() {
    if (!getEl) return;
    const bar = getEl("interior-bar");
    if (!bar) return;
    const active = runtime.activeInterior;
    bar.hidden = !active;
    if (!active) return;
    const parent = findParent(state, active.parentId);
    const label = getEl("interior-bar-label");
    if (label) {
      const name = parent ? OBJ_LABEL[parent.type] || parent.type : "Interior";
      // PR 23: na aba dos jogadores não há Esc nem botão "Sair"
      // (o `bootstrapPlayers` não liga os eventos, e o CSS esconde
      // o botão) — a instrução não aparece lá; no mestre, igual.
      const players =
        typeof hooks.isPlayersMode === "function" && hooks.isPlayersMode();
      // PR 29 — modo de edição: o rótulo diz que se está editando
      // e que o 1º Esc só conclui (o 2º sai do interior).
      if (active.editing) {
        label.textContent = players
          ? `Editando interior: ${name}`
          : `Editando interior: ${name} — Esc conclui · Esc de novo sai`;
      } else {
        label.textContent = players
          ? `Interior: ${name} — a cidade está oculta`
          : `Interior: ${name} — a cidade está oculta · Esc ou "Sair" para voltar`;
      }
    }
    // PR 29: o botão "Concluir edição" só existe em modo de edição.
    const exitEditBtn = getEl("btn-exit-edit-interior");
    if (exitEditBtn) exitEditBtn.hidden = !active.editing;
  }

  /** A seção "Câmera dos Jogadores" muda com o interior (o botão
   * vira "Definir câmera dos jogadores aqui (Interior)"); sem o
   * hook (uso isolado), nada acontece. */
  function renderCamUI() {
    if (typeof hooks.renderCamUI === "function") hooks.renderCamUI();
  }

  const isInside = () => !!runtime.activeInterior;
  const activeParentId = () => (runtime.activeInterior ? runtime.activeInterior.parentId : null);
  // PR 29 — modo de edição: o interior aberto está em edição
  // (`editing === true` na sessão). Puro sobre a sessão; o flag
  // é runtime por aba e NUNCA vai para o save nem para o sync
  // (ver `docs/PR29.md`).
  const isEditingInterior = () => !!(runtime.activeInterior && runtime.activeInterior.editing);
  /** O pai está travado contra seleção/edição? Só o pai ativo, só em edição. Puro. */
  const isParentLocked = (id) => isEditingInterior() && id === activeParentId();
  const activeParent = () => {
    const id = activeParentId();
    return id ? findParent(state, id) : null;
  };
  /** A sessão ainda vale? (O pai pode ter sido apagado enquanto se estava dentro.) */
  const validateActive = () => {
    if (!isInside()) return true;
    return !!findParent(state, activeParentId());
  };

  /**
   * PR 29 — modo de edição: `enterInterior(parentId, { editing })`.
   * Com `editing: true`, o pai NÃO é selecionado ao entrar (a
   * seleção inicial é vazia — o mestre clica num filho para
   * editá-lo) e a sessão ganha o flag. Sem o flag, o comportamento
   * é byte a byte o do PR 21 (o pai fica selecionado) — os dois
   * chamadores que derivam a sessão dos jogadores (`sync.js` /
   * `camera.js`) continuam entrando com `editing: false`.
   */
  function enterInterior(parentId, opts = {}) {
    const editing = !!(opts && opts.editing);
    const parent = findParent(state, parentId);
    if (!parent) return { ok: false, reason: "no-parent" };
    if (!canEnter(parent)) return { ok: false, reason: "not-enterable" };
    if (isInside() && activeParentId() === parentId) {
      // Já dentro do mesmo pai: entrar em edição a partir daí é
      // só ligar o flag (não recria a sessão).
      if (editing && !isEditingInterior()) {
        runtime.activeInterior.editing = true;
        state.selectedObjectId = null;
        state.selectedObjectIds = [];
        updateInteriorBar();
        setStatus(`Editando o interior de ${OBJ_LABEL[parent.type] || parent.type}. Esc conclui a edição.`);
      }
      return { ok: true, already: true, parent };
    }
    if (isInside()) exitInterior(); // trocar de interior: sai do atual (restaura a cidade) e entra no novo
    const savedCamera = readCamera();
    const savedSelection = {
      selectedObjectId: state.selectedObjectId,
      selectedObjectIds: (state.selectedObjectIds || []).slice(),
      selectedTokenId: state.selectedTokenId,
      selectedTokenIds: (state.selectedTokenIds || []).slice(),
    };
    runtime.activeInterior = { parentId, savedCamera, savedSelection, enteredAt: Date.now(), editing };
    if (editing) {
      // Em edição o pai fica travado: seleção inicial vazia (o
      // `setObjSelection` filtraria o pai de qualquer forma).
      state.selectedObjectId = null;
      state.selectedObjectIds = [];
    } else {
      state.selectedObjectId = parentId;
      state.selectedObjectIds = [parentId];
    }
    updateInteriorBar();
    renderCamUI(); // PR 23: o botão da câmera vira "... (Interior)"
    applyInteriorView(runtime.activeInterior);
    refreshDrawings();
    drawVisionFogSoon();
    goToInteriorCamera(parent); // voa para a vista superior do interior
    const name = OBJ_LABEL[parent.type] || parent.type;
    setStatus(
      editing
        ? `Editando o interior de ${name} — só os objetos de dentro são editáveis. Esc conclui a edição.`
        : `Dentro de ${name} — só o interior está visível. Esc ou "Sair" para voltar à cidade.`,
    );
    return { ok: true, parent };
  }

  /** PR 29 — entrar direto em modo de edição (o botão "Editar interior"). */
  function enterEditInterior(parentId) {
    return enterInterior(parentId, { editing: true });
  }

  /**
   * PR 29 — sair SÓ do modo de edição, continuando dentro do
   * interior (ver o interior). NÃO reentra (reentrar recriaria
   * a sessão e perderia `savedCamera`/`savedSelection`): só
   * muta o flag, atualiza a barra e limpa a seleção.
   */
  function exitEditMode() {
    if (!isInside()) return { ok: false, reason: "not-inside" };
    if (!isEditingInterior()) return { ok: true, already: true };
    runtime.activeInterior.editing = false;
    state.selectedObjectId = null;
    state.selectedObjectIds = [];
    updateInteriorBar();
    setStatus("Edição do interior concluída — você continua dentro. Esc ou \"Sair\" para voltar à cidade.");
    return { ok: true };
  }

  function exitInterior() {
    if (!isInside()) return { ok: false, reason: "not-inside" };
    const active = runtime.activeInterior;
    runtime.activeInterior = null;
    const saved = active.savedSelection || {};
    // Restaura a seleção de antes — só o que ainda existe (o pai
    // ou um token pode ter sido apagado enquanto se estava dentro).
    state.selectedObjectIds = (saved.selectedObjectIds || []).filter((id) => getObject(state, id));
    state.selectedObjectId =
      saved.selectedObjectId && state.selectedObjectIds.includes(saved.selectedObjectId)
        ? saved.selectedObjectId
        : state.selectedObjectIds.length
          ? state.selectedObjectIds[state.selectedObjectIds.length - 1]
          : null;
    state.selectedTokenIds = (saved.selectedTokenIds || []).filter((id) =>
      state.tokens.some((t) => t.id === id),
    );
    state.selectedTokenId =
      saved.selectedTokenId && state.selectedTokenIds.includes(saved.selectedTokenId)
        ? saved.selectedTokenId
        : state.selectedTokenIds.length
          ? state.selectedTokenIds[state.selectedTokenIds.length - 1]
          : null;
    updateInteriorBar();
    renderCamUI(); // PR 23: o botão da câmera volta ao texto de fora
    applyInteriorView(null);
    refreshDrawings();
    drawVisionFogSoon();
    restoreCamera(active.savedCamera);
    setStatus("De volta à cidade.");
    return { ok: true };
  }

  /** Entrar na estrutura selecionada (o botão "Entrar" do painel). `opts.editing` entra em modo de edição. */
  function enterInteriorFromSelection(opts = {}) {
    if (!state.selectedObjectId) return { ok: false, reason: "no-selection" };
    if (!isTopLevel(state, state.selectedObjectId)) return { ok: false, reason: "not-a-parent" };
    return enterInterior(state.selectedObjectId, opts);
  }

  /** Entrar em modo de edição na estrutura selecionada (o botão "Editar interior"). */
  function enterEditInteriorFromSelection() {
    return enterInteriorFromSelection({ editing: true });
  }

  /** Adiciona um filho ao interior aberto (a construção dentro do interior cai aqui, via `build.js`). */
  function addChild(raw) {
    if (!isInside()) return { ok: false, reason: "not-inside" };
    const res = addChildToParent(state, activeParentId(), raw, { sanitizeObject: sanitize, maxObjects });
    if (res.ok) refreshDrawings();
    return res;
  }

  /** Remove um filho do interior aberto. */
  function removeChild(childId) {
    if (!isInside()) return { ok: false, reason: "not-inside" };
    const removed = removeChildFromState(state, childId);
    if (!removed) return { ok: false, reason: "no-child" };
    refreshDrawings();
    return { ok: true, removed };
  }

  return {
    canEnter,
    isTopLevel: (id) => isTopLevel(state, id),
    findParent: (id) => findParent(state, id),
    listChildren,
    countObjects: () => countObjects(state.drawings),
    visibleDrawings: () => visibleDrawings(state, runtime.activeInterior),
    shouldSuppressVisionFog: () => shouldSuppressVisionFog(runtime.activeInterior),
    tokensInInterior: (parent) => tokensInInterior(state, geo, parent || activeParent()),
    isTokenInsideInterior: (token, parent) =>
      isTokenInsideInterior(state, geo, token, parent || activeParent()),
    interiorCamera: (parent) => interiorCamera(parent || activeParent()),
    isInside,
    isEditingInterior,
    isParentLocked,
    activeParentId,
    activeParent,
    validateActive,
    enterInterior,
    enterEditInterior,
    exitEditMode,
    exitInterior,
    enterInteriorFromSelection,
    enterEditInteriorFromSelection,
    addChild,
    removeChild,
    updateInteriorBar,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get active() {
        return runtime.activeInterior;
      },
    },
  };
}

export default createInteriors;
