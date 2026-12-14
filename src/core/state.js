/**
 * Xandre — src/core/state.js
 * PR 1 (Config + Geo + Estado + Store)
 *
 * Estado, extraído VERBATIM da seção 2 de `mapa3d.js`.
 * O objeto `state` tem EXATAMENTE os mesmos campos, na mesma ordem
 * e com os mesmos valores iniciais do original. A única diferença:
 * `window.innerWidth >= 768` (sidebarOpen) virou opção
 * `createState(region, { isWideScreen })`, com default que tenta
 * ler `window` e cai para `true` em Node/testes.
 *
 * Separação estado × runtime (regra do PROJETO_JOJO_VTT.md §3):
 * - `state` é o que vai para o save (tokens, pins, explored, settings...).
 * - `createRuntime()` é o que NÃO vai para o save: `poleLit` (células
 *   iluminadas por postes, temporário), marcadores, drafts, timers de
 *   vento/árvore, etc. Nada pendurado em `state.drawings` que seja
 *   temporário — a regra original continua valendo.
 *
 * `poleRuntime` (pisca dos postes, seção 5a) NÃO está aqui: é runtime
 * da seção 5a e será criado no PR 3, junto com `sanitizeObject()`.
 */

"use strict";

import { effVision } from "./geo.js";
import { DEFAULT_MAP_COLORS } from "../map/palette.js";

/**
 * Wrapper do original: `effVision(t)` lia `state.lightPreset`.
 * A função pura vive em geo.js; aqui fica só o atalho com o state.
 */
export function effVisionForState(state, token) {
  return effVision(token, state.lightPreset);
}

export function createState(region, opts = {}) {
  const isWideScreen =
    opts.isWideScreen !== undefined
      ? opts.isWideScreen
      : typeof window !== "undefined"
        ? window.innerWidth >= 768
        : true;
  const initialView = region.initialView;

  const state = {
    tokens: [],
    pins: [],
    explored: new Uint8Array(region.cols * region.rows),
    selectedTokenId: null,
    selectedTokenIds: [],
    activeTool: "move",
    brushRadius: 1,
    viewMode: "gm",
    showGrid: true,
    showTrees: true,
    showPins: true,
    sidebarOpen: isWideScreen,
    placing: false,
    wind: false,
    shadows: false,
    lightPreset: "day",
    weather: "off", // PR 56/64: tempo do mapa (off|rain|storm|snow), em settings
    // PR 46: cores do terreno — preset vigente ("normal" vivo,
    // bizarras ou "custom") + conjunto editável. Vai em
    // `settings` do save e sincroniza para os jogadores.
    mapPalette: "normal",
    mapColors: { ...DEFAULT_MAP_COLORS },
    lightSidebar: false,
    snapToGrid: true,
    showMapLabels: true,
    drawings: [],
    drawMode: null,
    drawStart: null,
    drawPath: null,
    vehFaulty: false,
    vehLights: false,
    selectedObjectId: null,
    selectedObjectIds: [],
    drawRot: 0,
    wheelOpen: false,
    moveDrag: null,
    spaceHeld: false,
    poleFaulty: false,
    initiative: [],
    initiativeTurn: 0,
    history: [],
    redo: [],
    // câmera dos jogadores (salva) e modos de câmera (só em execução)
    playerCam: { center: initialView.center.slice(), zoom: initialView.zoom, pitch: initialView.pitch, bearing: initialView.bearing },
    camMode: "free", // "free" ou o id de um carro
    camControl: false, // mestre controlando a câmera dos jogadores
    visionFog: { on: false, radius: 100, dynamicFov: true }, // névoa de visão: escurece com a distância dos jogadores; PR 19: dynamicFov liga o campo de visão dinâmico na vista do jogador (sem memória de exploração)
  };
  return state;
}

/**
 * Estado só de runtime (NÃO salvar). Mesmos nomes e valores iniciais
 * da seção 2 do original. `syncChan` fica `null` até o PR 7 abrir o
 * BroadcastChannel (ver o comentário dentro de `createRuntime()`).
 */
export function createRuntime(region) {
  const total = region.cols * region.rows;
  return {
    map: null,
    mapLoaded: false,
    poleLit: new Uint8Array(total), // células iluminadas por postes (temporário)
    tokenMarkers: new Map(),
    pinMarkers: new Map(),
    // PR 60: fichinhas (veículo/portal) registradas para a
    // varredura "atrás da câmera" do tokens.js esconder junto.
    badgeMarkers: new Map(),
    lastMarkerClickTime: 0,
    confirmCallback: null,
    tokenDraft: null, // { id|null, image }
    pinDraft: null, // { id|null, name, desc, icon, color, coords, gmOnly }
    measureStart: null,
    suppressMapClick: 0,
    treesData: null,
    treesWindOrigin: null,
    windPhase: 0,
    // Canal de sincronia (seção 1: SYNC_CHANNEL = "jojo_vtt_sync_v1").
    // O canal em si NÃO é aberto aqui: `new BroadcastChannel()` em
    // Node mantém o processo vivo e, no navegador, a abertura pertence
    // à camada de sincronia (PR 7, `camera/sync.js`), que já tem o
    // debounce de 120 ms. Até lá, guarda-se só o nome do canal.
    syncChannelName: "jojo_vtt_sync_v1",
    syncChan: null,
  };
}

export default createState;
