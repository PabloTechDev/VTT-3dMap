/**
 * Xandre — tests/import-export.test.mjs
 * PR 16 (Importação de .json quebrada — diagnóstico e correção)
 *
 * O bug: o `main.js` montava o store sem `deps`, então `applyPayload()`
 * lançava "sanitizeObject ainda não migrado (PR 3)" para QUALQUER
 * arquivo com desenhos — e o `importSaveFile()` escondia a causa real
 * atrás de "Arquivo .json inválido ou corrompido.". Exportar funcionava
 * porque `buildSavePayload()` não precisa das deps.
 *
 * Estes testes travam a correção nos dois níveis:
 * 1. Nível do store: com as deps ligadas (como o `main.js` faz agora),
 *    exportar → importar preserva prédios, casas, árvores, pedras,
 *    postes e veículos; tipos inválidos são descartados; o teto de
 *    teto de objetos vale; sem as deps, importar com desenhos falha
 *    (documenta o comportamento antigo que era o bug).
 * 2. Nível da fiação: teste estático de que `src/main.js` passa as
 *    deps para `createStore` — é esse o ponto que ficou faltando no
 *    PR 7 e que este PR corrige. Se alguém tirar a fiação de novo,
 *    este teste quebra antes do usuário descobrir no navegador.
 * 3. O arquivo de povoamento de Diadema (`diadema-povoamento.json`)
 *    importa limpo com a fiação corrigida (146 estruturas).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState } from "../src/core/state.js";
import { createStore } from "../src/core/store.js";
import { sanitizeObject } from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS, VEHICLE_SPEC } from "../src/entities/specs.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");

function wiredStore() {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  const store = createStore({
    state, geo, region, storage: null, env: null, hooks: {},
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  return { region, geo, state, store };
}

function payloadWith(drawings) {
  return {
    version: 3,
    savedAt: new Date().toISOString(),
    grid: { cols: 285, rows: 335, cellMeters: 15 },
    tokens: [],
    pins: [],
    drawings,
    exploredRLE: [],
    settings: {},
  };
}

const building = {
  id: "obj-predio", type: "building",
  cx: -46.62, cy: -23.66, hx: 15, hy: 15, rot: 0, fx: 1, fy: 1,
  height: 12, color: "#888888",
};
const house = {
  id: "obj-casa", type: "hut",
  cx: -46.621, cy: -23.661, hx: 7.5, hy: 7.5, rot: 0, fx: 1, fy: 1,
  height: 5, color: "#8a5a33",
};
const tree = {
  id: "obj-arvore", type: "tree",
  cx: -46.622, cy: -23.662, hx: 2, hy: 2, rot: 0, fx: 1, fy: 1,
  height: 9, color: "#2f6b2f", seed: 42,
};
const rock = {
  id: "obj-pedra", type: "rock",
  cx: -46.623, cy: -23.663, hx: 3, hy: 3, rot: 0, fx: 1, fy: 1,
  height: 2, color: "#777777", seed: 7,
};
const pole = {
  id: "obj-poste", type: "pole",
  cx: -46.624, cy: -23.664, hx: 1, hy: 1, rot: 0, fx: 1, fy: 1,
  height: 6, color: "#333333",
};
const car = {
  id: "obj-carro", type: "car",
  cx: -46.625, cy: -23.665, hx: 1, hy: 1, rot: 0, fx: 1, fy: 1,
  height: 1, color: "#444444",
};

test("importação: sem deps, importar com desenhos falha (o bug do PR 16)", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  // Exatamente como o main.js montava o store antes deste PR.
  const store = createStore({ state, geo, region, storage: null, env: null, hooks: {} });
  assert.throws(
    () => store.applyPayload(payloadWith([building])),
    /ainda não migrado \(PR 3\)/,
    "sem deps, o erro deveria ser o 'ainda não migrado'",
  );
});

test("importação: com deps, prédio/casa/árvore/pedra/poste/carro importam nas posições originais", () => {
  const { state, store } = wiredStore();
  const drawings = [building, house, tree, rock, pole, car];
  store.applyPayload(payloadWith(drawings));
  assert.equal(state.drawings.length, 6);
  for (const d of drawings) {
    const got = state.drawings.find((x) => x.id === d.id);
    assert.ok(got, `faltou ${d.id}`);
    assert.equal(got.type, d.type);
    assert.equal(got.cx, d.cx);
    assert.equal(got.cy, d.cy);
    // Veículos têm altura/tamanho fixos da especificação (sanitizeObject
    // sobrescreve hx/hy/height) — o resto preserva o valor enviado.
    assert.equal(got.height, VEHICLE_SPEC[d.type] ? VEHICLE_SPEC[d.type].h : d.height);
  }
});

test("importação: exportar → importar preserva tudo (round-trip)", () => {
  const first = wiredStore();
  first.store.applyPayload(payloadWith([building, house, tree]));
  const exported = first.store.buildSavePayload();
  const json = JSON.parse(JSON.stringify(exported));

  const second = wiredStore();
  second.store.applyPayload(json);
  assert.equal(second.state.drawings.length, 3);
  assert.deepEqual(
    second.state.drawings.map((d) => d.id).sort(),
    ["obj-arvore", "obj-casa", "obj-predio"],
  );
  const again = second.store.buildSavePayload();
  assert.equal(JSON.parse(JSON.stringify(again)).drawings.length, 3);
});

test("importação: tipo inválido é descartado, o resto importa", () => {
  const { state, store } = wiredStore();
  const bad = { ...building, id: "obj-ruim", type: "castelo" };
  store.applyPayload(payloadWith([building, bad]));
  assert.equal(state.drawings.length, 1);
  assert.equal(state.drawings[0].id, "obj-predio");
});

test("importação: teto de objetos vale na importação (PR 58: 3.000)", () => {
  const { state, store } = wiredStore();
  const many = Array.from({ length: MAX_OBJECTS + 50 }, (_, i) => ({
    ...house, id: `obj-${i}`, cx: -46.62 + (i % 100) * 0.0001, cy: -23.66,
  }));
  store.applyPayload(payloadWith(many));
  assert.equal(state.drawings.length, MAX_OBJECTS);
});

test("importação: sem desenhos, importar funciona mesmo sem deps", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region, {});
  const store = createStore({ state, geo, region, storage: null, env: null, hooks: {} });
  store.applyPayload(payloadWith([]));
  assert.equal(state.drawings.length, 0);
});

test("fiação: src/main.js passa sanitizeObject/isVehicle/maxObjects ao createStore", () => {
  const main = read("src/main.js");
  assert.ok(main.includes('from "./entities/objects.js"'), "falta importar sanitizeObject de objects.js");
  assert.ok(main.includes("sanitizeObject"), "sanitizeObject não aparece no main.js");
  assert.ok(main.includes('from "./entities/specs.js"'), "falta importar de specs.js");
  assert.ok(main.includes("isVehicle"), "isVehicle não aparece no main.js");
  assert.ok(main.includes("MAX_OBJECTS"), "MAX_OBJECTS não aparece no main.js");
  assert.ok(/deps:\s*\{\s*sanitizeObject,\s*isVehicle,\s*maxObjects:\s*MAX_OBJECTS\s*\}/.test(main),
    "createStore sem deps:{ sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS }");
});

test("fiação: events.js mostra o motivo real da falha e trata erro de leitura", () => {
  const events = read("src/ui/events.js");
  assert.ok(events.includes("reader.onerror"), "falta o handler reader.onerror");
  assert.ok(events.includes("Importação falhou:"), "a mensagem de erro continua genérica");
  assert.ok(!events.includes('notify("Arquivo .json inválido ou corrompido."'),
    "a mensagem genérica ainda está lá");
});

test("povoamento: diadema-povoamento.json importa limpo com a fiação corrigida", { skip: !existsSync(join(root, "..", "diadema-povoamento.json")) ? "arquivo de povoamento fora da árvore de testes" : false }, () => {
  const path = join(root, "..", "diadema-povoamento.json");
  const json = JSON.parse(readFileSync(path, "utf-8"));
  const { state, store } = wiredStore();
  store.applyPayload(JSON.parse(JSON.stringify(json)));
  assert.equal(state.drawings.length, 146);
  assert.equal(state.tokens.length, 0);
  assert.equal(state.pins.length, 6); // pins padrão da região
});
