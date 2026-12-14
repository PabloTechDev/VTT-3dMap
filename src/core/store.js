/**
 * Xandre — src/core/store.js
 * PR 1 (Config + Geo + Estado + Store)
 *
 * Persistência (localStorage + .json) e migração do grid antigo,
 * extraídas VERBATIM da seção 3 de `mapa3d.js`.
 *
 * O que mudou — e só isto (ver docs/PR1.md):
 * 1. O que era global virou argumento de `createStore()`: state, geo,
 *    region, storage, env e hooks.
 * 2. `applyPayload()` depende de `sanitizeObject()`, `isVehicle()` e
 *    `MAX_OBJECTS`, que são da seção 5a (fora do PR 1). Elas chegam
 *    por injeção em `deps`. Sem elas, `applyPayload()` só falha
 *    quando realmente precisa delas (há desenhos para sanitizar ou
 *    passageiro para conferir) — e falha com erro claro:
 *    "ainda não migrado (PR 3)". Os testes injetam stubs fiéis.
 * 3. `persistState()` / `loadInitialState()` usavam `broadcastStateSoon()`
 *    (seção 12b), `showToast()` (seção 11) e `$("#save-info")`.
 *    Aqui são hooks injetados — `onBroadcast`, `notify`, `saveInfoEl` —
 *    com defaults seguros (no-op / console.warn). Nunca quebra se o
 *    DOM não existir. A divergência intencional está documentada:
 *    no original, `$("save-info")` nulo dentro do `try` caía no
 *    `catch` e mostrava um toast de erro; aqui só pulamos a linha.
 * 4. `persistSoon()` é o debounce original de 300 ms (seção 5a/12).
 *    `broadcastStateSoon()` (120 ms, seção 12b) NÃO está aqui: quem
 *    chama o store no futuro conecta `hooks.onBroadcast` a ele (PR 7).
 */

"use strict";

import {
  BASE_STORAGE_KEY,
  OLD_STORAGE_KEY,
  SAVE_VERSION,
  PERSIST_DEBOUNCE_MS,
  SYNC_CHANNEL,
  ICON_CHOICES,
  SIZE_METERS,
} from "../config/constants.js";
import { clamp, validImage } from "./utils.js";
import { sanitizeWeather } from "../map/weather.js";
import { enforceObjectBudget, flattenDrawings } from "../entities/interiors.js";
import { normalizeRepresentation } from "../entities/token-image.js";
import { sanitizeMapColors, sanitizeMapPalette } from "../map/palette.js";

// ---------------------------------------------------------------------------
// RLE da névoa de guerra (verbatim, seção 3)
// ---------------------------------------------------------------------------

export function encodeRLE(arr) {
  const runs = [];
  let i = 0;
  while (i < arr.length) {
    if (arr[i] === 1) {
      const start = i;
      while (i < arr.length && arr[i] === 1) i++;
      runs.push([start, i - start]);
    } else i++;
  }
  return runs;
}

export function decodeRLE(runs, geo) {
  const arr = new Uint8Array(geo.cols * geo.rows);
  if (!Array.isArray(runs)) return arr;
  for (const item of runs) {
    if (Array.isArray(item) && item.length === 2) {
      const end = Math.min(arr.length, item[0] + item[1]);
      for (let i = Math.max(0, item[0]); i < end; i++) arr[i] = 1;
    }
  }
  return arr;
}

