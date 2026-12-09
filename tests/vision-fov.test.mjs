/**
 * Xandre — tests/vision-fov.test.mjs
 * PR 19 (Campo de visão dinâmico + ciclo do dia)
 *
 * Testes Node sem dependências (`node --test`). Cobre o FOV
 * dinâmico da visão do jogador (`src/map/vision-fog.js`):
 * alcance por horário, visão como função da posição ATUAL
 * (sem memória de exploração), mestre sem mudança, tokens em
 * veículo, opacidade da névoa de exploração, integração com a
 * troca de horário e com a UI, e compatibilidade de saves
 * antigos sem os campos novos.
 *
 * Os testes do PR 9 (`tests/vision-fog.test.mjs`) continuam
 * cobrindo a vista do mestre — que o PR 19 não muda — e passam
 * sem alteração.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { DLON, DLAT, FOV_RANGE, FOV_RANGE_DAY, FOV_RANGE_DUSK, FOV_RANGE_NIGHT } from "../src/config/constants.js";
import {
  isDynamicFov,
  fovRangeMeters,
  visionRadiusMeters,
  playerFovLights,
  isCellInFov,
  explorationFogOpacity,
  collectVisionLights,
  visionFogGeoJSON,
  createVisionFog,
} from "../src/map/vision-fog.js";
import { makeCtx, token, FakeMap } from "./fakes.mjs";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";

/**
 * Banda da névoa numa célula, sem expandir o mapa inteiro:
 * procura a feature cuja linha/coluna cobre a célula (-1 = nítida).
 */
function bandAt(fc, row, col) {
  for (const f of fc.features) {
    const [[w, south], [e]] = f.geometry.coordinates[0];
    const col0 = Math.round((w + 46.6345) / DLON);
    const col1 = Math.round((e + 46.6345) / DLON);
    const r = Math.round((south + 23.6785) / DLAT);
    if (r === row && col >= col0 && col < col1) return f.properties.b;
  }
  return -1;
}

/** Liga a visão do jogador com a névoa de visão ativa. */
function playerCtx(preset = "day") {
  const ctx = makeCtx();
  ctx.state.viewMode = "player";
  ctx.state.lightPreset = preset;
  ctx.state.visionFog.on = true;
  return ctx;
}

// ---------------------------------------------------------------------------
// Constantes: alcance por horário
// ---------------------------------------------------------------------------

test("FOV_RANGE: dia > entardecer > noite, em metros", () => {
  assert.equal(FOV_RANGE_DAY, 300);
  assert.equal(FOV_RANGE_DUSK, 150);
  assert.equal(FOV_RANGE_NIGHT, 60);
  assert.deepEqual(FOV_RANGE, { day: 300, dusk: 150, night: 60 });
  assert.ok(FOV_RANGE_DAY > FOV_RANGE_DUSK && FOV_RANGE_DUSK > FOV_RANGE_NIGHT);
});

test("fovRangeMeters: base por horário com o slider em 100", () => {
  const { state } = makeCtx();
  state.lightPreset = "day";
  assert.equal(fovRangeMeters(state), 300);
  state.lightPreset = "dusk";
  assert.equal(fovRangeMeters(state), 150);
  state.lightPreset = "night";
  assert.equal(fovRangeMeters(state), 60);
  state.lightPreset = "madrugada"; // preset desconhecido cai no entardecer
  assert.equal(fovRangeMeters(state), 150);
});

test("fovRangeMeters: o slider escala o alcance (200 = o dobro)", () => {
  const { state } = makeCtx();
  state.lightPreset = "day";
  state.visionFog.radius = 200;
  assert.equal(fovRangeMeters(state), 600);
  state.visionFog.radius = 50;
  assert.equal(fovRangeMeters(state), 150);
});

// ---------------------------------------------------------------------------
// visionRadiusMeters: jogador usa o FOV; mestre mantém a fórmula do PR 9
// ---------------------------------------------------------------------------

test("visionRadiusMeters: jogador usa FOV_RANGE; mestre usa radius × VISION_MULT", () => {
  const { state } = makeCtx();
  state.lightPreset = "day";
  state.viewMode = "player";
  assert.equal(visionRadiusMeters(state), 300);
  state.viewMode = "gm";
  assert.equal(visionRadiusMeters(state), 150); // 100 × 1.5, VERBATIM do PR 9
  state.lightPreset = "night";
  state.viewMode = "player";
  assert.equal(visionRadiusMeters(state), 60);
  state.viewMode = "gm";
  assert.equal(visionRadiusMeters(state), 50); // 100 × 0.5, VERBATIM do PR 9
});

