/**
 * Xandre — tests/pr31-rolo.test.mjs
 * PR 31 — Frente 2 (reconstrução do modelo do rolo compressor)
 *
 * Fail-before: na árvore PR 1–30 o ramo do rolo em `vehicleParts`
 * tem DOIS rolos metálicos (dianteiro E traseiro, sem rodas), os
 * faróis projetados para fora do envelope (x até 1.05 * hx) e o
 * raspador atravessando o centro do rolo dianteiro. O modelo novo
 * é um compactador de asfalto real: UM cilindro horizontal largo
 * na frente, rodas SOMENTE atrás, corpo tipo trator com cabine
 * do operador e faróis embutidos na face do capô.
 *
 * Padrão: tests/pr30-structures.test.mjs (PR 30) para a geometria
 * e tests/vehicle-chase-sync.test.mjs (PR 29) para a direção com
 * o app REAL via `createApp`, sem injetar os hooks sob teste.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { VEHICLE_SPEC, HL_ON, HL_OFF, TL_ON, TL_OFF } from "../src/entities/specs.js";
import { sanitizeObject, objectParts } from "../src/entities/objects.js";
import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

const D = () => ({ cx: -46.62, cy: -23.6575, hx: 1, hy: 1, rot: 0, fx: 1, fy: 1 });
const DIMS = { hx: 2.8, hy: 1.2, height: 2.4 };
const DRUM = "#8a8f98"; // cilindro metálico
const WHEEL = "#15151a";
const GLASS = "#26303f";

function roloParts() {
  const s = sanitizeObject({ type: "rolo-compressor", ...D(), ...DIMS }, 0);
  assert.ok(s, "sanitize não pode descartar o rolo");
  assert.deepEqual([s.hx, s.hy, s.height], [2.8, 1.2, 2.4], "tamanho fixo da spec");
  return objectParts(s);
}

/** Envelope (bbox) de uma peça em coordenadas locais. */
function bbox(p) {
  const xs = p.pts.map(([x]) => x), ys = p.pts.map(([, y]) => y);
  return {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minY: Math.min(...ys), maxY: Math.max(...ys),
    cx: (Math.min(...xs) + Math.max(...xs)) / 2,
    cy: (Math.min(...ys) + Math.max(...ys)) / 2,
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
}

test("pr31: rolo reconstruído tem 22 peças, determinístico, sem cair no fallthrough da bicicleta", () => {
  const parts = roloParts();
  assert.equal(parts.length, 22, `rolo: ${parts.length} peças (esperado 22)`);
  assert.notEqual(parts.length, 9, "caiu no fallthrough da bicicleta");
  assert.deepEqual(parts, roloParts(), "determinístico");
  // A spec do veículo NÃO muda com o rebuild do modelo.
  assert.deepEqual(VEHICLE_SPEC["rolo-compressor"], {
    hx: 2.8, hy: 1.2, h: 2.4, cap: 1, speed: 6, turn: 3.5,
    label: "Rolo compressor", em: "no rolo compressor", beam: 10,
  });
});

test("pr31: UM cilindro dianteiro largo — diâmetro = altura, largura ~hy, na frente (+x)", () => {
  const parts = roloParts();
  const drums = parts.filter((p) => p.color === DRUM && p.base === 0);
  assert.equal(drums.length, 1, `esperado 1 cilindro metálico no chão, achados ${drums.length} (modelo antigo tinha 2)`);
  const drum = drums[0];
  assert.equal(drum.pts.length, 12, "cilindro é elipse de 12 vértices");
  const b = bbox(drum);
  assert.ok(b.cx > 0, "cilindro está na frente (+x)");
  assert.ok(Math.abs(b.w - 1.5) < 0.01, `diâmetro do cilindro ${b.w} deve ser 1.5 m`);
  assert.ok(Math.abs(drum.height - b.w) < 0.01, `altura ${drum.height} deve igualar o diâmetro ${b.w}`);
  assert.ok(Math.abs(b.h - 2 * DIMS.hy * 0.95) < 0.01, `largura do cilindro ${b.h} deve ser ~95% da largura total`);
  // É o componente mais largo no chão; só o raspador (colado à
  // sua face dianteira) avança um pouco além dele em x.
  const groundMaxX = Math.max(...parts.filter((p) => p.base === 0).map((p) => bbox(p).maxX));
  assert.ok(Math.abs(b.maxX - groundMaxX) < 0.05, "cilindro domina a frente no chão");
  // Tampa do cilindro logo acima, mesma posição.
  const cap = parts.find((p) => p.color !== DRUM && p.base === 1.5 && Math.abs(bbox(p).cx - b.cx) < 0.01);
  assert.ok(cap, "tampa do cilindro sobre o rolo");
});

test("pr31: rodas SOMENTE atrás — nenhuma roda (e nenhum rolo) na frente", () => {
  const parts = roloParts();
  const wheels = parts.filter((p) => p.color === WHEEL);
  assert.equal(wheels.length, 2, `esperadas 2 rodas traseiras, achadas ${wheels.length}`);
  for (const w of wheels) {
    const b = bbox(w);
    assert.ok(b.cx < 0, `roda com centro x=${b.cx} não está atrás`);
    assert.ok(Math.abs(w.height - b.w) < 0.01, "diâmetro da roda deve igualar sua altura");
    assert.equal(w.pts.length, 10, "roda é elipse de 10 vértices");
  }
  // Nada metálico de rolo atrás: o segundo rolo do modelo antigo sumiu
  // (o chassi usa d.color, que é o mesmo cinza — por isso o filtro é base 0).
  assert.equal(parts.filter((p) => p.color === DRUM && p.base === 0).length, 1, "só existe 1 cilindro no chão");
  // Para-lamas sobre as rodas traseiras, um de cada lado.
  const fenders = parts.filter((p) => p.base === 1.2 && p.height === 1.35);
  assert.equal(fenders.length, 2, "2 para-lamas traseiros");
  assert.ok(fenders.every((p) => bbox(p).cx < 0), "para-lamas atrás");
});

test("pr31: cabine do operador presente, atrás do capô e à frente das rodas", () => {
  const parts = roloParts();
  const cabin = parts.find((p) => p.color === GLASS && p.base === 1.35 && p.height === 2.3);
  assert.ok(cabin, "cabine de vidro (base 1.35, topo 2.3)");
  const roof = parts.find((p) => p.base === 2.3 && p.height === 2.45);
  assert.ok(roof, "teto da cabine (base 2.3, topo 2.45)");
  const bc = bbox(cabin), br = bbox(roof);
  assert.ok(Math.abs(bc.cx - br.cx) < 0.01 && Math.abs(bc.cy - br.cy) < 0.01, "teto alinhado sobre a cabine");
  assert.ok(bc.cx < 0, "cabine atrás do centro");
  const hood = parts.find((p) => p.base === 1.35 && p.height === 1.7);
  assert.ok(hood, "capô à frente da cabine");
  assert.ok(bbox(hood).cx > bc.cx, "capô à frente da cabine");
  const wheels = parts.filter((p) => p.color === WHEEL);
  assert.ok(wheels.every((w) => bbox(w).cx < bc.cx), "rodas atrás da cabine");
});

test("pr31: faróis EMBUTIDOS — dentro do envelope hx/hy e da face do capô, nada projetado para fora", () => {
  const parts = roloParts();
  const heads = parts.filter((p) => p.color === HL_ON || p.color === HL_OFF);
  assert.equal(heads.length, 2, "2 faróis");
  const tails = parts.filter((p) => p.color === TL_ON || p.color === TL_OFF);
  assert.equal(tails.length, 2, "2 lanternas traseiras");
  for (const lamp of [...heads, ...tails]) {
    const b = bbox(lamp);
    assert.ok(b.maxX <= DIMS.hx && b.minX >= -DIMS.hx, `lâmpada fora do envelope em x: ${b.minX}..${b.maxX}`);
    assert.ok(b.maxY <= DIMS.hy && b.minY >= -DIMS.hy, `lâmpada fora do envelope em y: ${b.minY}..${b.maxY}`);
  }
  // Faróis na frente do capô, mas SEM ultrapassar a face dele (0.952 m):
  // o bug antigo chegava a 1.05 * hx = 2.94 m.
  const hoodFace = 2.8 * 0.18 + 2.8 * 0.16;
  for (const h of heads) {
    const b = bbox(h);
    assert.ok(b.cx > 0, "farol na frente");
    assert.ok(b.maxX <= hoodFace, `farol projetado para fora do capô: x máx ${b.maxX} > face ${hoodFace}`);
    assert.ok(b.minY > 0 || b.maxY < 0, "faróis fora do eixo central (um de cada lado)");
  }
  assert.ok(heads.some((p) => bbox(p).cy < 0) && heads.some((p) => bbox(p).cy > 0), "um farol de cada lado");
});

test("pr31: nenhuma peça flutuando fora do corpo — tudo dentro do envelope e simétrico ao eixo", () => {
  const parts = roloParts();
  for (const p of parts) {
    const b = bbox(p);
    assert.ok(b.minX >= -DIMS.hx && b.maxX <= DIMS.hx, `peça fora do envelope em x: ${b.minX}..${b.maxX}`);
    assert.ok(b.minY >= -DIMS.hy && b.maxY <= DIMS.hy, `peça fora do envelope em y: ${b.minY}..${b.maxY}`);
    assert.ok(p.base >= 0 && p.height > p.base, `base/altura inválidos: base ${p.base}, altura ${p.height}`);
    // Peça fora do eixo precisa ter a gêmea espelhada do outro lado.
    if (Math.abs(b.cy) > 0.001) {
      const mirror = parts.some(
        (q) => q !== p && q.color === p.color && q.base === p.base && q.height === p.height
          && Math.abs(bbox(q).cx - b.cx) < 0.01 && Math.abs(bbox(q).cy + b.cy) < 0.01,
      );
      assert.ok(mirror, `peça em y=${b.cy} sem gêmea espelhada no eixo`);
    }
  }
  // Chassi liga o cilindro às rodas: atravessa o centro do veículo.
  const frame = parts.find((p) => p.base === 0.9 && p.height === 1.35);
  assert.ok(frame, "chassi presente");
  assert.ok(bbox(frame).minX < 0 && bbox(frame).maxX > 0.9, "chassi vai da traseira até o cilindro");
});

// ---------- direção com o app real (padrão PR 29) ----------

const ROLO = {
  id: "rolo-1", type: "rolo-compressor", cx: -46.62, cy: -23.6575,
  hx: 2.8, hy: 1.2, rot: Math.PI / 2, height: 2.4, color: "#8a8f98",
};

function mountApp({ search = "", reset = true } = {}) {
  if (reset) FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const storage = createMemoryStorage();
  const app = createApp({
    document: doc,
    window: win,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    storage,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: () => 0,
    now: () => 1000,
    registerDomContentLoaded: false,
  });
  return { app, doc, win, storage };
}

function seedAndBootstrap(mount) {
  const { app, storage } = mount;
  storage.setItem("jojo_vtt_fontes_ipiranga_v2", JSON.stringify({
    version: 3,
    tokens: [token("tok-1", { name: "Jotaro", col: 10, row: 10 })],
    pins: [],
    drawings: [ROLO],
    exploredRLE: [],
    settings: {},
  }));
  app.bootstrap();
  if (app.runtime.map && !app.runtime.mapLoaded) app.runtime.map.fire("load");
  return app;
}

test("pr31: rolo continua dirigível com WASD no app real (createApp, sem fakes nos hooks)", () => {
  const app = seedAndBootstrap(mountApp());
  const rolo = app.state.drawings.find((d) => d.id === "rolo-1");
  assert.ok(rolo, "rolo presente no state após o bootstrap");
  assert.equal(rolo.type, "rolo-compressor");
  app.state.selectedObjectId = "rolo-1";
  app.state.selectedObjectIds = ["rolo-1"];
  const cy0 = rolo.cy;
  assert.equal(app.vehicles.driveKey({ key: "w", preventDefault() {} }), true, "W aceito para dirigir o rolo");
  let now = 1016;
  for (let i = 0; i < 10; i++) {
    assert.equal(app.vehicles.driveStep(now), true);
    now += 16;
  }
  assert.ok(rolo.cy > cy0, "o rolo andou com WASD");
  assert.ok(app.vehicles._debug.driveKeys.has("w"), "a tecla continua pressionada");
  app.vehicles._debug.driveKeys.clear();
  app.vehicles.driveStep(now + 16); // solta: stopDrive
});
