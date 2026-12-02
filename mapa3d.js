/**
 * JoJo VTT — Fontes do Ipiranga / Diadema
 * Fases 1–2: grid de 15 m, pins e tokens PNG, dados animados, clima,
 * iluminação, régua, iniciativa e histórico. MapLibre GL JS v4.7.1.
 */
(() => {
  "use strict";

  // ==========================================================================
  // 1. GEOGRAFIA E GRID (células de 15 m x 15 m, quadradas em metros)
  // ==========================================================================
  // MODO JOGADORES: a mesma página aberta com ?view=players vira uma aba só com o
  // mapa (sem menus), que recebe o estado e a câmera da aba do mestre.
  const PLAYERS_MODE = new URLSearchParams(location.search).get("view") === "players";
  const PARAMS = new URLSearchParams(location.search);
  const FB = window.JOJO_FIREBASE || {};
  const CLOUD_OK = !!(FB.apiKey && FB.databaseURL && window.firebase);
  // jogador ONLINE = abriu o link da sala (sem local=1) e o Firebase está configurado
  const PLAYERS_ONLINE = PLAYERS_MODE && !PARAMS.has("local") && CLOUD_OK;
  const SYNC_CHANNEL = "jojo_vtt_sync_v1";
  const syncChan = typeof BroadcastChannel === "function" ? new BroadcastChannel(SYNC_CHANNEL) : null;

  // Campanha aberta pelo painel (?room=CODIGO): cada campanha ganha o seu próprio save local.
  const ROOM_PARAM = (PARAMS.get("room") || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  const BASE_STORAGE_KEY = "jojo_vtt_fontes_ipiranga_v2";
  const STORAGE_KEY = ROOM_PARAM ? `${BASE_STORAGE_KEY}_${ROOM_PARAM}` : BASE_STORAGE_KEY;
  const OLD_STORAGE_KEY = "jojo_vtt_fontes_ipiranga_v1";

  const CELL_METERS = 15;
  const MID_LAT = -23.6575;
  const METERS_PER_DEG_LAT = 111132;
  const METERS_PER_DEG_LON = 111320 * Math.cos((MID_LAT * Math.PI) / 180);
  const DLON = CELL_METERS / METERS_PER_DEG_LON;
  const DLAT = CELL_METERS / METERS_PER_DEG_LAT;

  // Área ~33% menor que a anterior, MAS reaberta a leste/sudeste (Taboão e entorno do SESI 426).
  // A origem (oeste/sul) é a mesma de antes: só ganhou colunas a leste, então tokens
  // e névoa de saves antigos continuam no lugar (a névoa é remapeada em applyPayload).
  const GRID_COLS = 285; // ~4,2 km (eram 199)
  const GRID_ROWS = 335; // ~4,72 km
  const WEST = -46.6345;
  const SOUTH = -23.6785;
  const BOUNDS = {
    west: WEST,
    south: SOUTH,
    east: WEST + GRID_COLS * DLON,
    north: SOUTH + GRID_ROWS * DLAT,
  };
  // Área útil recortada conforme a sessão: preserva Jardim Botânico, Zoo e o eixo até a Residência.
  // A câmera ainda pode ultrapassar levemente o contorno por causa do maxBounds com margem.
  const PLAY_AREA = [
    [-46.6342, -23.6388],
    [-46.628, -23.6361],
    [-46.619, -23.6358],
    [-46.616, -23.6372],
    [-46.6142, -23.643],
    [-46.6148, -23.6489],
    [-46.6134, -23.6541],
    [-46.607, -23.658],
    // Abertura a leste/sudeste (Taboão): borda nova acompanhando o seu desenho no print
    [-46.6044, -23.6583],
    [-46.6015, -23.6598],
    [-46.5985, -23.6635],
    [-46.596, -23.668],
    [-46.595, -23.6735],
    [-46.5985, -23.6778],
    [-46.605, -23.6783],
    [-46.6118, -23.6783],
    [-46.6165, -23.6778],
    [-46.6235, -23.6782],
    [-46.6305, -23.6765],
    [-46.6318, -23.6695],
    [-46.6338, -23.666],
    [-46.6345, -23.6595],
    [-46.6342, -23.6388],
  ];

  // Grid antigo (50 m), usado só para migrar saves da versão anterior.
  const OLD_GRID = {
    west: -46.638,
    south: -23.686,
    east: -46.602,
    north: -23.635,
    cols: 73,
    rows: 113,
  };

  const INITIAL_VIEW = {
    center: [-46.62, -23.6575],
    zoom: 14.6,
    pitch: 55,
    bearing: -15,
  };

  const SIZE_METERS = { S: 3, M: 5, L: 9 };
  const ICON_CHOICES = [
    "pin",
    "home",
    "school",
    "tree",
    "paw",
    "flag",
    "key",
    "warning",
    "star",
    "target",
    "eye",
  ];

  const DEFAULT_PINS = [
    {
      id: "pin-sesi426",
      name: "SESI 426",
      icon: "school",
      color: "#d9ab3a",
      coords: [-46.6295, -23.6462],
      desc: "Escola do grupo (versão da campanha).",
      gmOnly: false,
    },
    {
      id: "pin-botanico",
      name: "Jardim Botânico",
      icon: "tree",
      color: "#4fae7f",
      coords: [-46.6258, -23.6398],
      desc: "Mata fechada, estufas e trilhas.",
      gmOnly: false,
    },
    {
      id: "pin-zoo",
      name: "Zoo São Paulo",
      icon: "paw",
      color: "#d9ab3a",
      coords: [-46.6205, -23.6508],
      desc: "Alamedas, lagos e recintos na floresta.",
      gmOnly: false,
    },
    {
      id: "pin-simba",
      name: "Simba Safári",
      icon: "paw",
      color: "#d9ab3a",
      coords: [-46.6155, -23.6565],
      desc: "Estrada de mata densa e emboscadas.",
      gmOnly: false,
    },
    {
      id: "pin-ceu",
      name: "CEU Caminho do Mar",
      icon: "school",
      color: "#d9ab3a",
      coords: [-46.6238, -23.671],
      desc: "Borda sul do parque, divisa urbana.",
      gmOnly: false,
    },
    {
      id: "pin-residencia",
      name: "Residência",
      icon: "home",
      color: "#8f63d9",
      coords: [-46.6142, -23.6698],
      desc: "Casa do grupo, perto das Lojas Beto (Av. Prestes Maia, Taboão).",
      gmOnly: false,
    },
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Visão/exploração varia com a hora: de dia enxerga mais, à noite menos.
  const VISION_MULT = { day: 1.5, dusk: 1, night: 0.5 };
  function effVision(t) {
    const v = Number(t.vision) || 0;
    if (v <= 0) return 0;
    return Math.max(1, Math.round(v * (VISION_MULT[state.lightPreset] || 1)));
  }

  function cellToCenter(col, row) {
    return [
      BOUNDS.west + (col + 0.5) * DLON,
      BOUNDS.south + (row + 0.5) * DLAT,
    ];
  }
  function lngLatToCell(lng, lat) {
    const col = Math.floor((lng - BOUNDS.west) / DLON);
    const row = Math.floor((lat - BOUNDS.south) / DLAT);
    if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) return null;
    return { col, row };
  }
  function clampCell(col, row) {
    return {
      col: clamp(col, 0, GRID_COLS - 1),
      row: clamp(row, 0, GRID_ROWS - 1),
    };
  }
  const cellIndex = (col, row) => row * GRID_COLS + col;
  function clampLngLat(lng, lat) {
    return [
      clamp(lng, BOUNDS.west + 1e-5, BOUNDS.east - 1e-5),
      clamp(lat, BOUNDS.south + 1e-5, BOUNDS.north - 1e-5),
    ];
  }
  function tokenPosition(token) {
    if (token.inCar) {
      const car = getObject(token.inCar);
      if (car) return [car.cx, car.cy];
    }
    return !state.snapToGrid && token.freeCoords
      ? token.freeCoords
      : cellToCenter(token.col, token.row);
  }

  // ==========================================================================
  // 2. ESTADO
  // ==========================================================================
  const state = {
    tokens: [],
    pins: [],
    explored: new Uint8Array(GRID_COLS * GRID_ROWS),
    selectedTokenId: null,
    selectedTokenIds: [],
    activeTool: "move",
    brushRadius: 1,
    viewMode: "gm",
    showGrid: true,
    showTrees: true,
    showPins: true,
    sidebarOpen: window.innerWidth >= 768,
    placing: false,
    wind: false,
    shadows: false,
    lightPreset: "day",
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
    playerCam: { center: INITIAL_VIEW.center.slice(), zoom: INITIAL_VIEW.zoom, pitch: INITIAL_VIEW.pitch, bearing: INITIAL_VIEW.bearing },
    camMode: "free", // "free" ou o id de um carro
    camControl: false, // mestre controlando a câmera dos jogadores
    visionFog: { on: false, radius: 100 }, // névoa de visão: escurece com a distância dos jogadores
  };

  let map = null;
  let mapLoaded = false;
  let poleLit = new Uint8Array(GRID_COLS * GRID_ROWS); // células iluminadas por postes (temporário)
  const tokenMarkers = new Map();
  const pinMarkers = new Map();
  let lastMarkerClickTime = 0;
  let confirmCallback = null;
  let tokenDraft = null; // { id|null, image }
  let pinDraft = null; // { id|null, name, desc, icon, color, coords, gmOnly }
  let measureStart = null,
    suppressMapClick = 0,
    treesData = null,
    treesWindOrigin = null,
    windPhase = 0;

  const $ = (id) => document.getElementById(id);
  const ic = (name, cls = "") =>
    `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const escapeHTML = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const initials = (name) =>
    (String(name)
      .trim()
      .match(/\p{L}|\p{N}/u) || ["?"])[0].toUpperCase();

  function validImage(src) {
    return (
      typeof src === "string" &&
      src.length < 1500000 &&
      (/^data:image\//.test(src) || /^https?:\/\//i.test(src))
    );
  }

  // ==========================================================================
  // 3. PERSISTÊNCIA (localStorage + .json) E MIGRAÇÃO DO GRID ANTIGO
  // ==========================================================================
  function encodeRLE(arr) {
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
  function decodeRLE(runs) {
    const arr = new Uint8Array(GRID_COLS * GRID_ROWS);
    if (!Array.isArray(runs)) return arr;
    for (const item of runs) {
      if (Array.isArray(item) && item.length === 2) {
        const end = Math.min(arr.length, item[0] + item[1]);
        for (let i = Math.max(0, item[0]); i < end; i++) arr[i] = 1;
      }
    }
    return arr;
  }

  function buildSavePayload() {
    return {
      version: 3,
      savedAt: new Date().toISOString(),
      grid: { cols: GRID_COLS, rows: GRID_ROWS, cellMeters: CELL_METERS },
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

  /** Névoa de guerra de um save com menos colunas (mesma origem): copia célula a célula. */
  function remapExplored(runs, oldCols, rows) {
    const out = new Uint8Array(GRID_COLS * GRID_ROWS);
    if (!Array.isArray(runs)) return out;
    const total = oldCols * rows;
    for (const item of runs) {
      if (!Array.isArray(item) || item.length !== 2) continue;
      const end = Math.min(total, item[0] + item[1]);
      for (let i = Math.max(0, item[0]); i < end; i++) {
        const c = i % oldCols,
          r = (i - c) / oldCols;
        if (c < GRID_COLS && r < GRID_ROWS) out[r * GRID_COLS + c] = 1;
      }
    }
    return out;
  }

  /** Valida/limita uma câmera ({center, zoom, pitch, bearing}). */
  function sanitizeCam(c) {
    const base = state.playerCam || INITIAL_VIEW;
    if (!c || typeof c !== "object") return { center: base.center.slice(), zoom: base.zoom, pitch: base.pitch, bearing: base.bearing };
    const ok = Array.isArray(c.center) && c.center.length === 2 && Number.isFinite(Number(c.center[0])) && Number.isFinite(Number(c.center[1]));
    const center = ok ? clampLngLat(Number(c.center[0]), Number(c.center[1])) : INITIAL_VIEW.center.slice();
    return {
      center,
      zoom: clamp(Number.isFinite(Number(c.zoom)) ? Number(c.zoom) : INITIAL_VIEW.zoom, 13.4, 22),
      pitch: clamp(Number.isFinite(Number(c.pitch)) ? Number(c.pitch) : INITIAL_VIEW.pitch, 0, 70),
      bearing: Number.isFinite(Number(c.bearing)) ? Number(c.bearing) : INITIAL_VIEW.bearing,
    };
  }

  function persistState() {
    if (PLAYERS_MODE) return; // a aba dos jogadores NUNCA grava o save
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSavePayload()));
      const t = new Date().toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      });
      $("save-info").textContent = `Salvo automaticamente às ${t}.`;
    } catch (err) {
      console.warn("Falha ao salvar no localStorage:", err);
      showToast(
        "Não foi possível salvar no navegador (espaço cheio?). Exporte um .json.",
        "warn",
      );
    }
    broadcastStateSoon();
  }

  /** Converte um save da versão 1 (grid 73x113 de 50 m) para o grid atual. */
  function migrateV1(parsed) {
    const oldDLon = (OLD_GRID.east - OLD_GRID.west) / OLD_GRID.cols;
    const oldDLat = (OLD_GRID.north - OLD_GRID.south) / OLD_GRID.rows;

    const tokens = (Array.isArray(parsed.tokens) ? parsed.tokens : [])
      .filter((t) => !["tok-jotaro", "tok-josuke", "tok-enemy"].includes(t.id))
      .map((t) => {
        const lng = OLD_GRID.west + (Number(t.col) + 0.5) * oldDLon;
        const lat = OLD_GRID.south + (Number(t.row) + 0.5) * oldDLat;
        const cell = lngLatToCell(lng, lat) || clampCell(0, 0);
        return { ...t, col: cell.col, row: cell.row };
      });

    const explored = new Uint8Array(GRID_COLS * GRID_ROWS);
    for (const run of Array.isArray(parsed.exploredRLE)
      ? parsed.exploredRLE
      : []) {
      if (!Array.isArray(run)) continue;
      for (let idx = run[0]; idx < run[0] + run[1]; idx++) {
        const oc = idx % OLD_GRID.cols;
        const orow = Math.floor(idx / OLD_GRID.cols);
        const lng0 = OLD_GRID.west + oc * oldDLon;
        const lat0 = OLD_GRID.south + orow * oldDLat;
        const c0 = Math.floor((lng0 - BOUNDS.west) / DLON);
        const c1 = Math.floor((lng0 + oldDLon - BOUNDS.west) / DLON - 1e-9);
        const r0 = Math.floor((lat0 - BOUNDS.south) / DLAT);
        const r1 = Math.floor((lat0 + oldDLat - BOUNDS.south) / DLAT - 1e-9);
        for (let r = Math.max(0, r0); r <= Math.min(GRID_ROWS - 1, r1); r++) {
          for (let c = Math.max(0, c0); c <= Math.min(GRID_COLS - 1, c1); c++)
            explored[cellIndex(c, r)] = 1;
        }
      }
    }
    return { tokens, explored, settings: parsed.settings };
  }

  function sanitizeToken(t, idx) {
    const cell = clampCell(Number(t.col) || 0, Number(t.row) || 0);
    const type = t.type === "enemy" ? "enemy" : "player";
    return {
      id: String(t.id || `tok-${Date.now()}-${idx}`),
      name: String(t.name || "Sem nome").slice(0, 40),
      stand: String(t.stand || "").slice(0, 40),
      type,
      color: /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : "#8f63d9",
      size: SIZE_METERS[t.size] ? t.size : "M",
      image: validImage(t.image) ? t.image : "",
      initiative: t.initiative !== false,
      freeCoords:
        Array.isArray(t.freeCoords) && t.freeCoords.length === 2
          ? clampLngLat(Number(t.freeCoords[0]), Number(t.freeCoords[1]))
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
    };
  }

  function sanitizePin(p, idx) {
    const coords =
      Array.isArray(p.coords) && p.coords.length === 2
        ? clampLngLat(Number(p.coords[0]), Number(p.coords[1]))
        : INITIAL_VIEW.center;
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
      const sameGrid = g && g.cols === GRID_COLS && g.rows === GRID_ROWS;
      const widened =
        g &&
        g.rows === GRID_ROWS &&
        Number.isInteger(g.cols) &&
        g.cols > 0 &&
        g.cols < GRID_COLS &&
        (g.cellMeters === undefined || g.cellMeters === CELL_METERS);
      explored = sameGrid
        ? decodeRLE(parsed.exploredRLE)
        : widened
          ? remapExplored(parsed.exploredRLE, g.cols, g.rows) // mapa ganhou colunas a leste
          : new Uint8Array(GRID_COLS * GRID_ROWS);
    }

    state.tokens = (Array.isArray(tokensRaw) ? tokensRaw : []).map(
      sanitizeToken,
    );
    state.pins = Array.isArray(parsed.pins)
      ? parsed.pins.map(sanitizePin)
      : DEFAULT_PINS.map(sanitizePin);
    // pins padrão que o mestre nunca mexeu acompanham a correção de posição
    const OLD_DEFAULT_POS = { "pin-residencia": [-46.6215, -23.676] };
    state.pins.forEach((pin) => {
      const old = OLD_DEFAULT_POS[pin.id];
      const fresh = DEFAULT_PINS.find((d) => d.id === pin.id);
      if (old && fresh && Math.abs(pin.coords[0] - old[0]) < 1e-9 && Math.abs(pin.coords[1] - old[1]) < 1e-9) {
        pin.coords = fresh.coords.slice();
        pin.desc = fresh.desc;
      }
    });
    state.explored = explored;
    state.drawings = Array.isArray(parsed.drawings)
      ? parsed.drawings
          .map(sanitizeObject)
          .filter(Boolean)
          .slice(0, MAX_OBJECTS)
      : [];
    // passageiro cujo carro não existe mais volta para o mapa
    state.tokens.forEach((t) => {
      if (t.inCar && !state.drawings.some((d) => d.id === t.inCar && isVehicle(d))) t.inCar = null;
    });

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
      state.visionFog = { on: !!vf.on, radius: clamp(Number(vf.radius) || 100, 30, 400) };
    }
    state.selectedTokenId = state.tokens.length ? state.tokens[0].id : null;
    state.selectedObjectId = null;
    state.selectedObjectIds = [];
    state.selectedTokenIds = [];
    return migrated;
  }

  function loadInitialState() {
    try {
      // campanha nova sem save próprio: começa a partir do save antigo (único) para não perder o mapa
      const raw = localStorage.getItem(STORAGE_KEY) || (ROOM_PARAM ? localStorage.getItem(BASE_STORAGE_KEY) : null);
      if (raw) {
        applyPayload(JSON.parse(raw));
        return;
      }
      const old = localStorage.getItem(OLD_STORAGE_KEY);
      if (old) {
        applyPayload(JSON.parse(old));
        persistState();
        setTimeout(
          () => showToast("Save antigo convertido para o grid de 15 m.", "ok"),
          800,
        );
        return;
      }
    } catch (err) {
      console.warn("Cache inválido, iniciando do zero:", err);
    }
    state.tokens = [];
    state.pins = DEFAULT_PINS.map(sanitizePin);
    state.explored.fill(0);
    state.selectedTokenId = null;
  }

  // ==========================================================================
  // 4. ÁRVORES LOW-POLY (mesma semente de antes: as árvores continuam nos mesmos lugares)
  // ==========================================================================
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pointInPolygon(lng, lat, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i][0],
        yi = polygon[i][1],
        xj = polygon[j][0],
        yj = polygon[j][1];
      if (
        yi > lat !== yj > lat &&
        lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi
      )
        inside = !inside;
    }
    return inside;
  }

  function octagonRing(lng, lat, radiusM, angleOffset = 0) {
    const ring = [];
    const dLon = radiusM / METERS_PER_DEG_LON;
    const dLat = radiusM / METERS_PER_DEG_LAT;
    for (let i = 0; i < 8; i++) {
      const a = angleOffset + (i * Math.PI) / 4;
      ring.push([lng + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]);
    }
    ring.push(ring[0]);
    return ring;
  }

  function circlePolygon(lng, lat, radiusM, steps = 64) {
    const ring = [];
    const dLon = radiusM / METERS_PER_DEG_LON;
    const dLat = radiusM / METERS_PER_DEG_LAT;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      ring.push([lng + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]);
    }
    return [ring];
  }

  /**
   * Árvore low-poly com 3 polígonos (tronco + copa baixa + copa alta), como antes,
   * mas agora cada uma sorteia uma "espécie" (conifer, redonda, alta, larga) e tem
   * vértices irregulares, copa deslocada e variação de tom. Retorna peças em metros.
   */
  function treeParts(p, v, sx = 1, sy = 1) {
    // Variedade SUAVE: quase todas as árvores seguem o mesmo padrão (copa redonda),
    // com poucas variações discretas de espécie, tamanho, tom e forma.
    const s = v();
    const kind = s < 0.16 ? "conifer" : s < 0.88 ? "round" : "tall";
    let { trunkH, lowerH, upperH, trunkR, lowerR, upperR } = p;
    let lowC = p.lowerColor,
      upC = p.upperColor;
    if (kind === "conifer") {
      lowerR *= 0.9;
      upperR = lowerR * 0.5;
      upperH *= 1.08;
      lowC = shade(lowC, 0.9);
      upC = shade(upC, 0.92);
    } else if (kind === "tall") {
      lowerR *= 0.92;
      upperR = lowerR * 0.7;
      lowerH *= 1.06;
      upperH *= 1.1;
      trunkH *= 1.08;
    }
    lowerH = Math.max(lowerH * (0.97 + v() * 0.06), trunkH + 3);
    upperH = Math.max(upperH * (0.97 + v() * 0.06), lowerH + 2.5);
    const tone = 0.95 + v() * 0.1;
    lowC = shade(lowC, tone);
    upC = shade(upC, tone);
    const rot = v() * Math.PI;
    const ox = (v() - 0.5) * lowerR * 0.2,
      oy = (v() - 0.5) * lowerR * 0.2;
    const ring = (r, off, cx, cy, jit) => {
      const pts = [];
      for (let i = 0; i < 8; i++) {
        const a = off + (i * Math.PI) / 4 + (v() - 0.5) * 0.12;
        const rr = r * (1 - jit + v() * 2 * jit);
        pts.push([(cx + Math.cos(a) * rr) * sx, (cy + Math.sin(a) * rr) * sy]);
      }
      return pts;
    };
    const parts = [
      { role: "trunk", pts: ring(trunkR, rot, 0, 0, 0.05), base: 0, height: trunkH, color: p.trunkColor },
      { role: "lower", pts: ring(lowerR, rot + 0.2, 0, 0, 0.09), base: trunkH, height: lowerH, color: lowC },
      { role: "upper", pts: ring(upperR, rot + 0.45, ox, oy, 0.09), base: lowerH - 1.2, height: upperH, color: upC },
    ];
    if (p.fitH) {
      const k = p.fitH / upperH;
      parts.forEach((q) => {
        q.base *= k;
        q.height *= k;
      });
    }
    return parts;
  }

  function generateTrees() {
    const rand = mulberry32(19870101);
    // A geração usa a área ANTIGA para manter exatamente as mesmas árvores;
    // as que caem fora da área nova são descartadas no final.
    const old = OLD_GRID;

    const forestZones = [
      [
        [-46.628, -23.6362],
        [-46.614, -23.636],
        [-46.6115, -23.6425],
        [-46.613, -23.6485],
        [-46.6215, -23.6485],
        [-46.6262, -23.6445],
      ],
      [
        [-46.63, -23.6502],
        [-46.6212, -23.6508],
        [-46.6162, -23.6545],
        [-46.6165, -23.6612],
        [-46.6228, -23.6635],
        [-46.6238, -23.671],
        [-46.6278, -23.6768],
        [-46.6312, -23.674],
        [-46.631, -23.6575],
      ],
      [
        [-46.6195, -23.6485],
        [-46.6115, -23.6488],
        [-46.6112, -23.6562],
        [-46.6152, -23.6598],
        [-46.6195, -23.6552],
      ],
      [
        [-46.6345, -23.6685],
        [-46.6318, -23.6685],
        [-46.6315, -23.676],
        [-46.6348, -23.6755],
      ],
      [
        [-46.6112, -23.638],
        [-46.6065, -23.6385],
        [-46.6068, -23.6445],
        [-46.611, -23.644],
      ],
    ];

    function isExcluded(lng, lat) {
      if (
        lng >= -46.6326 &&
        lng <= -46.6258 &&
        lat >= -23.6503 &&
        lat <= -23.6416
      )
        return true;
      if (
        lng >= -46.6218 &&
        lng <= -46.6188 &&
        lat >= -23.6516 &&
        lat <= -23.6494
      )
        return true;
      const estefano = Math.abs(lat + 23.648 + 0.35 * (lng + 46.625));
      if (estefano < 0.00055 && lng > -46.627 && lng < -46.613) return true;
      const dx = (lng + 46.6202) * METERS_PER_DEG_LON;
      const dy = (lat + 23.6525) * METERS_PER_DEG_LAT;
      return Math.hypot(dx, dy) < 110;
    }

    const lowerGreens = ["#14532d", "#166534", "#15803d", "#1b5e36", "#1e6b3a"];
    const upperGreens = ["#16a34a", "#22c55e", "#2e8b57", "#26a65b", "#34d399"];
    const trunkBrowns = ["#5c3a21", "#6b4226", "#4e311c"];

    const trunks = [],
      lower = [],
      upper = [],
      placed = [];
    const TARGET = 590,
      MAX_ATTEMPTS = 8500;
    const MIN_DIST_SQ = Math.pow(36 / METERS_PER_DEG_LAT, 2);
    const inNewBounds = (lng, lat) =>
      lng > BOUNDS.west + 0.0003 &&
      lng < BOUNDS.east - 0.0003 &&
      lat > BOUNDS.south + 0.0003 &&
      lat < BOUNDS.north - 0.0003;

    const pushTree = (lng, lat, p, v) => {
      for (const part of treeParts(p, v)) {
        const ring = part.pts.map(([u, w]) => [
          lng + u / METERS_PER_DEG_LON,
          lat + w / METERS_PER_DEG_LAT,
        ]);
        ring.push(ring[0]);
        (part.role === "trunk" ? trunks : part.role === "lower" ? lower : upper).push({
          type: "Feature",
          properties: { base: part.base, height: part.height, color: part.color },
          geometry: { type: "Polygon", coordinates: [ring] },
        });
      }
    };

    for (
      let attempt = 0;
      attempt < MAX_ATTEMPTS && placed.length < TARGET;
      attempt++
    ) {
      const lng = old.west + 0.002 + rand() * (old.east - old.west - 0.004);
      const lat = old.south + 0.005 + rand() * (old.north - old.south - 0.006);

      if (isExcluded(lng, lat)) continue;
      let inForest = false;
      for (const z of forestZones) {
        if (pointInPolygon(lng, lat, z)) {
          inForest = true;
          break;
        }
      }
      if (!inForest) continue;

      let tooClose = false;
      for (const p of placed) {
        const dx = lng - p[0],
          dy = lat - p[1];
        if (dx * dx + dy * dy < MIN_DIST_SQ) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      placed.push([lng, lat]);

      const trunkH = 4 + rand() * 2.2;
      const lowerH = 11 + rand() * 5.2;
      const upperBase = lowerH - 1.2;
      const upperH = Math.max(lowerH + 3.5, 15 + rand() * 7.0);
      const trunkR = 1.7 + rand() * 0.7;
      const lowerR = 7.5 + rand() * 4.5;
      const upperR = lowerR * (0.56 + rand() * 0.14);
      const angle = rand() * Math.PI;
      const trunkColor = trunkBrowns[Math.floor(rand() * trunkBrowns.length)];
      const lowerColor = lowerGreens[Math.floor(rand() * lowerGreens.length)];
      const upperColor = upperGreens[Math.floor(rand() * upperGreens.length)];

      if (!inNewBounds(lng, lat)) continue;

      // As posições e as medidas-base continuam saindo da mesma sequência de números
      // (assim nenhuma árvore muda de lugar); a variedade vem de um 2º sorteio.
      const v = mulberry32(
        (Math.floor((lng + 180) * 1e6) ^ Math.floor((lat + 90) * 7e6)) >>> 0,
      );
      pushTree(
        lng,
        lat,
        { trunkH, lowerH, upperH, trunkR, lowerR, upperR, trunkColor, lowerColor, upperColor },
        v,
      );
    }

    // Poucos marcos arbóreos altos, para dar leitura de escala sem lotar a cena.
    [
      [-46.624, -23.658],
      [-46.617, -23.654],
      [-46.6285, -23.668],
      [-46.6155, -23.6445],
    ].forEach(([lng, lat], i) => {
      pushTree(
        lng,
        lat,
        {
          trunkH: 7, lowerH: 22, upperH: 33, trunkR: 3.2, lowerR: 15, upperR: 8.5,
          trunkColor: "#4e311c", lowerColor: "#14532d", upperColor: "#22c55e",
          fitH: 33, // mantém a altura original dos marcos
        },
        mulberry32(777 + i * 31),
      );
    });
    const fc = (features) => ({ type: "FeatureCollection", features });
    return { trunks: fc(trunks), lower: fc(lower), upper: fc(upper) };
  }

  // ==========================================================================
  // 5. GEOJSON (máscara, moldura, grid, névoa)
  // ==========================================================================
  const EMPTY_FC = { type: "FeatureCollection", features: [] };

  // ==========================================================================
  // 5a. ESTRUTURAS DE CENÁRIO: retângulo, círculo, triângulo, poste e rocha
  //     Cada estrutura guarda centro (cx, cy), meias-medidas em metros (hx, hy),
  //     giro (rot, em radianos) e altura. Tudo isso vai no salvar/exportar.
  // ==========================================================================
  const OBJ_TYPES = [
    "rect", "circle", "triangle", "pole", "rock", "tree", "building", "car",
    "bus", "metro", "bike", "wall", "hut", "campfire", "palm", "grassL", "grassM", "grassH",
  ];
  const SHAPE_MODES = ["rect", "circle", "triangle", "building"];
  const PATH_MODES = ["wall"]; // muro/cerca: desenhado à mão livre, vira UM objeto
  const POINT_MODES = [
    "pole", "rock", "tree", "car", "bus", "metro", "bike", "hut", "campfire", "palm", "grassL", "grassM", "grassH",
  ];
  const PROP_TYPES = ["pole", "rock", "tree", "building", "wall", "hut", "campfire", "palm", "grassL", "grassM", "grassH"];
  // Veículos (mesma mecânica: embarcar, dirigir com WASD, câmera 3ª pessoa, faróis, defeito).
  // hx/hy = meias-medidas (m); h = altura; cap = passageiros; speed (m/s); turn (rad/s).
  const VEHICLE_SPEC = {
    car: { hx: 2.3, hy: 1, h: 1.8, cap: 8, speed: 18, turn: 7, label: "Carro", em: "dentro do carro", beam: 14 },
    bus: { hx: 6, hy: 1.3, h: 3.1, cap: 60, speed: 15, turn: 4, label: "Ônibus", em: "dentro do ônibus", beam: 18 },
    metro: { hx: 19.4, hy: 1.5, h: 3.4, cap: 99, speed: 22, turn: 2.2, label: "Metrô", em: "dentro do metrô", beam: 26 },
    bike: { hx: 1, hy: 0.35, h: 1.1, cap: 2, speed: 10, turn: 8, label: "Bicicleta", em: "na bicicleta", beam: 7, smoke: false, photo: true },
  };
  const isVehicle = (d) => !!d && !!VEHICLE_SPEC[d.type];
  const OBJ_LABEL = {
    rect: "Retângulo",
    circle: "Círculo",
    triangle: "Triângulo",
    pole: "Poste",
    rock: "Rocha",
    tree: "Árvore",
    building: "Prédio",
    car: "Carro",
    bus: "Ônibus",
    metro: "Metrô",
    bike: "Bicicleta",
    wall: "Muro/Cerca",
    hut: "Cabana",
    campfire: "Fogueira",
    palm: "Palmeira",
    grassL: "Mato baixo",
    grassM: "Mato médio",
    grassH: "Mato alto",
  };
  const OBJ_COLOR = {
    rect: "#6f5a8d",
    circle: "#6f5a8d",
    triangle: "#6f5a8d",
    pole: "#2b2b35",
    rock: "#7b7884",
    tree: "#1e6b3a",
    building: "#9a93a8",
    car: "#b83a4b",
    bus: "#d9a01e",
    metro: "#b9c0cf",
    bike: "#2f7fd0",
    wall: "#8a7f72",
    hut: "#8a5a33",
    campfire: "#6b4226",
    palm: "#3f9b4a",
    grassL: "#7cc455",
    grassM: "#4fa63f",
    grassH: "#2f8a3a",
  };
  const OBJ_DEF_H = {
    pole: 9, rock: 5, tree: 18, building: 24, car: 1.8, bus: 3.1, metro: 3.4, bike: 1.1,
    wall: 2.5, hut: 4.5, campfire: 0.5, palm: 9, grassL: 0.5, grassM: 1.2, grassH: 2.6,
  };
  const GHOST_TIERS = [20, 40, 60, 80]; // % de transparência (0 = sólido, camada normal)
  const BUILD_STATUS = {
    select:
      "Selecionar: clique numa estrutura, arraste para mover · Shift/Ctrl + clique soma várias · Shift + arrastar faz caixa · Ctrl+D duplica · R gira · Delete apaga · Espaço + arrastar move a câmera.",
    erase: "Limpar: clique na estrutura que quer apagar.",
    rect: "Retângulo: segure o botão esquerdo e arraste (fica alinhado com a sua tela) · Espaço + arrastar move a câmera.",
    circle: "Círculo: segure o botão esquerdo e arraste · Espaço + arrastar move a câmera.",
    triangle:
      "Triângulo: segure o botão esquerdo e arraste · Espaço + arrastar move a câmera.",
    pole: "Poste: clique no mapa para colocar.",
    rock: "Rocha: clique no mapa para colocar.",
    tree: "Árvore: clique no mapa para plantar.",
    building: "Prédio: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.",
    car: "Carro: clique no mapa para colocar. Depois selecione tokens, clique no carro e dirija com WASD.",
    bus: "Ônibus: clique no mapa para colocar. Cabem muitos tokens; selecione-os, clique no ônibus e dirija com WASD.",
    metro: "Metrô (3 vagões): clique no mapa para colocar. Mesma mecânica do carro; a fumaça sai do último vagão.",
    bike: "Bicicleta: clique no mapa para colocar. Leva no máximo 2 tokens (mostra a foto de cada um).",
    wall: "Muro/Cerca: segure o botão esquerdo e arraste desenhando o caminho (vira um objeto só) · Espaço + arrastar move a câmera.",
    hut: "Cabana: clique no mapa para colocar.",
    campfire: "Fogueira: clique no mapa para acender (solta fumaça).",
    palm: "Palmeira: clique no mapa para plantar.",
    grassL: "Mato baixo: clique no mapa para colocar.",
    grassM: "Mato médio: clique no mapa para colocar.",
    grassH: "Mato alto: clique no mapa para colocar.",
  };
  const MIN_HALF = 0.75; // metros
  const MAX_OBJECTS = 800;
  const POLE_TRIGGER_M = 100; // jogador a até 100 m enxerga o que o poste ilumina
  const POLE_LIGHT_FACTOR = 3.3; // raio iluminado = altura × 3,3 (poste de 9 m → ~30 m)
  const HL_ON = "#fff7c2"; // farol aceso
  const HL_OFF = "#b8b4a4"; // farol apagado
  const TL_ON = "#ff3b3b"; // lanterna traseira acesa
  const TL_OFF = "#7a2a2e";
  const LAMP_ON = "#fff1b0";
  const LAMP_OFF = "#3b3b46";
  const WHEEL_R = 68;
  const PICK_LAYERS = ["drawings-3d", "props-3d", "sway-3d", "cars-3d", "lamps-3d", ...GHOST_TIERS.map((a) => `ghost-${a}`)];

  const poleRuntime = new Map(); // id -> { on, next } (estado do pisca; não é salvo)
  const getObject = (id) => state.drawings.find((d) => d.id === id) || null;
  const newObjId = () =>
    `obj-${Date.now().toString(36)}${Math.floor(Math.random() * 1e5).toString(36)}`;
  const poleRadius = (d) => clamp(d.height * 0.04, 0.3, 1.2);
  const poleLightRadius = (d) => d.height * POLE_LIGHT_FACTOR;
  const poleIsOn = (d) =>
    !d.faulty || !poleRuntime.has(d.id) || poleRuntime.get(d.id).on !== false;
  const rotDeg = (d) => (d.rot * 180) / Math.PI;
  const fcOf = (features) => ({ type: "FeatureCollection", features });
  /** Faróis acesos? Veículo com defeito pisca (usa o mesmo relógio do poste); senão vale o botão "Faróis". */
  function vehicleLit(d) {
    if (d.faulty) {
      const rt = poleRuntime.get(d.id);
      return !rt || rt.on !== false;
    }
    return !!d.lights;
  }

  function shade(hex, f) {
    const n = parseInt(String(hex).slice(1), 16);
    if (!Number.isFinite(n)) return hex;
    const ch = (v) => clamp(Math.round(v * f), 0, 255);
    const r = ch((n >> 16) & 255),
      g = ch((n >> 8) & 255),
      b = ch(n & 255);
    return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }

  /** Valida/normaliza uma estrutura. Também converte o formato antigo (a/b). */
  function sanitizeObject(d, idx) {
    if (!d || !OBJ_TYPES.includes(d.type)) return null;
    const num = (v, def) => (Number.isFinite(Number(v)) ? Number(v) : def);
    let cx, cy, hx, hy, fx = 1, fy = 1, rot = 0;

    if (Number.isFinite(Number(d.cx)) && Number.isFinite(Number(d.cy))) {
      cx = Number(d.cx);
      cy = Number(d.cy);
      hx = num(d.hx, 4);
      hy = num(d.hy, 4);
      rot = num(d.rot, 0);
      fx = d.fx === -1 ? -1 : 1;
      fy = d.fy === -1 ? -1 : 1;
    } else if (Array.isArray(d.a) && Array.isArray(d.b)) {
      // formato antigo: dois cantos em lng/lat
      const [x1, y1, x2, y2] = [d.a[0], d.a[1], d.b[0], d.b[1]].map(Number);
      if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
      const dxm = Math.abs(x2 - x1) * METERS_PER_DEG_LON;
      const dym = Math.abs(y2 - y1) * METERS_PER_DEG_LAT;
      if (d.type === "circle") {
        cx = x1;
        cy = y1;
        hx = dxm;
        hy = dym;
      } else {
        cx = (x1 + x2) / 2;
        cy = (y1 + y2) / 2;
        hx = dxm / 2;
        hy = dym / 2;
      }
      fx = x2 >= x1 ? 1 : -1;
      fy = y2 >= y1 ? 1 : -1;
    } else return null;

    const defH = OBJ_DEF_H[d.type] || 12;
    const out = {
      id: String(d.id || `obj-${Date.now().toString(36)}-${idx}`),
      type: d.type,
      cx,
      cy,
      hx: clamp(hx, MIN_HALF, 2000),
      hy: clamp(hy, MIN_HALF, 2000),
      rot,
      fx,
      fy,
      height: clamp(num(d.height, defH), 0.5, 300),
      color: /^#[0-9a-fA-F]{6}$/.test(d.color) ? d.color : OBJ_COLOR[d.type],
    };
    if (d.type === "pole") {
      out.faulty = !!d.faulty;
      out.hx = out.hy = poleRadius(out);
    }
    if (["rock", "tree", "building", "palm", "campfire", "grassL", "grassM", "grassH"].includes(d.type))
      out.seed = (Number(d.seed) >>> 0) || ((idx + 1) * 2654435761) >>> 0;
    const vs = VEHICLE_SPEC[d.type];
    if (vs) {
      out.hx = vs.hx;
      out.hy = vs.hy;
      out.height = vs.h;
      out.faulty = !!d.faulty;
      out.lights = !!d.lights;
    }
    // transparência (0 = sólido); vale para estruturas comuns, não para veículos
    const al = Number(d.alpha);
    out.alpha = GHOST_TIERS.includes(al) && !vs && d.type !== "pole" ? al : 0;
    if (d.type === "wall") {
      if (!Array.isArray(d.pts)) return null;
      const pts = d.pts
        .slice(0, 150)
        .map((q) => (Array.isArray(q) ? [Number(q[0]), Number(q[1])] : null))
        .filter((q) => q && Number.isFinite(q[0]) && Number.isFinite(q[1]));
      if (pts.length < 2) return null;
      out.pts = pts;
      out.w = clamp(num(d.w, 1.2), 0.3, 8);
      out.hx = Math.max(MIN_HALF, ...pts.map((q) => Math.abs(q[0])));
      out.hy = Math.max(MIN_HALF, ...pts.map((q) => Math.abs(q[1])));
    }
    return out;
  }

  // ---------- geometria local (metros, girada) <-> lng/lat ----------
  function localToLngLat(d, u, v) {
    const c = Math.cos(d.rot),
      s = Math.sin(d.rot);
    return [
      d.cx + (u * c - v * s) / METERS_PER_DEG_LON,
      d.cy + (u * s + v * c) / METERS_PER_DEG_LAT,
    ];
  }
  function lngLatToLocal(d, lng, lat) {
    const dx = (lng - d.cx) * METERS_PER_DEG_LON,
      dy = (lat - d.cy) * METERS_PER_DEG_LAT;
    const c = Math.cos(d.rot),
      s = Math.sin(d.rot);
    return [dx * c + dy * s, -dx * s + dy * c];
  }
  function placeRing(d, pts) {
    const r = pts.map(([u, v]) => localToLngLat(d, u, v));
    r.push(r[0]);
    return r;
  }
  const boxPts = (cx, cy, hx, hy) => [
    [cx - hx, cy - hy],
    [cx + hx, cy - hy],
    [cx + hx, cy + hy],
    [cx - hx, cy + hy],
  ];
  function ellipsePts(rx, ry, n = 20, off = 0) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = off + (i * Math.PI * 2) / n;
      pts.push([Math.cos(a) * rx, Math.sin(a) * ry]);
    }
    return pts;
  }
  function localRing(d) {
    const { hx, hy, fx, fy } = d;
    if (d.type === "rect" || d.type === "building" || d.type === "hut" || isVehicle(d))
      return [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]];
    if (d.type === "triangle")
      return [[-fx * hx, -fy * hy], [fx * hx, fy * hy], [-fx * hx, fy * hy]];
    return ellipsePts(hx, hy, 20);
  }

  /** Peças 3D de cada estrutura (polígonos extrudados low-poly). */
  function objectParts(d) {
    if (d.type === "pole") {
      const r = poleRadius(d);
      return [
        { pts: ellipsePts(r * 2.2, r * 2.2, 8, Math.PI / 8), base: 0, height: 0.5, color: shade(d.color, 0.8) },
        { pts: ellipsePts(r, r, 8, Math.PI / 8), base: 0.4, height: d.height, color: d.color },
      ];
    }
    if (d.type === "tree") {
      const R = Math.max(d.hx, d.hy),
        H = d.height;
      return treeParts(
        {
          trunkH: Math.max(1.5, H * 0.26), lowerH: H * 0.78, upperH: H,
          trunkR: clamp(R * 0.2, 0.5, 2.6), lowerR: R, upperR: R * 0.6,
          trunkColor: "#5c3a21", lowerColor: shade(d.color, 0.8), upperColor: shade(d.color, 1.2),
          fitH: H,
        },
        mulberry32(d.seed >>> 0),
        d.hx / R,
        d.hy / R,
      ).map(({ pts, base, height, color }) => ({ pts, base, height, color }));
    }
    if (d.type === "building") {
      const rnd = mulberry32(d.seed >>> 0),
        H = d.height;
      const parts = [{ pts: boxPts(0, 0, d.hx, d.hy), base: 0, height: H, color: d.color }];
      let top;
      if (rnd() < 0.5) {
        const th = H * (0.18 + rnd() * 0.18);
        parts.push({
          pts: boxPts((rnd() - 0.5) * d.hx * 0.3, (rnd() - 0.5) * d.hy * 0.3, d.hx * 0.62, d.hy * 0.62),
          base: H * 0.98, height: H + th, color: shade(d.color, 1.08),
        });
        top = H + th;
      } else {
        parts.push({ pts: boxPts(0, 0, d.hx * 1.03, d.hy * 1.03), base: H, height: H + 0.7, color: shade(d.color, 0.75) });
        top = H + 0.7;
      }
      parts.push({
        pts: boxPts(
          (rnd() - 0.5) * d.hx * 0.8, (rnd() - 0.5) * d.hy * 0.8,
          Math.max(0.8, d.hx * (0.12 + rnd() * 0.1)), Math.max(0.8, d.hy * (0.12 + rnd() * 0.1)),
        ),
        base: top - 0.1, height: top + 2 + rnd() * 2, color: shade(d.color, 0.6),
      });
      return parts;
    }
    if (isVehicle(d)) return vehicleParts(d);
    if (d.type === "wall") return wallParts(d);
    if (d.type === "hut") return hutParts(d);
    if (d.type === "campfire") return campfireParts(d);
    if (d.type === "palm") return palmParts(d);
    if (d.type === "grassL" || d.type === "grassM" || d.type === "grassH") return grassParts(d);
    if (d.type === "rock") {
      const rnd = mulberry32(d.seed >>> 0);
      const parts = [];
      const mk = (scale, ox, oy, base, h, f, n) => {
        const a0 = rnd() * Math.PI,
          pts = [];
        for (let i = 0; i < n; i++) {
          const ang = a0 + (i * Math.PI * 2) / n,
            r = 0.72 + rnd() * 0.28;
          pts.push([
            ox + Math.cos(ang) * d.hx * scale * r,
            oy + Math.sin(ang) * d.hy * scale * r,
          ]);
        }
        parts.push({ pts, base, height: h, color: shade(d.color, f) });
      };
      mk(1, 0, 0, 0, d.height * 0.62, 1, 8);
      mk(0.62, (rnd() - 0.5) * d.hx * 0.5, (rnd() - 0.5) * d.hy * 0.5, d.height * 0.5, d.height, 1.12, 7);
      mk(0.4, d.hx * 0.65 * (rnd() < 0.5 ? -1 : 1), d.hy * 0.55 * (rnd() < 0.5 ? -1 : 1), 0, d.height * 0.36, 0.88, 6);
      return parts;
    }
    return [{ pts: localRing(d), base: 0, height: d.height, color: d.color }];
  }

  // ---------- modelos novos: veículos, muro, cabana, fogueira, palmeira, mato ----------
  const ellAt = (cx, cy, rx, ry, n = 10, off = 0) =>
    ellipsePts(rx, ry, n, off).map(([u, v]) => [u + cx, v + cy]);
  /** Caixa girada (centro, meio-comprimento, meia-largura, ângulo) em metros locais. */
  function rotBox(cx, cy, hl, hw, ang) {
    const c = Math.cos(ang), s = Math.sin(ang);
    return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c]);
  }

  function vehicleParts(d) {
    const L = d.hx, W = d.hy, on = vehicleLit(d);
    const hl = on ? HL_ON : HL_OFF, tl = on ? TL_ON : TL_OFF;
    const wheel = "#15151a";
    const parts = [];
    if (d.type === "car") {
      // frente do carro = +x local
      parts.push(
        { pts: boxPts(0, 0, L, W * 0.95), base: 0.4, height: 1.15, color: d.color },
        { pts: boxPts(-L * 0.12, 0, L * 0.5, W * 0.82), base: 1.15, height: 1.8, color: "#26303f" },
        { pts: boxPts(-L * 0.12, 0, L * 0.44, W * 0.74), base: 1.8, height: 1.95, color: shade(d.color, 1.1) },
        { pts: boxPts(L * 0.93, -W * 0.6, 0.12, 0.22), base: 0.65, height: 0.95, color: hl },
        { pts: boxPts(L * 0.93, W * 0.6, 0.12, 0.22), base: 0.65, height: 0.95, color: hl },
        { pts: boxPts(-L * 0.95, -W * 0.6, 0.1, 0.2), base: 0.65, height: 0.95, color: tl },
        { pts: boxPts(-L * 0.95, W * 0.6, 0.1, 0.2), base: 0.65, height: 0.95, color: tl },
      );
      for (const sx of [-1, 1])
        for (const sy of [-1, 1])
          parts.push({ pts: boxPts(sx * L * 0.58, sy * W * 0.95, 0.45, 0.18), base: 0, height: 0.55, color: wheel });
      return parts;
    }
    if (d.type === "bus") {
      const win = on ? "#ffe8a3" : "#1f2937";
      parts.push(
        { pts: boxPts(0, 0, L, W), base: 0.45, height: 1.4, color: d.color },
        { pts: boxPts(0, 0, L * 0.985, W * 0.95), base: 1.4, height: 2.7, color: win }, // faixa de janelas (recuada)
        { pts: boxPts(0, 0, L, W), base: 2.7, height: 3.1, color: shade(d.color, 1.1) },
        { pts: boxPts(L - 0.12, 0, 0.14, W * 0.9), base: 1.2, height: 2.75, color: "#17202c" }, // para-brisa
        { pts: boxPts(-L * 0.2, 0, L * 0.28, W * 0.5), base: 3.1, height: 3.4, color: shade(d.color, 0.8) },
        { pts: boxPts(L - 0.05, -W * 0.7, 0.12, 0.22), base: 0.7, height: 1.1, color: hl },
        { pts: boxPts(L - 0.05, W * 0.7, 0.12, 0.22), base: 0.7, height: 1.1, color: hl },
        { pts: boxPts(-L + 0.05, -W * 0.7, 0.12, 0.2), base: 0.7, height: 1.1, color: tl },
        { pts: boxPts(-L + 0.05, W * 0.7, 0.12, 0.2), base: 0.7, height: 1.1, color: tl },
      );
      for (const sx of [-0.62, 0.55])
        for (const sy of [-1, 1])
          parts.push({ pts: boxPts(sx * L, sy * W * 0.98, 0.7, 0.18), base: 0, height: 0.8, color: wheel });
      return parts;
    }
    if (d.type === "metro") {
      // 3 vagões ligados por engates. Frente = +x; o último vagão fica em -x.
      const wl = 6, gap = 1.4, pitch = wl * 2 + gap;
      const win = on ? "#ffe8a3" : "#1f2937";
      for (let i = 0; i < 3; i++) {
        const ox = (1 - i) * pitch;
        parts.push(
          { pts: boxPts(ox, 0, wl, W * 0.97), base: 0.45, height: 1.1, color: shade(d.color, 0.6) },
          { pts: boxPts(ox, 0, wl, W), base: 1.1, height: 1.7, color: d.color },
          { pts: boxPts(ox, 0, wl * 0.985, W * 0.93), base: 1.7, height: 2.9, color: win },
          { pts: boxPts(ox, 0, wl, W), base: 2.9, height: 3.4, color: shade(d.color, 1.1) },
          { pts: boxPts(ox, 0, wl * 0.35, W * 0.45), base: 3.4, height: 3.7, color: shade(d.color, 0.8) },
          { pts: boxPts(ox + wl * 0.62, 0, 1.3, W * 0.7), base: 0.1, height: 0.6, color: wheel },
          { pts: boxPts(ox - wl * 0.62, 0, 1.3, W * 0.7), base: 0.1, height: 0.6, color: wheel },
        );
        if (i < 2) {
          const mid = ox - pitch / 2; // meio do vão entre este vagão e o seguinte
          parts.push(
            { pts: boxPts(mid, 0, gap / 2 + 0.55, W * 0.62), base: 0.7, height: 3.0, color: "#2c2c36" }, // fole
            { pts: boxPts(mid, 0, gap / 2 + 0.55, 0.22), base: 0.35, height: 0.7, color: "#5a5a66" }, // engate
          );
        }
      }
      parts.push(
        { pts: boxPts(L - 0.12, 0, 0.14, W * 0.88), base: 1.5, height: 2.85, color: "#17202c" }, // cabine
        { pts: boxPts(L - 0.05, -W * 0.6, 0.12, 0.25), base: 1.0, height: 1.5, color: hl },
        { pts: boxPts(L - 0.05, W * 0.6, 0.12, 0.25), base: 1.0, height: 1.5, color: hl },
        { pts: boxPts(-L + 0.05, -W * 0.6, 0.12, 0.25), base: 1.0, height: 1.5, color: tl },
        { pts: boxPts(-L + 0.05, W * 0.6, 0.12, 0.25), base: 1.0, height: 1.5, color: tl },
      );
      return parts;
    }
    // bicicleta (frente = +x)
    return [
      { pts: ellAt(L * 0.68, 0, 0.36, 0.05, 10), base: 0, height: 0.55, color: wheel },
      { pts: ellAt(-L * 0.68, 0, 0.36, 0.05, 10), base: 0, height: 0.55, color: wheel },
      { pts: boxPts(0, 0, L * 0.62, 0.05), base: 0.42, height: 0.5, color: d.color },
      { pts: boxPts(-L * 0.3, 0, 0.05, 0.05), base: 0.42, height: 0.85, color: d.color },
      { pts: boxPts(-L * 0.32, 0, 0.2, 0.09), base: 0.85, height: 0.93, color: "#1d1d22" },
      { pts: boxPts(L * 0.62, 0, 0.05, 0.05), base: 0.5, height: 0.98, color: "#555555" },
      { pts: boxPts(L * 0.62, 0, 0.06, 0.3), base: 0.98, height: 1.05, color: "#333333" },
      { pts: boxPts(L * 0.74, 0, 0.07, 0.1), base: 0.7, height: 0.88, color: hl },
      { pts: boxPts(-L * 0.78, 0, 0.05, 0.08), base: 0.55, height: 0.7, color: tl },
    ];
  }

  /** Feixe de luz no chão (só visual) à frente do veículo com os faróis acesos. */
  function vehicleBeams(d) {
    if (!vehicleLit(d)) return null;
    const L = d.hx, W = d.hy, B = VEHICLE_SPEC[d.type].beam;
    const cone = (len, sp, o) => ({
      type: "Feature",
      properties: { o },
      geometry: {
        type: "Polygon",
        coordinates: [
          placeRing(d, [[L - 0.2, -W * 0.55], [L + len, -W * 0.55 - len * sp], [L + len, W * 0.55 + len * sp], [L - 0.2, W * 0.55]]),
        ],
      },
    });
    return [cone(B, 0.34, 0.14), cone(B * 0.62, 0.16, 0.16)];
  }

  /** Muro/cerca: caminho livre; cada trecho vira um retângulo fino (pontas quadradas), tudo no mesmo objeto. */
  function wallParts(d) {
    const hw = (d.w || 1.2) / 2,
      pts = d.pts || [],
      out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i],
        [x2, y2] = pts[i + 1];
      const len = Math.hypot(x2 - x1, y2 - y1) || 1e-6;
      const ux = (x2 - x1) / len,
        uy = (y2 - y1) / len;
      const ax = x1 - ux * hw, ay = y1 - uy * hw, bx = x2 + ux * hw, by = y2 + uy * hw;
      const nx = -uy * hw, ny = ux * hw;
      out.push({
        pts: [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]],
        base: 0,
        height: d.height,
        color: d.color,
      });
    }
    return out;
  }

  function hutParts(d) {
    const H = d.height, wallH = H * 0.55, hx = d.hx, hy = d.hy;
    const roof = shade(d.color, 0.55);
    const parts = [{ pts: boxPts(0, 0, hx, hy), base: 0, height: wallH, color: d.color }];
    // telhado de duas águas em degraus (cumeeira ao longo de x)
    for (let k = 0; k < 3; k++)
      parts.push({
        pts: boxPts(0, 0, hx * 1.12, hy * (1.18 - 0.34 * k)),
        base: wallH + (k * (H - wallH)) / 3,
        height: wallH + ((k + 1) * (H - wallH)) / 3,
        color: shade(roof, 1 + 0.07 * k),
      });
    parts.push(
      { pts: boxPts(hx, 0, 0.14, Math.max(0.35, hy * 0.22)), base: 0, height: wallH * 0.78, color: "#3b2414" }, // porta (+x)
      { pts: boxPts(0, hy, Math.max(0.3, hx * 0.18), 0.12), base: wallH * 0.45, height: wallH * 0.82, color: "#cfe9ff" },
      { pts: boxPts(0, -hy, Math.max(0.3, hx * 0.18), 0.12), base: wallH * 0.45, height: wallH * 0.82, color: "#cfe9ff" },
      { pts: boxPts(-hx * 0.5, hy * 0.3, 0.45, 0.45), base: wallH, height: H + 0.7, color: "#6b6b73" }, // chaminé
    );
    return parts;
  }

  function campfireParts(d) {
    const R = Math.max(d.hx, d.hy), rnd = mulberry32(d.seed >>> 0);
    const parts = [{ pts: ellAt(0, 0, R * 0.5, R * 0.5, 10), base: 0, height: 0.06, color: "#2a2420" }];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8 + rnd() * 0.3;
      parts.push({
        pts: ellAt(Math.cos(a) * R * 0.88, Math.sin(a) * R * 0.88, R * 0.17, R * 0.15, 6, rnd()),
        base: 0, height: 0.28 + rnd() * 0.14, color: shade("#8c8c94", 0.85 + rnd() * 0.25),
      });
    }
    const a0 = rnd() * Math.PI;
    for (let k = 0; k < 4; k++) {
      const ang = a0 + (k * Math.PI) / 4 * (k % 2 ? 1 : 1) + (k >= 2 ? Math.PI / 2 : 0);
      parts.push({
        pts: rotBox(0, 0, R * 0.62, R * 0.09, ang),
        base: k >= 2 ? 0.26 : 0, height: k >= 2 ? 0.5 : 0.26,
        color: shade(d.color, 0.85 + (k % 2) * 0.25),
      });
    }
    return parts;
  }

  /** Chamas (camada própria, atualizada a ~10 Hz só quando há fogueiras). */
  let fireHad = false;
  function fireFeatures(d, t) {
    const R = Math.max(d.hx, d.hy), sc = R / 1.3;
    const ph = Math.abs(d.cx * 1e5) % 6.28;
    const fl = (k) => 0.78 + 0.22 * Math.sin(t * (7 + k * 2.3) + ph * (1 + k)) + 0.08 * Math.sin(t * 13 + ph + k);
    return [
      [0.4, "#ff6a1a", 1.5, 0],
      [0.28, "#ffa81f", 1.2, 1],
      [0.15, "#fff0a0", 0.8, 2],
    ].map(([rf, color, hh, k]) => {
      const r = R * rf, ox = 0.1 * Math.sin(t * 5 + k + ph) * sc, oy = 0.1 * Math.cos(t * 4.3 + k) * sc;
      return {
        type: "Feature",
        properties: { color, base: 0.3, height: 0.3 + hh * sc * fl(k) },
        geometry: { type: "Polygon", coordinates: [placeRing(d, ellAt(ox, oy, r, r, 8, k * 0.4))] },
      };
    });
  }
  function tickFire(now) {
    if (!mapLoaded) return;
    const src = map.getSource("fire-source");
    if (!src) return;
    const list = state.drawings.filter((d) => d.type === "campfire");
    if (!list.length) {
      if (fireHad) {
        fireHad = false;
        src.setData(EMPTY_FC);
      }
      return;
    }
    fireHad = true;
    if (map.getZoom() < 15) return;
    const t = now / 1000;
    src.setData(fcOf(list.flatMap((d) => fireFeatures(d, t))));
  }

  /** Palmeira: tronco curvado em 3 segmentos + coroa de folhas (2 níveis + pontas caídas) + cocos. */
  function palmParts(d) {
    const H = d.height, R = Math.max(d.hx, d.hy), rnd = mulberry32(d.seed >>> 0);
    const u = H / 9;
    const tr = clamp(H * 0.035, 0.2, 0.7);
    const la = rnd() * Math.PI * 2, lean = H * 0.1;
    const off = (t) => [Math.cos(la) * lean * t * t, Math.sin(la) * lean * t * t];
    const parts = [];
    const segs = [[0, 0.36, 0], [0.34, 0.68, 0.45], [0.66, 0.93, 0.8]];
    segs.forEach(([b, t, o], i) => {
      const [ox, oy] = off(o);
      parts.push({ pts: ellAt(ox, oy, tr * (1 - 0.13 * i), tr * (1 - 0.13 * i), 8), base: b * H, height: t * H, color: i % 2 ? "#9b7a50" : "#8b6a43" });
    });
    const H0 = H * 0.93, [cx, cy] = off(1);
    parts.push({ pts: ellAt(cx, cy, tr * 1.7, tr * 1.7, 8), base: Math.max(0.05, H0 - 0.5 * u), height: H0 + 0.1 * u, color: "#5b3a1e" }); // cocos
    const n = 8, a0 = rnd() * Math.PI;
    for (let k = 0; k < n; k++) {
      const ang = a0 + (k * Math.PI * 2) / n + (rnd() - 0.5) * 0.25;
      const Lf = R * (0.92 + rnd() * 0.2);
      const upper = k % 2 === 0;
      const col = shade(d.color, upper ? 1.15 : 0.82);
      const c = Math.cos(ang), s = Math.sin(ang);
      const place = (loc) => loc.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
      const w0 = R * 0.1, w1 = R * 0.26;
      const b = Math.max(0.05, H0 - (upper ? 0.15 : 0.7) * u);
      parts.push({
        pts: place([[0, -w0], [Lf * 0.38, -w1], [Lf * 0.78, -w1 * 0.6], [Lf, 0], [Lf * 0.78, w1 * 0.6], [Lf * 0.38, w1], [0, w0]]),
        base: b, height: b + 0.42 * u, color: col, sway: 3,
      });
      const tb = Math.max(0.05, H0 - (upper ? 1.35 : 1.9) * u); // ponta caída
      parts.push({
        pts: place([[Lf * 0.6, -w1 * 0.7], [Lf * 1.04, 0], [Lf * 0.6, w1 * 0.7]]),
        base: tb, height: tb + 0.4 * u, color: shade(col, 0.9), sway: 3,
      });
    }
    parts.push({ pts: ellAt(cx, cy, R * 0.14, R * 0.14, 8), base: H0 + 0.1 * u, height: H0 + 0.5 * u, color: shade(d.color, 1.3), sway: 3 });
    return parts;
  }

  /** Mato: tufos em estrela sobre uma mancha escura. Baixo / médio / alto mudam altura, tamanho e quantidade. */
  function grassParts(d) {
    const rnd = mulberry32(d.seed >>> 0);
    const n = { grassL: 9, grassM: 11, grassH: 14 }[d.type];
    const rBase = { grassL: 0.55, grassM: 0.5, grassH: 0.4 }[d.type] * (Math.max(d.hx, d.hy) / 3);
    const sway = d.type === "grassL" ? 0 : 4;
    const parts = [
      { pts: ellAt(0, 0, d.hx, d.hy, 10, rnd()), base: 0, height: Math.min(0.12, d.height * 0.3), color: shade(d.color, 0.7) },
    ];
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * 0.85;
      const px = Math.cos(a) * d.hx * rr, py = Math.sin(a) * d.hy * rr;
      const r = rBase * (0.7 + rnd() * 0.6), spikes = 5, rot = rnd() * Math.PI;
      const pts = [];
      for (let k = 0; k < spikes * 2; k++) {
        const ang = rot + (k * Math.PI) / spikes;
        const q = k % 2 ? r * 0.38 : r;
        pts.push([px + Math.cos(ang) * q, py + Math.sin(ang) * q]);
      }
      const h = Math.max(0.1, d.height * (0.5 + rnd() * 0.5));
      parts.push({ pts, base: 0, height: h, color: shade(d.color, 0.85 + rnd() * 0.3), sway });
    }
    return parts;
  }

  function objectFeatures(d) {
    const preview = d.id === "preview";
    return objectParts(d).map((p, i) => ({
      type: "Feature",
      properties: {
        id: d.id,
        base: preview ? 0 : p.base,
        height: preview ? 1 : p.height,
        color: p.color,
        // copas das árvores construídas balançam com a ventania (1 = baixa, 2 = alta; 3 = palmeira; 4 = mato)
        sway: preview ? 0 : p.sway || (d.type === "tree" && i > 0 ? i : 0),
        tier: d.alpha || 0,
      },
      geometry: { type: "Polygon", coordinates: [placeRing(d, p.pts)] },
    }));
  }

  function outlinePts(d) {
    if (d.type === "pole") {
      const r = Math.max(poleRadius(d) * 3, 2.5);
      return ellipsePts(r, r, 16);
    }
    if (["rock", "tree", "palm", "campfire", "grassL", "grassM", "grassH"].includes(d.type)) return ellipsePts(d.hx, d.hy, 20);
    if (d.type === "wall") return [...d.pts, ...d.pts.slice(0, -1).reverse()];
    return localRing(d);
  }
  const outlineRing = (d) => placeRing(d, outlinePts(d));
  const lineFC = (ring) => ({
    type: "FeatureCollection",
    features: [
      { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring } },
    ],
  });

  // Cache das peças 3D por estrutura (só recalcula o que mudou) e junta várias chamadas
  // seguidas num único envio ao mapa: arrastar/redimensionar com muitas estruturas fica leve.
  const featCache = new Map(); // id -> { sig, feats }
  function objSig(d) {
    return [
      d.type, d.cx, d.cy, d.hx, d.hy, d.rot, d.fx, d.fy, d.height, d.color, d.seed,
      d.faulty ? 1 : 0, d.lights ? 1 : 0, d.alpha || 0, d.w || 0,
      d.pts ? d.pts.length : 0, isVehicle(d) && vehicleLit(d) ? 1 : 0,
    ].join("|");
  }
  function cachedFeatures(d) {
    const sig = objSig(d);
    const c = featCache.get(d.id);
    if (c && c.sig === sig) return c.feats;
    const feats = objectFeatures(d);
    featCache.set(d.id, { sig, feats });
    return feats;
  }
  const cloneSway = (f) => ({
    type: "Feature",
    properties: f.properties,
    geometry: { type: "Polygon", coordinates: [f.geometry.coordinates[0].map((q) => [q[0], q[1]])] },
  });

  let drawTimer = 0,
    drawPreview = null;
  function refreshDrawings(preview = null) {
    if (!mapLoaded) return;
    drawPreview = preview;
    if (drawTimer) return;
    drawTimer = setTimeout(() => {
      drawTimer = 0;
      const pv = drawPreview;
      drawPreview = null;
      refreshDrawingsNow(pv);
    }, 16);
  }
  function refreshDrawingsNow(preview = null) {
    if (!mapLoaded) return;
    const shapes = [],
      props = [],
      sway = [],
      ghost = [];
    if (featCache.size > state.drawings.length + 60) {
      const ids = new Set(state.drawings.map((d) => d.id));
      for (const k of featCache.keys()) if (!ids.has(k)) featCache.delete(k);
    }
    for (const d of state.drawings) {
      if (isVehicle(d)) continue; // veículos vão por refreshCars
      const feats = cachedFeatures(d);
      if (d.alpha > 0 && d.type !== "pole") ghost.push(...feats);
      else if (PROP_TYPES.includes(d.type))
        for (const f of feats) (f.properties.sway ? sway : props).push(f.properties.sway ? cloneSway(f) : f);
      else shapes.push(...feats);
    }
    const a = map.getSource("drawings-source");
    if (preview) {
      // pré-visualização durante o arrasto: só a camada das formas muda
      if (a) a.setData(fcOf([...shapes, ...objectFeatures(preview)]));
      return;
    }
    refreshCars();
    if (a) a.setData(fcOf(shapes));
    const b = map.getSource("props-source");
    if (b) b.setData(fcOf(props));
    const g = map.getSource("ghost-source");
    if (g) g.setData(fcOf(ghost));
    buildPropsWind(sway);
    if (state.wind && propsWind.length) propsWindStep(performance.now() / 1000, false);
    propsFC = fcOf(sway); // fonte própria das copas/folhas/mato: o vento só reenvia isto
    const s = map.getSource("sway-source");
    if (s) s.setData(propsFC);
    refreshPoleVisuals();
  }

  // ---------- ventania nas árvores CONSTRUÍDAS (mesma ondulação das árvores do mapa) ----------
  let propsWind = [],
    propsFC = null,
    propsWindWasOn = false;
  function buildPropsWind(props) {
    propsWind = [];
    for (const f of props) {
      const sw = f.properties.sway;
      if (!sw) continue;
      const ring = f.geometry.coordinates[0];
      const n = ring.length - 1;
      let cx = 0,
        cy = 0;
      for (let k = 0; k < n; k++) {
        cx += ring[k][0];
        cy += ring[k][1];
      }
      cx /= n;
      cy /= n;
      propsWind.push({
        base: ring.map((q) => [q[0], q[1]]),
        work: ring, // é o próprio anel da feature: alterá-lo move a copa
        cx,
        cy,
        n,
        amp: sw === 1 ? 0.9 : sw === 3 ? 0.6 : sw === 4 ? 0.3 : 1.8,
        phase: Math.abs(cx * 1e5 * 0.37 + cy * 1e5 * 0.71) % (Math.PI * 2),
      });
    }
  }
  function propsWindStep(t, still) {
    const wx = Math.cos(0.5),
      wy = Math.sin(0.5);
    for (const it of propsWind) {
      const gust = 0.55 + 0.45 * Math.sin(t * 0.6 + it.cx * 4000 + it.cy * 3000);
      const sway = 0.6 * Math.sin(t * 1.9 + it.phase) + 0.4 * Math.sin(t * 3.1 + it.phase * 1.7);
      const lean = still ? 0 : it.amp * gust * (0.5 + 0.5 * sway);
      const side = still ? 0 : it.amp * gust * 0.18 * Math.sin(t * 1.3 + it.phase);
      for (let k = 0; k <= it.n; k++) {
        const kk = k === it.n ? 0 : k;
        const bx = it.base[kk][0],
          by = it.base[kk][1];
        const rx = (bx - it.cx) * METERS_PER_DEG_LON,
          ry = (by - it.cy) * METERS_PER_DEG_LAT;
        const rl = Math.hypot(rx, ry) || 1;
        const fl = still ? 0 : 0.3 * gust * Math.sin(t * 4.2 + it.phase + kk * 1.3);
        it.work[k][0] = bx + (lean * wx - side * wy + (fl * rx) / rl) / METERS_PER_DEG_LON;
        it.work[k][1] = by + (lean * wy + side * wx + (fl * ry) / rl) / METERS_PER_DEG_LAT;
      }
    }
  }
  function swayProps() {
    if (!propsWind.length) {
      propsWindWasOn = false;
      return;
    }
    if (state.wind) propsWindWasOn = true;
    else if (propsWindWasOn) propsWindWasOn = false;
    else return;
    propsWindStep(state.wind ? performance.now() / 1000 : 0, !state.wind);
    const src = map.getSource("sway-source");
    if (src && propsFC) src.setData(propsFC);
  }

  /** Cabeça acesa/apagada dos postes + poça de luz no chão. */
  function refreshPoleVisuals() {
    if (!mapLoaded) return;
    const lamps = [],
      glow = [];
    for (const d of state.drawings) {
      if (d.type === "campfire")
        [[1, 0.1], [0.6, 0.12], [0.3, 0.16]].forEach(([k, o]) =>
          glow.push({
            type: "Feature",
            properties: { o },
            geometry: { type: "Polygon", coordinates: circlePolygon(d.cx, d.cy, 9 * k, 28) },
          }),
        );
      if (d.type !== "pole") continue;
      const on = poleIsOn(d),
        r = poleRadius(d);
      lamps.push({
        type: "Feature",
        properties: { id: d.id, base: d.height, height: d.height + r * 2.6, color: on ? LAMP_ON : LAMP_OFF },
        geometry: { type: "Polygon", coordinates: [placeRing(d, ellipsePts(r * 2.4, r * 2.4, 8, Math.PI / 8))] },
      });
      if (on) {
        const R = poleLightRadius(d);
        [[1, 0.16], [0.62, 0.18], [0.3, 0.22]].forEach(([k, o]) =>
          glow.push({
            type: "Feature",
            properties: { o },
            geometry: { type: "Polygon", coordinates: circlePolygon(d.cx, d.cy, R * k, 40) },
          }),
        );
      }
    }
    const fc = (features) => ({ type: "FeatureCollection", features });
    const l = map.getSource("lamps-source");
    if (l) l.setData(fc(lamps));
    const g = map.getSource("glow-source");
    if (g) g.setData(fc(glow));
  }

  function updateGlowOpacity() {
    if (!mapLoaded || !map.getLayer("pole-glow")) return;
    const k = { day: 0.5, dusk: 1.3, night: 2.2 }[state.lightPreset] || 1;
    map.setPaintProperty("pole-glow", "fill-opacity", ["*", ["get", "o"], k]);
    if (map.getLayer("beam-glow"))
      map.setPaintProperty("beam-glow", "fill-opacity", ["*", ["get", "o"], { day: 0.6, dusk: 1.3, night: 2.2 }[state.lightPreset] || 1]);
  }

  // ---------- mecânica dos postes: luz só aparece para quem chega perto ----------
  function updatePoleLighting() {
    const lit = new Uint8Array(GRID_COLS * GRID_ROWS);
    const players = state.tokens.filter((t) => t.type === "player").map(tokenPosition);
    if (players.length) {
      for (const d of state.drawings) {
        if (d.type !== "pole" || !poleIsOn(d)) continue;
        const near = players.some(
          ([lng, lat]) =>
            Math.hypot((lng - d.cx) * METERS_PER_DEG_LON, (lat - d.cy) * METERS_PER_DEG_LAT) <= POLE_TRIGGER_M,
        );
        if (!near) continue;
        const R = poleLightRadius(d);
        const col0 = Math.floor((d.cx - BOUNDS.west) / DLON);
        const row0 = Math.floor((d.cy - BOUNDS.south) / DLAT);
        const rc = Math.ceil(R / CELL_METERS) + 1;
        for (let row = Math.max(0, row0 - rc); row <= Math.min(GRID_ROWS - 1, row0 + rc); row++) {
          for (let col = Math.max(0, col0 - rc); col <= Math.min(GRID_COLS - 1, col0 + rc); col++) {
            const [lng, lat] = cellToCenter(col, row);
            if (Math.hypot((lng - d.cx) * METERS_PER_DEG_LON, (lat - d.cy) * METERS_PER_DEG_LAT) <= R)
              lit[cellIndex(col, row)] = 1;
          }
        }
      }
    }
    let changed = false;
    for (let i = 0; i < lit.length; i++)
      if (lit[i] !== poleLit[i]) {
        changed = true;
        break;
      }
    if (!changed) return;
    poleLit = lit;
    if (mapLoaded) {
      const src = map.getSource("fog-source");
      if (src) src.setData(fogGeoJSON());
    }
    updateTokenVisibility();
  }

  /** Postes com defeito: acendem e apagam em tempos aleatórios. */
  function tickPoleFlicker() {
    if (!mapLoaded) return;
    const now = performance.now();
    let changed = false,
      vchanged = false;
    for (const d of state.drawings) {
      if ((d.type !== "pole" && !isVehicle(d)) || !d.faulty) continue;
      let rt = poleRuntime.get(d.id);
      if (!rt) {
        rt = { on: true, next: now + 500 + Math.random() * 3000 };
        poleRuntime.set(d.id, rt);
      }
      if (now >= rt.next) {
        rt.on = !rt.on;
        rt.next =
          now +
          (rt.on
            ? Math.random() < 0.55 ? 60 + Math.random() * 200 : 1200 + Math.random() * 4500
            : Math.random() < 0.6 ? 70 + Math.random() * 220 : 500 + Math.random() * 2800);
        if (d.type === "pole") changed = true;
        else vchanged = true;
      }
    }
    if (changed) {
      refreshPoleVisuals();
      updatePoleLighting();
    }
    if (vchanged) refreshCars();
  }

  // ---------- criação ----------
  /** Giro que alinha uma forma nova com a tela: "para cima" na tela = frente do mapa (independe do norte). */
  function viewRot() {
    const r = -(map.getBearing() * Math.PI) / 180;
    return Math.atan2(Math.sin(r), Math.cos(r));
  }
  function makeShape(type, a, b, preview = false, rot = 0) {
    const dxm = (b[0] - a[0]) * METERS_PER_DEG_LON,
      dym = (b[1] - a[1]) * METERS_PER_DEG_LAT;
    const o = {
      id: preview ? "preview" : newObjId(),
      type,
      rot,
      fx: 1,
      fy: 1,
      height: type === "building" ? 24 : 12,
      color: OBJ_COLOR[type],
    };
    if (type === "building") o.seed = Math.floor(Math.random() * 4294967295);
    if (type === "circle") {
      const r = Math.hypot(dxm, dym);
      Object.assign(o, { cx: a[0], cy: a[1], hx: r, hy: r });
    } else {
      // o arrasto é medido nos eixos da tela (giro = câmera), não nos eixos leste/norte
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

  /** Muro/cerca a partir do caminho do mouse (lng/lat): o centro é o meio da caixa; os pontos ficam em metros locais. */
  function makeWallObj(path, preview = false) {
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
  const wallLenM = (path) => {
    let s = 0;
    for (let i = 1; i < path.length; i++)
      s += Math.hypot((path[i][0] - path[i - 1][0]) * METERS_PER_DEG_LON, (path[i][1] - path[i - 1][1]) * METERS_PER_DEG_LAT);
    return s;
  };

  function placePointObject(type, lngLat) {
    if (state.drawings.length >= MAX_OBJECTS) {
      showToast(`Limite de ${MAX_OBJECTS} estruturas atingido.`, "warn");
      return;
    }
    const [cx, cy] = clampLngLat(lngLat.lng, lngLat.lat);
    const o = {
      id: newObjId(),
      type,
      cx,
      cy,
      rot: ["rock", "tree", "palm", "grassL", "grassM", "grassH", "campfire"].includes(type)
        ? Math.random() * Math.PI * 2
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
      o.seed = Math.floor(Math.random() * 4294967295);
    } else {
      o.hx = o.hy = { tree: 8, palm: 4.5, grassL: 3, grassM: 3, grassH: 3 }[type] || 4;
      o.seed = Math.floor(Math.random() * 4294967295);
    }
    state.drawings.push(o);
    refreshDrawings();
    selectObject(o.id);
    updatePoleLighting();
    persistState();
  }

  function deleteObject(id, quiet = false) {
    const i = state.drawings.findIndex((d) => d.id === id);
    if (i === -1) return;
    const [removed] = state.drawings.splice(i, 1);
    poleRuntime.delete(id);
    if (isVehicle(removed)) releasePassengers(removed);
    if (state.selectedObjectIds.includes(id))
      setObjSelection(state.selectedObjectIds.filter((x) => x !== id));
    setObjHover(null);
    refreshDrawings();
    updatePoleLighting();
    persistState();
    if (!quiet) showToast(`${OBJ_LABEL[removed.type]} removido.`, "warn");
  }
  function deleteSelectedObjects() {
    const ids = state.selectedObjectIds.slice();
    if (!ids.length) return;
    ids.forEach((id) => deleteObject(id, true));
    showToast(ids.length === 1 ? "Estrutura removida." : `${ids.length} estruturas removidas.`, "warn");
  }
  /** Ctrl+D: duplica as estruturas selecionadas (ao lado, para a direita/baixo da tela) e passa a seleção para as cópias. */
  function duplicateSelected() {
    const ds = selectedObjects();
    if (!ds.length) return;
    if (state.drawings.length + ds.length > MAX_OBJECTS) {
      showToast(`Limite de ${MAX_OBJECTS} estruturas atingido.`, "warn");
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
      return c;
    });
    state.drawings.push(...copies);
    refreshDrawings();
    setObjSelection(copies.map((c) => c.id));
    if (copies.some((c) => c.type === "pole")) updatePoleLighting();
    persistState();
    showToast(copies.length === 1 ? "Estrutura duplicada." : `${copies.length} estruturas duplicadas.`, "ok");
  }

  // ---------- escolher uma estrutura com o mouse ----------
  function hitFootprint(d, lng, lat) {
    const [u, v] = lngLatToLocal(d, lng, lat);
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
  function pickObject(point, lngLat) {
    const layers = PICK_LAYERS.filter((id) => map.getLayer(id));
    if (layers.length) {
      try {
        const feats = map.queryRenderedFeatures(
          [[point.x - 6, point.y - 6], [point.x + 6, point.y + 6]],
          { layers },
        );
        for (const f of feats) {
          const o = getObject(f.properties && f.properties.id);
          if (o) return o;
        }
      } catch (_) {}
    }
    for (let i = state.drawings.length - 1; i >= 0; i--)
      if (hitFootprint(state.drawings[i], lngLat.lng, lngLat.lat)) return state.drawings[i];
    return null;
  }

  let hoverKey = "";
  function setObjHover(d, mode) {
    const key = d ? `${d.id}|${mode}` : "";
    if (key === hoverKey) return;
    hoverKey = key;
    if (!mapLoaded) return;
    const src = map.getSource("obj-hover-source");
    if (!src) return;
    if (d) {
      map.setPaintProperty("obj-hover-line", "line-color", mode === "erase" ? "#ef4444" : "#a78bfa");
      src.setData(lineFC(outlineRing(d)));
    } else src.setData(EMPTY_FC);
  }

  // ---------- seleção, alças de tamanho e roda de giro ----------
  let gizmo = [];
  let gizmoId = null;
  const pointerLngLat = (ev) => {
    const r = map.getCanvas().getBoundingClientRect();
    return map.unproject([ev.clientX - r.left, ev.clientY - r.top]);
  };
  function currentPPM() {
    const mpp =
      (78271.517 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / Math.pow(2, map.getZoom());
    return 1 / mpp;
  }

  const selectedObjects = () => state.selectedObjectIds.map(getObject).filter(Boolean);
  /** Define a seleção de estruturas (uma ou várias). O "primário" é o último clicado. */
  function setObjSelection(ids, primary = null) {
    const list = [...new Set(ids)].filter((id) => getObject(id));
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
    if (!mapLoaded) return;
    const src = map.getSource("selected-source");
    if (!src) return;
    const ds = selectedObjects();
    src.setData(
      ds.length
        ? { type: "FeatureCollection", features: ds.flatMap((d) => lineFC(outlineRing(d)).features) }
        : EMPTY_FC,
    );
  }

  function clearGizmo() {
    gizmo.forEach((g) => g.marker.remove());
    gizmo = [];
  }
  function buildGizmo() {
    clearGizmo();
    gizmoId = state.selectedObjectIds.length === 1 ? state.selectedObjectId : null;
    const d = gizmoId ? getObject(gizmoId) : null;
    if (!d || !mapLoaded) return;
    const defs = [];
    if (d.type !== "pole" && d.type !== "wall" && !isVehicle(d))
      defs.push(
        { kind: "edge", axis: "x", side: 1 },
        { kind: "edge", axis: "x", side: -1 },
        { kind: "edge", axis: "y", side: 1 },
        { kind: "edge", axis: "y", side: -1 },
      );
    if (!isVehicle(d)) defs.push({ kind: "height" });
    for (const def of defs) {
      const el = document.createElement("div");
      if (def.kind === "height") {
        el.className = "gz gz-height";
        el.title = "Arraste para cima/baixo para mudar a altura";
        el.innerHTML = '<span class="gz-h-inner">▲</span>';
      } else {
        el.className = "gz gz-edge";
        el.title = "Arraste para esticar este lado";
      }
      def.el = el;
      def.marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([d.cx, d.cy])
        .addTo(map);
      gizmo.push(def);
      attachGizmoDrag(def);
    }
    positionGizmo();
  }
  function positionGizmo() {
    const d = getObject(state.selectedObjectId);
    if (!d || !gizmo.length || !map) return;
    const sp = Math.sin((map.getPitch() * Math.PI) / 180);
    const ppm = currentPPM();
    for (const g of gizmo) {
      if (g.kind === "edge") {
        g.marker.setLngLat(
          localToLngLat(d, g.axis === "x" ? g.side * d.hx : 0, g.axis === "y" ? g.side * d.hy : 0),
        );
      } else {
        g.marker.setLngLat([d.cx, d.cy]);
        const off = Math.min(700, d.height * ppm * sp + 22);
        g.el.firstChild.style.transform = `translateY(${-off}px)`;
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
    el.addEventListener("mousedown", (e) => e.stopPropagation());
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const d = getObject(state.selectedObjectId);
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      const snap = { cx: d.cx, cy: d.cy, hx: d.hx, hy: d.hy, rot: d.rot, height: d.height };
      const startY = e.clientY;
      const move = (ev) => {
        if (g.kind === "height") {
          const sp = Math.max(Math.sin((map.getPitch() * Math.PI) / 180), 0.35);
          d.height = clamp(Math.round((snap.height + (startY - ev.clientY) / (currentPPM() * sp)) * 10) / 10, 0.5, 300);
          if (d.type === "pole") d.hx = d.hy = poleRadius(d);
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
        afterObjectChange(d);
      };
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
        persistState();
        updatePoleLighting();
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    });
  }

  // ---------- roda de giro (tecla R) ----------
  function groupCenter(ds) {
    let sx = 0,
      sy = 0;
    ds.forEach((d) => {
      sx += d.cx;
      sy += d.cy;
    });
    return [sx / ds.length, sy / ds.length];
  }
  function openWheel() {
    if (!selectedObjects().length) return;
    state.wheelOpen = true;
    $("rot-wheel").hidden = false;
    positionWheel();
  }
  function closeWheel() {
    state.wheelOpen = false;
    const w = $("rot-wheel");
    if (w) w.hidden = true;
  }
  function toggleWheel() {
    if (state.wheelOpen) closeWheel();
    else openWheel();
  }
  function positionWheel() {
    if (!state.wheelOpen || !map) return;
    const ds = selectedObjects();
    const d = getObject(state.selectedObjectId) || ds[0];
    if (!d) {
      closeWheel();
      return;
    }
    const cen = groupCenter(ds);
    const r = map.getCanvas().getBoundingClientRect();
    const p = map.project(cen);
    const w = $("rot-wheel");
    w.style.left = `${r.left + p.x}px`;
    w.style.top = `${r.top + p.y}px`;
    // o "braço" aponta para onde a frente do objeto está na tela
    const q = map.project(localToLngLat({ ...d, cx: cen[0], cy: cen[1] }, 20, 0));
    let vx = q.x - p.x,
      vy = q.y - p.y;
    const len = Math.hypot(vx, vy) || 1;
    vx = (vx / len) * WHEEL_R;
    vy = (vy / len) * WHEEL_R;
    $("rw-knob").setAttribute("cx", vx.toFixed(1));
    $("rw-knob").setAttribute("cy", vy.toFixed(1));
    $("rw-arm").setAttribute("x2", vx.toFixed(1));
    $("rw-arm").setAttribute("y2", vy.toFixed(1));
    let deg = Math.round(rotDeg(d)) % 360;
    if (deg < 0) deg += 360;
    $("rw-text").textContent = `${deg}°`;
  }
  function bindWheel() {
    const hit = $("rw-hit");
    hit.addEventListener("mousedown", (e) => e.stopPropagation());
    hit.addEventListener("pointerdown", (e) => {
      const ds = selectedObjects();
      if (!ds.length || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      hit.setPointerCapture(e.pointerId);
      const cen = groupCenter(ds);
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
        afterObjectsChange(ds);
      };
      const up = () => {
        hit.removeEventListener("pointermove", move);
        hit.removeEventListener("pointerup", up);
        hit.removeEventListener("pointercancel", up);
        persistState();
      };
      hit.addEventListener("pointermove", move);
      hit.addEventListener("pointerup", up);
      hit.addEventListener("pointercancel", up);
    });
  }

  // ---------- painel da estrutura selecionada ----------
  function setIfIdle(id, value) {
    const el = $(id);
    if (el && document.activeElement !== el) el.value = value;
  }
  function updateObjPanel() {
    const ds = selectedObjects();
    $("obj-panel").hidden = !ds.length;
    if (!ds.length) return;
    const d = getObject(state.selectedObjectId) || ds[0];
    const multi = ds.length > 1;
    $("obj-title").textContent = multi ? `${ds.length} estruturas` : OBJ_LABEL[d.type];
    setIfIdle("obj-color", d.color);
    setIfIdle("obj-height", Math.round(d.height * 10) / 10);
    $("obj-height").closest("label").hidden = ds.every((x) => isVehicle(x));
    const noAlpha = ds.some((x) => isVehicle(x) || x.type === "pole");
    $("obj-alpha").closest("label").hidden = noAlpha;
    setIfIdle("obj-alpha", d.alpha || 0);
    $("obj-alpha-out").textContent = `${d.alpha || 0}%`;
    const allWalls = ds.every((x) => x.type === "wall");
    $("obj-thick-wrap").hidden = !allWalls;
    if (allWalls) setIfIdle("obj-thick", Math.round((d.w || 1.2) * 10) / 10);
    const allVeh = ds.every((x) => isVehicle(x));
    $("obj-lights-wrap").hidden = !allVeh;
    $("obj-lights").checked = allVeh && ds.every((x) => x.lights);
    setIfIdle("obj-rot", Math.round(rotDeg(d)));
    $("obj-rot").closest("label").hidden = multi; // no grupo, o giro é pela roda (R)
    const allDefect = ds.every((x) => x.type === "pole" || isVehicle(x));
    $("obj-faulty-wrap").hidden = !allDefect;
    $("obj-faulty").checked = allDefect && ds.every((x) => x.faulty);
  }

  let persistTimer = null;
  const persistSoon = () => {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(persistState, 300);
  };

  // ---------- modos de construção e interação com o mouse ----------
  function setDrawMode(mode) {
    state.drawMode = state.drawMode === mode ? null : mode;
    cancelBuildDrag();
    if (state.drawMode === "erase" || !state.drawMode) selectObject(null);
    clearHoverHelpers();
    setObjHover(null);
    document
      .querySelectorAll("[data-draw]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.draw === state.drawMode)));
    const m = $("map");
    m.classList.toggle("cursor-build", !!state.drawMode && state.drawMode !== "select" && state.drawMode !== "erase");
    m.classList.toggle("cursor-erase", state.drawMode === "erase");
    m.classList.remove("cursor-pick");
    setStatus(state.drawMode ? BUILD_STATUS[state.drawMode] : "Construção desligada.");
  }

  function cancelBuildDrag() {
    if (state.drawStart || state.drawPath) {
      state.drawStart = null;
      state.drawPath = null;
      refreshDrawings();
    }
    if (state.moveDrag) {
      state.moveDrag = null;
      persistState();
      updatePoleLighting();
    }
    if (map && !measureStart) map.dragPan.enable();
  }

  /** Só o botão ESQUERDO cria/move. O direito continua girando a câmera. */
  function beginDraw(e) {
    const oe = e.originalEvent;
    if (!state.drawMode || state.placing) return false;
    if (oe.button !== 0 || oe.altKey || state.spaceHeld) return false;
    if ((oe.ctrlKey || oe.metaKey) && state.drawMode !== "select") return false;
    if (PATH_MODES.includes(state.drawMode)) {
      state.drawPath = [[e.lngLat.lng, e.lngLat.lat]];
      map.dragPan.disable();
      return true;
    }
    if (SHAPE_MODES.includes(state.drawMode)) {
      state.drawStart = [e.lngLat.lng, e.lngLat.lat];
      state.drawRot = viewRot(); // a forma nasce alinhada com a tela
      map.dragPan.disable();
      return true;
    }
    if (state.drawMode === "select") {
      const additive = oe.shiftKey || oe.ctrlKey || oe.metaKey;
      const o = pickObject(e.point, e.lngLat);
      if (!o) {
        if (oe.shiftKey) {
          // Shift + arrastar no vazio: caixa de seleção de estruturas
          boxSel = { x0: oe.clientX, y0: oe.clientY, x1: oe.clientX, y1: oe.clientY, objs: true };
          map.dragPan.disable();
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
      };
      map.dragPan.disable();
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
      if (moved.length) afterObjectsChange(moved);
      return true;
    }
    if (state.drawPath) {
      const last = state.drawPath[state.drawPath.length - 1];
      const dm = Math.hypot((e.lngLat.lng - last[0]) * METERS_PER_DEG_LON, (e.lngLat.lat - last[1]) * METERS_PER_DEG_LAT);
      if (dm >= 2.5 && state.drawPath.length < 150) state.drawPath.push([e.lngLat.lng, e.lngLat.lat]);
      const shown = dm >= 0.5 && dm < 2.5 ? [...state.drawPath, [e.lngLat.lng, e.lngLat.lat]] : state.drawPath;
      if (shown.length >= 2) refreshDrawings(makeWallObj(shown, true));
      return true;
    }
    if (!state.drawStart) return false;
    refreshDrawings(makeShape(state.drawMode, state.drawStart, [e.lngLat.lng, e.lngLat.lat], true, state.drawRot));
    return true;
  }
  function finishDraw(e) {
    if (state.moveDrag) {
      const md = state.moveDrag;
      state.moveDrag = null;
      map.dragPan.enable();
      if (!md.moved && md.collapse) selectObject(md.id0);
      persistState();
      updatePoleLighting();
      return true;
    }
    if (state.drawPath) {
      const path = state.drawPath;
      state.drawPath = null;
      map.dragPan.enable();
      const end = [e.lngLat.lng, e.lngLat.lat];
      const last = path[path.length - 1];
      if (Math.hypot((end[0] - last[0]) * METERS_PER_DEG_LON, (end[1] - last[1]) * METERS_PER_DEG_LAT) >= 0.5 && path.length < 150) path.push(end);
      if (path.length >= 2 && wallLenM(path) >= 2 && state.drawings.length < MAX_OBJECTS) {
        const o = makeWallObj(path);
        state.drawings.push(o);
        refreshDrawings();
        selectObject(o.id);
        persistState();
      } else refreshDrawings();
      return true;
    }
    if (!state.drawStart) return false;
    const a = state.drawStart,
      b = [e.lngLat.lng, e.lngLat.lat];
    state.drawStart = null;
    map.dragPan.enable();
    const o = makeShape(state.drawMode, a, b, false, state.drawRot);
    const big = state.drawMode === "circle" ? o.hx > MIN_HALF : o.hx > MIN_HALF / 2 && o.hy > MIN_HALF / 2;
    if (big && state.drawings.length < MAX_OBJECTS) {
      o.hx = Math.max(o.hx, MIN_HALF);
      o.hy = Math.max(o.hy, MIN_HALF);
      state.drawings.push(o);
      refreshDrawings();
      selectObject(o.id);
      persistState();
    } else refreshDrawings();
    return true;
  }

  let hoverLast = 0;
  function updateBuildHover(e) {
    const mode = state.drawMode;
    if (mode !== "select" && mode !== "erase") return;
    const nowT = performance.now();
    if (nowT - hoverLast < 45) return; // limita a consulta (pesada) a ~20x por segundo
    hoverLast = nowT;
    const o = pickObject(e.point, e.lngLat);
    setObjHover(o, mode);
    $("map").classList.toggle("cursor-pick", !!o);
  }
  function handleBuildClick(e) {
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
      else showToast("Selecione uma ou mais estruturas para duplicar (Ctrl+D).", "warn");
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (key === " " && state.drawMode) {
      if (document.activeElement && document.activeElement.tagName === "BUTTON")
        document.activeElement.blur();
      state.spaceHeld = true;
      return false;
    }
    if (key === "v") {
      if (state.drawMode !== "select") setDrawMode("select");
      return true;
    }
    if (key === "r" && state.selectedObjectIds.length) {
      toggleWheel();
      return true;
    }
    if ((key === "delete" || key === "backspace") && state.selectedObjectIds.length) {
      e.preventDefault();
      deleteSelectedObjects();
      return true;
    }
    if (key === "escape") {
      if (state.wheelOpen) closeWheel();
      else if (state.selectedObjectIds.length) selectObject(null);
      else if (state.drawMode) setDrawMode(state.drawMode);
      else return false;
      return true;
    }
    return false;
  }

  function syncBuildUI() {
    $("chk-pole-faulty").checked = state.poleFaulty;
    $("chk-veh-faulty").checked = state.vehFaulty;
    $("chk-veh-lights").checked = state.vehLights;
  }
  function afterPayloadBuild() {
    poleRuntime.clear();
    state.selectedObjectId = null;
    state.selectedObjectIds = [];
    gizmoId = null;
    clearGizmo();
    closeWheel();
    $("obj-panel").hidden = true;
    syncBuildUI();
    refreshDrawings();
    refreshSelectionOutline();
    updatePoleLighting();
    syncCarBadges();
  }

  function bindBuildEvents() {
    document
      .querySelectorAll("[data-draw]")
      .forEach((b) => b.addEventListener("click", () => setDrawMode(b.dataset.draw)));
    $("chk-pole-faulty").addEventListener("change", (e) => {
      state.poleFaulty = e.target.checked;
      persistState();
    });

    const withObj = (fn) => () => {
      selectedObjects().forEach(fn);
    };
    $("obj-color").addEventListener(
      "input",
      withObj((d) => {
        d.color = $("obj-color").value;
        refreshDrawings();
        persistSoon();
      }),
    );
    $("obj-height").addEventListener(
      "change",
      withObj((d) => {
        if (isVehicle(d)) return;
        d.height = clamp(Number($("obj-height").value) || d.height, 0.5, 300);
        if (d.type === "pole") d.hx = d.hy = poleRadius(d);
        afterObjectChange(d);
        persistState();
      }),
    );
    $("obj-rot").addEventListener(
      "change",
      withObj((d) => {
        const r = ((Number($("obj-rot").value) || 0) * Math.PI) / 180;
        d.rot = Math.atan2(Math.sin(r), Math.cos(r));
        afterObjectChange(d);
        persistState();
      }),
    );
    $("obj-faulty").addEventListener(
      "change",
      withObj((d) => {
        d.faulty = $("obj-faulty").checked;
        poleRuntime.delete(d.id);
        if (isVehicle(d)) refreshDrawings();
        refreshPoleVisuals();
        updatePoleLighting();
        persistState();
      }),
    );
    $("obj-lights").addEventListener(
      "change",
      withObj((d) => {
        if (!isVehicle(d)) return;
        d.lights = $("obj-lights").checked;
        refreshDrawings();
        persistState();
      }),
    );
    $("obj-alpha").addEventListener(
      "input",
      withObj((d) => {
        if (isVehicle(d) || d.type === "pole") return;
        d.alpha = Number($("obj-alpha").value) || 0;
        $("obj-alpha-out").textContent = `${d.alpha}%`;
        refreshDrawings();
        persistSoon();
      }),
    );
    $("obj-thick").addEventListener(
      "change",
      withObj((d) => {
        if (d.type !== "wall") return;
        d.w = clamp(Number($("obj-thick").value) || d.w, 0.3, 8);
        afterObjectChange(d);
        persistState();
      }),
    );
    $("chk-veh-faulty").addEventListener("change", (e) => {
      state.vehFaulty = e.target.checked;
      persistState();
    });
    $("chk-veh-lights").addEventListener("change", (e) => {
      state.vehLights = e.target.checked;
      persistState();
    });
    $("btn-obj-rotate").addEventListener("click", toggleWheel);
    $("btn-obj-delete").addEventListener("click", deleteSelectedObjects);
    bindWheel();

    window.addEventListener("keyup", (e) => {
      if (e.key === " ") state.spaceHeld = false;
      driveKeys.delete(e.key.toLowerCase());
    });
    window.addEventListener("blur", () => {
      state.spaceHeld = false;
      driveKeys.clear();
    });
    $("btn-select-players").addEventListener("click", () => {
      const ids = state.tokens.filter((t) => t.type === "player" && !t.inCar).map((t) => t.id);
      setTokenSelection(ids);
      if (!ids.length) showToast("Nenhum jogador fora do carro.", "warn");
    });
    // Se soltar o botão fora do mapa, não deixa um arrasto "preso".
    window.addEventListener("mouseup", () =>
      setTimeout(() => {
        if (state.drawStart || state.drawPath || state.moveDrag) cancelBuildDrag();
        if (boxSel) finishBoxSelect();
      }, 60),
    );
  }

  // ==========================================================================
  // 5b. CARRO (passageiros, direção com WASD, fumaça) E MULTI-SELEÇÃO DE TOKENS
  // ==========================================================================
  const SMOKE_LIFE = 1700; // ms
  const SMOKE_MAX = 40; // total na cena, para não pesar
  const SPIRAL = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];
  const DRIVE_KEYS = {
    w: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1],
    a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0],
  };
  const driveKeys = new Set();
  const carBadges = new Map();
  const lastPuff = new Map();
  const puffs = [];
  let driveRAF = 0, driveLast = 0, driveRender = 0, driveEmit = 0, driveCell = "", driveDirty = false;
  let smokeHad = false;
  let faultyWarn = 0;
  let boxSel = null;

  const selectedCar = () => {
    if (state.selectedObjectIds.length > 1) return null;
    const d = getObject(state.selectedObjectId);
    return isVehicle(d) ? d : null; // carro, ônibus, metrô ou bicicleta
  };
  const carPassengers = (car) => state.tokens.filter((t) => t.inCar === car.id);

  function refreshCars() {
    if (!mapLoaded) return;
    const src = map.getSource("cars-source");
    if (!src) return;
    const feats = [],
      beams = [];
    for (const d of state.drawings) {
      if (!isVehicle(d)) continue;
      feats.push(...cachedFeatures(d));
      const b = vehicleBeams(d);
      if (b) beams.push(...b);
    }
    src.setData(fcOf(feats));
    const bs = map.getSource("beams-source");
    if (bs) bs.setData(fcOf(beams));
  }

  function pickCar(point, lngLat) {
    if (map.getLayer("cars-3d")) {
      try {
        const feats = map.queryRenderedFeatures(
          [[point.x - 8, point.y - 8], [point.x + 8, point.y + 8]],
          { layers: ["cars-3d"] },
        );
        for (const f of feats) {
          const o = getObject(f.properties && f.properties.id);
          if (o && isVehicle(o)) return o;
        }
      } catch (_) {}
    }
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
    for (const [tid, entry] of tokenMarkers)
      entry.el.classList.toggle("selected", isTokenSelected(tid));
    updateStandRange();
    renderTokenList();
    syncCarBadges();
    const sel = getSelectedTokens();
    if (sel.length > 1)
      setStatus(`${sel.length} tokens selecionados · clique no mapa para mover o grupo (a formação é mantida).`);
    else if (sel.length === 1) {
      const t = sel[0];
      setStatus(
        t.inCar
          ? `${t.name} está no veículo · clique fora dele para sair.`
          : `${t.name} selecionado · alcance ${t.range} m`,
      );
    }
  }
  function setTokenSelection(ids) {
    state.selectedTokenIds = ids.slice();
    state.selectedTokenId = ids.length ? ids[ids.length - 1] : null;
    if (ids.length && selectedCar()) selectObject(null);
    refreshTokenSelectionUI();
  }

  function beginBoxSelect(e) {
    const oe = e.originalEvent;
    if (!oe.shiftKey || oe.button !== 0 || oe.altKey || state.drawMode || state.placing) return false;
    if (state.activeTool !== "move") return false;
    boxSel = { x0: oe.clientX, y0: oe.clientY, x1: oe.clientX, y1: oe.clientY };
    map.dragPan.disable();
    return true;
  }
  function updateBoxSelect(e) {
    if (!boxSel) return false;
    boxSel.x1 = e.originalEvent.clientX;
    boxSel.y1 = e.originalEvent.clientY;
    const el = $("sel-box");
    el.hidden = false;
    el.style.left = `${Math.min(boxSel.x0, boxSel.x1)}px`;
    el.style.top = `${Math.min(boxSel.y0, boxSel.y1)}px`;
    el.style.width = `${Math.abs(boxSel.x1 - boxSel.x0)}px`;
    el.style.height = `${Math.abs(boxSel.y1 - boxSel.y0)}px`;
    return true;
  }
  function finishBoxSelect() {
    if (!boxSel) return false;
    const b = boxSel;
    boxSel = null;
    $("sel-box").hidden = true;
    map.dragPan.enable();
    const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
    const y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
    if (x1 - x0 < 5 && y1 - y0 < 5) return true; // foi só um clique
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
      setObjSelection(oids);
      if (!oids.length) setStatus("Nenhuma estrutura dentro da caixa.");
      return true;
    }
    const ids = state.tokens
      .filter((t) => t.type === "player" && !t.inCar)
      .filter((t) => state.viewMode === "gm" || isTokenVisibleToPlayers(t))
      .filter((t) => {
        const p = map.project(tokenPosition(t));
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
    if (tokens.length === 1) {
      moveTokenToCell(tokens[0], tokens[0].col + dc, tokens[0].row + dr);
      return;
    }
    const actions = tokens
      .map((t) => moveTokenToCell(t, t.col + dc, t.row + dr, { quiet: true, noHistory: true }))
      .filter(Boolean);
    if (actions.length) {
      pushHistory({ group: actions });
      const msg = `${actions.length} tokens andaram juntos`;
      setStatus(msg);
      showToast(msg);
    }
  }

  function moveSelectedTokensTo(sel, cell, lngLat) {
    const inside = sel.filter((t) => t.inCar);
    const outside = sel.filter((t) => !t.inCar);
    if (inside.length) exitCar(inside, cell, lngLat);
    if (!outside.length) return;
    const main = getSelectedToken();
    const primary = main && !main.inCar ? main : outside[0];
    if (state.snapToGrid) {
      groupMoveBy(outside, cell.col - primary.col, cell.row - primary.row);
      return;
    }
    const from = tokenPosition(primary);
    const dlng = lngLat.lng - from[0], dlat = lngLat.lat - from[1];
    for (const t of outside) {
      const p = tokenPosition(t);
      const np = clampLngLat(p[0] + dlng, p[1] + dlat);
      t.freeCoords = np;
      const c = lngLatToCell(np[0], np[1]);
      if (c) {
        t.col = c.col;
        t.row = c.row;
      }
      const entry = tokenMarkers.get(t.id);
      if (entry) entry.marker.setLngLat(np);
      if (t.type === "player" && t.vision > 0) applyFogCircle(t.col, t.row, effVision(t), 1);
    }
    refreshFog();
    updateStandRange();
    updatePoleLighting();
    persistState();
    drawMinimap();
    showToast(outside.length > 1 ? `${outside.length} tokens movidos livremente.` : `${outside[0].name} movido livremente.`, "ok");
  }

  // ---------- entrar e sair do carro ----------
  function boardCar(tokens, car) {
    const spec = VEHICLE_SPEC[car.type];
    const free = spec.cap - carPassengers(car).length;
    if (free <= 0) {
      showToast(`${spec.label}: lotação máxima de ${spec.cap}.`, "warn");
      return;
    }
    const going = tokens.filter((t) => !t.inCar).slice(0, free);
    const cell = lngLatToCell(car.cx, car.cy) || clampCell(0, 0);
    going.forEach((t) => {
      t.inCar = car.id;
      t.freeCoords = null;
      t.col = cell.col;
      t.row = cell.row;
    });
    state.selectedTokenId = null;
    state.selectedTokenIds = [];
    syncTokenMarkers();
    syncCarBadges();
    selectObject(car.id);
    persistState();
    drawMinimap();
    const msg = `${going.length} ${spec.em} · WASD conduz · selecione um passageiro e clique fora para sair.`;
    setStatus(msg);
    showToast(msg, "ok");
  }

  function exitCar(tokens, cell, lngLat) {
    const used = new Set();
    tokens.forEach((t, i) => {
      let c = clampCell(cell.col, cell.row);
      for (const [dc, dr] of SPIRAL) {
        const cc = clampCell(cell.col + dc, cell.row + dr);
        const k = cellIndex(cc.col, cc.row);
        const busy = state.tokens.some((o) => o !== t && !o.inCar && o.col === cc.col && o.row === cc.row);
        if (!used.has(k) && !busy) {
          c = cc;
          used.add(k);
          break;
        }
      }
      t.inCar = null;
      t.col = c.col;
      t.row = c.row;
      t.freeCoords = state.snapToGrid ? null : i === 0 ? clampLngLat(lngLat.lng, lngLat.lat) : cellToCenter(c.col, c.row);
      const entry = tokenMarkers.get(t.id);
      if (entry) entry.marker.setLngLat(tokenPosition(t));
      if (t.type === "player" && t.vision > 0) applyFogCircle(t.col, t.row, effVision(t), 1);
    });
    refreshFog();
    syncTokenMarkers();
    syncCarBadges();
    persistState();
    drawMinimap();
    showToast(tokens.length > 1 ? `${tokens.length} saíram do veículo.` : `${tokens[0].name} saiu do veículo.`, "ok");
  }

  function releasePassengers(car) {
    const pass = carPassengers(car);
    if (!pass.length) return;
    const cell = lngLatToCell(car.cx, car.cy) || clampCell(0, 0);
    exitCar(pass, cell, { lng: car.cx, lat: car.cy });
  }

  function onCarClicked(car) {
    const going = getSelectedTokens().filter((t) => !t.inCar);
    if (going.length) boardCar(going, car);
    else {
      selectObject(car.id);
      setStatus(`${VEHICLE_SPEC[car.type].label} selecionado: use WASD para conduzir · Esc solta.`);
    }
  }

  /** Fichinhas dos passageiros em cima do carro: clique para selecionar quem vai sair. */
  function syncCarBadges() {
    renderCamCars();
    if (!mapLoaded) return;
    const live = new Set();
    for (const car of state.drawings) {
      if (!isVehicle(car)) continue;
      const pass = carPassengers(car);
      if (!pass.length) continue;
      live.add(car.id);
      const photo = !!VEHICLE_SPEC[car.type].photo;
      const sig = pass.map((t) => `${t.id}:${t.color}:${t.name}:${isTokenSelected(t.id) ? 1 : 0}:${photo && validImage(t.image) ? t.image.length : 0}`).join("|");
      let b = carBadges.get(car.id);
      if (!b) {
        const el = document.createElement("div");
        el.className = "car-badge";
        el.addEventListener("mousedown", (ev) => ev.stopPropagation());
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          lastMarkerClickTime = performance.now();
          const chip = ev.target.closest("[data-tk]");
          if (chip) selectToken(chip.dataset.tk, ev.shiftKey || ev.ctrlKey || ev.metaKey);
        });
        const marker = new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -16] })
          .setLngLat([car.cx, car.cy])
          .addTo(map);
        b = { marker, el, sig: "" };
        carBadges.set(car.id, b);
      }
      if (b.sig !== sig) {
        b.sig = sig;
        b.el.innerHTML = pass
          .map((t) => {
            const img = photo && validImage(t.image);
            return `<button type="button" class="cb-chip${img ? " has-img" : ""}${isTokenSelected(t.id) ? " selected" : ""}" data-tk="${escapeHTML(t.id)}" style="--c:${t.color}" title="${escapeHTML(t.name)}: clique para selecionar, depois clique fora do veículo para sair">${img ? "" : escapeHTML(initials(t.name))}</button>`;
          })
          .join("");
        if (photo)
          b.el.querySelectorAll(".cb-chip.has-img").forEach((chip) => {
            const t = pass.find((x) => x.id === chip.dataset.tk);
            if (t) chip.style.backgroundImage = `url("${t.image.replace(/"/g, "%22")}")`;
          });
      }
      b.marker.setLngLat([car.cx, car.cy]);
    }
    for (const [id, b] of carBadges)
      if (!live.has(id)) {
        b.marker.remove();
        carBadges.delete(id);
      }
  }

  // ---------- dirigir com WASD ----------
  function driveKey(e) {
    const k = e.key.toLowerCase();
    if (!DRIVE_KEYS[k] || !selectedCar()) return false;
    e.preventDefault();
    const veh = selectedCar();
    if (veh.faulty) {
      const nowT = performance.now();
      if (nowT - faultyWarn > 2500) {
        faultyWarn = nowT;
        showToast(`${VEHICLE_SPEC[veh.type].label} com defeito: não anda.`, "warn");
      }
      return true;
    }
    driveKeys.add(k);
    if (!driveRAF) {
      driveLast = performance.now();
      driveRAF = requestAnimationFrame(driveLoop);
    }
    return true;
  }
  function stopDrive() {
    if (driveRAF) cancelAnimationFrame(driveRAF);
    driveRAF = 0;
    if (driveDirty) {
      driveDirty = false;
      refreshCars();
      refreshSelectionOutline();
      positionWheel();
      updateObjPanel();
      updatePoleLighting();
      syncCarBadges();
      drawMinimap();
      persistState();
    }
  }
  function driveLoop() {
    const now = performance.now();
    const car = selectedCar();
    if (!car || !driveKeys.size || car.faulty) {
      stopDrive();
      return;
    }
    const spec = VEHICLE_SPEC[car.type];
    const dt = clamp((now - driveLast) / 1000, 0, 0.05);
    driveLast = now;
    let dx = 0, dy = 0;
    for (const k of driveKeys) {
      const v = DRIVE_KEYS[k];
      if (v) {
        dx += v[0];
        dy += v[1];
      }
    }
    if (dx || dy) {
      const target = Math.atan2(dy, dx);
      const diff = Math.atan2(Math.sin(target - car.rot), Math.cos(target - car.rot));
      const step = spec.turn * dt;
      const dist = spec.speed * dt * Math.max(0, Math.cos(diff));
      car.rot += clamp(diff, -step, step);
      car.rot = Math.atan2(Math.sin(car.rot), Math.cos(car.rot));
      const [lng, lat] = clampLngLat(
        car.cx + (Math.cos(car.rot) * dist) / METERS_PER_DEG_LON,
        car.cy + (Math.sin(car.rot) * dist) / METERS_PER_DEG_LAT,
      );
      car.cx = lng;
      car.cy = lat;
      driveDirty = true;
      if (dist > 0 && now - driveEmit > 150) {
        driveEmit = now;
        emitSmoke(car, now);
      }
      const cell = lngLatToCell(lng, lat);
      const key = cell ? `${cell.col},${cell.row}` : "";
      if (key !== driveCell) {
        driveCell = key;
        const pass = carPassengers(car);
        let fog = false;
        for (const t of pass) {
          if (cell) {
            t.col = cell.col;
            t.row = cell.row;
          }
          if (t.type === "player" && t.vision > 0 && applyFogCircle(t.col, t.row, effVision(t), 1)) fog = true;
        }
        if (fog) refreshFog();
        updatePoleLighting();
        drawMinimap();
        broadcastStateSoon(); // névoa e luz dos postes para a aba dos jogadores
      }
    }
    if (now - driveRender > 33) {
      driveRender = now;
      sendCars(car);
      drawVisionFogSoon();
      refreshCars();
      refreshSelectionOutline();
      positionWheel();
      const b = carBadges.get(car.id);
      if (b) b.marker.setLngLat([car.cx, car.cy]);
    }
    driveRAF = requestAnimationFrame(driveLoop);
  }

  // ---------- fumaça (poucas partículas, uma única fonte) ----------
  function emitSmoke(obj, now, mode = "rear") {
    const spec = VEHICLE_SPEC[obj.type];
    if (spec && spec.smoke === false) return; // bicicleta não solta fumaça
    if (puffs.length >= SMOKE_MAX) puffs.shift();
    let u, v, h0 = 0.2, k = 1, dark = false;
    const rj = (a) => (Math.random() - 0.5) * a;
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
    const [lng, lat] = localToLngLat(obj, u, v);
    puffs.push({ lng, lat, born: now, dx: rj(1.6), dy: rj(1.6), h0, k, dark });
  }
  const mixHex = (a, b, t) => {
    const f = (i) => Math.round(a[i] + (b[i] - a[i]) * t);
    return `rgb(${f(0)},${f(1)},${f(2)})`;
  };
  function tickSmoke() {
    if (!mapLoaded) return;
    const now = performance.now();
    tickFire(now);
    // veículo parado solta só um fiozinho (com defeito: fumaça escura da frente); fogueira solta fumaça.
    // Apenas se estiver na tela e com zoom perto.
    if (map.getZoom() >= 15.5) {
      const b = map.getBounds();
      const driving = driveKeys.size ? selectedCar() : null;
      for (const car of state.drawings) {
        const veh = isVehicle(car);
        if ((!veh && car.type !== "campfire") || car === driving) continue;
        if (veh && VEHICLE_SPEC[car.type].smoke === false) continue;
        const every = car.type === "campfire" ? 260 : car.faulty ? 320 : 1100;
        if (now - (lastPuff.get(car.id) || 0) < every) continue;
        if (car.cx < b.getWest() || car.cx > b.getEast() || car.cy < b.getSouth() || car.cy > b.getNorth()) continue;
        lastPuff.set(car.id, now);
        emitSmoke(car, now, car.faulty ? "front" : "rear");
      }
    }
    for (let i = puffs.length - 1; i >= 0; i--) if (now - puffs[i].born > SMOKE_LIFE) puffs.splice(i, 1);
    if (!puffs.length && !smokeHad) return;
    smokeHad = puffs.length > 0;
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

  function worldMaskGeoJSON() {
    const { west, south, east, north } = BOUNDS;
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-180, -85],
                [180, -85],
                [180, 85],
                [-180, 85],
                [-180, -85],
              ],
              PLAY_AREA,
            ],
          },
        },
      ],
    };
  }

  function boardFrameGeoJSON() {
    const { west, south, east, north } = BOUNDS;
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: PLAY_AREA },
        },
      ],
    };
  }

  function gridLinesGeoJSON() {
    const lines = [];
    for (let c = 0; c <= GRID_COLS; c++) {
      const x = BOUNDS.west + c * DLON;
      lines.push([
        [x, BOUNDS.south],
        [x, BOUNDS.north],
      ]);
    }
    for (let r = 0; r <= GRID_ROWS; r++) {
      const y = BOUNDS.south + r * DLAT;
      lines.push([
        [BOUNDS.west, y],
        [BOUNDS.east, y],
      ]);
    }
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: { type: "MultiLineString", coordinates: lines },
        },
      ],
    };
  }

  /** Células não exploradas viram faixas horizontais contínuas (poucos polígonos, 60 fps). */
  function fogGeoJSON() {
    const features = [];
    for (let row = 0; row < GRID_ROWS; row++) {
      const south = BOUNDS.south + row * DLAT;
      const north = south + DLAT;
      let col = 0;
      while (col < GRID_COLS) {
        const isFog = (c) =>
          state.explored[cellIndex(c, row)] === 0 && poleLit[cellIndex(c, row)] === 0;
        if (isFog(col)) {
          const start = col;
          while (col < GRID_COLS && isFog(col)) col++;
          const w = BOUNDS.west + start * DLON;
          const e = BOUNDS.west + col * DLON;
          features.push({
            type: "Feature",
            properties: {},
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [w, south],
                  [e, south],
                  [e, north],
                  [w, north],
                  [w, south],
                ],
              ],
            },
          });
        } else col++;
      }
    }
    return { type: "FeatureCollection", features };
  }

  function cellPolygon(col, row) {
    const w = BOUNDS.west + col * DLON;
    const s = BOUNDS.south + row * DLAT;
    return {
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [w, s],
            [w + DLON, s],
            [w + DLON, s + DLAT],
            [w, s + DLAT],
            [w, s],
          ],
        ],
      },
    };
  }

  // ==========================================================================
  // 6. NÉVOA DE GUERRA
  // ==========================================================================
  const isCellExplored = (col, row) =>
    col >= 0 &&
    col < GRID_COLS &&
    row >= 0 &&
    row < GRID_ROWS &&
    state.explored[cellIndex(col, row)] === 1;

  function applyFogCircle(cc, cr, radius, value) {
    if (radius < 0) return false;
    let changed = false;
    const r = Math.floor(radius);
    const rSq = (r + 0.35) * (r + 0.35);
    for (
      let row = Math.max(0, cr - r);
      row <= Math.min(GRID_ROWS - 1, cr + r);
      row++
    ) {
      for (
        let col = Math.max(0, cc - r);
        col <= Math.min(GRID_COLS - 1, cc + r);
        col++
      ) {
        const dx = col - cc,
          dy = row - cr;
        if (dx * dx + dy * dy <= rSq) {
          const idx = cellIndex(col, row);
          if (state.explored[idx] !== value) {
            state.explored[idx] = value;
            changed = true;
          }
        }
      }
    }
    return changed;
  }

  function revealAroundPlayers() {
    let changed = false;
    for (const t of state.tokens) {
      if (
        t.type === "player" &&
        t.vision > 0 &&
        applyFogCircle(t.col, t.row, effVision(t), 1)
      )
        changed = true;
    }
    return changed;
  }

  function refreshFog() {
    updateExploredBadge();
    updateTokenVisibility();
    updatePinVisibility();
    if (!mapLoaded) return;
    const src = map.getSource("fog-source");
    if (src) src.setData(fogGeoJSON());
  }

  function updateExploredBadge() {
    let n = 0;
    for (let i = 0; i < state.explored.length; i++) if (state.explored[i]) n++;
    $("fog-percent").textContent =
      `${Math.round((n / state.explored.length) * 100)}%`;
  }

  // ==========================================================================
  // 7. TOKENS
  // ==========================================================================
  const getSelectedToken = () =>
    state.tokens.find((t) => t.id === state.selectedTokenId) || null;
  const isTokenVisibleToPlayers = (t) =>
    t.type === "player" ||
    isCellExplored(t.col, t.row) ||
    poleLit[cellIndex(t.col, t.row)] === 1;

  function tokenSignature(t) {
    return [t.name, t.stand, t.color, t.size, t.image].join("|");
  }

  function createTokenElement(token) {
    const el = document.createElement("div");
    el.className = "tk";
    el.style.setProperty("--token-color", token.color);
    el.style.setProperty("--size-m", SIZE_METERS[token.size] || 5);
    el.title = token.stand ? `${token.name} · ${token.stand}` : token.name;

    const fog = document.createElement("span");
    fog.className = "tk-fog";
    fog.textContent = "Névoa";
    fog.hidden = true;

    const label = document.createElement("div");
    label.className = "tk-label";
    label.textContent = token.name;

    const figure = document.createElement("div");
    figure.className = "tk-figure";
    if (token.image) {
      const img = document.createElement("img");
      img.alt = token.name;
      img.draggable = false;
      img.src = token.image;
      img.onerror = () => {
        const fallback = document.createElement("div");
        fallback.className = "tk-initial";
        fallback.textContent = initials(token.name);
        img.replaceWith(fallback);
      };
      figure.appendChild(img);
    } else {
      const ini = document.createElement("div");
      ini.className = "tk-initial";
      ini.textContent = initials(token.name);
      figure.appendChild(ini);
    }

    const base = document.createElement("div");
    base.className = "tk-base";

    figure.appendChild(fog);
    el.append(label, figure, base);

    // MapLibre mantém marcadores HTML virados para a tela (billboard) por padrão.
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      lastMarkerClickTime = performance.now();
      selectToken(token.id, e.shiftKey || e.ctrlKey || e.metaKey);
    });
    return el;
  }

  function syncTokenMarkers() {
    if (!map) return;
    const ids = new Set(state.tokens.map((t) => t.id));
    for (const [id, entry] of tokenMarkers) {
      if (!ids.has(id)) {
        if (entry.anim) cancelAnimationFrame(entry.anim);
        entry.marker.remove();
        tokenMarkers.delete(id);
      }
    }

    for (const token of state.tokens) {
      const target = tokenPosition(token);
      let entry = tokenMarkers.get(token.id);
      const sig = tokenSignature(token);

      if (entry && entry.sig !== sig) {
        if (entry.anim) cancelAnimationFrame(entry.anim);
        entry.marker.remove();
        tokenMarkers.delete(token.id);
        entry = null;
      }

      if (!entry) {
        const el = createTokenElement(token);
        const marker = new maplibregl.Marker({
          element: el,
          anchor: "bottom",
          draggable: !state.snapToGrid,
        })
          .setLngLat(target)
          .addTo(map);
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
          token.freeCoords = clampLngLat(p.lng, p.lat);
          const cell = lngLatToCell(p.lng, p.lat);
          if (cell) {
            token.col = cell.col;
            token.row = cell.row;
          }
          if (token.type === "player" && token.vision > 0) {
            applyFogCircle(token.col, token.row, effVision(token), 1);
            refreshFog();
          }
          updateStandRange();
          updatePoleLighting();
          persistState();
          drawMinimap();
        });
        tokenMarkers.set(token.id, entry);
      } else if (!entry.anim) {
        entry.marker.setLngLat(target);
      }
      entry.el.classList.toggle("selected", isTokenSelected(token.id));
      entry.marker.setDraggable(!state.snapToGrid);
    }

    updateTokenVisibility();
    updateStandRange();
    renderTokenList();
    updatePoleLighting();
    drawVisionFogSoon();
  }

  function updateTokenVisibility() {
    for (const token of state.tokens) {
      const entry = tokenMarkers.get(token.id);
      if (!entry) continue;
      if (token.inCar) {
        entry.el.style.display = "none"; // dentro do carro
        continue;
      }
      const visible = isTokenVisibleToPlayers(token);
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
    const sel = getSelectedToken();
    if (sel && state.viewMode === "player" && !isTokenVisibleToPlayers(sel)) {
      state.selectedTokenId = null;
      updateStandRange();
      renderTokenList();
    }
  }

  function selectToken(id, additive = false) {
    const token = state.tokens.find((t) => t.id === id);
    if (!token) return;
    if (state.viewMode === "player" && !isTokenVisibleToPlayers(token)) return;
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
    if (state.selectedTokenId && selectedCar()) selectObject(null);
    refreshTokenSelectionUI();
  }

  function deselectToken() {
    state.selectedTokenId = null;
    state.selectedTokenIds = [];
    refreshTokenSelectionUI();
    setStatus("Nenhum token selecionado — navegação livre.");
  }

  function pushHistory(action) {
    state.history.push(action);
    if (state.history.length > 20) state.history.shift();
    state.redo = [];
    updateHistoryButtons();
  }
  function updateHistoryButtons() {
    if ($("btn-undo")) $("btn-undo").disabled = !state.history.length;
    if ($("btn-redo")) $("btn-redo").disabled = !state.redo.length;
  }
  function applyMoveAction(action, reverse) {
    for (const a of action.group || [action]) {
      const token = state.tokens.find((t) => t.id === a.id);
      if (!token) continue;
      const pos = reverse ? a.from : a.to;
      token.col = pos.col;
      token.row = pos.row;
      token.freeCoords = null;
    }
    syncTokenMarkers();
    refreshFog();
    persistState();
  }
  function undoMove() {
    const a = state.history.pop();
    if (!a) return;
    applyMoveAction(a, true);
    state.redo.push(a);
    updateHistoryButtons();
  }
  function redoMove() {
    const a = state.redo.pop();
    if (!a) return;
    applyMoveAction(a, false);
    state.history.push(a);
    updateHistoryButtons();
  }

  function updateStandRange(customLngLat = null) {
    if (!mapLoaded) return;
    const src = map.getSource("stand-range-source");
    if (!src) return;
    const token = getSelectedToken();
    if (
      !token ||
      token.inCar ||
      (state.viewMode === "player" && !isTokenVisibleToPlayers(token))
    ) {
      src.setData(EMPTY_FC);
      return;
    }
    // acompanha a posição real do token (livre ou no centro do quadrado)
    const [lng, lat] = customLngLat || tokenPosition(token);
    src.setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: circlePolygon(lng, lat, token.range, 64),
          },
        },
      ],
    });
    map.setPaintProperty("stand-range-fill", "fill-color", token.color);
    map.setPaintProperty("stand-range-outline", "line-color", token.color);
  }

  function moveTokenToCell(token, targetCol, targetRow, opts = {}) {
    const c = clampCell(targetCol, targetRow);
    if (token.col === c.col && token.row === c.row) return null;

    const dx = c.col - token.col;
    const dy = c.row - token.row;
    const squares = Math.max(Math.abs(dx), Math.abs(dy));
    const meters = Math.round(Math.hypot(dx, dy) * CELL_METERS);
    const from = tokenPosition(token);
    const to = cellToCenter(c.col, c.row);
    const action = {
      id: token.id,
      from: { col: token.col, row: token.row },
      to: { col: c.col, row: c.row },
    };
    if (!opts.noHistory) pushHistory(action);

    token.col = c.col;
    token.row = c.row;
    token.freeCoords = null;

    if (token.type === "player" && token.vision > 0) {
      applyFogCircle(token.col, token.row, effVision(token), 1);
      refreshFog();
    } else {
      updateTokenVisibility();
    }

    const entry = tokenMarkers.get(token.id);
    if (entry) {
      if (entry.anim) cancelAnimationFrame(entry.anim);
      const start = performance.now();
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
        if (t < 1) entry.anim = requestAnimationFrame(step);
        else {
          entry.anim = null;
          entry.marker.setLngLat(to);
          if (token.id === state.selectedTokenId) updateStandRange(to);
        }
      };
      entry.anim = requestAnimationFrame(step);
    }

    clearHoverHelpers();
    updatePoleLighting();
    persistState();
    renderTokenList();
    if (!opts.quiet) {
      const msg = `${token.name} andou ${squares} quad. (${meters} m)`;
      setStatus(msg);
      showToast(msg);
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
    persistState();
    showToast(`Token "${removed.name}" removido.`, "warn");
  }

  function focusToken(id) {
    const t = state.tokens.find((x) => x.id === id);
    if (!t || !map) return;
    selectToken(id);
    map.flyTo({
      center: tokenPosition(t),
      zoom: Math.max(map.getZoom(), 18.5),
      pitch: 58,
      duration: 800,
    });
  }

  // ---------- Diálogo de token ----------
  function setTokenPreview(src) {
    const box = $("tk-preview");
    box.textContent = "";
    if (src) {
      const img = document.createElement("img");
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
    tokenDraft = {
      id: token ? token.id : null,
      image: token ? token.image : "",
    };
    $("token-dlg-title").textContent = token ? "Editar token" : "Novo token";
    $("btn-token-save").textContent = token ? "Salvar" : "Criar token";
    $("tk-name").value = token ? token.name : "";
    $("tk-stand").value = token ? token.stand : "";
    $("tk-type").value = token ? token.type : "player";
    $("tk-size").value = token ? token.size : "M";
    $("tk-color").value = token ? token.color : "#8f63d9";
    $("tk-range").value = token ? token.range : 50;
    $("tk-vision").value = token ? token.vision : 3;
    $("tk-initiative").checked = token ? token.initiative !== false : true;
    $("tk-url").value =
      token && /^https?:/i.test(token.image) ? token.image : "";
    $("tk-file").value = "";
    setTokenPreview(tokenDraft.image);
    $("dlg-token").showModal();
    $("tk-name").focus();
  }

  function fileToDataURL(file, maxSide = 320) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Falha ao ler o arquivo"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Imagem inválida"));
        img.onload = () => {
          const k = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * k));
          const h = Math.max(1, Math.round(img.height * k));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/png"));
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  function saveTokenFromForm() {
    const name = $("tk-name").value.trim();
    if (!name) return;
    const type = $("tk-type").value === "enemy" ? "enemy" : "player";
    const data = {
      name,
      stand: $("tk-stand").value.trim(),
      type,
      size: SIZE_METERS[$("tk-size").value] ? $("tk-size").value : "M",
      color: $("tk-color").value || "#8f63d9",
      range: clamp(Number($("tk-range").value) || 50, 1, 2000),
      vision: clamp(Number($("tk-vision").value) || 0, 0, 15),
      initiative: $("tk-initiative").checked,
      image: validImage(tokenDraft.image) ? tokenDraft.image : "",
    };

    let token;
    if (tokenDraft.id) {
      token = state.tokens.find((t) => t.id === tokenDraft.id);
      if (!token) return;
      Object.assign(token, data);
    } else {
      const center = map
        ? map.getCenter()
        : { lng: INITIAL_VIEW.center[0], lat: INITIAL_VIEW.center[1] };
      const cell = lngLatToCell(center.lng, center.lat) || {
        col: Math.floor(GRID_COLS / 2),
        row: Math.floor(GRID_ROWS / 2),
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

    if (token.type === "player" && token.vision > 0)
      applyFogCircle(token.col, token.row, effVision(token), 1);
    $("dlg-token").close();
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
    if (!$("initiative-tracker").hidden) renderInitiative();
    persistState();
    showToast(
      tokenDraft.id
        ? `"${token.name}" atualizado.`
        : `"${token.name}" adicionado ao centro da tela.`,
      "ok",
    );
  }

  // ==========================================================================
  // 8. PINS EDITÁVEIS
  // ==========================================================================
  function buildPinMarkers() {
    for (const { marker } of pinMarkers.values()) marker.remove();
    pinMarkers.clear();
    if (!map) return;

    for (const pin of state.pins) {
      const el = document.createElement("div");
      el.className = "pin";
      el.style.setProperty("--pc", pin.color);
      el.title = pin.desc || pin.name;
      el.innerHTML = ic(pin.icon);
      const label = document.createElement("span");
      label.textContent = pin.name;
      el.appendChild(label);

      el.addEventListener("click", (e) => {
        e.stopPropagation();
        lastMarkerClickTime = performance.now();
        if (state.placing) return;
        if (state.viewMode === "gm") openPinDialog(pin);
        else showToast(pin.desc ? `${pin.name}: ${pin.desc}` : pin.name);
      });

      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat(pin.coords)
        .addTo(map);
      pinMarkers.set(pin.id, { marker, el });
    }
    updatePinVisibility();
  }

  function updatePinVisibility() {
    for (const pin of state.pins) {
      const entry = pinMarkers.get(pin.id);
      if (!entry) continue;
      let visible = state.showPins;
      if (visible && state.viewMode === "player") {
        const cell = lngLatToCell(pin.coords[0], pin.coords[1]);
        visible = !pin.gmOnly && !!cell && isCellExplored(cell.col, cell.row);
      }
      entry.el.style.display = visible ? "flex" : "none";
    }
  }

  function renderPinList() {
    const box = $("pin-list");
    $("pin-count").textContent = state.pins.length
      ? String(state.pins.length)
      : "";
    if (!state.pins.length) {
      box.innerHTML =
        '<div class="empty">Nenhum pin. Crie o primeiro acima.</div>';
      return;
    }
    box.innerHTML = state.pins
      .map(
        (p) => `
      <div class="item" data-pin="${escapeHTML(p.id)}" style="--c:${p.color}">
        <div class="avatar pin-av">${ic(p.icon)}</div>
        <div class="meta">
          <div class="name">${escapeHTML(p.name)}${p.gmOnly ? '<span class="tag">Mestre</span>' : ""}</div>
          <div class="sub">${escapeHTML(p.desc || "Sem descrição")}</div>
        </div>
        <div class="acts">
          <button type="button" data-act="focus" title="Ir até o pin" aria-label="Ir até o pin">${ic("target")}</button>
          <button type="button" data-act="edit" title="Editar pin" aria-label="Editar pin">${ic("edit")}</button>
        </div>
      </div>`,
      )
      .join("");
  }

  function renderIconPicker() {
    $("pn-icons").innerHTML = ICON_CHOICES.map(
      (name) => `
      <label title="${name}">
        <input type="radio" name="pn-icon" value="${name}" />
        <span class="opt">${ic(name)}</span>
      </label>`,
    ).join("");
  }

  function fillPinForm() {
    $("pin-dlg-title").textContent = pinDraft.id ? "Editar pin" : "Novo pin";
    $("pn-name").value = pinDraft.name;
    $("pn-desc").value = pinDraft.desc;
    $("pn-color").value = pinDraft.color;
    $("pn-gm").checked = pinDraft.gmOnly;
    const radio = document.querySelector(
      `input[name="pn-icon"][value="${pinDraft.icon}"]`,
    );
    if (radio) radio.checked = true;
    $("btn-pin-delete").hidden = !pinDraft.id;
  }

  function readPinForm() {
    const chosen = document.querySelector('input[name="pn-icon"]:checked');
    pinDraft.name = $("pn-name").value.trim() || "Pin";
    pinDraft.desc = $("pn-desc").value.trim();
    pinDraft.color = $("pn-color").value || "#d9ab3a";
    pinDraft.gmOnly = $("pn-gm").checked;
    pinDraft.icon = chosen ? chosen.value : "pin";
  }

  function openPinDialog(pin = null) {
    if (pin) {
      pinDraft = {
        id: pin.id,
        name: pin.name,
        desc: pin.desc,
        icon: pin.icon,
        color: pin.color,
        coords: [...pin.coords],
        gmOnly: pin.gmOnly,
      };
    } else {
      const c = map
        ? map.getCenter()
        : { lng: INITIAL_VIEW.center[0], lat: INITIAL_VIEW.center[1] };
      pinDraft = {
        id: null,
        name: "",
        desc: "",
        icon: "pin",
        color: "#d9ab3a",
        coords: clampLngLat(c.lng, c.lat),
        gmOnly: false,
      };
    }
    fillPinForm();
    $("dlg-pin").showModal();
    $("pn-name").focus();
  }

  function savePinFromForm() {
    readPinForm();
    if (pinDraft.id) {
      const pin = state.pins.find((p) => p.id === pinDraft.id);
      if (pin)
        Object.assign(pin, {
          name: pinDraft.name,
          desc: pinDraft.desc,
          icon: pinDraft.icon,
          color: pinDraft.color,
          coords: pinDraft.coords,
          gmOnly: pinDraft.gmOnly,
        });
    } else {
      state.pins.push({ ...pinDraft, id: `pin-${Date.now().toString(36)}` });
    }
    $("dlg-pin").close();
    buildPinMarkers();
    renderPinList();
    persistState();
    showToast(`Pin "${pinDraft.name}" salvo.`, "ok");
  }

  function deletePinFromForm() {
    const pin = state.pins.find((p) => p.id === pinDraft.id);
    if (!pin) return;
    $("dlg-pin").close();
    openConfirm({
      title: "Excluir pin",
      message: `Remover "${pin.name}" do mapa?`,
      confirmText: "Excluir",
      onConfirm: () => {
        state.pins = state.pins.filter((p) => p.id !== pin.id);
        buildPinMarkers();
        renderPinList();
        persistState();
        showToast(`Pin "${pin.name}" removido.`, "warn");
      },
    });
  }

  function startPlacing() {
    readPinForm();
    $("dlg-pin").close();
    state.placing = true;
    $("map").classList.add("cursor-place");
    $("placing-text").textContent =
      `Clique no mapa para posicionar "${pinDraft.name}".`;
    $("placing-banner").hidden = false;
    clearHoverHelpers();
  }

  function endPlacing(coords) {
    state.placing = false;
    $("map").classList.remove("cursor-place");
    $("placing-banner").hidden = true;
    if (coords) pinDraft.coords = clampLngLat(coords.lng, coords.lat);
    fillPinForm();
    $("dlg-pin").showModal();
  }

  // ==========================================================================
  // 9. HOVER, MEDIÇÃO E CLIQUE NO MAPA
  // ==========================================================================
  function renderInitiative() {
    const box = $("initiative-list"),
      prior = new Map(state.initiative.map((i) => [i.id, i]));
    state.initiative = state.tokens
      .filter((t) => t.initiative !== false)
      .map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        score: prior.get(t.id)?.score || 0,
      }));
    state.initiative.sort((a, b) => b.score - a.score);
    state.initiativeTurn = Math.min(
      state.initiativeTurn,
      Math.max(0, state.initiative.length - 1),
    );
    box.innerHTML = state.initiative.length
      ? state.initiative
          .map(
            (x, i) =>
              `<div class="initiative-item ${i === state.initiativeTurn ? "active" : ""}" style="--c:${x.color}"><span>${escapeHTML(x.name)}</span><input data-init-score="${escapeHTML(x.id)}" type="number" value="${Number(x.score) || 0}" /></div>`,
          )
          .join("")
      : '<p class="hint">Marque “Adicionar ao rastreador” em um token.</p>';
  }
  /** Seleciona (e leva a câmera até) o token de quem joga agora. */
  function selectInitiativeToken() {
    const cur = state.initiative[state.initiativeTurn];
    if (!cur) return;
    const token = state.tokens.find((t) => t.id === cur.id);
    if (!token) return;
    selectToken(token.id);
    if (mapLoaded && getSelectedToken() && getSelectedToken().id === token.id)
      map.easeTo({ center: tokenPosition(token), duration: 600 });
    setStatus(`Turno de ${token.name}.`);
  }
  function toggleTracker(show) {
    $("initiative-tracker").hidden = !show;
    if (show) renderInitiative();
  }
  function applyMapLight() {
    if (!mapLoaded) return;
    const p = {
      day: { position: [1.5, 90, 80], intensity: 0.55 },
      dusk: { position: [1.15, 210, 30], intensity: 0.3 },
      night: { position: [1.5, 40, 15], intensity: 0.09 },
    }[state.lightPreset];
    try {
      map.setLight({
        anchor: "viewport",
        position: p.position,
        intensity: state.shadows ? p.intensity : 0.16,
      });
      for (const layer of map.getStyle().layers || []) {
        if (layer.type === "symbol")
          map.setLayoutProperty(
            layer.id,
            "visibility",
            state.showMapLabels ? "visible" : "none",
          );
        if (layer.type === "background")
          map.setPaintProperty(
            layer.id,
            "background-color",
            state.lightPreset === "night"
              ? "#080714"
              : state.lightPreset === "dusk"
                ? "#241c31"
                : GROUND_BG_DAY,
          );
      }
    } catch (_) {}
    $("map").classList.toggle("map-night", state.lightPreset === "night");
    $("map").classList.toggle("map-dusk", state.lightPreset === "dusk");
    updateGlowOpacity();
  }
  // ---------- Ventania ----------
  // Cada árvore balança no seu próprio ritmo; os vértices (arestas) das copas
  // também ondulam um pouco. O tronco fica parado.
  let windModel = null,
    windWasOn = false;

  function buildWindModel(trees) {
    const make = (fc) => {
      const items = [];
      const features = fc.features.map((f) => {
        const ring = f.geometry.coordinates[0];
        const n = ring.length - 1;
        let cx = 0,
          cy = 0;
        for (let k = 0; k < n; k++) {
          cx += ring[k][0];
          cy += ring[k][1];
        }
        cx /= n;
        cy /= n;
        const work = ring.map((p) => [p[0], p[1]]);
        items.push({
          base: ring.map((p) => [p[0], p[1]]),
          work,
          cx,
          cy,
          n,
          phase: Math.abs(cx * 1e5 * 0.37 + cy * 1e5 * 0.71) % (Math.PI * 2),
        });
        return {
          type: "Feature",
          properties: f.properties,
          geometry: { type: "Polygon", coordinates: [work] },
        };
      });
      return { fc: { type: "FeatureCollection", features }, items };
    };
    windModel = { lower: make(trees.lower), upper: make(trees.upper) };
  }

  function applyWind(t, still) {
    const amp = { lower: 0.9, upper: 1.8 }; // metros de deslocamento
    const wx = Math.cos(0.5),
      wy = Math.sin(0.5); // direção do vento
    for (const key of ["lower", "upper"]) {
      const layer = windModel[key];
      for (const it of layer.items) {
        const gust = 0.55 + 0.45 * Math.sin(t * 0.6 + it.cx * 4000 + it.cy * 3000);
        const sway = 0.6 * Math.sin(t * 1.9 + it.phase) + 0.4 * Math.sin(t * 3.1 + it.phase * 1.7);
        const lean = still ? 0 : amp[key] * gust * (0.5 + 0.5 * sway);
        const side = still ? 0 : amp[key] * gust * 0.18 * Math.sin(t * 1.3 + it.phase);
        for (let k = 0; k <= it.n; k++) {
          const kk = k === it.n ? 0 : k; // o último ponto repete o primeiro
          const bx = it.base[kk][0],
            by = it.base[kk][1];
          // ondulação de cada aresta, saindo do centro da copa
          const rx = (bx - it.cx) * METERS_PER_DEG_LON,
            ry = (by - it.cy) * METERS_PER_DEG_LAT;
          const rl = Math.hypot(rx, ry) || 1;
          const fl = still ? 0 : 0.3 * gust * Math.sin(t * 4.2 + it.phase + kk * 1.3);
          const mx = lean * wx - side * wy + (fl * rx) / rl;
          const my = lean * wy + side * wx + (fl * ry) / rl;
          it.work[k][0] = bx + mx / METERS_PER_DEG_LON;
          it.work[k][1] = by + my / METERS_PER_DEG_LAT;
        }
      }
    }
    const lo = map.getSource("trees-lower-src"),
      up = map.getSource("trees-upper-src");
    if (lo) lo.setData(windModel.lower.fc);
    if (up) up.setData(windModel.upper.fc);
  }

  function swayTrees() {
    if (!mapLoaded) return;
    swayProps();
    if (!windModel) return;
    if (!state.wind || !state.showTrees) {
      if (windWasOn) {
        windWasOn = false;
        applyWind(0, true); // devolve as copas à posição original
      }
      return;
    }
    windWasOn = true;
    applyWind(performance.now() / 1000, false);
  }

  function drawMinimap() {
    const c = $("minimap"),
      x = c.getContext("2d"),
      w = c.width,
      h = c.height;
    x.fillStyle = "#110b1c";
    x.fillRect(0, 0, w, h);
    x.fillStyle = "#382b53";
    for (let r = 0; r < GRID_ROWS; r += 6)
      for (let q = 0; q < GRID_COLS; q += 6)
        if (state.explored[cellIndex(q, r)])
          x.fillRect(
            (q / GRID_COLS) * w,
            (r / GRID_ROWS) * h,
            (7 / GRID_COLS) * w,
            (7 / GRID_ROWS) * h,
          );
    state.tokens.forEach((t) => {
      x.fillStyle = t.color;
      x.beginPath();
      x.arc((t.col / GRID_COLS) * w, (t.row / GRID_ROWS) * h, 3, 0, 7);
      x.fill();
    });
    if (map) {
      let b = map.getBounds(),
        a = lngLatToCell(b.getWest(), b.getSouth()),
        z = lngLatToCell(b.getEast(), b.getNorth());
      if (a && z) {
        x.strokeStyle = "#d9ab3a";
        x.strokeRect(
          (a.col / GRID_COLS) * w,
          (a.row / GRID_ROWS) * h,
          ((z.col - a.col) / GRID_COLS) * w,
          ((z.row - a.row) / GRID_ROWS) * h,
        );
      }
    }
  }

  function clearHoverHelpers() {
    $("measure-tooltip").hidden = true;
    setObjHover(null);
    if (!mapLoaded) return;
    const h = map.getSource("hover-cell-source");
    const m = map.getSource("measure-line-source");
    if (h) h.setData(EMPTY_FC);
    if (m) m.setData(EMPTY_FC);
  }

  function showTooltip(text, x, y) {
    const tip = $("measure-tooltip");
    tip.textContent = text;
    tip.style.left = `${x + 14}px`;
    tip.style.top = `${y - 14}px`;
    tip.hidden = false;
  }

  function handleMouseMove(e) {
    if (!mapLoaded || state.placing) return;
    if (updateBoxSelect(e)) return;
    if (updateDraw(e)) return;
    if (state.drawMode && !measureStart) {
      updateBuildHover(e);
      return;
    }
    const cell = lngLatToCell(e.lngLat.lng, e.lngLat.lat);
    if (!cell) {
      clearHoverHelpers();
      return;
    }

    const hoverSrc = map.getSource("hover-cell-source");
    const measureSrc = map.getSource("measure-line-source");
    const { clientX, clientY } = e.originalEvent;

    if (measureStart) {
      const dx = cell.col - measureStart.col,
        dy = cell.row - measureStart.row,
        squares = Math.max(Math.abs(dx), Math.abs(dy)),
        meters = Math.round(Math.hypot(dx, dy) * CELL_METERS);
      measureSrc.setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: [
                cellToCenter(measureStart.col, measureStart.row),
                cellToCenter(cell.col, cell.row),
              ],
            },
          },
        ],
      });
      showTooltip(`${squares} quad. · ${meters} m`, clientX, clientY);
      return;
    }

    if (state.activeTool === "reveal" || state.activeTool === "hide") {
      const r = state.brushRadius;
      const rSq = (r + 0.35) * (r + 0.35);
      const features = [];
      for (
        let row = Math.max(0, cell.row - r);
        row <= Math.min(GRID_ROWS - 1, cell.row + r);
        row++
      ) {
        for (
          let col = Math.max(0, cell.col - r);
          col <= Math.min(GRID_COLS - 1, cell.col + r);
          col++
        ) {
          const dx = col - cell.col,
            dy = row - cell.row;
          if (dx * dx + dy * dy <= rSq) features.push(cellPolygon(col, row));
        }
      }
      const color = state.activeTool === "reveal" ? "#22d3ee" : "#a78bfa";
      map.setPaintProperty("hover-cell-fill", "fill-color", color);
      map.setPaintProperty("hover-cell-outline", "line-color", color);
      hoverSrc.setData({ type: "FeatureCollection", features });
      measureSrc.setData(EMPTY_FC);
      showTooltip(
        `${state.activeTool === "reveal" ? "Revelar" : "Cobrir"} · raio ${r} quad. (${r * CELL_METERS} m)`,
        clientX,
        clientY,
      );
      return;
    }

    const token = getSelectedToken();
    if (!token) {
      clearHoverHelpers();
      return;
    }

    if (!state.snapToGrid) {
      const from = tokenPosition(token),
        dx = (e.lngLat.lng - from[0]) * METERS_PER_DEG_LON,
        dy = (e.lngLat.lat - from[1]) * METERS_PER_DEG_LAT,
        meters = Math.round(Math.hypot(dx, dy));
      hoverSrc.setData(EMPTY_FC);
      measureSrc.setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: [from, [e.lngLat.lng, e.lngLat.lat]],
            },
          },
        ],
      });
      showTooltip(
        `${meters} m${meters <= token.range ? " · dentro do alcance" : ""}`,
        clientX,
        clientY,
      );
      return;
    }

    map.setPaintProperty("hover-cell-fill", "fill-color", "#d9ab3a");
    map.setPaintProperty("hover-cell-outline", "line-color", "#d9ab3a");
    hoverSrc.setData({
      type: "FeatureCollection",
      features: [cellPolygon(cell.col, cell.row)],
    });

    const dx = cell.col - token.col;
    const dy = cell.row - token.row;
    const squares = Math.max(Math.abs(dx), Math.abs(dy));
    const meters = Math.round(Math.hypot(dx, dy) * CELL_METERS);

    if (squares > 0) {
      measureSrc.setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: [
                cellToCenter(token.col, token.row),
                cellToCenter(cell.col, cell.row),
              ],
            },
          },
        ],
      });
      showTooltip(
        `${squares} quad. · ${meters} m${meters <= token.range ? " · dentro do alcance" : ""}`,
        clientX,
        clientY,
      );
    } else {
      measureSrc.setData(EMPTY_FC);
      $("measure-tooltip").hidden = true;
    }
  }

  function handleMapClick(e) {
    if (performance.now() < suppressMapClick) return;
    if (performance.now() - lastMarkerClickTime < 140) return;
    if (state.drawMode && !state.placing) {
      handleBuildClick(e);
      return;
    }

    if (state.placing) {
      endPlacing(e.lngLat);
      return;
    }

    const cell = lngLatToCell(e.lngLat.lng, e.lngLat.lat);
    if (!cell) return;

    if (state.activeTool === "reveal" || state.activeTool === "hide") {
      if (
        applyFogCircle(
          cell.col,
          cell.row,
          state.brushRadius,
          state.activeTool === "reveal" ? 1 : 0,
        )
      ) {
        refreshFog();
        persistState();
      }
      return;
    }

    // clicou num carro: embarca os tokens selecionados (ou seleciona o carro para dirigir)
    const car = pickCar(e.point, e.lngLat);
    if (car) {
      onCarClicked(car);
      return;
    }
    const sel = getSelectedTokens();
    if (!sel.length) {
      if (selectedCar()) {
        selectObject(null);
        return;
      }
      showToast("Selecione um token primeiro.", "warn");
      return;
    }
    moveSelectedTokensTo(sel, cell, e.lngLat);
  }

  function beginMeasure(e) {
    if (beginBoxSelect(e)) return;
    if (beginDraw(e)) return;
    if (!e.originalEvent.altKey || state.placing) return;
    const c = lngLatToCell(e.lngLat.lng, e.lngLat.lat);
    if (c) {
      measureStart = c;
      map.dragPan.disable();
    }
  }
  function finishMeasure(e) {
    if (finishBoxSelect()) {
      suppressMapClick = performance.now() + 250;
      return;
    }
    if (finishDraw(e)) {
      suppressMapClick = performance.now() + 250;
      return;
    }
    if (!measureStart) return;
    measureStart = null;
    suppressMapClick = performance.now() + 250;
    map.dragPan.enable();
    clearHoverHelpers();
  }

  // ==========================================================================
  // 10. MAPA 3D
  // ==========================================================================
  function updateScaleVars() {
    if (!map) return;
    // Metros por pixel (tiles de 512 px) na latitude do centro.
    const mpp =
      (78271.517 * Math.cos((map.getCenter().lat * Math.PI) / 180)) /
      Math.pow(2, map.getZoom());
    const ppm = 1 / mpp;
    const el = $("map");
    el.style.setProperty("--ppm", ppm.toFixed(4));
    el.classList.toggle("zoomed-out", ppm < 6); // abaixo disso um token de 5 m tem < 30 px
  }

  function initMap() {
    const padded = [
      [BOUNDS.west - 0.005, BOUNDS.south - 0.005],
      [BOUNDS.east + 0.005, BOUNDS.north + 0.005],
    ];

    map = new maplibregl.Map({
      container: "map",
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: INITIAL_VIEW.center,
      zoom: INITIAL_VIEW.zoom,
      pitch: INITIAL_VIEW.pitch,
      bearing: INITIAL_VIEW.bearing,
      minZoom: 13.4,
      maxZoom: 22,
      maxPitch: 70,
      maxBounds: padded,
      antialias: true,
      // no mestre limita a resolução a 1,5x (telas retina com 2x-3x pesam muito); na aba dos jogadores mantém a nítida
      ...(PLAYERS_MODE ? {} : { pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5) }),
      boxZoom: false, // Shift + arrastar passa a selecionar vários tokens
      interactive: !PLAYERS_MODE, // aba dos jogadores: a câmera é do mestre
      preserveDrawingBuffer: PLAYERS_MODE, // permite o "print" do celular
    });

    if (!PLAYERS_MODE)
      map.addControl(
        new maplibregl.NavigationControl({ visualizePitch: true }),
        "top-right",
      );
    if (!PLAYERS_MODE)
      map.addControl(
        new maplibregl.ScaleControl({ unit: "metric", maxWidth: 120 }),
        "bottom-right",
      );

    map.on("zoom", updateScaleVars);
    map.on("move", () => {
      positionGizmo();
      positionWheel();
    });
    map.on("move", () => {
      updateScaleVars();
      drawMinimap();
    });
    map.on("move", () => {
      if (state.camControl && !PLAYERS_MODE) onControlledMove();
    });
    map.on("pitch", () => {
      const p = Math.round(map.getPitch());
      $("rng-pitch").value = p;
      $("out-pitch").textContent = `${p}°`;
    });

    map.on("load", () => {
      mapLoaded = true;
      enhanceBuildings();
      stylizeGround();

      // Grid de 15 m: some de longe para não virar uma massa de linhas
      map.addSource("grid-source", {
        type: "geojson",
        data: gridLinesGeoJSON(),
      });
      map.addLayer({
        id: "grid-lines",
        type: "line",
        source: "grid-source",
        layout: { visibility: state.showGrid ? "visible" : "none" },
        paint: {
          "line-color": "#c4a6f5",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            15,
            0.4,
            18,
            0.9,
            21,
            1.6,
          ],
          "line-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            14.5,
            0,
            16,
            0.22,
            18,
            0.4,
          ],
        },
      });

      map.addSource("stand-range-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "stand-range-fill",
        type: "fill",
        source: "stand-range-source",
        paint: { "fill-color": "#8f63d9", "fill-opacity": 0.2 },
      });
      map.addLayer({
        id: "stand-range-outline",
        type: "line",
        source: "stand-range-source",
        paint: {
          "line-color": "#8f63d9",
          "line-width": 2.5,
          "line-opacity": 0.9,
        },
      });

      map.addSource("hover-cell-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "hover-cell-fill",
        type: "fill",
        source: "hover-cell-source",
        paint: { "fill-color": "#d9ab3a", "fill-opacity": 0.28 },
      });
      map.addLayer({
        id: "hover-cell-outline",
        type: "line",
        source: "hover-cell-source",
        paint: {
          "line-color": "#d9ab3a",
          "line-width": 2,
          "line-opacity": 0.9,
        },
      });

      map.addSource("measure-line-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "measure-line",
        type: "line",
        source: "measure-line-source",
        paint: {
          "line-color": "#d9ab3a",
          "line-width": 3,
          "line-dasharray": [2, 2],
          "line-opacity": 0.95,
        },
      });

      map.addSource("drawings-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "drawings-3d",
        type: "fill-extrusion",
        source: "drawings-source",
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-opacity": 1, // cor sólida (sem transparência); sem linha de contorno
        },
      });

      // Postes e rochas (opacos) + luz dos postes
      map.addSource("glow-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer(
        {
          id: "pole-glow",
          type: "fill",
          source: "glow-source",
          paint: { "fill-color": "#ffd27a", "fill-opacity": ["*", ["get", "o"], 1] },
        },
        "drawings-3d",
      );
      // feixe dos faróis (só visual, no chão)
      map.addSource("beams-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer(
        {
          id: "beam-glow",
          type: "fill",
          source: "beams-source",
          paint: { "fill-color": "#fff1b8", "fill-opacity": ["*", ["get", "o"], 1] },
        },
        "drawings-3d",
      );
      map.addSource("props-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "props-3d",
        type: "fill-extrusion",
        source: "props-source",
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-opacity": 1, // opaco: o MapLibre desenha 2x quando a opacidade é < 1
        },
      });
      // copas, folhas de palmeira e mato (balançam com a ventania: fonte própria para não reenviar tudo)
      map.addSource("sway-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "sway-3d",
        type: "fill-extrusion",
        source: "sway-source",
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-opacity": 1,
        },
      });
      // estruturas com transparência ajustada pelo mestre (opacidade não é por feição: 1 camada por nível)
      map.addSource("ghost-source", { type: "geojson", data: EMPTY_FC });
      GHOST_TIERS.forEach((a) =>
        map.addLayer({
          id: `ghost-${a}`,
          type: "fill-extrusion",
          source: "ghost-source",
          filter: ["==", ["get", "tier"], a],
          paint: {
            "fill-extrusion-color": ["get", "color"],
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": 1 - a / 100,
          },
        }),
      );
      // chamas da fogueira
      map.addSource("fire-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "fire-3d",
        type: "fill-extrusion",
        source: "fire-source",
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-opacity": 1,
          "fill-extrusion-vertical-gradient": false,
        },
      });
      map.addSource("lamps-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "lamps-3d",
        type: "fill-extrusion",
        source: "lamps-source",
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-opacity": 1,
          "fill-extrusion-vertical-gradient": false,
        },
      });

      // Carros e fumaça
      map.addSource("cars-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "cars-3d",
        type: "fill-extrusion",
        source: "cars-source",
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-opacity": 1,
        },
      });
      map.addSource("smoke-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "smoke-3d",
        type: "fill-extrusion",
        source: "smoke-source",
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-opacity": 0.5,
          "fill-extrusion-vertical-gradient": false,
        },
      });

      // Árvores
      const trees = generateTrees();
      treesData = trees;
      treesWindOrigin = structuredClone(trees);
      buildWindModel(trees);
      const vis = state.showTrees ? "visible" : "none";
      map.addSource("trees-trunks-src", {
        type: "geojson",
        data: trees.trunks,
      });
      map.addSource("trees-lower-src", { type: "geojson", data: trees.lower });
      map.addSource("trees-upper-src", { type: "geojson", data: trees.upper });
      const treeLayer = (id, src, opacity) =>
        map.addLayer({
          id,
          type: "fill-extrusion",
          source: src,
          layout: { visibility: vis },
          paint: {
            "fill-extrusion-color": ["get", "color"],
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": opacity,
          },
        });
      treeLayer("trees-trunks", "trees-trunks-src", 1);
      treeLayer("trees-canopy-lower", "trees-lower-src", 1);
      treeLayer("trees-canopy-upper", "trees-upper-src", 1);

      // Névoa: mais alta (60 m), mais escura e sem gradiente vertical
      map.addSource("fog-source", { type: "geojson", data: fogGeoJSON() });
      map.addLayer({
        id: "fog-layer",
        type: "fill-extrusion",
        source: "fog-source",
        paint: {
          "fill-extrusion-color": "#0a0514",
          "fill-extrusion-base": 0,
          "fill-extrusion-height": 60,
          "fill-extrusion-opacity": state.viewMode === "gm" ? 0.48 : 0.99,
          "fill-extrusion-vertical-gradient": false,
        },
      });

      addVisionFogLayers();

      map.addSource("world-mask-source", {
        type: "geojson",
        data: worldMaskGeoJSON(),
      });
      map.addLayer({
        id: "world-mask-fill",
        type: "fill",
        source: "world-mask-source",
        paint: { "fill-color": "#07040f", "fill-opacity": 0.96 },
      });

      map.addSource("board-frame-source", {
        type: "geojson",
        data: boardFrameGeoJSON(),
      });
      map.addLayer({
        id: "board-frame-glow",
        type: "line",
        source: "board-frame-source",
        paint: {
          "line-color": "#8f63d9",
          "line-width": 8,
          "line-blur": 6,
          "line-opacity": 0.7,
        },
      });
      map.addLayer({
        id: "board-frame-line",
        type: "line",
        source: "board-frame-source",
        paint: {
          "line-color": "#d9ab3a",
          "line-width": 2,
          "line-opacity": 0.95,
        },
      });

      // Contorno da estrutura selecionada e destaque ao passar o mouse
      map.addSource("selected-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "selected-outline",
        type: "line",
        source: "selected-source",
        paint: { "line-color": "#22d3ee", "line-width": 3, "line-opacity": 0.95 },
      });
      map.addSource("obj-hover-source", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "obj-hover-line",
        type: "line",
        source: "obj-hover-source",
        paint: { "line-color": "#a78bfa", "line-width": 3, "line-opacity": 0.95 },
      });

      buildPinMarkers();
      syncTokenMarkers();
      updateExploredBadge();
      updateScaleVars();
      applyMapLight();
      drawMinimap();
      refreshDrawings();
      refreshSelectionOutline();
      updatePoleLighting();
      syncCarBadges();
      updatePcamMarker();
      drawVisionFogSoon();
      if (PLAYERS_MODE && !playersGotFirst && state.camMode === "free") map.jumpTo(camToJump(state.playerCam));
    });

    if (PLAYERS_MODE) return; // aba dos jogadores: sem nenhuma interação com o mapa
    map.on("mousemove", handleMouseMove);
    map.on("mouseout", clearHoverHelpers);
    map.on("click", handleMapClick);
    map.on("mousedown", beginMeasure);
    map.on("mouseup", finishMeasure);
    map.on("contextmenu", (e) => {
      e.preventDefault();
      deselectToken();
    });
  }

  // ---------- visual do chão: paleta mais viva no lugar do estilo padrão (cinza/bege) ----------
  const GROUND_BG_DAY = "#ece3cc";
  // [regex do id da camada, cor de preenchimento]; a primeira que casar vale
  const GROUND_FILL = [
    [/water|ocean|lake|river|reservoir|canal|stream|pond/i, "#58b8e8"],
    [/wood|forest|tree/i, "#5fae55"],
    [/cemetery|grave/i, "#b6d79b"],
    [/pitch|golf|playground|recreation/i, "#8fd493"],
    [/grass|meadow|park|garden|greenspace|village_green|zoo|nature|reserve/i, "#a6dc74"],
    [/scrub|heath|wetland|farm|orchard|vineyard|allotment|agri/i, "#c9df8a"],
    [/sand|beach/i, "#f3e3ac"],
    [/rock|bare|quarry|glacier|ice/i, "#d6ccbc"],
    [/hospital|clinic/i, "#f6d9d6"],
    [/school|college|university|kindergarten/i, "#f2e5bc"],
    [/industrial|commercial|retail|railway/i, "#ded7e4"],
    [/residential|suburb|neighbourhood|neighborhood|landuse|urban/i, "#efe4d2"],
  ];
  const ROAD_RE = /road|bridge|tunnel|highway|motorway|trunk|primary|secondary|tertiary|street|service|path|track|rail|transit|aeroway|runway|taxiway|pedestrian/i;
  function stylizeGround() {
    try {
      const layers = map.getStyle().layers || [];
      for (const layer of layers) {
        const id = layer.id;
        if (layer.type === "fill" && !/building|mask|frame/i.test(id)) {
          const rule = GROUND_FILL.find(([re]) => re.test(id));
          if (rule) map.setPaintProperty(id, "fill-color", rule[1]);
        } else if (layer.type === "line") {
          if (/water|river|stream|canal/i.test(id) && !ROAD_RE.test(id)) map.setPaintProperty(id, "line-color", "#58b8e8");
          else if (ROAD_RE.test(id)) {
            const casing = /casing|outline|border/i.test(id);
            const big = /motorway|trunk|primary/i.test(id);
            const mid = /secondary|tertiary/i.test(id);
            const rail = /rail|transit/i.test(id);
            map.setPaintProperty(
              id,
              "line-color",
              rail ? "#b7aacb" : casing ? (big ? "#d4a95a" : "#d6c8a6") : big ? "#ffd98a" : mid ? "#fff0bf" : "#ffffff",
            );
          }
        }
      }
      addGroundPatches(layers);
    } catch (err) {
      console.warn("Estilização opcional do chão ignorada:", err);
    }
  }
  /** Manchas largas e suaves de cor (determinísticas) sobre o terreno, para quebrar a monotonia. */
  function addGroundPatches(layers) {
    const rnd = mulberry32(20260101);
    const tints = ["#c6e68a", "#7fbf62", "#e8d9a0", "#a7d99a", "#f1e6b8", "#8fcf7a"];
    const features = [];
    const { west, south, east, north } = BOUNDS;
    for (let i = 0; i < 420; i++) {
      const lng = west + rnd() * (east - west),
        lat = south + rnd() * (north - south);
      const R = 50 + rnd() * 130;
      const n = 9;
      const rot = rnd() * Math.PI;
      const ring = [];
      for (let k = 0; k < n; k++) {
        const a = rot + (k * Math.PI * 2) / n;
        const r = R * (0.65 + rnd() * 0.5);
        ring.push([lng + (Math.cos(a) * r * (0.8 + rnd() * 0.5)) / METERS_PER_DEG_LON, lat + (Math.sin(a) * r) / METERS_PER_DEG_LAT]);
      }
      ring.push(ring[0]);
      features.push({
        type: "Feature",
        properties: { c: tints[Math.floor(rnd() * tints.length)] },
        geometry: { type: "Polygon", coordinates: [ring] },
      });
    }
    // fica logo abaixo da água/estradas: tinge só o terreno
    const before = layers.find((l) => /water|waterway/i.test(l.id) || (l.type === "line" && ROAD_RE.test(l.id)));
    if (!before) return;
    map.addSource("ground-patches-source", { type: "geojson", data: fcOf(features) });
    map.addLayer(
      { id: "ground-patches", type: "fill", source: "ground-patches-source", minzoom: 13, paint: { "fill-color": ["get", "c"], "fill-opacity": 0.2, "fill-antialias": false } },
      before.id,
    );
  }

  function enhanceBuildings() {
    try {
      for (const layer of map.getStyle().layers || []) {
        if (
          layer.type === "fill-extrusion" &&
          layer.id.toLowerCase().includes("building")
        ) {
          map.setLayerZoomRange(layer.id, 13.2, 24);
          map.setPaintProperty(layer.id, "fill-extrusion-opacity", 1);
          // cor por altura: prédios baixos quentes, altos arroxeados (menos monotonia)
          map.setPaintProperty(layer.id, "fill-extrusion-color", [
            "interpolate", ["linear"], ["coalesce", ["get", "render_height"], ["get", "height"], 8],
            0, "#eadfcf", 20, "#dcc9b8", 50, "#c9b5d6", 120, "#a995d1",
          ]);
        }
      }
    } catch (err) {
      console.warn("Ajuste opcional dos prédios ignorado:", err);
    }
  }

  // ==========================================================================
  // 11. INTERFACE
  // ==========================================================================
  function setStatus(text) {
    $("status-line").textContent = text;
  }

  function showToast(message, variant = "") {
    const toast = document.createElement("div");
    toast.className = `toast ${variant}`;
    toast.textContent = message;
    $("toasts").appendChild(toast);
    setTimeout(() => {
      toast.style.transition = "opacity 0.25s";
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 260);
    }, 2800);
  }

  function renderTokenList() {
    const box = $("token-list");
    const visible = state.tokens.filter(
      (t) => state.viewMode === "gm" || isTokenVisibleToPlayers(t),
    );
    $("token-count").textContent = state.tokens.length
      ? String(state.tokens.length)
      : "";

    if (!visible.length) {
      box.innerHTML =
        '<div class="empty">Nenhum token ainda. Crie o primeiro acima.</div>';
      return;
    }

    box.innerHTML = visible
      .map((t) => {
        const hidden = t.type === "enemy" && !isCellExplored(t.col, t.row);
        const avatar = t.image
          ? `<img src="${escapeHTML(t.image)}" alt="" draggable="false" />`
          : escapeHTML(initials(t.name));
        const parts = [];
        if (t.stand) parts.push(escapeHTML(t.stand));
        parts.push(`${t.range} m`);
        parts.push(t.type === "player" ? `visão ${t.vision}` : "inimigo");
        return `
        <div class="item ${isTokenSelected(t.id) ? "selected" : ""}" data-token="${escapeHTML(t.id)}" style="--c:${t.color}">
          <div class="avatar">${avatar}</div>
          <div class="meta">
            <div class="name">${escapeHTML(t.name)}${hidden ? '<span class="tag">Na névoa</span>' : ""}${t.inCar ? '<span class="tag">No carro</span>' : ""}</div>
            <div class="sub">${parts.join(" · ")}</div>
          </div>
          <div class="acts">
            <button type="button" data-act="focus" title="Centralizar câmera" aria-label="Centralizar câmera">${ic("target")}</button>
            <button type="button" data-act="edit" title="Editar token" aria-label="Editar token">${ic("edit")}</button>
            <button type="button" data-act="delete" class="del" title="Excluir token" aria-label="Excluir token">${ic("trash")}</button>
          </div>
        </div>`;
      })
      .join("");
  }

  function applyToolUI() {
    document
      .querySelectorAll("#tool-seg button")
      .forEach((b) =>
        b.setAttribute(
          "aria-pressed",
          String(b.dataset.tool === state.activeTool),
        ),
      );
    $("brush-box").hidden = !(
      state.activeTool === "reveal" || state.activeTool === "hide"
    );
    document
      .querySelectorAll("#brush-box button")
      .forEach((b) =>
        b.setAttribute(
          "aria-pressed",
          String(Number(b.dataset.brush) === state.brushRadius),
        ),
      );
    clearHoverHelpers();
  }

  function applyViewModeUI() {
    const player = state.viewMode === "player";
    $("btn-view-mode").classList.toggle("is-player", player);
    $("view-icon").innerHTML = `<use href="#i-${player ? "eye" : "crown"}"/>`;
    $("view-label").textContent = player
      ? "Visão dos jogadores"
      : "Visão do mestre";
    if (mapLoaded && map.getLayer("fog-layer")) {
      map.setPaintProperty(
        "fog-layer",
        "fill-extrusion-opacity",
        player ? 0.99 : 0.48,
      );
    }
    updateTokenVisibility();
    updatePinVisibility();
    renderTokenList();
    applyVisionFogStrength();
    drawVisionFogSoon();
  }

  function applyLayersUI() {
    syncVisionFogUI();
    drawVisionFogSoon();
    $("chk-trees").checked = state.showTrees;
    $("chk-grid").checked = state.showGrid;
    $("chk-pins").checked = state.showPins;
    $("chk-snap-grid").checked = state.snapToGrid;
    if (mapLoaded) {
      const v = state.showTrees ? "visible" : "none";
      ["trees-trunks", "trees-canopy-lower", "trees-canopy-upper"].forEach(
        (id) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", v),
      );
      if (map.getLayer("grid-lines"))
        map.setLayoutProperty(
          "grid-lines",
          "visibility",
          state.showGrid ? "visible" : "none",
        );
    }
    updatePinVisibility();
  }

  function applySidebarUI() {
    document.body.classList.toggle("sb-open", state.sidebarOpen);
    document.body.classList.toggle("sidebar-light", state.lightSidebar);
  }

  // ---------- Confirmação ----------
  function openConfirm({
    title,
    message,
    confirmText = "Confirmar",
    showExtra = false,
    onConfirm,
  }) {
    $("cf-title").textContent = title;
    $("cf-message").textContent = message;
    $("cf-ok").textContent = confirmText;
    $("cf-extra").hidden = !showExtra;
    $("cf-extra-chk").checked = true;
    confirmCallback = () => onConfirm($("cf-extra-chk").checked);
    $("dlg-confirm").showModal();
  }

  // ==========================================================================
  // 12. EVENTOS
  // ==========================================================================
  function bindEvents() {
    $("btn-sidebar").addEventListener("click", () => {
      state.sidebarOpen = !state.sidebarOpen;
      applySidebarUI();
    });
    $("minimap").addEventListener("click", (e) => {
      if (!map) return;
      const r = e.currentTarget.getBoundingClientRect(),
        lng =
          BOUNDS.west +
          ((e.clientX - r.left) / r.width) * (BOUNDS.east - BOUNDS.west),
        lat =
          BOUNDS.south +
          ((e.clientY - r.top) / r.height) * (BOUNDS.north - BOUNDS.south);
      map.easeTo({ center: [lng, lat], duration: 550 });
    });

    $("chk-wind").addEventListener("change", (e) => {
      state.wind = e.target.checked;
      persistState();
    });
    $("chk-shadows").addEventListener("change", (e) => {
      state.shadows = e.target.checked;
      applyMapLight();
      persistState();
    });
    $("chk-map-labels").addEventListener("change", (e) => {
      state.showMapLabels = e.target.checked;
      applyMapLight();
      persistState();
    });
    document.querySelectorAll(".light-preset").forEach((b) =>
      b.addEventListener("click", () => {
        state.lightPreset = b.dataset.light;
        applyMapLight();
        drawVisionFogSoon();
        persistState();
      }),
    );
    $("btn-toggle-tracker").addEventListener("click", () =>
      toggleTracker(true),
    );
    $("btn-close-tracker").addEventListener("click", () =>
      toggleTracker(false),
    );
    $("btn-next-turn").addEventListener("click", () => {
      if (state.initiative.length) {
        state.initiativeTurn =
          (state.initiativeTurn + 1) % state.initiative.length;
        renderInitiative();
        selectInitiativeToken();
        persistState();
      }
    });
    $("initiative-list").addEventListener("change", (e) => {
      if (!e.target.matches("[data-init-score]")) return;
      const x = state.initiative.find(
        (i) => i.id === e.target.dataset.initScore,
      );
      if (x) {
        x.score = Number(e.target.value) || 0;
        renderInitiative();
        persistState();
      }
    });
    $("btn-undo").addEventListener("click", undoMove);
    $("btn-redo").addEventListener("click", redoMove);
    $("chk-light-sidebar").addEventListener("change", (e) => {
      state.lightSidebar = e.target.checked;
      applySidebarUI();
      persistState();
    });

    document.querySelectorAll("#tool-seg button").forEach((b) =>
      b.addEventListener("click", () => {
        state.activeTool = b.dataset.tool;
        applyToolUI();
      }),
    );
    bindBuildEvents();
    bindCamEvents();
    bindVisionFogEvents();
    bindOnlineEvents();
    document.querySelectorAll("#brush-box button").forEach((b) =>
      b.addEventListener("click", () => {
        state.brushRadius = Number(b.dataset.brush);
        applyToolUI();
        persistState();
      }),
    );

    $("btn-view-mode").addEventListener("click", () => {
      state.viewMode = state.viewMode === "gm" ? "player" : "gm";
      applyViewModeUI();
      persistState();
      showToast(
        state.viewMode === "gm"
          ? "Visão do mestre: névoa translúcida, inimigos visíveis."
          : "Visão dos jogadores: névoa opaca, inimigos ocultos.",
      );
    });

    // Fechar diálogos
    document
      .querySelectorAll("dialog [data-close]")
      .forEach((b) =>
        b.addEventListener("click", () => b.closest("dialog").close()),
      );

    // Tokens
    $("btn-new-token").addEventListener("click", () => openTokenDialog());
    $("form-token").addEventListener("submit", (e) => {
      e.preventDefault();
      saveTokenFromForm();
    });
    $("tk-type").addEventListener("change", (e) => {
      $("tk-vision").value = e.target.value === "enemy" ? "0" : "3";
    });
    $("btn-tk-file").addEventListener("click", () => $("tk-file").click());
    $("tk-file").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        tokenDraft.image = await fileToDataURL(file);
        $("tk-url").value = "";
        setTokenPreview(tokenDraft.image);
      } catch (err) {
        showToast("Não foi possível ler essa imagem.", "warn");
      }
    });
    $("tk-url").addEventListener("input", (e) => {
      const v = e.target.value.trim();
      tokenDraft.image = /^https?:\/\//i.test(v) ? v : "";
      setTokenPreview(tokenDraft.image);
    });
    $("btn-tk-clear").addEventListener("click", () => {
      tokenDraft.image = "";
      $("tk-url").value = "";
      $("tk-file").value = "";
      setTokenPreview("");
    });

    $("token-list").addEventListener("click", (e) => {
      const item = e.target.closest("[data-token]");
      if (!item) return;
      const id = item.dataset.token;
      const act = e.target.closest("[data-act]");
      if (!act) {
        selectToken(id, e.shiftKey || e.ctrlKey || e.metaKey);
        return;
      }
      e.stopPropagation();
      if (act.dataset.act === "focus") focusToken(id);
      else if (act.dataset.act === "edit") {
        const t = state.tokens.find((x) => x.id === id);
        if (t) openTokenDialog(t);
      } else if (act.dataset.act === "delete") {
        const t = state.tokens.find((x) => x.id === id);
        if (t)
          openConfirm({
            title: "Excluir token",
            message: `Remover "${t.name}" do mapa?`,
            confirmText: "Excluir",
            onConfirm: () => deleteToken(id),
          });
      }
    });

    // Pins
    $("btn-new-pin").addEventListener("click", () => openPinDialog());
    $("form-pin").addEventListener("submit", (e) => {
      e.preventDefault();
      savePinFromForm();
    });
    $("btn-pin-move").addEventListener("click", startPlacing);
    $("btn-pin-delete").addEventListener("click", deletePinFromForm);
    $("btn-placing-cancel").addEventListener("click", () => endPlacing(null));
    $("pin-list").addEventListener("click", (e) => {
      const item = e.target.closest("[data-pin]");
      if (!item) return;
      const pin = state.pins.find((p) => p.id === item.dataset.pin);
      if (!pin) return;
      const act = e.target.closest("[data-act]");
      if (act && act.dataset.act === "edit") openPinDialog(pin);
      else
        map.flyTo({
          center: pin.coords,
          zoom: Math.max(map.getZoom(), 17),
          duration: 700,
        });
    });

    // Névoa
    $("btn-reveal-all").addEventListener("click", () => {
      state.explored.fill(1);
      refreshFog();
      persistState();
      showToast("Mapa inteiro revelado.", "ok");
    });
    $("btn-reset-fog").addEventListener("click", () =>
      openConfirm({
        title: "Resetar névoa",
        message: "A névoa vai cobrir de novo todas as áreas exploradas.",
        confirmText: "Resetar",
        showExtra: true,
        onConfirm: (keep) => {
          state.explored.fill(0);
          if (keep) revealAroundPlayers();
          refreshFog();
          persistState();
          showToast("Névoa resetada.", "warn");
        },
      }),
    );

    // Camadas
    $("chk-trees").addEventListener("change", (e) => {
      state.showTrees = e.target.checked;
      applyLayersUI();
      persistState();
    });
    $("chk-grid").addEventListener("change", (e) => {
      state.showGrid = e.target.checked;
      applyLayersUI();
      persistState();
    });
    $("chk-pins").addEventListener("change", (e) => {
      state.showPins = e.target.checked;
      applyLayersUI();
      persistState();
    });
    $("chk-snap-grid").addEventListener("change", (e) => {
      state.snapToGrid = e.target.checked;
      if (state.snapToGrid)
        state.tokens.forEach((t) => {
          t.freeCoords = null;
        });
      syncTokenMarkers();
      persistState();
      showToast(
        state.snapToGrid
          ? "Tokens presos ao centro do grid."
          : "Tokens livres: arraste-os ou clique no mapa.",
        "ok",
      );
    });

    // Câmera
    $("rng-pitch").addEventListener("input", (e) => {
      if (map) map.setPitch(Number(e.target.value));
    });
    $("btn-cam-3d").addEventListener(
      "click",
      () => map && map.easeTo({ pitch: 58, bearing: -15, duration: 600 }),
    );
    $("btn-cam-2d").addEventListener(
      "click",
      () => map && map.easeTo({ pitch: 0, bearing: 0, duration: 600 }),
    );
    $("btn-cam-north").addEventListener(
      "click",
      () => map && map.easeTo({ bearing: 0, duration: 500 }),
    );
    $("btn-cam-reset").addEventListener(
      "click",
      () => map && map.flyTo({ ...INITIAL_VIEW, duration: 850 }),
    );

    // Sessão
    $("btn-export").addEventListener("click", () => {
      try {
        const blob = new Blob([JSON.stringify(buildSavePayload(), null, 2)], {
          type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `jojo-vtt-save-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast("Save exportado.", "ok");
      } catch (err) {
        showToast("Erro ao exportar o save.", "warn");
      }
    });

    const fileInput = $("inp-import");
    $("btn-import").addEventListener("click", () => {
      fileInput.value = "";
      fileInput.click();
    });
    fileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const migrated = applyPayload(JSON.parse(String(reader.result)));
          applyViewModeUI();
          applyLayersUI();
          applyToolUI();
          refreshFog();
          syncTokenMarkers();
          buildPinMarkers();
          renderPinList();
          afterPayloadBuild();
          persistState();
          showToast(
            migrated
              ? "Save antigo importado e convertido para o grid de 15 m."
              : "Save importado.",
            "ok",
          );
        } catch (err) {
          console.warn(err);
          showToast("Arquivo .json inválido ou corrompido.", "warn");
        }
      };
      reader.readAsText(file);
    });

    // Confirmação
    $("cf-ok").addEventListener("click", () => {
      const cb = confirmCallback;
      confirmCallback = null;
      $("dlg-confirm").close();
      if (cb) cb();
    });

    // Teclado
    window.addEventListener("keydown", (e) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape" && state.placing) {
        endPlacing(null);
        return;
      }

      const tag = document.activeElement ? document.activeElement.tagName : "";
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;

      if (handleBuildKey(e)) return;

      if (driveKey(e)) return; // carro selecionado: WASD dirige

      const sel = getSelectedTokens();
      if (!sel.length) return;
      const key = e.key.toLowerCase();
      let dCol = 0,
        dRow = 0;
      if (key === "arrowup" || key === "w") dRow = 1;
      else if (key === "arrowdown" || key === "s") dRow = -1;
      else if (key === "arrowleft" || key === "a") dCol = -1;
      else if (key === "arrowright" || key === "d") dCol = 1;
      else return;
      e.preventDefault();
      const outside = sel.filter((t) => !t.inCar);
      if (!outside.length) {
        showToast("Esse token está no carro: clique no mapa, fora do carro, para sair.", "warn");
        return;
      }
      groupMoveBy(outside, dCol, dRow);
    });
  }

  // ==========================================================================
  // 12b. CÂMERA DOS JOGADORES, SINCRONIA ENTRE ABAS E CÂMERA DO CARRO
  //   Mestre (aba normal): posiciona/assume a câmera dos jogadores e escolhe
  //   se eles veem a câmera livre ou a câmera em 3ª pessoa de um carro.
  //   Jogadores (?view=players): só o mapa, somente leitura, recebendo tudo
  //   pelo BroadcastChannel. A aba dos jogadores NUNCA grava o save.
  // ==========================================================================
  // Ajustes da câmera do carro (3ª pessoa). Mexa aqui para afinar:
  //   zoom   — maior = câmera mais perto do carro
  //   pitch  — inclinação (máx. 70); maior = mostra menos chão e mais horizonte
  //   ahead  — metros À FRENTE do carro para onde a câmera olha; maior = carro mais
  //            "embaixo" na tela e câmera mais colada (a fumaça atrapalha menos)
  //   posRate/angRate — suavidade (maior = acompanha mais rápido)
  const CHASE = { zoom: 20.7, pitch: 66, ahead: 16, posRate: 6, angRate: 3.2 };
  // ajuste por tipo de veículo (maior = câmera mais afastada; ônibus e metrô são grandes)
  const CHASE_TYPE = {
    car: {},
    bus: { zoom: 20.1, ahead: 24 },
    metro: { zoom: 19.3, ahead: 40 },
    bike: { zoom: 21.4, ahead: 8 },
  };

  let syncTimer = null;
  let gmCamBackup = null;
  let camSendRAF = 0;
  let pcamMarker = null;
  let playersGotFirst = false;
  let chaseOn = false;
  let chaseCur = null;
  let chaseStart = 0;
  let chaseLast = 0;
  let lastRemoteSmoke = 0;

  const camToJump = (c) => ({ center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing });
  function currentMapCam() {
    const c = map.getCenter();
    return { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  }

  // ---------- envio (mestre → jogadores) ----------
  function sendSync(msg) {
    if (PLAYERS_MODE) return;
    if (cloud.room && cloud.master) cloudSend(msg);
    if (!syncChan) return;
    try {
      syncChan.postMessage(msg);
    } catch (err) {
      console.warn("Falha ao sincronizar com a aba dos jogadores:", err);
    }
  }
  function broadcastStateNow() {
    sendSync({ t: "state", payload: buildSavePayload(), camMode: state.camMode });
  }
  function broadcastStateSoon() {
    if (PLAYERS_MODE || (!syncChan && !(cloud.room && cloud.master))) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(broadcastStateNow, 120);
  }
  function sendCam(live) {
    sendSync({ t: "cam", cam: state.playerCam, mode: state.camMode, live: !!live });
  }
  function sendCars(car) {
    sendSync({ t: "cars", cars: [{ id: car.id, cx: car.cx, cy: car.cy, rot: car.rot }] });
  }

  // ---------- mestre: câmera dos jogadores ----------
  function openPlayersTab() {
    const u = new URL(location.href);
    u.search = "?view=players&local=1" + (ROOM_PARAM ? `&room=${ROOM_PARAM}` : ""); // local=1: aba espelhada deste navegador (não é a entrada online)
    u.hash = "";
    const w = window.open(u.toString(), "jojo_vtt_players");
    if (!w) showToast("O navegador bloqueou a nova aba. Permita pop-ups para esta página.", "warn");
    else setTimeout(broadcastStateNow, 1200);
  }

  function setCamControl(on) {
    if (!mapLoaded || on === state.camControl) return;
    if (on) {
      gmCamBackup = currentMapCam();
      if (state.camMode !== "free") setCamMode("free");
      state.camControl = true;
      map.stop();
      map.jumpTo(camToJump(state.playerCam)); // entro exatamente onde os jogadores estão
      setStatus("Controlando a câmera dos jogadores: o que você enquadrar aparece para eles ao vivo.");
    } else {
      state.camControl = false;
      state.playerCam = currentMapCam();
      sendCam(false);
      persistSoon();
      if (gmCamBackup) map.easeTo({ ...camToJump(gmCamBackup), duration: 700 });
      gmCamBackup = null;
      setStatus("Você voltou para a sua câmera de mestre.");
    }
    renderCamUI();
    updatePcamMarker();
  }

  function onControlledMove() {
    state.playerCam = currentMapCam();
    if (camSendRAF) return;
    camSendRAF = requestAnimationFrame(() => {
      camSendRAF = 0;
      sendCam(true);
    });
  }

  function setPlayerCamHere() {
    if (!mapLoaded) return;
    if (state.camMode !== "free") setCamMode("free");
    state.playerCam = currentMapCam();
    sendCam(false);
    persistSoon();
    updatePcamMarker();
    showToast("Câmera dos jogadores definida na sua vista atual.", "ok");
  }

  function setCamMode(mode) {
    const car = mode === "free" ? null : getObject(mode);
    if (mode !== "free" && !isVehicle(car)) mode = "free";
    if (state.camControl && mode !== "free") setCamControl(false);
    state.camMode = mode;
    sendCam(false);
    renderCamUI();
    updatePcamMarker();
  }

  function renderCamCars() {
    if (PLAYERS_MODE) return;
    const box = $("pcam-cars");
    if (!box) return;
    const cars = state.drawings.filter((d) => isVehicle(d));
    const rows = [];
    const count = {};
    cars.forEach((car) => {
      count[car.type] = (count[car.type] || 0) + 1;
      const pass = carPassengers(car);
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
    if (PLAYERS_MODE) return;
    const b = $("btn-pcam-control");
    if (b) {
      b.classList.toggle("is-active", state.camControl);
      b.setAttribute("aria-pressed", String(state.camControl));
      b.textContent = state.camControl ? "Soltar controle (voltar à minha câmera)" : "Assumir controle da câmera";
    }
    const h = $("pcam-state");
    if (h)
      h.textContent = state.camControl
        ? "Você está controlando: mover, girar e dar zoom mudam a tela dos jogadores ao vivo."
        : state.camMode !== "free"
          ? "Os jogadores estão vendo a câmera em 3ª pessoa de um veículo."
          : "Os jogadores veem a câmera livre (marcador no mapa).";
    renderCamCars();
  }

  function updatePcamMarker() {
    if (PLAYERS_MODE || !mapLoaded) return;
    const show = !state.camControl && state.camMode === "free";
    if (!pcamMarker) {
      const el = document.createElement("div");
      el.className = "pcam-marker";
      el.innerHTML = `<span class="pcam-arrow"></span><span class="pcam-icon">${ic("screen")}</span><span class="pcam-tag">Jogadores</span>`;
      pcamMarker = new maplibregl.Marker({ element: el, rotationAlignment: "map", pitchAlignment: "map" })
        .setLngLat(state.playerCam.center)
        .addTo(map);
    }
    pcamMarker.setLngLat(state.playerCam.center);
    pcamMarker.setRotation(state.playerCam.bearing);
    pcamMarker.getElement().style.display = show ? "block" : "none";
  }

  function bindCamEvents() {
    $("btn-pcam-open").addEventListener("click", openPlayersTab);
    $("btn-pcam-control").addEventListener("click", () => setCamControl(!state.camControl));
    $("btn-pcam-set").addEventListener("click", setPlayerCamHere);
    $("pcam-cars").addEventListener("click", (e) => {
      const b = e.target.closest("[data-camcar]");
      if (!b) return;
      const id = b.dataset.camcar;
      setCamMode(id === "free" || state.camMode === id ? "free" : id);
    });
    if (syncChan)
      syncChan.onmessage = (ev) => {
        const m = ev.data;
        if (m && m.t === "hello") {
          broadcastStateNow();
          sendCam(false);
        }
      };
    renderCamUI();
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
    try {
      applyPayload(m.payload);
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
    if (prevMode !== "free" && state.camMode === "free") chaseOn = false;
    if (mapLoaded) {
      applyViewModeUI();
      applyLayersUI();
      applyMapLight();
      refreshFog();
      syncTokenMarkers();
      buildPinMarkers();
      afterPayloadBuild();
    }
    if (!playersGotFirst && map) {
      playersGotFirst = true;
      if (state.camMode === "free") map.jumpTo(camToJump(state.playerCam));
    }
  }

  function applyRemoteCam(m) {
    if (m.cam) state.playerCam = sanitizeCam(m.cam);
    const prev = state.camMode;
    state.camMode = m.mode || "free";
    playersGotFirst = true;
    if (!map) return;
    if (state.camMode !== "free") return; // o loop da câmera do carro assume
    if (prev !== "free") chaseOn = false;
    if (m.live) {
      if (m.smooth) map.easeTo({ ...camToJump(state.playerCam), duration: 160, easing: (t) => t });
      else map.jumpTo(camToJump(state.playerCam));
    } else map.easeTo({ ...camToJump(state.playerCam), duration: 900 });
  }

  function applyRemoteCars(m) {
    if (!Array.isArray(m.cars)) return;
    const now = performance.now();
    let any = false;
    for (const c of m.cars) {
      const car = getObject(c.id);
      if (!isVehicle(car)) continue;
      const moved = car.cx !== c.cx || car.cy !== c.cy;
      car.cx = c.cx;
      car.cy = c.cy;
      car.rot = c.rot;
      any = true;
      if (moved && now - lastRemoteSmoke > 150) {
        lastRemoteSmoke = now;
        emitSmoke(car, now);
      }
    }
    if (!any || !mapLoaded) return;
    refreshCars();
    syncCarBadges();
    drawVisionFogSoon();
  }

  // ---------- jogadores: câmera em 3ª pessoa do carro ----------
  function chaseTick(now) {
    requestAnimationFrame(chaseTick);
    const dt = Math.min(0.1, Math.max(0, (now - chaseLast) / 1000));
    chaseLast = now;
    if (!mapLoaded || !map) return;
    const car = state.camMode !== "free" ? getObject(state.camMode) : null;
    if (!isVehicle(car)) {
      chaseOn = false;
      return;
    }
    const ch = { ...CHASE, ...(CHASE_TYPE[car.type] || {}) };
    if (!chaseOn) {
      const c = map.getCenter();
      chaseCur = { lng: c.lng, lat: c.lat, bearing: map.getBearing(), zoom: map.getZoom(), pitch: map.getPitch() };
      chaseOn = true;
      chaseStart = now;
      map.stop();
    }
    const heading = 90 - (car.rot * 180) / Math.PI; // rot 0 = leste; bearing 0 = norte
    const tLng = car.cx + (Math.cos(car.rot) * ch.ahead) / METERS_PER_DEG_LON;
    const tLat = car.cy + (Math.sin(car.rot) * ch.ahead) / METERS_PER_DEG_LAT;
    const ramp = 0.35 + 0.65 * Math.min(1, (now - chaseStart) / 1200); // entrada mais suave
    const kp = (1 - Math.exp(-ch.posRate * dt)) * ramp;
    const ka = (1 - Math.exp(-ch.angRate * dt)) * ramp;
    chaseCur.lng += (tLng - chaseCur.lng) * kp;
    chaseCur.lat += (tLat - chaseCur.lat) * kp;
    const db = ((((heading - chaseCur.bearing) % 360) + 540) % 360) - 180; // caminho mais curto
    chaseCur.bearing += db * ka;
    chaseCur.zoom += (ch.zoom - chaseCur.zoom) * ka;
    chaseCur.pitch += (ch.pitch - chaseCur.pitch) * ka;
    map.jumpTo({
      center: [chaseCur.lng, chaseCur.lat],
      bearing: chaseCur.bearing,
      zoom: chaseCur.zoom,
      pitch: chaseCur.pitch,
    });
  }

  function playersKeys(e) {
    const tag = document.activeElement ? document.activeElement.tagName : "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    const k = e.key.toLowerCase();
    if (k === "f") {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    } else if (k === "p") phoneToggle();
    else if (k === "escape") phoneEscape();
  }

  // ==========================================================================
  // 12c. CELULAR DOS JOGADORES (só na aba ?view=players)
  //   HTML/CSS por cima do mapa. Minimizado no canto; o botão do canto superior
  //   esquerdo amplia como modal central. Online (Firebase): cada jogador tem o
  //   próprio celular (número fictício, galeria, contatos, bateria/quebra pelo
  //   mestre). Local: dados só desta aba (localStorage próprio, nunca o save).
  // ==========================================================================
  const PHONE_KEY = "jojo_vtt_phone_v1";
  const RINGTONE_SRC = "audio/ringtone.mp4"; // toque de ligação (coloque o arquivo em audio/)
  const PHONE_APPS = [
    { id: "cam", name: "Câmera", ico: "📷", bg: "linear-gradient(135deg,#5b6472,#2b303a)" },
    { id: "gallery", name: "Galeria", ico: "🖼️", bg: "linear-gradient(135deg,#f59e0b,#ef4444)" },
    { id: "zap", name: "LilZap", ico: "💬", bg: "linear-gradient(135deg,#22c55e,#15803d)" },
    { id: "insta", name: "InstaGrão", ico: "📸", bg: "linear-gradient(135deg,#a855f7,#ec4899)", soon: true },
    { id: "maps", name: "Mapinha", ico: "🗺️", bg: "linear-gradient(135deg,#38bdf8,#2563eb)", soon: true },
    { id: "notes", name: "Anotaê", ico: "📝", bg: "linear-gradient(135deg,#facc15,#ca8a04)" },
    { id: "music", name: "Spotifai", ico: "🎧", bg: "linear-gradient(135deg,#34d399,#0f766e)" },
    { id: "set", name: "Ajustes", ico: "⚙️", bg: "linear-gradient(135deg,#94a3b8,#475569)", soon: true },
  ];
  const PHONE_CONTACTS = [
    { id: "mae", name: "Mãe", last: "Filho, já almoçou?", msgs: [["in", "Filho, já almoçou?"], ["in", "Leva casaco, tá frio 🧥"]] },
    { id: "firma", name: "Grupo da Firma 🏢", last: "Reunião amanhã às 8h (obrigatória)", msgs: [["in", "Pessoal, reunião amanhã às 8h"], ["in", "Reunião amanhã às 8h (obrigatória)"]] },
    { id: "tio", name: "Tio do Pavê", last: "Bom dia 🌞🙏 corrente abençoada", msgs: [["in", "Bom dia 🌞🙏"], ["in", "Corrente abençoada, repasse pra 10 pessoas"]] },
    { id: "zé", name: "Delivery do Seu Zé", last: "Seu pedido saiu pra entrega!", msgs: [["in", "Seu pedido saiu pra entrega!"], ["in", "Se não atender o interfone eu deixo com o porteiro"]] },
    { id: "ex", name: "Não Atender", last: "Visualizado", msgs: [["out", "oi"], ["out", "sei que você viu"]] },
  ];
  const phone = {
    open: false,
    max: false,
    view: "home",
    arg: null,
    data: { gallery: [], chats: {}, notes: "", contacts: {}, number: "" },
    health: { battery: 100, broken: false },
    call: null,
    cloudChats: {},
    requests: {},
    reqNames: {},
  };
  const contactStatus = (c) => (c && c.status) || "accepted"; // contatos antigos (sem status) valem como aceitos
  const contactByUid = (uid) => Object.entries(phone.data.contacts || {}).find(([, c]) => c && c.uid === uid) || null;
  const pendingRequests = () => Object.entries(phone.requests || {}).filter(([, r]) => r && r.number && r.status === "pending");

  const fmtNumber = (d) => {
    d = String(d || "").replace(/\D/g, "");
    return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d;
  };
  const genNumber = () => "119" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
  const phoneNumber = () => (PLAYERS_ONLINE ? cloud.number : phone.data.number);
  const phoneDead = () => phone.health.battery <= 0;

  function phoneLoad() {
    try {
      const raw = JSON.parse(localStorage.getItem(PHONE_KEY) || "null");
      if (raw && typeof raw === "object") phoneFill(raw);
    } catch (_) {}
    if (!phone.data.number) {
      phone.data.number = genNumber();
      phoneSave();
    }
  }
  function phoneFill(raw) {
    const d = phone.data;
    d.gallery = Array.isArray(raw.gallery) ? raw.gallery.filter((x) => typeof x === "string" && x.startsWith("data:image/")).slice(0, 12) : [];
    d.chats = raw.chats && typeof raw.chats === "object" ? raw.chats : {};
    d.notes = typeof raw.notes === "string" ? raw.notes.slice(0, 4000) : "";
    d.contacts = raw.contacts && typeof raw.contacts === "object" ? raw.contacts : {};
    if (!PLAYERS_ONLINE && typeof raw.number === "string") d.number = raw.number;
  }
  let phoneSaveTimer = 0;
  function phoneSave() {
    if (PLAYERS_ONLINE) {
      clearTimeout(phoneSaveTimer);
      phoneSaveTimer = setTimeout(cloudSavePhone, 400);
      return;
    }
    for (let tries = 0; tries < 6; tries++) {
      try {
        localStorage.setItem(PHONE_KEY, JSON.stringify(phone.data));
        return;
      } catch (_) {
        if (!phone.data.gallery.length) return;
        phone.data.gallery.pop(); // espaço cheio: descarta a foto mais antiga
      }
    }
  }

  function phoneToggle() {
    phone.open = !phone.open;
    if (!phone.open) phone.max = false;
    phoneApplyShell();
  }
  function phoneEscape() {
    if (phone.max) phone.max = false;
    else phone.open = false;
    phoneApplyShell();
  }
  function phoneApplyShell() {
    $("phone").hidden = !phone.open;
    $("phone").classList.toggle("is-max", phone.max);
    $("phone-fab").hidden = phone.open;
    if (phone.open) $("phone-fab").classList.remove("has-new");
    $("ph-expand").title = phone.max ? "Reduzir celular" : "Ampliar celular";
    $("ph-expand").innerHTML = ic(phone.max ? "shrink" : "expand");
    if (phone.open) phoneRender();
    setTimeout(phonePlaceMusic, 300);
  }
  function phoneGo(view, arg = null) {
    phone.view = view;
    phone.arg = arg;
    phoneRender();
  }
  function phoneClock() {
    const el = $("ph-clock");
    if (el) el.textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  function phoneApplyHealth() {
    const scr = $("ph-screen");
    if (!scr) return;
    scr.classList.toggle("is-dead", phoneDead());
    scr.classList.toggle("is-broken", !!phone.health.broken && !phoneDead());
    const b = $("ph-bat");
    if (b) b.textContent = `5G ${phone.health.battery}%`;
    if (phone.open) phoneRender();
  }
  function phoneNotify() {
    if (!phone.open) $("phone-fab").classList.add("has-new");
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(),
        g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.value = 0.05;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.12);
    } catch (_) {}
  }

  // ---------- YouTube (Spotifai) ----------
  let ytPlayer = null,
    ytApi = null;
  const ytId = (u) => {
    const m = String(u || "").match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  };
  function ytLoadApi() {
    if (window.YT && window.YT.Player) return Promise.resolve();
    if (ytApi) return ytApi;
    ytApi = new Promise((res) => {
      window.onYouTubeIframeAPIReady = res;
      const sc = document.createElement("script");
      sc.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(sc);
    });
    return ytApi;
  }
  async function ytPlay(url) {
    const id = ytId(url);
    if (!id) return showToast("Link do YouTube inválido.", "warn");
    await ytLoadApi();
    if (ytPlayer && ytPlayer.loadVideoById) {
      ytPlayer.loadVideoById(id);
      return;
    }
    ytPlayer = new window.YT.Player("ph-yt", {
      videoId: id,
      playerVars: { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1 },
      events: { onReady: (e) => e.target.playVideo() },
    });
    phoneMusicNow(id);
  }
  function phoneMusicNow(id) {
    phone.music = id;
    $("ph-music-host").classList.add("has-video");
    phonePlaceMusic();
  }
  function ytCmd(cmd) {
    if (!ytPlayer || !ytPlayer.getPlayerState) return;
    if (cmd === "toggle") (ytPlayer.getPlayerState() === 1 ? ytPlayer.pauseVideo() : ytPlayer.playVideo());
    else if (cmd === "back") ytPlayer.seekTo(Math.max(0, ytPlayer.getCurrentTime() - 10), true);
    else if (cmd === "fwd") ytPlayer.seekTo(ytPlayer.getCurrentTime() + 10, true);
  }
  /** O vídeo vive fora da lista de telas (para não parar ao trocar de app) e é posicionado sobre o "slot". */
  function phonePlaceMusic() {
    const host = $("ph-music-host"),
      scr = $("ph-screen");
    if (!host || !scr) return;
    const slot = scr.querySelector(".ph-yt-slot");
    if (phone.view !== "music" || !slot || phoneDead()) {
      host.classList.add("is-away");
      return;
    }
    host.classList.remove("is-away");
    const a = scr.getBoundingClientRect(),
      b = slot.getBoundingClientRect();
    host.style.left = `${b.left - a.left}px`;
    host.style.top = `${b.top - a.top}px`;
    host.style.width = `${b.width}px`;
    host.style.height = `${b.height}px`;
  }

  // ---------- telas ----------
  function phoneRender() {
    const v = $("ph-view");
    const scr = $("ph-screen");
    scr.dataset.view = phone.view;
    $("ph-back").disabled = phone.view === "home" || phoneDead();
    phoneClock();
    $("ph-bat").textContent = `5G ${phone.health.battery}%`;
    scr.classList.toggle("is-dead", phoneDead());
    scr.classList.toggle("is-broken", !!phone.health.broken && !phoneDead());
    if (phoneDead()) {
      v.innerHTML = '<div class="ph-dead"><div class="ph-dead-ico">🪫</div><p>Sem bateria</p><small>Carregue o celular.</small></div>';
      return phonePlaceMusic();
    }
    const call = phone.call;
    if (call && phone.view !== "call") phone.view = "call";
    if (phone.view === "home") {
      v.innerHTML = `<div class="ph-wall"><div class="ph-date">${new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</div>
        <div class="ph-grid">${PHONE_APPS.map((a) => `<button type="button" class="ph-app" data-app="${a.id}"><span class="ph-ico" style="background:${a.bg}">${a.ico}</span>${a.id === "zap" && PLAYERS_ONLINE && pendingRequests().length ? `<span class="ph-badge">${pendingRequests().length}</span>` : ""}<span class="ph-name">${a.name}</span></button>`).join("")}</div></div>`;
    } else if (phone.view === "cam") {
      const last = phone.data.gallery[0];
      v.innerHTML = `<div class="ph-cam"><div class="ph-cam-top">Câmera</div>
        <div class="ph-cam-hint">Enquadre a cena do mapa e toque no botão.</div>
        <div class="ph-cam-bar">
          <button type="button" class="ph-thumb" data-act="open-gallery" aria-label="Abrir galeria">${last ? `<img src="${last}" alt="" />` : ""}</button>
          <button type="button" class="ph-shutter" data-act="shoot" aria-label="Tirar foto"></button>
          <span class="ph-thumb ph-ghost"></span>
        </div></div>`;
    } else if (phone.view === "gallery") {
      const g = phone.data.gallery;
      v.innerHTML = `<div class="ph-page"><h4>Galeria</h4>${
        g.length
          ? `<div class="ph-photos">${g.map((src, i) => `<button type="button" class="ph-photo" data-photo="${i}"><img src="${src}" alt="Foto ${i + 1}" /></button>`).join("")}</div>`
          : '<p class="ph-empty">Nenhuma foto ainda. Abra a Câmera e tire um print da cena.</p>'
      }</div>`;
    } else if (phone.view === "photo") {
      const src = phone.data.gallery[phone.arg];
      if (!src) return phoneGo("gallery");
      v.innerHTML = `<div class="ph-page"><img class="ph-bigphoto" src="${src}" alt="Foto" />
        <div class="ph-row"><a class="ph-btn" href="${src}" download="foto-jojo-vtt-${Date.now()}.jpg">Baixar</a>
        <button type="button" class="ph-btn danger" data-act="del-photo">Apagar</button></div></div>`;
    } else if (phone.view === "zap") {
      const added = Object.entries(phone.data.contacts || {});
      const reqs = PLAYERS_ONLINE ? pendingRequests() : [];
      const reqHTML = reqs.length
        ? `<div class="ph-reqs"><h5>Solicitações de contato (${reqs.length})</h5>${reqs
            .map(([uid, r]) => {
              const msgs = (phone.cloudChats[String(r.number)] || []).filter((m) => m.from !== cloud.uid).slice(-3);
              return `<div class="ph-req" data-req="${escapeHTML(uid)}"><div class="ph-req-num">📞 ${escapeHTML(fmtNumber(r.number))}</div><small>quer te adicionar</small>${
                msgs.length ? `<div class="ph-req-msgs">${msgs.map((m) => `<div class="ph-msg in">${escapeHTML(m.text)}</div>`).join("")}</div>` : ""
              }<input class="ph-req-name" type="text" maxlength="30" placeholder="Nome do contato (opcional)" value="${escapeHTML(phone.reqNames[uid] || "")}" /><div class="ph-row"><button type="button" class="ph-btn danger" data-act="req-decline">Recusar</button><button type="button" class="ph-btn ok" data-act="req-accept">Aceitar</button></div></div>`;
            })
            .join("")}</div>`
        : "";
      const stLabel = (c) => (contactStatus(c) === "pending" ? "Aguardando aceitar · " : contactStatus(c) === "declined" ? "Recusado · " : "");
      v.innerHTML = `<div class="ph-page"><h4>LilZap <small class="ph-num">${fmtNumber(phoneNumber())}</small></h4>
        ${PLAYERS_ONLINE ? '<button type="button" class="ph-btn" data-act="add-contact">+ Adicionar contato</button>' : ""}
        ${reqHTML}
        <div class="ph-contacts">${added
          .map(([n, c]) => `<button type="button" class="ph-contact" data-contact="${n}"><span class="ph-av">${escapeHTML(initials(c.name))}</span><span class="ph-cinfo"><b>${escapeHTML(c.name)}</b><small>${escapeHTML(stLabel(c) + (lastCloudMsg(n) || fmtNumber(n)))}</small></span></button>`)
          .join("")}${PHONE_CONTACTS.map((c) => {
          const msgs = [...c.msgs, ...(phone.data.chats[c.id] || [])];
          const lastMsg = msgs.length ? msgs[msgs.length - 1][1] : c.last;
          return `<button type="button" class="ph-contact" data-contact="${c.id}"><span class="ph-av">${escapeHTML(initials(c.name))}</span><span class="ph-cinfo"><b>${escapeHTML(c.name)}</b><small>${escapeHTML(lastMsg)}</small></span></button>`;
        }).join("")}</div></div>`;
    } else if (phone.view === "addcontact") {
      v.innerHTML = `<div class="ph-page"><h4>Novo contato</h4>
        <form id="ph-add-form" class="ph-form" autocomplete="off">
          <input id="ph-add-name" type="text" maxlength="30" placeholder="Nome" />
          <input id="ph-add-num" type="tel" maxlength="20" placeholder="Número (ex.: 11 95555-1234)" />
          <p class="ph-empty" id="ph-add-err"></p>
          <button type="submit" class="ph-btn">Enviar pedido</button>
          <p class="ph-empty">A pessoa recebe uma solicitação e escolhe se aceita.</p>
        </form></div>`;
    } else if (phone.view === "chat") {
      const fake = PHONE_CONTACTS.find((x) => x.id === phone.arg);
      const cc = (phone.data.contacts || {})[phone.arg];
      if (!fake && !cc) return phoneGo("zap");
      const msgs = fake
        ? [...fake.msgs, ...(phone.data.chats[fake.id] || [])].map(([d, t]) => [d, t])
        : (phone.cloudChats[phone.arg] || []).map((m) => [m.from === cloud.uid ? "out" : "in", m.text]);
      const keep = $("ph-msg-input") ? $("ph-msg-input").value : "";
      const st = fake ? "accepted" : contactStatus(cc);
      const banner =
        st === "pending"
          ? '<div class="ph-banner">Aguardando a pessoa aceitar o seu contato. Você já pode mandar mensagem.</div>'
          : st === "declined"
            ? '<div class="ph-banner danger">A pessoa recusou o seu contato. Você não pode mais mandar mensagem.</div>'
            : "";
      v.innerHTML = `<div class="ph-page ph-chat"><h4>${escapeHTML(fake ? fake.name : cc.name)}${st === "accepted" ? '<button type="button" class="ph-callbtn" data-act="call" aria-label="Ligar">📞</button>' : ""}</h4>${banner}
        <div class="ph-msgs" id="ph-msgs">${msgs.map(([d, t]) => `<div class="ph-msg ${d === "out" ? "out" : "in"}">${escapeHTML(t)}</div>`).join("")}</div>
        <form class="ph-compose" id="ph-compose"><input id="ph-msg-input" type="text" maxlength="200" placeholder="${st === "declined" ? "Conversa bloqueada" : "Mensagem"}" autocomplete="off" ${st === "declined" ? "disabled" : ""} /><button type="submit" class="ph-send" aria-label="Enviar" ${st === "declined" ? "disabled" : ""}>➤</button></form></div>`;
      $("ph-msg-input").value = keep;
      const box = $("ph-msgs");
      box.scrollTop = box.scrollHeight;
    } else if (phone.view === "call") {
      if (!call) return phoneGo("home");
      const secs = call.startedAt ? Math.floor((Date.now() - call.startedAt) / 1000) : 0;
      const txt =
        call.status === "ringing" && call.role === "callee"
          ? "está ligando..."
          : call.status === "active"
            ? `Em ligação · ${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`
            : call.status === "nope"
              ? "Esse número não atende."
              : call.status === "busy"
                ? "Celular desligado ou sem bateria."
                : "Chamando...";
      v.innerHTML = `<div class="ph-call"><div class="ph-av big">${escapeHTML(initials(call.name))}</div><h4>${escapeHTML(call.name)}</h4><p id="ph-call-txt">${txt}</p>
        <div class="ph-row">${call.status === "ringing" && call.role === "callee" ? '<button type="button" class="ph-btn danger" data-act="call-reject">Recusar</button><button type="button" class="ph-btn ok" data-act="call-accept">Atender</button>' : '<button type="button" class="ph-btn danger" data-act="call-end">Desligar</button>'}</div></div>`;
    } else if (phone.view === "notes") {
      v.innerHTML = `<div class="ph-page"><h4>Anotaê</h4><textarea id="ph-notes" class="ph-notes" maxlength="4000" placeholder="Escreva suas anotações...">${escapeHTML(phone.data.notes)}</textarea></div>`;
    } else if (phone.view === "music") {
      v.innerHTML = `<div class="ph-page"><h4>Spotifai</h4>
        <form id="ph-yt-form" class="ph-form" autocomplete="off"><input id="ph-yt-url" type="url" placeholder="Cole o link do YouTube" /><button type="submit" class="ph-btn">Tocar</button></form>
        <div class="ph-yt-slot">${phone.music ? "" : '<p class="ph-empty">Cole um link de música ou vídeo do YouTube.</p>'}</div>
        <div class="ph-row ph-ytc"><button type="button" class="ph-btn" data-act="yt-back">⏪ 10s</button><button type="button" class="ph-btn" data-act="yt-toggle">⏯</button><button type="button" class="ph-btn" data-act="yt-fwd">10s ⏩</button></div></div>`;
    } else {
      const a = PHONE_APPS.find((x) => x.id === phone.view);
      v.innerHTML = `<div class="ph-page ph-soon"><div class="ph-ico big" style="background:${a ? a.bg : "#444"}">${a ? a.ico : "?"}</div><h4>${a ? a.name : "App"}</h4><p class="ph-empty">Esse app ainda está sendo instalado...<br />Em breve.</p></div>`;
    }
    phonePlaceMusic();
  }
  const lastCloudMsg = (n) => {
    const a = phone.cloudChats[n];
    return a && a.length ? a[a.length - 1].text : "";
  };

  function captureScene(maxW = 960, quality = 0.78) {
    const cv = map.getCanvas();
    const k = Math.min(1, maxW / cv.width);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(cv.width * k));
    out.height = Math.max(1, Math.round(cv.height * k));
    const g = out.getContext("2d");
    g.drawImage(cv, 0, 0, out.width, out.height);
    // os tokens são elementos HTML (não estão no canvas): desenhados por cima
    const cr = cv.getBoundingClientRect();
    const sx = out.width / cr.width, sy = out.height / cr.height;
    for (const [id, entry] of tokenMarkers) {
      const t = state.tokens.find((x) => x.id === id);
      const fig = entry.el.querySelector(".tk-figure");
      if (!t || !fig || entry.el.style.display === "none") continue;
      const r = fig.getBoundingClientRect();
      const cx = (r.left + r.width / 2 - cr.left) * sx, cy = (r.top + r.height / 2 - cr.top) * sy;
      const rad = (Math.max(r.width, r.height) / 2) * Math.min(sx, sy);
      if (cx < -rad || cy < -rad || cx > out.width + rad || cy > out.height + rad || rad < 2) continue;
      g.save();
      g.beginPath();
      g.arc(cx, cy, rad, 0, Math.PI * 2);
      g.fillStyle = t.color;
      g.fill();
      g.lineWidth = Math.max(1.5, rad * 0.12);
      g.strokeStyle = "#fff";
      g.stroke();
      const img = fig.querySelector("img");
      if (img && img.complete && img.naturalWidth && /^data:/.test(img.src)) {
        g.clip();
        try { g.drawImage(img, cx - rad, cy - rad, rad * 2, rad * 2); } catch (_) {}
      } else {
        g.fillStyle = "#fff";
        g.font = `700 ${Math.max(8, rad)}px Inter, sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(initials(t.name), cx, cy);
      }
      g.restore();
    }
    return out.toDataURL("image/jpeg", quality);
  }

  function phoneShoot() {
    try {
      const data = PLAYERS_ONLINE ? captureScene(520, 0.6) : captureScene();
      const max = PLAYERS_ONLINE ? 6 : 12;
      phone.data.gallery.unshift(data);
      phone.data.gallery = phone.data.gallery.slice(0, max);
      phoneSave();
      const f = $("ph-flash");
      f.classList.remove("go");
      void f.offsetWidth;
      f.classList.add("go");
      setTimeout(() => phone.view === "cam" && phoneRender(), 250);
    } catch (err) {
      console.warn("Não foi possível tirar a foto:", err);
      showToast("A câmera do celular falhou.", "warn");
    }
  }

  // ---------- contatos, mensagens e ligações ----------
  async function phoneAddContact(name, numRaw) {
    const err = $("ph-add-err");
    const digits = String(numRaw || "").replace(/\D/g, "");
    if (digits.length < 10) return (err.textContent = "Número inválido.");
    if (digits === cloud.number) return (err.textContent = "Esse é o seu número.");
    if (phone.data.contacts[digits]) return phoneGo("chat", digits); // já está nos contatos
    try {
      const uid = await cloudLookupNumber(digits);
      if (!uid) return (err.textContent = "Número não encontrado.");
      const given = (name || "").trim();
      if (phone.requests[uid]) {
        // essa pessoa já tinha pedido para falar com você: adicionar de volta aceita o pedido
        phone.requests[uid].number = digits;
        phoneAcceptRequest(uid, given);
        return phoneGo("zap");
      }
      const nm = given || (await cloudPlayerName(uid)) || fmtNumber(digits);
      const status = await cloudSendRequest(uid);
      phone.data.contacts[digits] = { name: nm.slice(0, 30), uid, status };
      phoneSave();
      cloudListenChat(digits, uid);
      if (status === "pending") cloudWatchRequest(digits, uid);
      phoneGo("chat", digits);
    } catch (e) {
      console.warn(e);
      err.textContent = "Falha ao enviar o pedido. Confira se as regras do Firebase foram atualizadas (guia, passo 4).";
    }
  }
  function phoneSendMessage(text) {
    const fake = PHONE_CONTACTS.find((x) => x.id === phone.arg);
    if (fake) {
      (phone.data.chats[fake.id] = phone.data.chats[fake.id] || []).push(["out", text.slice(0, 200)]);
      phoneSave();
      return phoneRender();
    }
    const c = phone.data.contacts[phone.arg];
    if (c && contactStatus(c) !== "declined") cloudSendChat(c.uid, text.slice(0, 200));
  }

  let ringAudio = null,
    callTick = 0;
  function ringStart() {
    try {
      if (!ringAudio) {
        ringAudio = new Audio(RINGTONE_SRC);
        ringAudio.loop = true;
      }
      ringAudio.currentTime = 0;
      const p = ringAudio.play();
      if (p && p.catch) p.catch(() => {});
    } catch (_) {}
  }
  function ringStop() {
    if (ringAudio) {
      try { ringAudio.pause(); } catch (_) {}
    }
  }
  function callShow() {
    phone.open = true;
    phone.view = "call";
    phoneApplyShell();
    clearInterval(callTick);
    callTick = setInterval(() => {
      if (!phone.call) return clearInterval(callTick);
      if (phone.call.status === "active") phoneRender();
    }, 1000);
  }
  function callClear() {
    ringStop();
    clearInterval(callTick);
    phone.call = null;
    if (phone.view === "call") phone.view = "home";
    if (phone.open) phoneRender();
  }
  function phoneCallStart() {
    const fake = PHONE_CONTACTS.find((x) => x.id === phone.arg);
    if (fake) {
      phone.call = { role: "caller", name: fake.name, status: "calling", fake: true };
      ringStart();
      callShow();
      setTimeout(() => {
        if (!phone.call || !phone.call.fake) return;
        ringStop();
        phone.call.status = "nope";
        phoneRender();
        setTimeout(() => phone.call && phone.call.fake && callClear(), 2500);
      }, 3500);
      return;
    }
    const c = phone.data.contacts[phone.arg];
    if (c && contactStatus(c) === "accepted") cloudCallStart(c.uid, c.name);
  }

  function initPhone() {
    phoneLoad();
    phoneApplyShell();
    $("phone-fab").addEventListener("click", phoneToggle);
    $("ph-close").addEventListener("click", () => {
      phone.open = false;
      phone.max = false;
      phoneApplyShell();
    });
    $("ph-expand").addEventListener("click", () => {
      phone.max = !phone.max;
      phoneApplyShell();
    });
    $("ph-back").addEventListener("click", () => {
      if (phone.call) return;
      if (phone.view === "photo") phoneGo("gallery");
      else if (phone.view === "chat" || phone.view === "addcontact") phoneGo("zap");
      else phoneGo("home");
    });
    $("ph-home").addEventListener("click", () => {
      if (!phone.call && !phoneDead()) phoneGo("home");
    });
    $("ph-view").addEventListener("click", (e) => {
      if (phoneDead()) return;
      const app = e.target.closest("[data-app]");
      if (app) return phoneGo(app.dataset.app);
      const ct = e.target.closest("[data-contact]");
      if (ct) return phoneGo("chat", ct.dataset.contact);
      const ph = e.target.closest("[data-photo]");
      if (ph) return phoneGo("photo", Number(ph.dataset.photo));
      const act = e.target.closest("[data-act]");
      if (!act) return;
      const a = act.dataset.act;
      if (a === "shoot") phoneShoot();
      else if (a === "open-gallery") phoneGo("gallery");
      else if (a === "del-photo") {
        phone.data.gallery.splice(phone.arg, 1);
        phoneSave();
        phoneGo("gallery");
      } else if (a === "add-contact") phoneGo("addcontact");
      else if (a === "req-accept" || a === "req-decline") {
        const w = act.closest("[data-req]");
        if (w) (a === "req-accept" ? phoneAcceptRequest(w.dataset.req, phone.reqNames[w.dataset.req]) : phoneDeclineRequest(w.dataset.req));
      } else if (a === "call") phoneCallStart();
      else if (a === "call-accept") cloudCallAccept();
      else if (a === "call-reject") cloudCallEnd("rejected");
      else if (a === "call-end") (phone.call && phone.call.fake ? callClear() : cloudCallEnd("ended"));
      else if (a === "yt-toggle") ytCmd("toggle");
      else if (a === "yt-back") ytCmd("back");
      else if (a === "yt-fwd") ytCmd("fwd");
    });
    $("ph-view").addEventListener("submit", (e) => {
      e.preventDefault();
      if (e.target.id === "ph-compose") {
        const inp = $("ph-msg-input");
        const text = inp.value.trim();
        if (!text) return;
        inp.value = "";
        phoneSendMessage(text);
        const i2 = $("ph-msg-input");
        if (i2) i2.focus();
      } else if (e.target.id === "ph-add-form") phoneAddContact($("ph-add-name").value, $("ph-add-num").value);
      else if (e.target.id === "ph-yt-form") {
        ytPlay($("ph-yt-url").value);
        phoneRender();
      }
    });
    $("ph-view").addEventListener("input", (e) => {
      if (e.target.classList && e.target.classList.contains("ph-req-name")) {
        const w = e.target.closest("[data-req]");
        if (w) phone.reqNames[w.dataset.req] = e.target.value;
        return;
      }
      if (e.target.id !== "ph-notes") return;
      phone.data.notes = e.target.value;
      phoneSave();
    });
    window.addEventListener("resize", phonePlaceMusic);
    window.setInterval(phoneClock, 20000);
  }

  // ==========================================================================
  // 12e. ONLINE (Firebase Realtime Database + conta com e-mail/senha ou Google)
  //   Todos (mestre e jogadores) entram com uma CONTA: o uid é fixo, então o perfil,
  //   o número de telefone e os contatos voltam sempre iguais, em qualquer aparelho.
  //   Sala por código: o mestre publica estado/câmera/carros; cada jogador entra
  //   com nome + código, ganha um número de telefone fictício e um celular próprio
  //   (galeria, contatos, chat, ligações com voz WebRTC). O mestre controla a
  //   bateria e o "quebrado" de cada celular. Sem Firebase configurado, tudo
  //   continua funcionando só localmente.
  //   Estrutura em rooms/{código}: meta, state, cam, cars, images, players,
  //   phones, phoneData, numbers, requests (pedidos de contato), chats, inbox, calls.
  // ==========================================================================
  const ONLINE_KEY = "jojo_vtt_online_v1";
  const ROOM_KEY = "jojo_vtt_room_v1";
  const RTC_CFG = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };
  const cloud = {
    db: null,
    auth: null,
    user: null,
    ready: false,
    uid: null,
    room: null,
    master: false,
    name: "",
    number: "",
    images: {},
    imgSig: {},
    lastState: null,
    players: {},
    phones: {},
    chatRefs: {},
    throttles: {},
    unsubs: [],
  };
  const safeKey = (k) => String(k).replace(/[.#$\[\]\/]/g, "_");
  const rref = (path) => cloud.db.ref(`rooms/${cloud.room}/${path}`);
  const randomCode = () => {
    const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let c = "";
    for (let i = 0; i < 6; i++) c += A[Math.floor(Math.random() * A.length)];
    return c;
  };

  // ---------- conta (login persistente) ----------
  const AUTH_ERR = {
    "auth/invalid-email": "E-mail inválido.",
    "auth/missing-email": "Digite o e-mail.",
    "auth/missing-password": "Digite a senha.",
    "auth/weak-password": "Senha fraca: use pelo menos 6 caracteres.",
    "auth/email-already-in-use": "Esse e-mail já tem conta. Use \"Entrar\".",
    "auth/invalid-credential": "E-mail ou senha incorretos.",
    "auth/wrong-password": "E-mail ou senha incorretos.",
    "auth/user-not-found": "E-mail ou senha incorretos.",
    "auth/too-many-requests": "Muitas tentativas. Espere um pouco e tente de novo.",
    "auth/network-request-failed": "Sem conexão com a internet.",
    "auth/popup-closed-by-user": "Login com o Google cancelado.",
    "auth/cancelled-popup-request": "Login com o Google cancelado.",
    "auth/popup-blocked": "O navegador bloqueou a janela do Google. Libere os pop-ups.",
    "auth/unauthorized-domain": "Este endereço não está autorizado no Firebase (Authentication → Configurações → Domínios autorizados).",
    "auth/operation-not-allowed": "Esse tipo de login não está ativado no Firebase (veja o guia, passo 2).",
  };
  const authMsg = (err) => AUTH_ERR[err && err.code] || (err && err.message) || "Não foi possível entrar.";
  const accountLabel = () => (cloud.user ? cloud.user.displayName || cloud.user.email || "conta" : "");
  function cloudSetUser(u) {
    cloud.user = u || null;
    cloud.uid = u ? u.uid : null;
  }
  let cloudSetupP = null;
  function cloudSetup() {
    if (!cloudSetupP)
      cloudSetupP = (async () => {
        if (!CLOUD_OK) throw new Error("Firebase não configurado");
        if (!window.firebase.apps.length) window.firebase.initializeApp(FB);
        const auth = window.firebase.auth();
        try { await auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL); } catch (_) {}
        cloud.db = window.firebase.database();
        // espera o Firebase restaurar o login salvo neste navegador
        let user = await new Promise((res) => {
          const off = auth.onAuthStateChanged((u) => {
            off();
            res(u);
          });
        });
        // sessões anônimas da versão antiga não valem mais: exige conta
        if (user && user.isAnonymous) {
          try { await auth.signOut(); } catch (_) {}
          user = null;
        }
        cloud.auth = auth;
        cloudSetUser(user);
        cloud.ready = true;
        auth.onAuthStateChanged((u) => {
          if (u && u.isAnonymous) return;
          cloudSetUser(u);
          renderOnlineUI();
        });
      })().catch((err) => {
        cloudSetupP = null;
        throw err;
      });
    return cloudSetupP;
  }
  async function cloudInit() {
    await cloudSetup();
    if (!cloud.uid) throw new Error("Faça login para continuar.");
  }
  async function authLogin(email, pass) {
    await cloudSetup();
    cloudSetUser((await cloud.auth.signInWithEmailAndPassword(email, pass)).user);
  }
  async function authSignup(email, pass) {
    await cloudSetup();
    cloudSetUser((await cloud.auth.createUserWithEmailAndPassword(email, pass)).user);
  }
  async function authGoogle() {
    await cloudSetup();
    cloudSetUser((await cloud.auth.signInWithPopup(new window.firebase.auth.GoogleAuthProvider())).user);
  }
  async function authReset(email) {
    await cloudSetup();
    await cloud.auth.sendPasswordResetEmail(email);
  }
  async function authLogout() {
    await cloudSetup();
    cloudStop();
    cloud.room = null;
    cloud.master = false;
    cloud.players = {};
    cloud.phones = {};
    await cloud.auth.signOut();
    cloudSetUser(null);
    renderOnlineUI();
    renderGmPhones();
  }
  /** Formulário de login (e-mail/senha, criar conta, Google, esqueci a senha). Usado no mestre e na tela dos jogadores. */
  function mountAuthForm(host, onDone) {
    if (!host || host.dataset.mounted) return;
    host.dataset.mounted = "1";
    host.innerHTML = `<form class="auth-form" autocomplete="on">
      <label>E-mail<input type="email" name="email" autocomplete="email" placeholder="voce@email.com" /></label>
      <label>Senha<input type="password" name="password" autocomplete="current-password" placeholder="mínimo 6 caracteres" /></label>
      <p class="auth-err" role="alert"></p>
      <div class="auth-row">
        <button type="submit" class="auth-btn primary">Entrar</button>
        <button type="button" class="auth-btn" data-a="signup">Criar conta</button>
      </div>
      <button type="button" class="auth-btn" data-a="google">Entrar com o Google</button>
      <button type="button" class="auth-link" data-a="reset">Esqueci a senha</button>
    </form>`;
    const form = host.querySelector("form"),
      err = host.querySelector(".auth-err");
    const email = () => form.elements.email.value.trim(),
      pass = () => form.elements.password.value;
    const busy = (b) => host.querySelectorAll("button").forEach((x) => (x.disabled = b));
    const msg = (t, ok) => {
      err.textContent = t || "";
      err.classList.toggle("ok", !!ok);
    };
    const run = async (fn) => {
      msg("");
      busy(true);
      try {
        await fn();
        form.elements.password.value = "";
        if (onDone) onDone();
      } catch (e) {
        console.warn(e);
        msg(authMsg(e));
      }
      busy(false);
    };
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      run(() => authLogin(email(), pass()));
    });
    host.querySelector('[data-a="signup"]').addEventListener("click", () => run(() => authSignup(email(), pass())));
    host.querySelector('[data-a="google"]').addEventListener("click", () => run(authGoogle));
    host.querySelector('[data-a="reset"]').addEventListener("click", async () => {
      if (!email()) return msg("Digite seu e-mail acima e clique de novo.");
      try {
        await authReset(email());
        msg("Enviamos um e-mail para você redefinir a senha.", true);
      } catch (e) {
        msg(authMsg(e));
      }
    });
  }
  function cloudListen(ref, ev, fn) {
    ref.on(ev, fn);
    cloud.unsubs.push(() => ref.off(ev, fn));
  }
  function cloudStop() {
    cloud.unsubs.forEach((f) => {
      try { f(); } catch (_) {}
    });
    cloud.unsubs = [];
    Object.values(cloud.chatRefs).forEach((f) => f());
    cloud.chatRefs = {};
  }
  function cloudThrottle(key, ms, fn) {
    const t = cloud.throttles[key] || (cloud.throttles[key] = { last: 0, timer: 0, fn: null });
    t.fn = fn;
    if (t.timer) return;
    const wait = Math.max(0, ms - (Date.now() - t.last));
    t.timer = setTimeout(() => {
      t.timer = 0;
      t.last = Date.now();
      t.fn();
    }, wait);
  }

  // ---------- mestre ----------
  async function cloudCreateRoom() {
    await cloudInit();
    let code = "";
    for (let i = 0; i < 6; i++) {
      code = randomCode();
      const snap = await cloud.db.ref(`rooms/${code}/meta`).once("value");
      if (!snap.exists()) break;
    }
    await cloud.db.ref(`rooms/${code}/meta`).set({ master: cloud.uid, created: Date.now() });
    cloudStartMaster(code);
  }
  async function cloudResumeRoom() {
    if (!CLOUD_OK || cloud.room) return;
    let code = "";
    try { code = ROOM_PARAM || localStorage.getItem(ROOM_KEY) || ""; } catch (_) {}
    if (!code) return;
    try {
      await cloudSetup();
      if (!cloud.uid) return; // sem login: espera a conta
      const snap = await cloud.db.ref(`rooms/${code}/meta`).once("value");
      if (snap.exists() && snap.val().master === cloud.uid) cloudStartMaster(code);
    } catch (err) {
      console.warn("Não foi possível retomar a sala:", err);
    }
  }
  /** Índice "minhas salas" usado pelo painel (index.html). Falha em silêncio se a regra ainda não foi publicada. */
  function cloudIndexRoom(code, data) {
    try {
      if (!cloud.db || !cloud.uid) return;
      cloud.db.ref(`userRooms/${cloud.uid}/${code}`).update({ ...data, t: Date.now() }).catch(() => {});
    } catch (_) {}
  }
  function cloudStartMaster(code) {
    cloud.room = code;
    cloud.master = true;
    cloudIndexRoom(code, { role: "master" });
    try { localStorage.setItem(ROOM_KEY, code); } catch (_) {}
    cloudListen(rref("players"), "value", (snap) => {
      cloud.players = snap.val() || {};
      renderOnlineUI();
    });
    cloudListen(rref("phones"), "value", (snap) => {
      cloud.phones = snap.val() || {};
      renderGmPhones();
    });
    cloud.imgSig = {};
    broadcastStateNow();
    sendCam(false);
    renderOnlineUI();
  }
  async function cloudCloseRoom() {
    if (!cloud.room || !cloud.master) return;
    const code = cloud.room;
    cloudStop();
    try { await cloud.db.ref(`rooms/${code}`).remove(); } catch (err) { console.warn(err); }
    cloud.room = null;
    cloud.master = false;
    cloud.players = {};
    cloud.phones = {};
    try { localStorage.removeItem(ROOM_KEY); } catch (_) {}
    try { cloud.db.ref(`userRooms/${cloud.uid}/${code}`).remove().catch(() => {}); } catch (_) {}
    renderOnlineUI();
    renderGmPhones();
  }

  function cloudSend(msg) {
    if (!cloud.room || !cloud.master) return;
    if (msg.t === "state") {
      const payload = { ...msg.payload, tokens: (msg.payload.tokens || []).map((t) => ({ ...t })) };
      for (const t of payload.tokens) {
        if (typeof t.image === "string" && t.image.startsWith("data:")) {
          const sig = `${t.image.length}:${t.image.slice(-32)}`;
          if (cloud.imgSig[t.id] !== sig) {
            cloud.imgSig[t.id] = sig;
            rref(`images/${safeKey(t.id)}`).set(t.image).catch(() => {});
          }
          t.image = `@img:${t.id}`;
        }
      }
      cloudThrottle("state", 250, () =>
        rref("state").set({ json: JSON.stringify(payload), camMode: msg.camMode || "free", n: Date.now() }).catch((e) => console.warn("state:", e)),
      );
    } else if (msg.t === "cam") {
      cloudThrottle("cam", 100, () =>
        rref("cam").set({ cam: JSON.stringify(msg.cam), mode: msg.mode || "free", live: msg.live ? 1 : 0, n: Date.now() }).catch(() => {}),
      );
    } else if (msg.t === "cars" && msg.cars && msg.cars[0]) {
      const c = msg.cars[0];
      cloudThrottle("cars", 120, () => rref("cars").set({ id: c.id, cx: c.cx, cy: c.cy, rot: c.rot, n: Date.now() }).catch(() => {}));
    }
  }

  function roomLink() {
    const u = new URL(location.href);
    u.search = `?view=players&room=${cloud.room}`;
    u.hash = "";
    return u.toString();
  }

  function renderOnlineUI() {
    const box = $("room-box");
    if (!box) return;
    $("room-off").hidden = CLOUD_OK;
    const logged = !!cloud.uid;
    const ah = $("auth-host");
    ah.hidden = !CLOUD_OK || !cloud.ready || logged;
    if (!ah.hidden) mountAuthForm(ah, () => { renderOnlineUI(); cloudResumeRoom(); });
    $("account-row").hidden = !CLOUD_OK || !logged;
    $("account-name").textContent = accountLabel();
    $("btn-room-create").hidden = !CLOUD_OK || !logged || !!cloud.room;
    $("room-info").hidden = !cloud.room;
    if (!cloud.room) return;
    $("room-code").textContent = cloud.room;
    const list = Object.entries(cloud.players);
    $("room-players").innerHTML = list.length
      ? list
          .map(([uid, p]) => `<li><span class="dot ${p.online ? "on" : ""}"></span>${escapeHTML(p.name || "?")} <small>${escapeHTML(fmtNumber(p.number))}</small></li>`)
          .join("")
      : '<li class="hint">Ninguém entrou ainda.</li>';
  }

  function renderGmPhones() {
    const box = $("gm-phones");
    if (!box) return;
    const list = Object.entries(cloud.players);
    if (!cloud.room || !list.length) {
      box.innerHTML = '<p class="hint" style="margin:0">Crie uma sala online e espere os jogadores entrarem para controlar os celulares.</p>';
      return;
    }
    // não refaz a lista enquanto o mestre está mexendo num controle
    if (box.contains(document.activeElement) && document.activeElement.matches("input")) return;
    box.innerHTML = list
      .map(([uid, p]) => {
        const ph = cloud.phones[uid] || { battery: 100, broken: false };
        return `<div class="gm-phone" data-uid="${escapeHTML(uid)}">
          <div class="gm-phone-head"><b>${escapeHTML(p.name || "?")}</b><small>${escapeHTML(fmtNumber(p.number))}</small><span class="gm-bat">${ph.battery}%</span></div>
          <input type="range" min="0" max="100" step="1" value="${ph.battery}" data-bat />
          <div class="row">
            <button class="btn btn-sm" type="button" data-bat-set="0">0%</button>
            <button class="btn btn-sm" type="button" data-bat-add="-10">-10</button>
            <button class="btn btn-sm" type="button" data-bat-add="10">+10</button>
            <button class="btn btn-sm" type="button" data-bat-set="100">100%</button>
          </div>
          <label class="check"><span>Celular quebrado (tela falhando)</span><input type="checkbox" data-broken ${ph.broken ? "checked" : ""} /></label>
        </div>`;
      })
      .join("");
  }
  function gmSetPhone(uid, patch) {
    if (!cloud.room || !cloud.master) return;
    const cur = cloud.phones[uid] || { battery: 100, broken: false };
    const next = { ...cur, ...patch };
    next.battery = clamp(Math.round(Number(next.battery) || 0), 0, 100);
    cloud.phones[uid] = next;
    rref(`phones/${uid}`).update({ battery: next.battery, broken: !!next.broken }).catch(() => {});
  }
  function bindOnlineEvents() {
    $("btn-room-create").addEventListener("click", () =>
      cloudCreateRoom().catch((err) => {
        console.warn(err);
        showToast(
          err && /login/i.test(err.message || "")
            ? err.message
            : "Não foi possível criar a sala. Confira o firebase-config.js e as regras.",
          "warn",
        );
      }),
    );
    $("btn-auth-out").addEventListener("click", () =>
      authLogout().catch((err) => showToast(authMsg(err), "warn")),
    );
    $("btn-room-close").addEventListener("click", () =>
      openConfirm({
        title: "Encerrar sala online?",
        message: "Os jogadores serão desconectados e os dados da sala (celulares, conversas) serão apagados.",
        confirmText: "Encerrar",
        onConfirm: cloudCloseRoom,
      }),
    );
    $("btn-room-copy").addEventListener("click", () => {
      const link = roomLink();
      if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => showToast("Link da sala copiado.", "ok"), () => window.prompt("Link da sala:", link));
      else window.prompt("Link da sala:", link);
    });
    const gp = $("gm-phones");
    gp.addEventListener("input", (e) => {
      const w = e.target.closest("[data-uid]");
      if (w && e.target.matches("[data-bat]")) {
        w.querySelector(".gm-bat").textContent = `${e.target.value}%`;
        cloudThrottle(`bat-${w.dataset.uid}`, 150, () => gmSetPhone(w.dataset.uid, { battery: Number(e.target.value) }));
      }
    });
    gp.addEventListener("change", (e) => {
      const w = e.target.closest("[data-uid]");
      if (w && e.target.matches("[data-broken]")) gmSetPhone(w.dataset.uid, { broken: e.target.checked });
    });
    gp.addEventListener("click", (e) => {
      const w = e.target.closest("[data-uid]");
      if (!w) return;
      const uid = w.dataset.uid;
      const cur = (cloud.phones[uid] || { battery: 100 }).battery;
      const set = e.target.closest("[data-bat-set]"),
        add = e.target.closest("[data-bat-add]");
      if (set) gmSetPhone(uid, { battery: Number(set.dataset.batSet) });
      else if (add) gmSetPhone(uid, { battery: cur + Number(add.dataset.batAdd) });
      else return;
      box_refresh();
    });
    const box_refresh = () => {
      const a = document.activeElement;
      if (a && a.blur) a.blur();
      renderGmPhones();
    };
    renderOnlineUI();
    renderGmPhones();
    if (CLOUD_OK)
      cloudSetup()
        .then(() => {
          renderOnlineUI();
          return cloudResumeRoom();
        })
        .catch((err) => console.warn("Firebase:", err));
  }

  // ---------- jogador ----------
  function joinError(msg) {
    const e = $("join-err");
    if (e) e.textContent = msg || "";
  }
  async function cloudJoin(code, name) {
    code = String(code || "").trim().toUpperCase();
    name = String(name || "").trim().slice(0, 24);
    if (!name) throw new Error("Digite seu nome.");
    if (code.length < 4) throw new Error("Digite o código da sala.");
    await cloudInit();
    const meta = await cloud.db.ref(`rooms/${code}/meta`).once("value");
    if (!meta.exists()) throw new Error("Sala não encontrada.");
    cloud.room = code;
    cloud.master = false;
    cloud.name = name;
    // número fictício único (reaproveitado se o jogador voltar)
    const me = await rref(`players/${cloud.uid}`).once("value");
    let number = me.exists() && me.val().number;
    if (!number) {
      for (let i = 0; i < 12 && !number; i++) {
        const n = genNumber();
        const s = await rref(`numbers/${n}`).once("value");
        if (!s.exists()) {
          await rref(`numbers/${n}`).set(cloud.uid);
          number = n;
        }
      }
    }
    if (!number) throw new Error("Não foi possível gerar um número. Tente de novo.");
    cloud.number = number;
    await rref(`players/${cloud.uid}`).update({ name, number, online: true, joined: Date.now() });
    cloudIndexRoom(code, { role: "player", name });
    rref(`players/${cloud.uid}/online`).onDisconnect().set(false);
    const ph = await rref(`phones/${cloud.uid}`).once("value");
    if (!ph.exists()) await rref(`phones/${cloud.uid}`).set({ battery: 100, broken: false });
    try { localStorage.setItem(ONLINE_KEY, JSON.stringify({ room: code, name, uid: cloud.uid })); } catch (_) {}

    // dados do celular
    const pd = await rref(`phoneData/${cloud.uid}`).once("value");
    if (pd.exists()) phoneFill(pd.val());
    phone.requests = {};
    for (const [n, c] of Object.entries(phone.data.contacts || {})) {
      cloudListenChat(n, c.uid);
      if (c.status === "pending") cloudWatchRequest(n, c.uid);
    }
    cloudListen(rref(`requests/${cloud.uid}`), "value", (snap) => onRequests(snap.val() || {}));

    // transmissão do mestre
    cloudListen(rref("state"), "value", (snap) => onCloudState(snap.val()));
    const onImg = (snap) => {
      cloud.images[snap.key] = snap.val();
      cloudThrottle("imgs", 200, applyCloudState);
    };
    cloudListen(rref("images"), "child_added", onImg);
    cloudListen(rref("images"), "child_changed", onImg);
    cloudListen(rref("cam"), "value", (snap) => {
      const v = snap.val();
      if (!v) return;
      try {
        applyRemoteCam({ cam: JSON.parse(v.cam), mode: v.mode, live: !!v.live, smooth: true });
      } catch (_) {}
    });
    cloudListen(rref("cars"), "value", (snap) => {
      const v = snap.val();
      if (v) applyRemoteCars({ cars: [v] });
    });
    cloudListen(rref(`phones/${cloud.uid}`), "value", (snap) => {
      const v = snap.val();
      if (!v) return;
      phone.health = { battery: clamp(Number(v.battery) || 0, 0, 100), broken: !!v.broken };
      phoneApplyHealth();
    });
    cloudListen(rref(`inbox/${cloud.uid}/call`), "value", (snap) => onIncomingCall(snap.val()));
    phoneRender();
    phoneMigrateContacts();
  }

  function onCloudState(val) {
    if (!val || !val.json) return;
    try {
      cloud.lastState = { payload: JSON.parse(val.json), camMode: val.camMode || "free" };
    } catch (_) {
      return;
    }
    applyCloudState();
  }
  function applyCloudState() {
    const ls = cloud.lastState;
    if (!ls) return;
    const payload = JSON.parse(JSON.stringify(ls.payload));
    for (const t of payload.tokens || [])
      if (typeof t.image === "string" && t.image.startsWith("@img:")) t.image = cloud.images[safeKey(t.image.slice(5))] || "";
    applyRemoteState({ payload, camMode: ls.camMode });
  }

  function cloudSavePhone() {
    if (!cloud.room || !cloud.uid) return;
    const d = phone.data;
    rref(`phoneData/${cloud.uid}`)
      .set({ gallery: d.gallery.slice(0, 6), notes: d.notes || "", contacts: d.contacts || {} })
      .catch((e) => console.warn("phoneData:", e));
  }
  async function cloudLookupNumber(digits) {
    const s = await rref(`numbers/${digits}`).once("value");
    return s.exists() ? s.val() : null;
  }
  async function cloudPlayerName(uid) {
    const s = await rref(`players/${uid}/name`).once("value");
    return s.exists() ? s.val() : "";
  }
  const chatId = (a, b) => [a, b].sort().join("_");

  // ---------- pedidos de contato (o outro jogador precisa aceitar) ----------
  /** Envia o pedido (uma vez só por par). Devolve o status atual: pending | accepted | declined. */
  async function cloudSendRequest(peerUid) {
    const ref = rref(`requests/${peerUid}/${cloud.uid}`);
    const snap = await ref.once("value");
    if (snap.exists()) return (snap.val() && snap.val().status) || "pending";
    await ref.set({ status: "pending", number: cloud.number, t: Date.now() });
    return "pending";
  }
  /** Quem pediu fica sabendo quando o outro aceita ou recusa. */
  function cloudWatchRequest(digits, uid) {
    const key = `req:${uid}`;
    if (cloud.chatRefs[key]) return;
    const ref = rref(`requests/${uid}/${cloud.uid}`);
    const fn = (snap) => {
      const v = snap.val();
      const c = phone.data.contacts[digits];
      if (!v || !c || !v.status || c.status === v.status) return;
      const was = c.status;
      c.status = v.status;
      phoneSave();
      if (v.status === "accepted" && was !== "accepted") {
        showToast(`${c.name} aceitou o seu contato.`, "ok");
        phoneNotify();
      }
      if (phone.open) phoneRender();
    };
    ref.on("value", fn);
    cloud.chatRefs[key] = () => ref.off("value", fn);
  }
  function onRequests(map) {
    const prev = phone.requests || {};
    phone.requests = map;
    let fresh = false;
    for (const [uid, r] of Object.entries(map)) {
      if (!r || !r.number || r.status !== "pending") continue;
      const n = String(r.number);
      const mine = phone.data.contacts[n];
      if (mine && mine.uid === uid && mine.status !== "declined") {
        phoneAcceptRequest(uid, ""); // os dois se adicionaram: aceita sozinho
        continue;
      }
      cloudListenChat(n, uid); // para mostrar o que a pessoa já mandou
      if (!prev[uid] || prev[uid].status !== "pending") fresh = true;
    }
    if (fresh) phoneNotify();
    if (phone.open && (phone.view === "zap" || phone.view === "home")) phoneRender();
  }
  function phoneAcceptRequest(uid, name) {
    const r = phone.requests[uid];
    if (!r) return;
    const n = String(r.number);
    const ex = phone.data.contacts[n];
    const nm = String(name || "").trim() || (ex && ex.name) || fmtNumber(n);
    phone.data.contacts[n] = { name: nm.slice(0, 30), uid, status: "accepted" };
    r.status = "accepted";
    delete phone.reqNames[uid];
    phoneSave();
    cloudListenChat(n, uid);
    rref(`requests/${cloud.uid}/${uid}`).update({ status: "accepted" }).catch((e) => console.warn("requests:", e));
    if (phone.open) phoneRender();
  }
  function phoneDeclineRequest(uid) {
    const r = phone.requests[uid];
    if (!r) return;
    r.status = "declined";
    delete phone.reqNames[uid];
    rref(`requests/${cloud.uid}/${uid}`).update({ status: "declined" }).catch((e) => console.warn("requests:", e));
    if (phone.open) phoneRender();
  }
  /** Contatos criados antes dos pedidos existirem (sem status) viram pedidos agora. */
  async function phoneMigrateContacts() {
    let changed = false;
    for (const [n, c] of Object.entries(phone.data.contacts || {})) {
      if (c.status) continue;
      try {
        c.status = await cloudSendRequest(c.uid);
        changed = true;
        if (c.status === "pending") cloudWatchRequest(n, c.uid);
      } catch (e) {
        console.warn("migração de contato:", e);
      }
    }
    if (changed) {
      phoneSave();
      if (phone.open) phoneRender();
    }
  }
  function cloudListenChat(digits, otherUid) {
    if (cloud.chatRefs[digits]) return;
    const ref = rref(`chats/${chatId(cloud.uid, otherUid)}`).limitToLast(100);
    phone.cloudChats[digits] = [];
    const fn = (snap) => {
      const m = snap.val();
      if (!m) return;
      phone.cloudChats[digits].push(m);
      if (m.from !== cloud.uid) phoneNotify();
      if (phone.open && (phone.view === "zap" || (phone.view === "chat" && phone.arg === digits))) phoneRender();
    };
    ref.on("child_added", fn);
    cloud.chatRefs[digits] = () => ref.off("child_added", fn);
  }
  function cloudSendChat(otherUid, text) {
    const known = contactByUid(otherUid);
    if (known && contactStatus(known[1]) === "declined") return;
    rref(`chats/${chatId(cloud.uid, otherUid)}`).push({ from: cloud.uid, text, t: Date.now() }).catch(() => {});
  }

  // ---------- ligações (sinalização no Firebase, voz por WebRTC) ----------
  let rtc = null;
  function rtcCleanup() {
    if (!rtc) return;
    try { rtc.pc && rtc.pc.close(); } catch (_) {}
    try { rtc.local && rtc.local.getTracks().forEach((t) => t.stop()); } catch (_) {}
    rtc.unsubs.forEach((f) => { try { f(); } catch (_) {} });
    rtc = null;
    const a = $("ph-remote-audio");
    if (a) a.srcObject = null;
  }
  async function rtcStart(role, id) {
    rtcCleanup();
    rtc = { pc: null, local: null, unsubs: [], pending: [], haveRemote: false };
    const pc = new RTCPeerConnection(RTC_CFG);
    rtc.pc = pc;
    rtc.local = await navigator.mediaDevices.getUserMedia({ audio: true });
    rtc.local.getTracks().forEach((t) => pc.addTrack(t, rtc.local));
    pc.ontrack = (e) => {
      const a = $("ph-remote-audio");
      a.srcObject = e.streams[0];
      const p = a.play();
      if (p && p.catch) p.catch(() => {});
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) rref(`calls/${id}/ice_${role}`).push(JSON.stringify(e.candidate));
    };
    const other = role === "caller" ? "callee" : "caller";
    const iceRef = rref(`calls/${id}/ice_${other}`);
    const onIce = (snap) => {
      try {
        const c = JSON.parse(snap.val());
        if (rtc && rtc.haveRemote) pc.addIceCandidate(c).catch(() => {});
        else if (rtc) rtc.pending.push(c);
      } catch (_) {}
    };
    iceRef.on("child_added", onIce);
    rtc.unsubs.push(() => iceRef.off("child_added", onIce));
    const flush = () => {
      rtc.haveRemote = true;
      rtc.pending.splice(0).forEach((c) => pc.addIceCandidate(c).catch(() => {}));
    };
    if (role === "caller") {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await rref(`calls/${id}/offer`).set(JSON.stringify(offer));
      const aRef = rref(`calls/${id}/answer`);
      const onAns = async (snap) => {
        if (!snap.exists() || !rtc || rtc.haveRemote) return;
        await pc.setRemoteDescription(JSON.parse(snap.val()));
        flush();
      };
      aRef.on("value", onAns);
      rtc.unsubs.push(() => aRef.off("value", onAns));
    } else {
      const oRef = rref(`calls/${id}/offer`);
      const onOffer = async (snap) => {
        if (!snap.exists() || !rtc || rtc.haveRemote) return;
        await pc.setRemoteDescription(JSON.parse(snap.val()));
        flush();
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        await rref(`calls/${id}/answer`).set(JSON.stringify(ans));
      };
      oRef.on("value", onOffer);
      rtc.unsubs.push(() => oRef.off("value", onOffer));
    }
  }

  let callWatch = null;
  function watchCall(id) {
    if (callWatch) callWatch();
    const ref = rref(`calls/${id}/status`);
    const fn = (snap) => {
      const st = snap.val();
      const c = phone.call;
      if (!c || c.id !== id) return;
      if (st === "active" && c.status !== "active") {
        c.status = "active";
        c.startedAt = Date.now();
        ringStop();
        rtcStart(c.role, id).catch((err) => {
          console.warn("Voz indisponível:", err);
          showToast("Não foi possível abrir o microfone. O chat continua funcionando.", "warn");
        });
        phoneRender();
      } else if (st === "ended" || st === "rejected") {
        showToast(st === "rejected" ? "Ligação recusada." : "Ligação encerrada.");
        callFinish(false);
      }
    };
    ref.on("value", fn);
    callWatch = () => ref.off("value", fn);
  }
  function callFinish(write) {
    const c = phone.call;
    if (callWatch) callWatch();
    callWatch = null;
    rtcCleanup();
    if (c && c.id && write) {
      rref(`calls/${c.id}/status`).set(write).catch(() => {});
      rref(`inbox/${c.role === "caller" ? c.peer : cloud.uid}/call`).remove().catch(() => {});
    }
    callClear();
  }
  function cloudCallStart(peerUid, name) {
    if (phone.call) return;
    const id = rref("calls").push().key;
    phone.call = { id, role: "caller", peer: peerUid, name, status: "calling" };
    rref(`calls/${id}`).set({ from: cloud.uid, to: peerUid, fromName: cloud.name, status: "ringing", n: Date.now() });
    rref(`inbox/${peerUid}/call`).set({ id, from: cloud.uid, fromName: cloud.name });
    watchCall(id);
    ringStart();
    callShow();
    setTimeout(() => {
      if (phone.call && phone.call.id === id && phone.call.status === "calling") cloudCallEnd("ended");
    }, 45000);
  }
  function onIncomingCall(v) {
    if (!v || !v.id) return;
    if (phone.call) return;
    if (phoneDead()) {
      rref(`calls/${v.id}/status`).set("rejected").catch(() => {});
      rref(`inbox/${cloud.uid}/call`).remove().catch(() => {});
      return;
    }
    const known = contactByUid(v.from);
    if (!known || contactStatus(known[1]) !== "accepted") {
      // só toca para quem está nos seus contatos
      rref(`calls/${v.id}/status`).set("rejected").catch(() => {});
      rref(`inbox/${cloud.uid}/call`).remove().catch(() => {});
      return;
    }
    phone.call = { id: v.id, role: "callee", peer: v.from, name: known[1].name || v.fromName || "Número desconhecido", status: "ringing" };
    watchCall(v.id);
    ringStart();
    callShow();
  }
  function cloudCallAccept() {
    const c = phone.call;
    if (!c || c.role !== "callee") return;
    ringStop();
    rref(`calls/${c.id}/status`).set("active").catch(() => {});
    rref(`inbox/${cloud.uid}/call`).remove().catch(() => {});
  }
  function cloudCallEnd(status) {
    callFinish(status || "ended");
  }

  async function cloudPlayerBoot() {
    const form = $("join-form"),
      name = $("join-name"),
      room = $("join-room"),
      authCard = $("join-auth-card");
    const urlRoom = (PARAMS.get("room") || "").toUpperCase();
    $("join-screen").hidden = false;
    try {
      await cloudSetup();
    } catch (err) {
      console.warn(err);
      authCard.hidden = false;
      $("join-auth").innerHTML = '<p class="auth-err">Não foi possível conectar ao Firebase. Confira o firebase-config.js.</p>';
      return;
    }
    const savedFor = () => {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(ONLINE_KEY) || "null"); } catch (_) {}
      return saved && saved.uid === cloud.uid ? saved : null; // só vale para a mesma conta
    };
    const showStep = () => {
      const logged = !!cloud.uid;
      authCard.hidden = logged;
      form.hidden = !logged;
      if (!logged) return;
      $("join-who").textContent = accountLabel();
      const saved = savedFor();
      const fallback = (cloud.user.displayName || (cloud.user.email || "").split("@")[0] || "").slice(0, 24);
      if (!name.value) name.value = (saved && saved.name) || fallback;
      if (!room.value) room.value = urlRoom || (saved && saved.room) || "";
    };
    const go = async () => {
      joinError("");
      $("join-btn").disabled = true;
      try {
        await cloudJoin(room.value, name.value);
        $("join-screen").hidden = true;
      } catch (err) {
        console.warn(err);
        joinError(err && err.message ? err.message : "Não foi possível entrar.");
        cloudStop();
        cloud.room = null;
      }
      $("join-btn").disabled = false;
    };
    const tryAuto = () => {
      const saved = savedFor();
      if (saved && saved.name && saved.room && (!urlRoom || urlRoom === saved.room)) {
        name.value = saved.name;
        room.value = saved.room;
        go(); // volta direto para a mesa, com o mesmo perfil
      }
    };
    mountAuthForm($("join-auth"), () => {
      showStep();
      tryAuto();
    });
    $("join-logout").addEventListener("click", async () => {
      try { await authLogout(); } catch (_) {}
      name.value = "";
      joinError("");
      showStep();
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      go();
    });
    showStep();
    if (cloud.uid) tryAuto();
  }

  // ==========================================================================
  // 12d. NÉVOA DE VISÃO (2ª névoa em grid, dentro da área já explorada)
  //   Igual à névoa de guerra (células de 15 m, extrusão de 60 m que cobre árvores e
  //   prédios), mas só nas células JÁ EXPLORADAS e com escuridão graduada: perto dos
  //   jogadores (e dos postes acesos) fica nítido; quanto mais longe, mais escuro.
  //   6 faixas de escuridão = 6 camadas com opacidade fixa. No mestre fica a 55%.
  // ==========================================================================
  const VF_OPACITY = [0.14, 0.3, 0.46, 0.62, 0.78, 0.92];
  const VF_GM_STRENGTH = 0.55;
  const VF_CLEAR = 0.3; // até 30% do alcance a imagem fica 100% nítida
  let vfTimer = 0,
    vfLast = 0;

  const vfStrength = () => (state.viewMode === "player" ? 1 : VF_GM_STRENGTH);
  const visionRadiusMeters = () => state.visionFog.radius * (VISION_MULT[state.lightPreset] || 1);

  function visionFogGeoJSON() {
    const features = [];
    if (!state.visionFog.on) return { type: "FeatureCollection", features };
    const Rc = visionRadiusMeters() / CELL_METERS; // alcance em células
    const lights = []; // [col, row, alcance em células] (coordenadas fracionárias)
    for (const t of state.tokens) {
      if (t.type !== "player") continue;
      const [lng, lat] = tokenPosition(t);
      lights.push([(lng - BOUNDS.west) / DLON, (lat - BOUNDS.south) / DLAT, Rc]);
    }
    for (const d of state.drawings)
      if (d.type === "pole" && poleIsOn(d))
        lights.push([(d.cx - BOUNDS.west) / DLON, (d.cy - BOUNDS.south) / DLAT, poleLightRadius(d) / CELL_METERS]);

    const bandOf = (col, row) => {
      let u = Infinity;
      for (const [lc, lr, rad] of lights) {
        const dx = col + 0.5 - lc,
          dy = row + 0.5 - lr;
        const k = Math.sqrt(dx * dx + dy * dy) / rad;
        if (k < u) u = k;
      }
      if (u <= VF_CLEAR) return -1;
      const a = u >= 1 ? 1 : (u - VF_CLEAR) / (1 - VF_CLEAR);
      const e = a * a * (3 - 2 * a); // suaviza a transição
      if (e < 0.07) return -1;
      return Math.min(VF_OPACITY.length - 1, Math.floor(e * VF_OPACITY.length));
    };

    for (let row = 0; row < GRID_ROWS; row++) {
      const south = BOUNDS.south + row * DLAT,
        north = south + DLAT;
      let start = -1,
        cur = -1;
      const flush = (end) => {
        if (cur < 0) return;
        const w = BOUNDS.west + start * DLON,
          e = BOUNDS.west + end * DLON;
        features.push({
          type: "Feature",
          properties: { b: cur },
          geometry: { type: "Polygon", coordinates: [[[w, south], [e, south], [e, north], [w, north], [w, south]]] },
        });
      };
      for (let col = 0; col <= GRID_COLS; col++) {
        const b = col < GRID_COLS && state.explored[cellIndex(col, row)] ? bandOf(col, row) : -1;
        if (b !== cur) {
          flush(col);
          cur = b;
          start = col;
        }
      }
    }
    return { type: "FeatureCollection", features };
  }

  function addVisionFogLayers() {
    map.addSource("vfog-source", { type: "geojson", data: EMPTY_FC });
    VF_OPACITY.forEach((o, i) =>
      map.addLayer({
        id: `vfog-${i}`,
        type: "fill-extrusion",
        source: "vfog-source",
        filter: ["==", ["get", "b"], i],
        paint: {
          "fill-extrusion-color": "#0a0514",
          "fill-extrusion-base": 0,
          "fill-extrusion-height": 60,
          "fill-extrusion-opacity": o * vfStrength(),
          "fill-extrusion-vertical-gradient": false,
        },
      }),
    );
  }

  function applyVisionFogStrength() {
    if (!mapLoaded) return;
    VF_OPACITY.forEach((o, i) => {
      if (map.getLayer(`vfog-${i}`)) map.setPaintProperty(`vfog-${i}`, "fill-extrusion-opacity", o * vfStrength());
    });
  }

  function refreshVisionFog() {
    if (!mapLoaded) return;
    const src = map.getSource("vfog-source");
    if (src) src.setData(visionFogGeoJSON());
  }

  /** Recalcula a névoa de visão (no máximo ~5x por segundo, pois mexe em milhares de células). */
  function drawVisionFogSoon() {
    if (vfTimer) return;
    const wait = Math.max(0, 200 - (performance.now() - vfLast));
    vfTimer = setTimeout(() => {
      vfTimer = 0;
      vfLast = performance.now();
      refreshVisionFog();
    }, wait);
  }

  function syncVisionFogUI() {
    const chk = $("chk-vision-fog");
    if (!chk) return;
    chk.checked = state.visionFog.on;
    $("rng-vision-fog").value = state.visionFog.radius;
    $("out-vision-fog").textContent = `${state.visionFog.radius} m`;
    $("vision-fog-opts").hidden = !state.visionFog.on;
  }

  function bindVisionFogEvents() {
    $("chk-vision-fog").addEventListener("change", (e) => {
      state.visionFog.on = e.target.checked;
      syncVisionFogUI();
      drawVisionFogSoon();
      persistState();
    });
    $("rng-vision-fog").addEventListener("input", (e) => {
      state.visionFog.radius = clamp(Number(e.target.value) || 100, 30, 400);
      $("out-vision-fog").textContent = `${state.visionFog.radius} m`;
      drawVisionFogSoon();
      persistSoon();
    });
  }

  // ==========================================================================
  // 13. BOOTSTRAP
  // ==========================================================================
  function bootstrapPlayers() {
    document.body.classList.remove("sb-open");
    document.body.classList.add("players-only");
    document.title = "JoJo VTT — Visão dos jogadores";
    loadInitialState();
    state.viewMode = "player";
    state.selectedTokenId = null;
    state.selectedTokenIds = [];
    state.selectedObjectId = null;
    state.selectedObjectIds = [];
    window.setInterval(swayTrees, 120);
    window.setInterval(tickPoleFlicker, 70);
    window.setInterval(tickSmoke, 100);
    initMap();
    initPhone();
    if (PLAYERS_ONLINE) cloudPlayerBoot();
    else if (syncChan) {
      syncChan.onmessage = onSyncMessage;
      syncChan.postMessage({ t: "hello" }); // pede o estado atual ao mestre
    }
    window.addEventListener("keydown", playersKeys);
    requestAnimationFrame(chaseTick);
  }

  function bootstrap() {
    if (PLAYERS_MODE) {
      bootstrapPlayers();
      return;
    }
    renderIconPicker();
    loadInitialState();
    bindEvents();
    applySidebarUI();
    applyToolUI();
    applyViewModeUI();
    applyLayersUI();
    $("chk-wind").checked = state.wind;
    $("chk-shadows").checked = state.shadows;
    $("chk-light-sidebar").checked = state.lightSidebar;
    $("chk-map-labels").checked = state.showMapLabels;
    syncBuildUI();
    updateHistoryButtons();
    window.setInterval(swayTrees, 120);
    window.setInterval(tickPoleFlicker, 70);
    window.setInterval(tickSmoke, 100);
    renderTokenList();
    renderPinList();
    updateExploredBadge();
    initMap();
  }

  window.addEventListener("DOMContentLoaded", bootstrap);
})();
