/**
 * Xandre — tests/store.test.mjs
 * PR 1 (Config + Geo + Estado + Store)
 *
 * Testes Node sem dependências: `node --test tests/store.test.mjs`
 * (ou `node tests/store.test.mjs` — os asserts falham com exceção).
 *
 * Stubs fiéis (documentados em docs/PR1.md): `sanitizeObject` e
 * `isVehicle` aqui são os equivalentes mínimos da seção 5a — o
 * suficiente para exercitar `applyPayload()` sem importar o PR 3.
 * `sanitizeObject` devolve uma cópia do objeto (ou null se inválido);
 * `isVehicle` aceita os 4 tipos de veículo do original
 * (car/bus/metro/bike, via VEHICLE_SPEC).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { getRegion } from "../src/config/regions.js";
import { createGeo, effVision, tokenPosition } from "../src/core/geo.js";
import { createState } from "../src/core/state.js";
import {
  createStore,
  createMemoryStorage,
  encodeRLE,
  decodeRLE,
  remapExplored,
  resolveEnv,
} from "../src/core/store.js";

// --- stubs fiéis da seção 5a (PR 3) ---------------------------------------
const deps = {
  sanitizeObject: (d) => (d && typeof d === "object" ? { ...d } : null),
  isVehicle: (d) => !!d && ["car", "bus", "metro", "bike"].includes(d.type),
  maxObjects: 800,
};

// --- fábrica de store fresca por teste ------------------------------------
function makeStore({ search = "", storage = null, storeDeps = deps, hooks = {} } = {}) {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, { isWideScreen: true });
  const store = createStore({
    state,
    geo,
    region,
    deps: storeDeps,
    storage: storage || createMemoryStorage(),
    env: resolveEnv({ search }),
    hooks,
  });
  return { region, geo, state, store };
}

function countingStorage() {
  const inner = createMemoryStorage();
  let sets = 0;
  return {
    inner,
    get sets() {
      return sets;
    },
    getItem: (k) => inner.getItem(k),
    setItem: (k, v) => {
      sets++;
      inner.setItem(k, v);
    },
    removeItem: (k) => inner.removeItem(k),
  };
}

// ---------------------------------------------------------------------------
test("RLE: ida e volta preservam a névoa", () => {
  const { geo } = makeStore();
  const arr = new Uint8Array(geo.cols * geo.rows);
  arr[0] = 1;
  arr[1] = 1;
  arr[2] = 1;
  arr[100] = 1;
  arr[geo.cols] = 1;
  const runs = encodeRLE(arr);
  assert.deepEqual(runs, [
    [0, 3],
    [100, 1],
    [geo.cols, 1],
  ]);
  assert.deepEqual(Array.from(decodeRLE(runs, geo)), Array.from(arr));
  assert.deepEqual(encodeRLE(new Uint8Array(10)), []);
});

test("decodeRLE: runs inválidos não quebram e não escrevem fora", () => {
  const { geo } = makeStore();
  const arr = decodeRLE(null, geo);
  assert.equal(arr.length, geo.cols * geo.rows);
  assert.equal(arr.reduce((a, b) => a + b, 0), 0);
  const arr2 = decodeRLE([[ -5, 10 ], [999999, 5], "lixo", [10]], geo);
  assert.equal(arr2[0], 1);
  assert.equal(arr2[4], 1);
  assert.equal(arr2[10], 0); // [10] tem length 1: ignorado
  assert.equal(arr2.reduce((a, b) => a + b, 0), 5);
});

test("remapExplored: 199 → 285 colunas, mesma origem", () => {
  const { geo } = makeStore();
  // Linha 0 antiga inteira + 1 célula da linha 1 antiga (índice 199).
  const out = remapExplored([[0, 199], [199, 1]], 199, 335, geo);
  for (let c = 0; c < 199; c++) assert.equal(out[c], 1, `col ${c} da linha 0`);
  assert.equal(out[199], 0);
  assert.equal(out[285], 1, "linha 1 antiga, col 0 → índice 285 no grid novo");
  assert.equal(out[286], 0);
  assert.deepEqual(remapExplored(null, 199, 335, geo).length, geo.cols * geo.rows);
});

test("migrateV1: tokens fora do grid antigo e névoa remapeada", () => {
  const { geo, store } = makeStore();
  const parsed = {
    tokens: [
      { id: "tok-jotaro", col: 10, row: 10 }, // filtrado, como no original
      { id: "tok-a", col: 0, row: 0 }, // canto sudoeste do grid velho → fora do atual → (0,0)
      { id: "tok-b", col: 36, row: 56 }, // meio do grid velho → dentro do atual
    ],
    exploredRLE: [[56 * 73, 73]], // linha 56 inteira do grid velho
    settings: { viewMode: "player" },
  };
  const { tokens, explored, settings } = store.migrateV1(parsed);
  assert.equal(tokens.length, 2);
  assert.equal(tokens[0].id, "tok-a");
  assert.deepEqual([tokens[0].col, tokens[0].row], [0, 0]);
  assert.ok(tokens[1].col > 0 && tokens[1].col < geo.cols);
  assert.ok(tokens[1].row > 0 && tokens[1].row < geo.rows);
  assert.ok(explored.reduce((a, b) => a + b, 0) > 0, "névoa migrada tem células");
  assert.equal(settings.viewMode, "player");
});

test("sanitizeToken: cor inválida, size inválido, visão de inimigo = 0", () => {
  const { store } = makeStore();
  const t = store.sanitizeToken(
    { id: "t1", col: 9999, row: -5, color: "red", size: "XXL", vision: 99, type: "enemy" },
    0,
  );
  assert.equal(t.col, 284);
  assert.equal(t.row, 0);
  assert.equal(t.color, "#8f63d9");
  assert.equal(t.size, "M");
  assert.equal(t.vision, 15); // clamp(99, 0, 15)
  const enemy = store.sanitizeToken({ id: "t2", col: 1, row: 1, type: "enemy" }, 1);
  assert.equal(enemy.vision, 0);
  const player = store.sanitizeToken({ id: "t3", col: 1, row: 1 }, 2);
  assert.equal(player.vision, 3);
  assert.equal(player.type, "player");
  assert.equal(player.inCar, null);
});

test("sanitizePin: ícone inválido vira 'pin', cor inválida vira dourado", () => {
  const { store } = makeStore();
  const p = store.sanitizePin(
    { id: "p1", name: "X", icon: "nope", color: "zzz", coords: [-46.62, -23.66] },
    0,
  );
  assert.equal(p.icon, "pin");
  assert.equal(p.color, "#d9ab3a");
  assert.deepEqual(p.coords, [-46.62, -23.66]);
});

test("applyPayload v3, mesmo grid: tokens, pins, settings e seleção", () => {
  const { state, store } = makeStore();
  const migrated = store.applyPayload({
    version: 3,
    grid: { cols: 285, rows: 335, cellMeters: 15 },
    tokens: [{ id: "tok-1", name: "Ana", col: 10, row: 20 }],
    pins: [{ id: "pin-x", name: "Base", coords: [-46.62, -23.66] }],
    drawings: [],
    exploredRLE: [[0, 5]],
    settings: { viewMode: "player", lightPreset: "night", brushRadius: 3, visionFog: { on: true, radius: 200 } },
  });
  assert.equal(migrated, false);
  assert.equal(state.tokens.length, 1);
  assert.equal(state.tokens[0].name, "Ana");
  // PR 18: a seleção não é salva e o carregamento não escolhe
  // mais o primeiro token — depois de carregar, nada está
  // selecionado (antes, `selectedTokenId` nascia `"tok-1"`).
  assert.equal(state.selectedTokenId, null);
  assert.deepEqual(state.selectedTokenIds, []);
  assert.equal(state.viewMode, "player");
  assert.equal(state.lightPreset, "night");
  assert.equal(state.brushRadius, 3);
  assert.deepEqual(state.visionFog, { on: true, radius: 200, dynamicFov: true }); // PR 19: save sem dynamicFov carrega com o FOV ligado
  assert.equal(state.explored[0], 1);
  assert.equal(state.explored[4], 1);
  assert.equal(state.explored[5], 0);
});

test("applyPayload: grid alargado (199 cols) remapeia a névoa", () => {
  const { state, store } = makeStore();
  store.applyPayload({
    version: 3,
    grid: { cols: 199, rows: 335, cellMeters: 15 },
    tokens: [],
    pins: [],
    drawings: [],
    exploredRLE: [[0, 199]],
    settings: {},
  });
  assert.equal(state.explored[0], 1);
  assert.equal(state.explored[198], 1);
  assert.equal(state.explored[199], 0);
});

test("applyPayload v1: migra, filtra os 3 tokens fixos e aplica settings", () => {
  const { state, store } = makeStore();
  const migrated = store.applyPayload({
    tokens: [
      { id: "tok-josuke", col: 5, row: 5 },
      { id: "tok-novo", col: 36, row: 56 },
    ],
    exploredRLE: [[56 * 73, 73]],
    settings: { viewMode: "player", lightPreset: "dusk" },
  });
  assert.equal(migrated, true);
  assert.equal(state.tokens.length, 1);
  assert.equal(state.tokens[0].id, "tok-novo");
  assert.equal(state.viewMode, "player");
  assert.equal(state.lightPreset, "dusk");
});

test("applyPayload: sem deps da seção 5a, desenhos lançam erro claro (PR 3)", () => {
  const { store } = makeStore({ storeDeps: {} });
  assert.throws(
    () =>
      store.applyPayload({
        version: 3,
        grid: { cols: 285, rows: 335, cellMeters: 15 },
        tokens: [],
        pins: [],
        drawings: [{ id: "obj-1", type: "rect" }],
        exploredRLE: [],
        settings: {},
      }),
    /ainda não migrado \(PR 3\)/,
  );
});

test("applyPayload: passageiro sem carro volta para o mapa; com carro, fica", () => {
  const { state, store } = makeStore();
  store.applyPayload({
    version: 3,
    grid: { cols: 285, rows: 335, cellMeters: 15 },
    tokens: [{ id: "tok-1", col: 1, row: 1, inCar: "obj-fantasma" }],
    pins: [],
    drawings: [],
    exploredRLE: [],
    settings: {},
  });
  assert.equal(state.tokens[0].inCar, null);

  store.applyPayload({
    version: 3,
    grid: { cols: 285, rows: 335, cellMeters: 15 },
    tokens: [{ id: "tok-1", col: 1, row: 1, inCar: "obj-carro" }],
    pins: [],
    drawings: [{ id: "obj-carro", type: "car" }],
    exploredRLE: [],
    settings: {},
  });
  assert.equal(state.tokens[0].inCar, "obj-carro");
});

test("buildSavePayload: version 3 e settings completos", () => {
  const { state, store } = makeStore();
  state.tokens = [{ id: "tok-1", name: "Ana", col: 1, row: 2 }];
  state.pins = [{ id: "pin-1", name: "Base", coords: [-46.62, -23.66] }];
  state.explored[7] = 1;
  state.viewMode = "player";
  state.vehLights = true;
  const payload = store.buildSavePayload();
  assert.equal(payload.version, 3);
  assert.ok(payload.savedAt);
  assert.deepEqual(payload.grid, { cols: 285, rows: 335, cellMeters: 15 });
  assert.deepEqual(payload.exploredRLE, [[7, 1]]);
  assert.equal(payload.settings.viewMode, "player");
  assert.equal(payload.settings.vehLights, true);
  assert.equal(payload.settings.vehFaulty, false);
  assert.equal(payload.settings.poleFaulty, false);
  assert.equal(payload.settings.brushRadius, 1);
  assert.deepEqual(Object.keys(payload.settings).sort(), [
    "brushRadius",
    "initiative",
    "initiativeTurn",
    "lightPreset",
    "lightSidebar",
    "mapColors",
    "mapPalette",
    "playerCam",
    "poleFaulty",
    "shadows",
    "showGrid",
    "showMapLabels",
    "showPins",
    "showTrees",
    "snapToGrid",
    "vehFaulty",
    "vehLights",
    "viewMode",
    "visionFog",
    "weather", // PR 56
    "wind",
  ]);
});

test("loadInitialState sem save: pins padrão, sem tokens, névoa zerada", () => {
  const { state, store } = makeStore();
  store.loadInitialState();
  assert.equal(state.tokens.length, 0);
  assert.equal(state.pins.length, 6);
  assert.deepEqual(
    state.pins.map((p) => p.id),
    ["pin-sesi426", "pin-botanico", "pin-zoo", "pin-simba", "pin-ceu", "pin-residencia"],
  );
  assert.equal(state.explored.reduce((a, b) => a + b, 0), 0);
  assert.equal(state.selectedTokenId, null);
});

test("loadInitialState: pin Residência na posição antiga é corrigido", () => {
  const storage = createMemoryStorage();
  const { state, store } = makeStore({ storage });
  storage.setItem(
    store.storageKey,
    JSON.stringify({
      version: 3,
      grid: { cols: 285, rows: 335, cellMeters: 15 },
      tokens: [],
      pins: [{ id: "pin-residencia", name: "Residência", icon: "home", color: "#8f63d9", coords: [-46.6215, -23.676], desc: "velha", gmOnly: false }],
      drawings: [],
      exploredRLE: [],
      settings: {},
    }),
  );
  store.loadInitialState();
  const res = state.pins.find((p) => p.id === "pin-residencia");
  assert.deepEqual(res.coords, [-46.6142, -23.6698]);
  assert.equal(res.desc, "Casa do grupo, perto das Lojas Beto (Av. Prestes Maia, Taboão).");
});

test("persistState em PLAYERS_MODE não grava (a aba dos jogadores nunca grava)", () => {
  const storage = countingStorage();
  const { store } = makeStore({ search: "?view=players", storage });
  store.persistState();
  assert.equal(storage.sets, 0);
});

test("persistState grava o payload e atualiza #save-info; persistSoon tem debounce de 300 ms", async () => {
  const storage = countingStorage();
  const saveInfoEl = { textContent: "" };
  const { store } = makeStore({ storage, hooks: { saveInfoEl } });
  store.persistState();
  assert.equal(storage.sets, 1);
  assert.match(saveInfoEl.textContent, /Salvo automaticamente às \d{2}:\d{2}\./);
  const parsed = JSON.parse(storage.inner.getItem(store.storageKey));
  assert.equal(parsed.version, 3);

  store.persistSoon();
  store.persistSoon();
  store.persistSoon();
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(storage.sets, 2, "três persistSoon() seguidos geram uma única gravação");
});

test("resolveEnv: ?room= sanitiza para A-Z0-9, maiúsculas, máx 8", () => {
  const env = resolveEnv({ search: "?view=players&room=ab-12 cd-efghij" });
  assert.equal(env.playersMode, true);
  assert.equal(env.roomParam, "AB12CDEF");
  assert.equal(env.storageKey, "jojo_vtt_fontes_ipiranga_v2_AB12CDEF");
  const offline = resolveEnv({ search: "?view=players&room=K7X2QM" });
  assert.equal(offline.playersOnline, false, "sem Firebase configurado, não é online");
  const online = resolveEnv({
    search: "?view=players&room=K7X2QM",
    firebaseConfig: { apiKey: "x", databaseURL: "https://x.firebaseio.com" },
    firebaseGlobal: {},
  });
  assert.equal(online.playersOnline, true);
  assert.equal(online.cloudOk, true);
});

test("getRegion: id desconhecido lança erro claro", () => {
  assert.throws(() => getRegion("sao-paulo"), /Região desconhecida: sao-paulo/);
});

test("effVision pura: dia 1.5x, noite 0.5x, visão 0 → 0", () => {
  assert.equal(effVision({ vision: 3 }, "day"), 5);
  assert.equal(effVision({ vision: 3 }, "dusk"), 3);
  assert.equal(effVision({ vision: 3 }, "night"), 2);
  assert.equal(effVision({ vision: 0 }, "day"), 0);
  assert.equal(effVision({}, "day"), 0);
});

test("tokenPosition: carro → freeCoords → centro da célula", () => {
  const { geo } = makeStore();
  const car = { cx: -46.62, cy: -23.66 };
  assert.deepEqual(
    tokenPosition(geo, { inCar: "c1", col: 1, row: 1 }, { getObject: () => car, snapToGrid: true }),
    [-46.62, -23.66],
  );
  // Carro inexistente: cai para o centro da célula (mesmo que o original com getObject null).
  assert.deepEqual(
    tokenPosition(geo, { inCar: "c1", col: 10, row: 20 }, { getObject: () => null, snapToGrid: true }),
    geo.cellToCenter(10, 20),
  );
  assert.deepEqual(
    tokenPosition(geo, { col: 1, row: 1, freeCoords: [-46.61, -23.65] }, { snapToGrid: false }),
    [-46.61, -23.65],
  );
  assert.deepEqual(
    tokenPosition(geo, { col: 1, row: 1, freeCoords: [-46.61, -23.65] }, { snapToGrid: true }),
    geo.cellToCenter(1, 1),
  );
});

test("geo: cellToCenter / lngLatToCell são inversas; fora do grid é null", () => {
  const { geo } = makeStore();
  const [lng, lat] = geo.cellToCenter(100, 200);
  assert.deepEqual(geo.lngLatToCell(lng, lat), { col: 100, row: 200 });
  assert.equal(geo.lngLatToCell(-46.0, -23.0), null);
  assert.equal(geo.cellIndex(0, 1), 285);
  assert.deepEqual(geo.clampCell(9999, -3), { col: 284, row: 0 });
});
