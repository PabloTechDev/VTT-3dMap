/**
 * Xandre — tests/pr29-structures.test.mjs
 * PR 29 (Frente 1 — 4 estruturas novas de interior)
 *
 * Fail-before: na árvore PR 1–28 não existem armario-duas-portas,
 * carteira-escolar, mesa nem janela — o registro tem 24 tipos e o
 * sanitize descarta os 4 ids.
 *
 * Padrão: tests/models.test.mjs (PR 20).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { list, get, createRegistry } from "../src/entities/structures/registry.js";
import { armarioDuasPortas } from "../src/entities/structures/armario-duas-portas.js";
import { carteiraEscolar } from "../src/entities/structures/carteira-escolar.js";
import { mesa } from "../src/entities/structures/mesa.js";
import { janela } from "../src/entities/structures/janela.js";
import {
  OBJ_TYPES, OBJ_LABEL, OBJ_COLOR, OBJ_DEF_H, BUILD_STATUS,
  POINT_MODES, PROP_TYPES, isVehicle,
} from "../src/entities/specs.js";
import { sanitizeObject, objectParts, localRing } from "../src/entities/objects.js";
import { makeCtx, mapEvent } from "./fakes.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");
const D = () => ({ cx: -46.62, cy: -23.6575, hx: 1, hy: 1, rot: 0, fx: 1, fy: 1 });

const NEW_DEFS = {
  "armario-duas-portas": armarioDuasPortas,
  "carteira-escolar": carteiraEscolar,
  mesa,
  janela,
};
const NEW_IDS = ["armario-duas-portas", "carteira-escolar", "mesa", "janela"];

test("pr29: definições válidas, registradas como 25ª–28ª, e nada antigo mudou de lugar", () => {
  const r = createRegistry();
  for (const [id, def] of Object.entries(NEW_DEFS)) {
    assert.deepEqual(r.validateStructureDef(def), [], id);
    r.register(def);
    assert.deepEqual(get(id), def, id);
  }
  assert.equal(list().length, 51); // PR 31: + portal interdimensional
  assert.equal(OBJ_TYPES.length, 51);
  assert.deepEqual(list().map((d) => d.id).slice(24, 28), NEW_IDS);
  assert.deepEqual(POINT_MODES.slice(-23, -19), NEW_IDS);
  assert.deepEqual(PROP_TYPES.slice(-24, -20), NEW_IDS);
  const expected = {
    "armario-duas-portas": ["Armário (2 portas)", "#7a5a3a", 2.2, "Armário: clique no mapa para colocar."],
    "carteira-escolar": ["Carteira escolar", "#8a6a4a", 1.1, "Carteira escolar: clique no mapa para colocar."],
    mesa: ["Mesa", "#9a7a52", 1, "Mesa: clique no mapa para colocar."],
    janela: ["Janela", "#cfe9ff", 1.6, "Janela: clique no mapa para colocar."],
  };
  for (const [id, [label, color, height, hint]] of Object.entries(expected)) {
    assert.equal(OBJ_LABEL[id], label, id);
    assert.equal(OBJ_COLOR[id], color, id);
    assert.equal(OBJ_DEF_H[id], height, id);
    assert.equal(BUILD_STATUS[id], hint, id);
    assert.equal(isVehicle({ type: id }), false, id);
    assert.equal(NEW_DEFS[id].category, "utilidade", id);
    assert.equal(NEW_DEFS[id].geometry, "point", id);
  }
});

test("pr29: sanitizeObject aceita e objectParts desenha cada uma com geometria PRÓPRIA (nunca o genérico)", () => {
  const cases = {
    "armario-duas-portas": { hx: 0.9, hy: 0.75, height: 2.2 },
    "carteira-escolar": { hx: 0.75, hy: 0.75, height: 1.1 },
    mesa: { hx: 0.9, hy: 0.75, height: 1 },
    janela: { hx: 0.75, hy: 0.75, height: 1.6 },
  };
  // armário: corpo + 2 portas + 2 puxadores (6); carteira: tampo +
  // 2 painéis + assento + encosto + 2 pés (7); mesa: tampo + 4 pés (5);
  // janela: moldura + vidro + 2 travessas (4).
  const counts = { "armario-duas-portas": 6, "carteira-escolar": 7, mesa: 5, janela: 4 };
  for (const [id, dims] of Object.entries(cases)) {
    const s = sanitizeObject({ type: id, ...D(), ...dims }, 0);
    assert.ok(s, id);
    assert.equal(s.height, dims.height, id);
    const parts = objectParts(s);
    assert.equal(parts.length, counts[id], `${id}: ${parts.length} peças`);
    assert.deepEqual(parts, objectParts(s), `${id}: determinística`);
    // Pegada retangular (não elipse): o anel local tem 4 cantos.
    const ring = localRing(s);
    assert.equal(ring.length, 4, `${id}: localRing retangular`);
    assert.deepEqual(ring[0], [-s.hx, -s.hy]);
  }
  // Armário: as 2 portas são distinguíveis (mesma altura, cores/posições diferentes do corpo).
  const closet = objectParts(sanitizeObject({ type: "armario-duas-portas", ...D(), hx: 0.9, hy: 0.75, height: 2.2 }, 0));
  assert.ok(closet.filter((p) => p.height > 1.5).length >= 3, "corpo + 2 portas altas");
  // Carteira: tampo + assento + encosto (3 alturas distintas).
  const desk = objectParts(sanitizeObject({ type: "carteira-escolar", ...D(), hx: 0.75, hy: 0.75, height: 1.1 }, 0));
  assert.ok(desk.some((p) => p.height === 1.1), "encosto chega ao topo");
  assert.ok(desk.some((p) => p.base > 0.3 && p.height < 1.1), "assento no meio");
  // Mesa: tampo no topo + 4 pés embaixo.
  const table = objectParts(sanitizeObject({ type: "mesa", ...D(), hx: 0.9, hy: 0.75, height: 1 }, 0));
  assert.ok(table.some((p) => p.height === 1), "tampo no topo");
  assert.equal(table.filter((p) => p.base === 0 && p.height < 1).length, 4, "4 pés");
  // Janela: vidro azul sobre a moldura.
  const win = objectParts(sanitizeObject({ type: "janela", ...D(), hx: 0.75, hy: 0.75, height: 1.6 }, 0));
  assert.ok(win.some((p) => p.color === "#cfe9ff"), "vidro azul");
  assert.ok(win.some((p) => p.color !== "#cfe9ff"), "moldura");
});

test("pr29: clamp documentado — móvel abaixo de 0,75 m nasce com pegada mínima de 1,5 × 1,5 m", () => {
  const s = sanitizeObject({ type: "mesa", ...D(), hx: 0.5, hy: 0.3, height: 1 }, 0);
  assert.equal(s.hx, 0.75);
  assert.equal(s.hy, 0.75);
  const w = sanitizeObject({ type: "janela", ...D(), hx: 0.6, hy: 0.1, height: 1.6 }, 0);
  assert.equal(w.hx, 0.75);
  assert.equal(w.hy, 0.75);
});

test("pr29: colocação real pelo build (ponto) com o tamanho de cada móvel", () => {
  const ctx = makeCtx();
  const { state, build } = ctx;
  const cases = {
    "armario-duas-portas": [0.9, 0.45],
    "carteira-escolar": [0.7, 0.5],
    mesa: [0.9, 0.6],
    janela: [0.6, 0.1],
  };
  for (const [id, [hx, hy]] of Object.entries(cases)) {
    build.setDrawMode(id);
    build.handleBuildClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
    const o = state.drawings.at(-1);
    assert.equal(o.type, id);
    assert.deepEqual([o.hx, o.hy], [hx, hy], id);
  }
});

test("pr29: botões no mapa3d.html (ícone no sprite + data-draw + rótulo)", () => {
  const html = read("mapa3d.html");
  const buttons = {
    "armario-duas-portas": ["i-armario", "Armário"],
    "carteira-escolar": ["i-carteira", "Carteira"],
    mesa: ["i-mesa", "Mesa"],
    janela: ["i-janela", "Janela"],
  };
  for (const [id, [symbol, label]] of Object.entries(buttons)) {
    assert.ok(html.includes(`id="${symbol}"`), `${id}: falta o símbolo ${symbol}`);
    assert.ok(html.includes(`data-draw="${id}"`), `${id}: falta o botão data-draw`);
    assert.ok(html.includes(label), `${id}: falta o rótulo ${label}`);
  }
});