/** Névoa de guerra de um save com menos colunas (mesma origem): copia célula a célula. */
export function remapExplored(runs, oldCols, rows, geo) {
  const out = new Uint8Array(geo.cols * geo.rows);
  if (!Array.isArray(runs)) return out;
  const total = oldCols * rows;
  for (const item of runs) {
    if (!Array.isArray(item) || item.length !== 2) continue;
    const end = Math.min(total, item[0] + item[1]);
    for (let i = Math.max(0, item[0]); i < end; i++) {
      const c = i % oldCols,
        r = (i - c) / oldCols;
      if (c < geo.cols && r < geo.rows) out[r * geo.cols + c] = 1;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Ambiente: ?view=players, ?room=CODIGO, Firebase configurado (seção 1)
// ---------------------------------------------------------------------------

/**
 * Resolve o ambiente a partir de uma query string — verbatim, seção 1.
 * `search` é algo como "?view=players&room=K7X2QM".
 * `firebaseConfig` é `window.JOJO_FIREBASE` e `firebaseGlobal` é
 * `window.firebase`; sem eles, CLOUD_OK é false e o mapa funciona
 * só localmente, como no original.
 */
export function resolveEnv({ search = "", firebaseConfig = null, firebaseGlobal = null } = {}) {
  const params = new URLSearchParams(search);
  const playersMode = params.get("view") === "players";
  const fb = firebaseConfig || {};
  const cloudOk = !!(fb.apiKey && fb.databaseURL && firebaseGlobal);
  // jogador ONLINE = abriu o link da sala (sem local=1) e o Firebase está configurado
  const playersOnline = playersMode && !params.has("local") && cloudOk;
  // Campanha aberta pelo painel (?room=CODIGO): cada campanha ganha o seu próprio save local.
  const roomParam = (params.get("room") || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return {
    playersMode,
    playersOnline,
    cloudOk,
    roomParam,
    baseStorageKey: BASE_STORAGE_KEY,
    oldStorageKey: OLD_STORAGE_KEY,
    storageKey: roomParam ? `${BASE_STORAGE_KEY}_${roomParam}` : BASE_STORAGE_KEY,
    syncChannel: SYNC_CHANNEL,
  };
}

/** Default do ambiente no navegador; em Node, vira ambiente "mestre, sem sala". */
export function resolveBrowserEnv() {
  return resolveEnv({
    search: typeof location !== "undefined" ? location.search : "",
    firebaseConfig:
      typeof window !== "undefined" ? window.JOJO_FIREBASE || null : null,
    firebaseGlobal:
      typeof window !== "undefined" ? window.firebase || null : null,
  });
}

/** Storage em memória (fallback para Node/testes; o navegador usa o localStorage real). */
export function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function defaultStorage() {
  if (typeof globalThis !== "undefined" && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return createMemoryStorage();
}

const NOT_MIGRATED = (name) =>
  new Error(
    `${name} ainda não migrado (PR 3) — injete a dependência da seção 5a em createStore({ deps: { ${name} } }).`,
  );

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export function createStore({ state, geo, region, deps = {}, storage = null, env = null, hooks = {} } = {}) {
  if (!state) throw new Error("createStore: é preciso passar { state }.");
  if (!geo) throw new Error("createStore: é preciso passar { geo }.");
  if (!region) throw new Error("createStore: é preciso passar { region }.");
  const storeStorage = storage || defaultStorage();
  const storeEnv = env || resolveBrowserEnv();
  const onBroadcast = hooks.onBroadcast || (() => {});
  const notify =
    hooks.notify ||
    ((message, variant = "") => console.warn(`[toast ${variant}] ${message}`));
  const saveInfoEl =
    hooks.saveInfoEl !== undefined
      ? hooks.saveInfoEl
      : typeof document !== "undefined"
        ? document.getElementById("save-info")
        : null;
  const setTimeoutFn =
    hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));

  // PR 33 — origem e idade do save local, para a regra de
  // conflito nuvem × localStorage da persistência por conta
  // (ver `decideCampaignRestore` em `src/online/cloud.js` e
  // docs/PR33.md). `loadedFrom`: "room" (save próprio da
  // campanha ?room=CODIGO), "local" (save único, sem campanha
  // na URL), "base" (fallback: campanha nova herdando o save
  // único), "old" (save v1 convertido), "empty" (nada salvo)
  // ou "cloud" (restaurado da nuvem nesta sessão).
  // `lastSavedAt`: epoch ms do `savedAt` do payload carregado
  // ou do último `persistState()`; 0 = desconhecido (save
  // antigo sem `savedAt`).
  let loadedFrom = "empty";
  let lastSavedAt = 0;
  const savedAtMs = (parsed) => {
    const t = parsed && typeof parsed.savedAt === "string" ? Date.parse(parsed.savedAt) : NaN;
    return Number.isFinite(t) ? t : 0;
  };


  // --- sanitizadores (verbatim, seção 3) ---------------------------------

  /** Valida/limita uma câmera ({center, zoom, pitch, bearing}).
   * PR 23: preserva o marcador opcional `interior` (id do pai)
   * quando ele existe nos desenhos — é o que diz à aba dos
   * jogadores que esta câmera foi definida dentro de um interior
   * (ver docs/PR23.md). Sem ele (saves antigos, câmera da
   * cidade), a câmera é a de fora, como antes. */
  function sanitizeCam(c) {
    const base = state.playerCam || region.initialView;
    if (!c || typeof c !== "object") return { center: base.center.slice(), zoom: base.zoom, pitch: base.pitch, bearing: base.bearing };
    const ok = Array.isArray(c.center) && c.center.length === 2 && Number.isFinite(Number(c.center[0])) && Number.isFinite(Number(c.center[1]));
    const center = ok ? geo.clampLngLat(Number(c.center[0]), Number(c.center[1])) : region.initialView.center.slice();
    const cam = {
      center,
      zoom: clamp(Number.isFinite(Number(c.zoom)) ? Number(c.zoom) : region.initialView.zoom, 13.4, 22),
      pitch: clamp(Number.isFinite(Number(c.pitch)) ? Number(c.pitch) : region.initialView.pitch, 0, 70), // PR 61: teto normal (céu removido); save com pitch 85 corta em 70
      bearing: Number.isFinite(Number(c.bearing)) ? Number(c.bearing) : region.initialView.bearing,
    };
    // Pai apagado (ou save corrompido): o marcador some e a câmera
    // volta a ser da cidade — o sync não entra num interior órfão.
    if (
      typeof c.interior === "string" &&
      c.interior &&
      Array.isArray(state.drawings) &&
      state.drawings.some((d) => d.id === c.interior)
    )
      cam.interior = c.interior;
    return cam;
  }

  function sanitizeToken(t, idx) {
    const cell = geo.clampCell(Number(t.col) || 0, Number(t.row) || 0);
    const type = t.type === "enemy" ? "enemy" : "player";
    return {
      id: String(t.id || `tok-${Date.now()}-${idx}`),
      name: String(t.name || "Sem nome").slice(0, 40),
      stand: String(t.stand || "").slice(0, 40),
      type,
      color: /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : "#8f63d9",
      size: SIZE_METERS[t.size] ? t.size : "M",
      image: validImage(t.image) ? t.image : "",
      // PR 43 — representação do token (kind image/initial +
      // escala editável do recorte). Save antigo sem o campo
      // migra sozinho (imagem se houver, escala 1); é este
      // sanitize que faz a escala sobreviver a save local,
      // export/import, nuvem e broadcast dos jogadores.
      representation: normalizeRepresentation(t.representation, validImage(t.image) ? t.image : ""),
      initiative: t.initiative !== false,
      freeCoords:
        Array.isArray(t.freeCoords) && t.freeCoords.length === 2
          ? geo.clampLngLat(Number(t.freeCoords[0]), Number(t.freeCoords[1]))
          : null,
      range: clamp(Number(t.range) || 50, 1, 2000),
      vision: clamp(
        Number.isFinite(Number(t.vision))
          ? Number(t.vision)
          : type === "enemy"
            ? 0
            : 3,
        0,
        15,
      ),
      col: cell.col,
      row: cell.row,
      inCar: typeof t.inCar === "string" && t.inCar ? t.inCar : null,
      // PR 31 — token dentro do portal interdimensional (id do
      // desenho; null fora dele). Mesmo padrão do `inCar`.
      inPortal: typeof t.inPortal === "string" && t.inPortal ? t.inPortal : null,
      // PR 40 — vínculo com o jogador da sala (uid da conta) e
      // ordem de embarque no veículo (piloto = primeiro a
      // entrar). Saves antigos sem os campos migram sozinhos.
      ownerUid: typeof t.ownerUid === "string" && t.ownerUid ? t.ownerUid.slice(0, 128) : null,
      boardedAt: Number.isFinite(Number(t.boardedAt)) && t.boardedAt !== null && t.boardedAt !== undefined ? Number(t.boardedAt) : null,
      // PR 40 — último seq de movimento confirmado pelo mestre
      // (reconciliação no aparelho do jogador).
      moveSeq: Number.isFinite(Number(t.moveSeq)) ? Math.max(0, Math.floor(Number(t.moveSeq))) : 0,
    };
  }

  function sanitizePin(p, idx) {
    const coords =
      Array.isArray(p.coords) && p.coords.length === 2
        ? geo.clampLngLat(Number(p.coords[0]), Number(p.coords[1]))
        : region.initialView.center;
    return {
      id: String(p.id || `pin-${Date.now().toString(36)}-${idx}`),
      name: String(p.name || "Pin").slice(0, 40),
      desc: String(p.desc || "").slice(0, 240),
      icon: ICON_CHOICES.includes(p.icon) ? p.icon : "pin",
      color: /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : "#d9ab3a",
      coords,
      gmOnly: !!p.gmOnly,
    };
  }

  // --- migração v1 (verbatim, seção 3) ------------------------------------

  /** Converte um save da versão 1 (grid 73x113 de 50 m) para o grid atual. */
  function migrateV1(parsed) {
    const oldGrid = region.oldGrid;
    const oldDLon = (oldGrid.east - oldGrid.west) / oldGrid.cols;
    const oldDLat = (oldGrid.north - oldGrid.south) / oldGrid.rows;

    const tokens = (Array.isArray(parsed.tokens) ? parsed.tokens : [])
      .filter((t) => !["tok-jotaro", "tok-josuke", "tok-enemy"].includes(t.id))
      .map((t) => {
        const lng = oldGrid.west + (Number(t.col) + 0.5) * oldDLon;
        const lat = oldGrid.south + (Number(t.row) + 0.5) * oldDLat;
        const cell = geo.lngLatToCell(lng, lat) || geo.clampCell(0, 0);
        return { ...t, col: cell.col, row: cell.row };
      });

    const explored = new Uint8Array(geo.cols * geo.rows);
    for (const run of Array.isArray(parsed.exploredRLE)
      ? parsed.exploredRLE
      : []) {
      if (!Array.isArray(run)) continue;
      for (let idx = run[0]; idx < run[0] + run[1]; idx++) {
        const oc = idx % oldGrid.cols;
        const orow = Math.floor(idx / oldGrid.cols);
        const lng0 = oldGrid.west + oc * oldDLon;
        const lat0 = oldGrid.south + orow * oldDLat;
        const c0 = Math.floor((lng0 - geo.bounds.west) / geo.dlon);
        const c1 = Math.floor((lng0 + oldDLon - geo.bounds.west) / geo.dlon - 1e-9);
        const r0 = Math.floor((lat0 - geo.bounds.south) / geo.dlat);
        const r1 = Math.floor((lat0 + oldDLat - geo.bounds.south) / geo.dlat - 1e-9);
        for (let r = Math.max(0, r0); r <= Math.min(geo.rows - 1, r1); r++) {
          for (let c = Math.max(0, c0); c <= Math.min(geo.cols - 1, c1); c++)
            explored[geo.cellIndex(c, r)] = 1;
        }
      }
    }
    return { tokens, explored, settings: parsed.settings };
  }

  // --- payload (verbatim, seção 3) ----------------------------------------

  function buildSavePayload() {
    return {
      version: SAVE_VERSION,
      savedAt: new Date().toISOString(),
      grid: { cols: geo.cols, rows: geo.rows, cellMeters: region.cellMeters },
      tokens: state.tokens,
      pins: state.pins,
      drawings: state.drawings,
      exploredRLE: encodeRLE(state.explored),
      settings: {
        viewMode: state.viewMode,
        showGrid: state.showGrid,
        showTrees: state.showTrees,
        showPins: state.showPins,
        brushRadius: state.brushRadius,
        wind: state.wind,
        shadows: state.shadows,
        lightPreset: state.lightPreset,
        weather: state.weather,
        mapPalette: state.mapPalette,
        mapColors: state.mapColors,
        lightSidebar: state.lightSidebar,
        snapToGrid: state.snapToGrid,
        showMapLabels: state.showMapLabels,
        poleFaulty: state.poleFaulty,
        vehFaulty: state.vehFaulty,
        vehLights: state.vehLights,
        initiative: state.initiative,
        initiativeTurn: state.initiativeTurn,
        playerCam: state.playerCam,
        visionFog: state.visionFog,
      },
    };
  }

  function applyPayload(parsed) {
    if (!parsed || typeof parsed !== "object")
      throw new Error("Formato inválido");

    let tokensRaw = parsed.tokens;
    let explored;
    let settings = parsed.settings;
    let migrated = false;

    if (!parsed.version || parsed.version < 2) {
      const m = migrateV1(parsed);
      tokensRaw = m.tokens;
      explored = m.explored;
      settings = m.settings;
      migrated = true;
    } else {
      const g = parsed.grid;
      const sameGrid = g && g.cols === geo.cols && g.rows === geo.rows;
      const widened =
        g &&
        g.rows === geo.rows &&
        Number.isInteger(g.cols) &&
        g.cols > 0 &&
        g.cols < geo.cols &&
        (g.cellMeters === undefined || g.cellMeters === region.cellMeters);
      explored = sameGrid
        ? decodeRLE(parsed.exploredRLE, geo)
        : widened
          ? remapExplored(parsed.exploredRLE, g.cols, g.rows, geo) // mapa ganhou colunas a leste
          : new Uint8Array(geo.cols * geo.rows);
    }

    state.tokens = (Array.isArray(tokensRaw) ? tokensRaw : []).map(
      sanitizeToken,
    );
    // PR 40: um token por jogador — save/import com vínculo
    // duplicado mantém o primeiro e desvincula os demais.
    {
      const seenOwners = new Set();
      for (const t of state.tokens) {
        if (!t.ownerUid) continue;
        if (seenOwners.has(t.ownerUid)) t.ownerUid = null;
        else seenOwners.add(t.ownerUid);
      }
    }
    state.pins = Array.isArray(parsed.pins)
      ? parsed.pins.map(sanitizePin)
      : region.defaultPins.map(sanitizePin);
    // pins padrão que o mestre nunca mexeu acompanham a correção de posição
    const OLD_DEFAULT_POS = { "pin-residencia": [-46.6215, -23.676] };
    state.pins.forEach((pin) => {
      const old = OLD_DEFAULT_POS[pin.id];
      const fresh = region.defaultPins.find((d) => d.id === pin.id);
      if (old && fresh && Math.abs(pin.coords[0] - old[0]) < 1e-9 && Math.abs(pin.coords[1] - old[1]) < 1e-9) {
        pin.coords = fresh.coords.slice();
        pin.desc = fresh.desc;
      }
    });
    state.explored = explored;
    if (Array.isArray(parsed.drawings) && parsed.drawings.length > 0) {
      // Dependências da seção 5a — só exigidas quando há desenhos.
      if (typeof deps.sanitizeObject !== "function") throw NOT_MIGRATED("sanitizeObject");
      if (deps.maxObjects == null) throw NOT_MIGRATED("maxObjects");
      state.drawings = parsed.drawings
        .map(deps.sanitizeObject)
        .filter(Boolean)
        .slice(0, deps.maxObjects);
      // PR 21: o teto é GLOBAL e conta pais + filhos do interior
      // (`children`); o excesso de filhos é cortado (os mais
      // fundos/últimos primeiro) e os pais ficam — ver
      // `src/entities/interiors.js` (`enforceObjectBudget`).
      state.drawings = enforceObjectBudget(state.drawings, deps.maxObjects);
    } else {
      state.drawings = [];
    }
    // Passageiro cujo carro não existe mais volta para o
    // mapa. PR 55: a busca é na árvore inteira (pais +
    // filhos) — o ocupante do veículo guardado num interior
    // continua embarcado no reload/import/nuvem, em vez de
    // ser solto na rua. Idem portal filho (PR 31).
    {
      const flat = flattenDrawings(state.drawings);
      if (state.tokens.some((t) => t.inCar)) {
        if (typeof deps.isVehicle !== "function") throw NOT_MIGRATED("isVehicle");
        state.tokens.forEach((t) => {
          if (t.inCar && !flat.some((d) => d.id === t.inCar && deps.isVehicle(d))) {
            t.inCar = null;
            t.boardedAt = null;
          }
        });
      }
      if (state.tokens.some((t) => t.inPortal)) {
        state.tokens.forEach((t) => {
          if (
            t.inPortal &&
            !flat.some((d) => d.id === t.inPortal && d.type === "portal-interdimensional")
          )
            t.inPortal = null;
        });
      }
    }

    if (settings && typeof settings === "object") {
      state.viewMode = settings.viewMode === "player" ? "player" : "gm";
      state.showGrid = settings.showGrid !== false;
      state.showTrees = settings.showTrees !== false;
      state.showPins = (settings.showPins ?? settings.showPois) !== false;
      state.brushRadius = [1, 3, 6].includes(settings.brushRadius)
        ? settings.brushRadius
        : 1;
      state.wind = !!settings.wind;
      state.shadows = !!settings.shadows;
      state.lightPreset = ["day", "dusk", "night"].includes(
        settings.lightPreset,
      )
        ? settings.lightPreset
        : "day";
      // PR 46: saves antigos sem os campos nascem na paleta
      // viva padrão; conjunto inválido é saneado cor a cor.
      // PR 56: save antigo sem tempo nasce desligado.
      state.weather = sanitizeWeather(settings.weather);
      state.mapPalette = sanitizeMapPalette(settings.mapPalette);
      state.mapColors = sanitizeMapColors(settings.mapColors);
      state.lightSidebar = !!settings.lightSidebar;
      state.snapToGrid = settings.snapToGrid !== false;
      state.showMapLabels = settings.showMapLabels !== false;
      state.poleFaulty = !!settings.poleFaulty;
      state.vehFaulty = !!settings.vehFaulty;
      state.vehLights = !!settings.vehLights;
      state.initiative = Array.isArray(settings.initiative)
        ? settings.initiative.slice(0, 30)
        : [];
      state.initiativeTurn = clamp(
        Number(settings.initiativeTurn) || 0,
        0,
        Math.max(0, state.initiative.length - 1),
      );
      state.playerCam = sanitizeCam(settings.playerCam);
      const vf = settings.visionFog && typeof settings.visionFog === "object" ? settings.visionFog : {};
      // PR 19: saves antigos não têm `dynamicFov` — o padrão seguro
      // é ligado (o FOV dinâmico é o comportamento padrão da visão
      // do jogador); só `false` explícito desliga.
      state.visionFog = { on: !!vf.on, radius: clamp(Number(vf.radius) || 100, 30, 400), dynamicFov: vf.dynamicFov !== false };
    }
    // PR 18: a seleção NÃO é salva (`buildSavePayload` não a
    // inclui), então depois de carregar não há token
    // selecionado — o original escolhia `tokens[0]` aqui e a
    // sidebar nascia com o primeiro token destacado, mesmo sem
    // o mestre ter selecionado nada. `null` reflete o estado
    // real; `getSelectedTokens()` já trata `null` como
    // "nenhum selecionado". (O `deleteToken` continua
    // escolhendo o primeiro restante quando o selecionado é
    // excluído — comportamento original, preservado.)
    state.selectedTokenId = null;
    state.selectedObjectId = null;
    state.selectedObjectIds = [];
    state.selectedTokenIds = [];
    // PR 33: idade do payload aplicado (save local, import ou
    // restauração da nuvem) — base da regra de conflito.
    const appliedAt = savedAtMs(parsed);
    if (appliedAt) lastSavedAt = appliedAt;
    return migrated;
  }

  // --- persistência (verbatim, seção 3; hooks no lugar de showToast/broadcast) ---

  function persistState() {
    if (storeEnv.playersMode) return; // a aba dos jogadores NUNCA grava o save
    try {
      storeStorage.setItem(storeEnv.storageKey, JSON.stringify(buildSavePayload()));
      lastSavedAt = Date.now(); // PR 33: cache local acabou de ser gravado
      const t = new Date().toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      });
      if (saveInfoEl) saveInfoEl.textContent = `Salvo automaticamente às ${t}.`;
    } catch (err) {
      console.warn("Falha ao salvar no localStorage:", err);
      notify(
        "Não foi possível salvar no navegador (espaço cheio?). Exporte um .json.",
        "warn",
      );
    }
    onBroadcast();
  }

  let persistTimer = null;
  const persistSoon = () => {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(persistState, PERSIST_DEBOUNCE_MS);
  };

  function loadInitialState() {
    try {
      // campanha nova sem save próprio: começa a partir do save antigo (único) para não perder o mapa
      const own = storeStorage.getItem(storeEnv.storageKey);
      const raw = own || (storeEnv.roomParam ? storeStorage.getItem(storeEnv.baseStorageKey) : null);
      if (raw) {
        // PR 33: só o save da própria chave da campanha conta
        // como "edições locais desta campanha" no conflito com
        // a nuvem; o fallback do save único ("base") é herança
        // de outra campanha e nunca vence a nuvem.
        loadedFrom = own ? (storeEnv.roomParam ? "room" : "local") : "base";
        applyPayload(JSON.parse(raw));
        return;
      }
      const old = storeStorage.getItem(storeEnv.oldStorageKey);
      if (old) {
        loadedFrom = "old";
        applyPayload(JSON.parse(old));
        persistState();
        setTimeoutFn(
          () => notify("Save antigo convertido para o grid de 15 m.", "ok"),
          800,
        );
        return;
      }
    } catch (err) {
      console.warn("Cache inválido, iniciando do zero:", err);
    }
    loadedFrom = "empty";
    lastSavedAt = 0;
    state.tokens = [];
    state.pins = region.defaultPins.map(sanitizePin);
    state.explored.fill(0);
    state.selectedTokenId = null;
  }

  /** PR 33: marca que o estado atual veio da nuvem (restauração). */
  function markRestoredFromCloud(savedAt) {
    loadedFrom = "cloud";
    if (Number.isFinite(savedAt) && savedAt > 0) lastSavedAt = savedAt;
  }

  return {
    env: storeEnv,
    storage: storeStorage,
    storageKey: storeEnv.storageKey,
    encodeRLE,
    decodeRLE: (runs) => decodeRLE(runs, geo),
    remapExplored: (runs, oldCols, rows) => remapExplored(runs, oldCols, rows, geo),
    migrateV1,
    sanitizeCam,
    sanitizeToken,
    sanitizePin,
    buildSavePayload,
    applyPayload,
    persistState,
    persistSoon,
    loadInitialState,
    markRestoredFromCloud,
    // PR 33: origem/idade do save local (regra de conflito).
    get loadedFrom() { return loadedFrom; },
    get lastSavedAt() { return lastSavedAt; },
  };
}

export default createStore;