test("isDynamicFov: só na visão do jogador; dynamicFov false desliga", () => {
  const { state } = makeCtx();
  state.viewMode = "player";
  assert.equal(isDynamicFov(state), true);
  state.visionFog.dynamicFov = false;
  assert.equal(isDynamicFov(state), false);
  state.visionFog.dynamicFov = true;
  state.viewMode = "gm";
  assert.equal(isDynamicFov(state), false);
  // Save antigo sem o campo conta como ligado.
  delete state.visionFog.dynamicFov;
  state.viewMode = "player";
  assert.equal(isDynamicFov(state), true);
});

// ---------------------------------------------------------------------------
// collectVisionLights: raio por horário na visão do jogador
// ---------------------------------------------------------------------------

test("collectVisionLights: na visão do jogador, o raio é o FOV do horário", () => {
  const ctx = playerCtx("day");
  ctx.state.tokens.push(token("t1", { type: "player", col: 10, row: 10 }));
  const lights = collectVisionLights(ctx.state, ctx.geo, {});
  assert.equal(lights.length, 1);
  assert.equal(lights[0][2], 300 / 15); // dia: 20 células
  ctx.state.lightPreset = "dusk";
  assert.equal(collectVisionLights(ctx.state, ctx.geo, {})[0][2], 150 / 15);
  ctx.state.lightPreset = "night";
  assert.equal(collectVisionLights(ctx.state, ctx.geo, {})[0][2], 60 / 15);
});

test("collectVisionLights: na vista do mestre, o raio continua o do PR 9", () => {
  const { state, geo } = makeCtx(); // viewMode "gm"
  state.lightPreset = "day";
  state.tokens.push(token("t1", { type: "player", col: 10, row: 10 }));
  assert.equal(collectVisionLights(state, geo, {})[0][2], 100 * 1.5 / 15);
  state.lightPreset = "night";
  assert.equal(collectVisionLights(state, geo, {})[0][2], 100 * 0.5 / 15);
});

// ---------------------------------------------------------------------------
// isCellInFov / playerFovLights
// ---------------------------------------------------------------------------

test("isCellInFov: dentro do alcance sim, fora não; sem jogador, nunca", () => {
  const ctx = playerCtx("day"); // FOV 300 m = 20 células
  assert.equal(isCellInFov(ctx.state, ctx.geo, 10, 10), false);
  ctx.state.tokens.push(token("t1", { type: "player", col: 10, row: 10 }));
  assert.equal(isCellInFov(ctx.state, ctx.geo, 10, 10), true);
  // A borda exata (20 células) tem erro de ponto flutuante ~1e-11
  // (ver o comentário no teste do PR 9) — testa-se 19 e 21.
  assert.equal(isCellInFov(ctx.state, ctx.geo, 29, 10), true); // 19 células: dentro
  assert.equal(isCellInFov(ctx.state, ctx.geo, 31, 10), false); // 21 células: fora
  ctx.state.lightPreset = "night"; // FOV 60 m = 4 células
  assert.equal(isCellInFov(ctx.state, ctx.geo, 13, 10), true);
  assert.equal(isCellInFov(ctx.state, ctx.geo, 15, 10), false);
  // Inimigo não ilumina.
  ctx.state.tokens = [token("e1", { type: "enemy", col: 10, row: 10 })];
  assert.equal(isCellInFov(ctx.state, ctx.geo, 10, 10), false);
});

test("playerFovLights: só tokens jogador, com o alcance do horário", () => {
  const ctx = playerCtx("dusk"); // 150 m = 10 células
  ctx.state.tokens.push(token("t1", { type: "player", col: 10, row: 10 }));
  ctx.state.tokens.push(token("e1", { type: "enemy", col: 20, row: 20 }));
  const lights = playerFovLights(ctx.state, ctx.geo, {});
  assert.equal(lights.length, 1);
  assert.ok(Math.abs(lights[0][0] - 10.5) < 1e-9);
  assert.ok(Math.abs(lights[0][1] - 10.5) < 1e-9);
  assert.equal(lights[0][2], 10);
});

