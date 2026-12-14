/**
 * Xandre — tests/pr58-limite-3000.test.mjs
 * PR 58 (Limite de estruturas 800 → 3.000)
 *
 * Pablo vai preencher o mapa quase inteiro: o teto sobe para
 * 3.000 (pais + filhos, mesma semântica), com as otimizações
 * que a medição de docs/PR58.md justificou:
 * - corte de excesso em uma passada (era O(n²));
 * - refresh não reenvia fonte cujas feições não mudaram
 *   (clones de copa cacheados, refs estáveis);
 * - histórico serializa uma vez por lado.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { getRegion } from "../src/config/regions.js";
import { MAX_OBJECTS as MAX_CFG } from "../src/config/constants.js";
import { createGeo } from "../src/core/geo.js";
import { createState } from "../src/core/state.js";
import { createStore, createMemoryStorage } from "../src/core/store.js";
import { cloneDrawings, pushDrawingsHistory, undoMove, redoMove } from "../src/core/history.js";
import { sanitizeObject } from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS } from "../src/entities/specs.js";
import { countObjects, enforceObjectBudget } from "../src/entities/interiors.js";
import { createDrawings } from "../src/entities/drawings.js";

const CITY_TYPES = ["sobrado", "loja", "building", "pole", "tree", "casa-terrea", "galpao-industrial", "car"];

/** Cidade típica: mistura de sobrado/loja/prédio/poste/árvore. */
function city(n) {
  return Array.from({ length: n }, (_, i) =>
    sanitizeObject(
      {
        id: `obj-${i}`,
        type: CITY_TYPES[i % CITY_TYPES.length],
        cx: -46.63 + (i % 60) * 0.00045,
        cy: -23.675 + Math.floor(i / 60) * 0.00045,
        hx: 7, hy: 6, rot: 0, height: 9, color: "#b5654d",
        seed: i * 7919, variant: "ramificada",
      },
      i,
    ),
  ).filter(Boolean);
}

function wiredStore() {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  const store = createStore({
    state, geo, region, storage: createMemoryStorage(), env: null, hooks: {},
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  return { state, store };
}

function payloadWith(drawings) {
  return {
    version: 3, savedAt: new Date().toISOString(),
    grid: { cols: 285, rows: 335, cellMeters: 15 },
    tokens: [], pins: [], drawings, exploredRLE: [], settings: {},
  };
}

test("teto: 3.000 nos dois exports, sem divergência", () => {
  assert.equal(MAX_OBJECTS, 3000);
  assert.equal(MAX_CFG, MAX_OBJECTS);
});

test("cidade de 3.000: payload cabe folgado e importa inteiro", () => {
  const drawings = city(3000);
  assert.equal(countObjects(drawings), 3000);
  const { state, store } = wiredStore();
  store.applyPayload(payloadWith(JSON.parse(JSON.stringify(drawings))));
  assert.equal(countObjects(state.drawings), 3000);
  const json = JSON.stringify(store.buildSavePayload());
  // Medido: ~533 KB. Orçamento: bem abaixo da cota típica de
  // localStorage (~5 MB) e de qualquer limite de escrita RTDB.
  assert.ok(json.length < 1024 * 1024, `payload ${json.length} bytes`);
});

test("import acima do teto corta para 3.000 (pais + filhos)", () => {
  const { state, store } = wiredStore();
  store.applyPayload(payloadWith(JSON.parse(JSON.stringify(city(3200)))));
  assert.equal(countObjects(state.drawings), 3000);

  // Filhos contam: 2.900 pais, o último com 200 filhos → 3.000.
  const drawings = city(2900);
  drawings[2899].children = city(200).map((d, i) => ({ ...d, id: `kid-${i}` }));
  const second = wiredStore();
  second.store.applyPayload(payloadWith(JSON.parse(JSON.stringify(drawings))));
  assert.equal(countObjects(second.state.drawings), 3000);
  assert.equal(second.state.drawings.length, 2900, "pais ficam, filhos cortam");
});

test("enforceObjectBudget: ordem de corte preservada (fundos/últimos primeiro)", () => {
  const mk = (id, children) => ({ id, type: "hut", ...(children ? { children } : {}) });
  const drawings = [
    mk("a", [mk("a1"), mk("a2")]),
    mk("b", [mk("b1", [mk("b1x"), mk("b1y")]), mk("b2")]),
  ];
  // total 8, teto 5: corta b1y, b1x (fundos), depois b2.
  enforceObjectBudget(drawings, 5);
  assert.equal(countObjects(drawings), 5);
  assert.deepEqual(drawings[0].children.map((d) => d.id), ["a1", "a2"]);
  assert.deepEqual(drawings[1].children.map((d) => d.id), ["b1"]);
  assert.ok(!("children" in drawings[1].children[0]));
});

test("refresh: fonte sem mudança não é reenviada; editar 1 prop só reenvia props", () => {
  const drawings = city(400);
  const state = { drawings, wind: true };
  const sent = {};
  const hooks = {
    map: {
      getSource: (name) =>
        (sent[name] ??= { calls: 0, fc: null, setData(fc) { this.calls += 1; this.fc = fc; } }),
    },
  };
  const dr = createDrawings({ state, geo: {}, runtime: { mapLoaded: true }, hooks });
  dr.refreshDrawingsNow();
  const first = Object.fromEntries(Object.entries(sent).map(([k, v]) => [k, v.calls]));
  assert.ok(first["props-source"] >= 1 && first["sway-source"] >= 1);

  dr.refreshDrawingsNow(); // nada mudou
  for (const [k, v] of Object.entries(sent))
    assert.equal(v.calls, first[k], `${k} reenviada sem mudança`);

  const sobrado = drawings.find((d) => d.type === "sobrado");
  sobrado.cx += 0.0002;
  dr.refreshDrawingsNow();
  assert.equal(sent["props-source"].calls, first["props-source"] + 1, "props muda");
  assert.equal(sent["sway-source"].calls, first["sway-source"], "copas não reenviam");
  assert.equal(sent["ghost-source"].calls, first["ghost-source"], "fantasmas não reenviam");
});

test("histórico em escala: desfazer/refazer com 3.000 e clique sem mudança não empilha", () => {
  const drawings = city(3000);
  const state = { drawings, history: [], redo: [], tokens: [], selectedObjectIds: [], selectedObjectId: null };
  const before = cloneDrawings(drawings);
  assert.equal(pushDrawingsHistory(state, before), false, "sem mudança, sem histórico");
  drawings[0].cx += 0.001;
  assert.equal(pushDrawingsHistory(state, before), true);
  undoMove(state, {});
  assert.equal(state.drawings.length, 3000);
  assert.notEqual(state.drawings[0].cx, drawings[0].cx);
  redoMove(state, {});
  assert.equal(state.drawings[0].cx, drawings[0].cx);
});