// ---------------------------------------------------------------------------
// visionFogGeoJSON na visão do jogador: sem memória de exploração
// ---------------------------------------------------------------------------

test("FOV dinâmico: célula nunca explorada entra na névoa (sem filtro por explored)", () => {
  const ctx = playerCtx("day");
  ctx.state.tokens.push(token("t1", { type: "player", col: 15, row: 5 }));
  const fc = visionFogGeoJSON(ctx.state, ctx.geo, {});
  assert.equal(ctx.state.explored.some((v) => v === 1), false); // nada explorado
  assert.equal(bandAt(fc, 5, 15), -1); // perto do jogador: nítido
  assert.equal(bandAt(fc, 5, 0), 4); // 15 células: faixa 4, ainda com alguma luz
  assert.equal(bandAt(fc, 5, 40), 5); // 25 células: fora do FOV, escuro
});

test("FOV dinâmico: ao mover de A para B, B abre e A fecha", () => {
  const ctx = playerCtx("day");
  const player = token("t1", { type: "player", col: 10, row: 10 });
  ctx.state.tokens.push(player);
  let fc = visionFogGeoJSON(ctx.state, ctx.geo, {});
  assert.equal(bandAt(fc, 10, 10), -1); // A: nítido
  assert.equal(bandAt(fc, 10, 60), 5); // B, a 50 células: escuro
  player.col = 60; // move de A para B
  fc = visionFogGeoJSON(ctx.state, ctx.geo, {});
  assert.equal(bandAt(fc, 10, 60), -1); // B: nítido ao chegar
  assert.equal(bandAt(fc, 10, 10), 5); // A: fechou ao se afastar
  assert.equal(ctx.state.explored.some((v) => v === 1), false); // nenhuma memória
});

test("FOV dinâmico: à noite o alcance encolhe — o que estava visível fecha", () => {
  const ctx = playerCtx("day");
  ctx.state.tokens.push(token("t1", { type: "player", col: 15, row: 5 }));
  let fc = visionFogGeoJSON(ctx.state, ctx.geo, {});
  assert.equal(bandAt(fc, 5, 20), -1); // 5 células: nítido de dia (FOV 20)
  ctx.state.lightPreset = "night";
  fc = visionFogGeoJSON(ctx.state, ctx.geo, {});
  assert.equal(bandAt(fc, 5, 20), 5); // à noite (FOV 4) fecha
  assert.equal(bandAt(fc, 5, 16), -1); // 1 célula: ainda visível à noite
});

test("FOV dinâmico desligado (dynamicFov false): volta o filtro por explored", () => {
  const ctx = playerCtx("day");
  ctx.state.visionFog.dynamicFov = false;
  ctx.state.tokens.push(token("t1", { type: "player", col: 15, row: 5 }));
  for (let col = 0; col < 5; col++) ctx.state.explored[ctx.geo.cellIndex(col, 5)] = 1;
  const fc = visionFogGeoJSON(ctx.state, ctx.geo, {});
  // Com o FOV desligado, só o filtro por `explored` volta — o raio
  // continua sendo o do jogador (FOV dia = 20 células): a célula
  // explorada a 15 células fica na faixa 4, não 5.
  assert.equal(bandAt(fc, 5, 0), 4); // explorada, longe: escura
  assert.equal(bandAt(fc, 5, 10), -1); // nunca explorada: fora da névoa
});

// ---------------------------------------------------------------------------
// Vista do mestre: nada muda
// ---------------------------------------------------------------------------

test("mestre: a névoa continua filtrada por explored, com o raio do PR 9", () => {
  const { state, geo } = makeCtx(); // viewMode "gm"
  state.visionFog.on = true;
  state.lightPreset = "day";
  for (let col = 0; col < 30; col++) state.explored[geo.cellIndex(col, 5)] = 1;
  state.tokens.push(token("t1", { type: "player", col: 15, row: 5 }));
  const fc = visionFogGeoJSON(state, geo, {});
  assert.equal(bandAt(fc, 5, 15), -1); // perto do jogador: nítido
  assert.equal(bandAt(fc, 5, 0), 5); // 15 células, raio 10 do PR 9: escuro
  assert.equal(bandAt(fc, 5, 40), -1); // nunca explorada: fora da névoa
  assert.equal(isDynamicFov(state), false);
});

test("explorationFogOpacity: mestre 0.48; jogador 0 com névoa ligada, 0.99 sem ela", () => {
  const { state } = makeCtx();
  state.viewMode = "gm";
  assert.equal(explorationFogOpacity(state), 0.48);
  state.viewMode = "player";
  state.visionFog.on = false;
  assert.equal(explorationFogOpacity(state), 0.99);
  state.visionFog.on = true;
  assert.equal(explorationFogOpacity(state), 0);
});

// ---------------------------------------------------------------------------
// Tokens em veículo usam a posição do veículo
// ---------------------------------------------------------------------------

test("FOV: token dentro de veículo enxerga a partir do veículo", () => {
  const ctx = playerCtx("day");
  const [cx, cy] = ctx.geo.cellToCenter(50, 50);
  ctx.state.drawings.push({ id: "car-1", type: "car", cx, cy });
  ctx.state.tokens.push(
    token("p1", { type: "player", col: 0, row: 0, inCar: "car-1" }),
  );
  const lights = collectVisionLights(ctx.state, ctx.geo, {});
  assert.equal(lights.length, 1);
  assert.ok(Math.abs(lights[0][0] - 50.5) < 1e-9); // no carro, não na célula (0,0)
  assert.ok(Math.abs(lights[0][1] - 50.5) < 1e-9);
  assert.equal(lights[0][2], 20);
  assert.equal(isCellInFov(ctx.state, ctx.geo, 55, 50), true); // perto do carro
  assert.equal(isCellInFov(ctx.state, ctx.geo, 5, 0), false); // longe do carro
  const fc = visionFogGeoJSON(ctx.state, ctx.geo, {});
  assert.equal(bandAt(fc, 50, 50), -1); // nítido no carro
  assert.equal(bandAt(fc, 0, 0), 5); // escuro onde o token "estaria" sem o carro
});

test("visibilidade do marcador: inimigo perto do veículo aparece; longe, some", () => {
  const ctx = playerCtx("day");
  const [cx, cy] = ctx.geo.cellToCenter(50, 50);
  ctx.state.drawings.push({ id: "car-1", type: "car", cx, cy });
  ctx.state.tokens.push(
    token("p1", { type: "player", col: 0, row: 0, inCar: "car-1" }),
  );
  const enemy = token("e1", { type: "enemy", col: 52, row: 50 });
  assert.equal(ctx.tokens.isTokenVisibleToPlayers(enemy), true);
  enemy.col = 10;
  enemy.row = 10;
  assert.equal(ctx.tokens.isTokenVisibleToPlayers(enemy), false);
  // O carro se moveu: o FOV acompanha o veículo.
  ctx.state.drawings[0].cx = ctx.geo.cellToCenter(10, 10)[0];
  ctx.state.drawings[0].cy = ctx.geo.cellToCenter(10, 10)[1];
  assert.equal(ctx.tokens.isTokenVisibleToPlayers(enemy), true);
});

// ---------------------------------------------------------------------------
// Integração: troca de vista, toggle da névoa e troca de horário
// ---------------------------------------------------------------------------

test("integração: applyViewModeUI apaga a névoa de exploração no jogador com FOV ligado", () => {
  const ctx = makeCtx();
  ctx.map.layers.add("fog-layer");
  ctx.state.viewMode = "player";
  ctx.state.visionFog.on = true;
  ctx.chrome.applyViewModeUI();
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0);
  ctx.state.visionFog.on = false;
  ctx.chrome.applyViewModeUI();
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0.99);
  ctx.state.viewMode = "gm";
  ctx.chrome.applyViewModeUI();
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0.48);
});

test("integração: ligar/desligar a névoa de visão apaga/devolve a névoa de exploração", () => {
  const ctx = playerCtx("day");
  ctx.map.layers.add("fog-layer");
  ctx.visionFog.bindVisionFogEvents();
  const chk = ctx.doc.getElementById("chk-vision-fog");
  chk.fire("change", { target: { checked: true } });
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0);
  chk.fire("change", { target: { checked: false } });
  assert.equal(ctx.map.paint["fog-layer"]["fill-extrusion-opacity"], 0.99);
});

test("integração: trocar o horário recalcula o FOV em tempo real (sem recarregar)", () => {
  const ctx = playerCtx("day");
  ctx.state.tokens.push(token("t1", { type: "player", col: 15, row: 5 }));
  const presetNight = ctx.doc.getElementById("preset-night");
  presetNight.dataset.light = "night";
  ctx.doc.lightPresetButtons = [presetNight];
  ctx.events.bindEvents();
  ctx.visionFog.refreshVisionFog();
  let data = ctx.map.getSource("vfog-source").data;
  assert.equal(bandAt(data, 5, 20), -1); // de dia, 5 células: nítido
  presetNight.fire("click", { target: presetNight, currentTarget: presetNight });
  assert.equal(ctx.state.lightPreset, "night");
  data = ctx.map.getSource("vfog-source").data;
  assert.equal(bandAt(data, 5, 20), 5); // à noite, sem recarregar: fechou
  assert.equal(bandAt(data, 5, 16), -1); // 1 célula: ainda visível
});

test("integração: o FOV é recalculado ao mover o token (drawVisionFogSoon)", () => {
  const ctx = playerCtx("day");
  ctx.state.tokens.push(token("t1", { type: "player", col: 10, row: 10 }));
  ctx.visionFog.refreshVisionFog();
  let data = ctx.map.getSource("vfog-source").data;
  assert.equal(bandAt(data, 10, 10), -1);
  assert.equal(bandAt(data, 10, 60), 5);
  ctx.state.tokens[0].col = 60;
  ctx.visionFog.drawVisionFogSoon(); // o que o movimento do token dispara
  data = ctx.map.getSource("vfog-source").data;
  assert.equal(bandAt(data, 10, 60), -1);
  assert.equal(bandAt(data, 10, 10), 5);
});

// ---------------------------------------------------------------------------
// Saves antigos sem os campos novos
// ---------------------------------------------------------------------------

test("store: save antigo sem dynamicFov carrega com o FOV ligado por padrão", () => {
  const { state, store } = makeCtx();
  const payload = store.buildSavePayload();
  payload.settings.visionFog = { on: true, radius: 120 }; // save pré-PR 19
  store.applyPayload(payload);
  assert.deepEqual(state.visionFog, { on: true, radius: 120, dynamicFov: true });
});

test("store: dynamicFov false explícito é respeitado; sem visionFog, volta o padrão", () => {
  const { state, store } = makeCtx();
  const payload = store.buildSavePayload();
  payload.settings.visionFog = { on: true, radius: 120, dynamicFov: false };
  store.applyPayload(payload);
  assert.equal(state.visionFog.dynamicFov, false);
  delete payload.settings.visionFog;
  store.applyPayload(payload);
  assert.deepEqual(state.visionFog, { on: false, radius: 100, dynamicFov: true });
});

test("store: dynamicFov vai e volta no save (round-trip)", () => {
  const { state, store } = makeCtx();
  assert.equal(store.buildSavePayload().settings.visionFog.dynamicFov, true);
  state.visionFog.dynamicFov = false;
  const payload = store.buildSavePayload();
  assert.equal(payload.settings.visionFog.dynamicFov, false);
  store.applyPayload(payload);
  assert.equal(state.visionFog.dynamicFov, false);
});

test("state: estado novo já nasce com dynamicFov true", () => {
  const region = getRegion("diadema");
  const state = createState(region);
  assert.deepEqual(state.visionFog, { on: false, radius: 100, dynamicFov: true });
  assert.equal(isDynamicFov({ ...state, viewMode: "player" }), true);
});

// ---------------------------------------------------------------------------
// Sem regressão no throttle / camadas (o FOV não recalcula a cada frame)
// ---------------------------------------------------------------------------

test("createVisionFog: drawVisionFogSoon continua com throttle de 200 ms", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const map = new FakeMap();
  const runtime = createRuntime(region);
  runtime.map = map;
  runtime.mapLoaded = true;
  const clock = { now: 1000 };
  const pending = [];
  const vf = createVisionFog({
    state,
    geo,
    runtime,
    hooks: {
      now: () => clock.now,
      setTimeout: (fn, ms) => {
        pending.push({ fn, ms });
        return pending.length;
      },
    },
  });
  state.visionFog.on = true;
  state.viewMode = "player";
  vf.drawVisionFogSoon();
  assert.equal(pending.length, 1);
  vf.drawVisionFogSoon(); // timer ativo: ignorada
  assert.equal(pending.length, 1);
  pending[0].fn();
  assert.equal(map.getSource("vfog-source").sets, 1);
});
