/**
 * Xandre — tests/vision-fov-realtime.test.mjs
 * PR 22 (FOV em tempo real sem rastro permanente)
 *
 * Testes Node sem dependências (`node --test`). Reproduzem o rastro
 * permanente que o Pablo reclamou — com a névoa de visão DESLIGADA
 * (o padrão), o mapa ia sendo "descoberto" pelos tokens e ficava
 * visível para sempre onde eles já tinham passado — e provam a
 * correção: na visão do jogador, o que vale é o campo de visão
 * ATUAL; a célula de trás fecha quando sai do alcance, o pin fecha
 * junto, o mestre continua vendo tudo e saves antigos carregam.
 *
 * Os testes de reprodução (rastro, 1 quadrado por vez, fora do
 * alcance, troca de horário, troca de vista, initMap, save antigo)
 * FALHAM no código PR 1–21 e PASSAM com o delta PR 22. Os testes
 * de guarda (dynamicFov false, poste aceso, mestre) passam nos dois
 * — documentam comportamento que o PR 22 preserva de propósito.
 *
 * Tudo aqui é testado com os módulos reais montados pelo `makeCtx`
 * de `tests/fakes.mjs` (o `refreshFog` escreve de verdade na
 * `fog-source` do `FakeMap`, então os testes leem o dado exato que
 * o mapa pintaria).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { makeCtx, token, isCellFogged, FakeMapLibre } from "./fakes.mjs";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { fogGeoJSON } from "../src/map/geojson.js";
import {
  isCellInFov,
  isCellVisibleToPlayers,
  explorationFogOpacity,
} from "../src/map/vision-fog.js";
import { createMapApp } from "../src/map/map.js";

const region = getRegion("diadema");

/** Mesa na visão do jogador, com a névoa de visão DESLIGADA (o padrão). */
function playerCtx(preset = "day") {
  const ctx = makeCtx();
  ctx.state.viewMode = "player";
  ctx.state.lightPreset = preset;
  return ctx;
}

/** O dado que o mapa está pintando na `fog-source` (via `refreshFog`). */
function fogSourceData(ctx) {
  return ctx.map.getSource("fog-source").data;
}

// ---------------------------------------------------------------------------
// isCellVisibleToPlayers: a pergunta pura
// ---------------------------------------------------------------------------

test("isCellVisibleToPlayers: jogador usa o FOV atual; mestre e dynamicFov false usam explored", () => {
  const ctx = makeCtx();
  const { state, geo, runtime } = ctx;
  state.viewMode = "player";
  state.lightPreset = "day"; // FOV 300 m = 20 células
  state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  const poleLit = runtime.poleLit;
  assert.equal(isCellVisibleToPlayers(state, geo, 105, 100, poleLit), true); // 5 cél. dentro
  assert.equal(isCellVisibleToPlayers(state, geo, 125, 100, poleLit), false); // 25 cél. fora
  // `explored` não abre nada sozinho na visão do jogador...
  state.explored[geo.cellIndex(125, 100)] = 1;
  assert.equal(isCellVisibleToPlayers(state, geo, 125, 100, poleLit), false);
  // ...mas um poste aceso fura a névoa fora do FOV.
  poleLit[geo.cellIndex(125, 100)] = 1;
  assert.equal(isCellVisibleToPlayers(state, geo, 125, 100, poleLit), true);
  poleLit[geo.cellIndex(125, 100)] = 0;
  // Sem runtime de postes, só o FOV vale.
  assert.equal(isCellVisibleToPlayers(state, geo, 105, 100, null), true);
  assert.equal(isCellVisibleToPlayers(state, geo, 125, 100, null), false);
  // Opt-out (dynamicFov false): volta a regra antiga.
  state.visionFog.dynamicFov = false;
  assert.equal(isCellVisibleToPlayers(state, geo, 125, 100, poleLit), true); // explorada
  assert.equal(isCellVisibleToPlayers(state, geo, 105, 100, poleLit), false); // no FOV, mas não explorada
  // Mestre: `explored`, com ou sem o FOV dinâmico.
  state.visionFog.dynamicFov = true;
  state.viewMode = "gm";
  assert.equal(isCellVisibleToPlayers(state, geo, 125, 100, poleLit), true);
  assert.equal(isCellVisibleToPlayers(state, geo, 105, 100, poleLit), false);
  // Fora do grid não quebra.
  assert.equal(isCellVisibleToPlayers(state, geo, -1, 0, poleLit), false);
  assert.equal(isCellVisibleToPlayers(state, geo, 0, geo.rows, poleLit), false);
});

// ---------------------------------------------------------------------------
// fogGeoJSON: o predicado `visible`
// ---------------------------------------------------------------------------

test("fogGeoJSON: com predicado visible, explored é ignorado; sem ele, a regra antiga vale", () => {
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  state.explored[geo.cellIndex(50, 50)] = 1;
  // Sem predicado: célula explorada não é névoa (regra do PR 2).
  assert.equal(isCellFogged(fogGeoJSON({ state, geo, poleLit: runtime.poleLit }), geo, 50, 50), false);
  assert.equal(isCellFogged(fogGeoJSON({ state, geo, poleLit: runtime.poleLit }), geo, 51, 50), true);
  // Com predicado falso: até a explorada vira névoa.
  const allFog = fogGeoJSON({ state, geo, poleLit: runtime.poleLit, visible: () => false });
  assert.equal(isCellFogged(allFog, geo, 50, 50), true);
  // Com predicado verdadeiro: nada é névoa.
  const noFog = fogGeoJSON({ state, geo, poleLit: runtime.poleLit, visible: () => true });
  assert.equal(isCellFogged(noFog, geo, 51, 50), false);
  // Poste aceso continua furando a névoa com qualquer predicado.
  runtime.poleLit[geo.cellIndex(51, 50)] = 1;
  const allFogLit = fogGeoJSON({ state, geo, poleLit: runtime.poleLit, visible: () => false });
  assert.equal(isCellFogged(allFogLit, geo, 51, 50), false);
});

// ---------------------------------------------------------------------------
// REPRODUÇÃO DO RASTRO (falha no código PR 1–21)
// ---------------------------------------------------------------------------

test("RASTRO: token anda A→B e a célula de trás fecha na visão do jogador (névoa de visão desligada)", () => {
  const ctx = playerCtx("day");
  assert.equal(ctx.state.visionFog.on, false); // o padrão: o FOV do PR 19 nunca entra
  ctx.state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  // O token NASCEU em A: a mesa revela em volta dele (é assim que o
  // rastro começa no jogo real — `saveTokenFromForm`/`revealAroundPlayers`).
  ctx.fog.revealAroundPlayers();
  assert.equal(ctx.state.explored[ctx.geo.cellIndex(100, 100)], 1);
  // Anda 30 quadrados para frente (450 m; FOV do dia = 20 células).
  ctx.tokens.moveTokenToCell(ctx.state.tokens[0], 130, 100, { quiet: true });
  ctx.fog.refreshFog();
  // O DADO continua marcado (selo de % e vista do mestre usam ele)...
  assert.equal(ctx.state.explored[ctx.geo.cellIndex(100, 100)], 1);
  assert.equal(ctx.state.explored[ctx.geo.cellIndex(130, 100)], 1);
  // ...mas o que o jogador VÊ fecha atrás dele: A volta a ser névoa.
  const data = fogSourceData(ctx);
  assert.equal(isCellFogged(data, ctx.geo, 100, 100), true); // A fechou
  assert.equal(isCellFogged(data, ctx.geo, 130, 100), false); // B aberto
  assert.equal(isCellFogged(data, ctx.geo, 200, 100), true); // longe, fechado
  // O FOV "sabe" disso desde o PR 19 — só não era desenhado.
  assert.equal(isCellInFov(ctx.state, ctx.geo, 100, 100), false);
  assert.equal(isCellInFov(ctx.state, ctx.geo, 130, 100), true);
});

test("RASTRO: token anda 1 quadrado por vez e a origem fecha quando sai do alcance (noite)", () => {
  const ctx = playerCtx("night"); // FOV 60 m = 4 células
  ctx.state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  ctx.fog.revealAroundPlayers();
  const tok = ctx.state.tokens[0];
  // 3 passos à frente: a origem ainda está no alcance (3 < 4) — visível.
  for (const col of [101, 102, 103]) ctx.tokens.moveTokenToCell(tok, col, 100, { quiet: true });
  ctx.fog.refreshFog();
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 100, 100), false);
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 103, 100), false);
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 104, 100), false); // 1 à frente: vê
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 108, 100), true); // 5 à frente: não vê
  // 2 passos mais: a origem cai para 5 células — fora do alcance, fecha.
  for (const col of [104, 105]) ctx.tokens.moveTokenToCell(tok, col, 100, { quiet: true });
  ctx.fog.refreshFog();
  const data = fogSourceData(ctx);
  assert.equal(isCellFogged(data, ctx.geo, 100, 100), true); // A fechou
  assert.equal(isCellFogged(data, ctx.geo, 101, 100), false); // 4 cél.: no limite, vê
  assert.equal(isCellFogged(data, ctx.geo, 105, 100), false); // onde está: vê
  assert.equal(isCellFogged(data, ctx.geo, 106, 100), false); // 1 à frente: vê
  assert.equal(isCellFogged(data, ctx.geo, 110, 100), true); // 5 à frente: não vê
});

test("célula fora do alcance fica oculta mesmo explorada; dentro do alcance, visível", () => {
  const ctx = playerCtx("day"); // FOV 20 células
  ctx.state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  for (const col of [115, 125, 150]) ctx.state.explored[ctx.geo.cellIndex(col, 100)] = 1;
  ctx.fog.refreshFog();
  const data = fogSourceData(ctx);
  assert.equal(isCellFogged(data, ctx.geo, 115, 100), false); // 15 cél.: dentro
  assert.equal(isCellFogged(data, ctx.geo, 125, 100), true); // 25 cél.: fora, mesmo explorada
  assert.equal(isCellFogged(data, ctx.geo, 150, 100), true); // 50 cél.: fora
});

test("RASTRO: troca de horário encolhe o FOV em tempo real (dia → noite)", () => {
  const ctx = playerCtx("day");
  ctx.state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  ctx.state.explored[ctx.geo.cellIndex(110, 100)] = 1; // 10 células
  ctx.fog.refreshFog();
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 110, 100), false); // dia (20): vê
  ctx.state.lightPreset = "night";
  ctx.fog.refreshFog();
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 110, 100), true); // noite (4): não vê
  ctx.state.lightPreset = "day";
  ctx.fog.refreshFog();
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 110, 100), false); // dia de novo: reabre
});

// ---------------------------------------------------------------------------
// Mestre: nada muda
// ---------------------------------------------------------------------------

test("mestre continua vendo tudo: a névoa de exploração não muda na vista do mestre", () => {
  const ctx = makeCtx(); // viewMode "gm"
  ctx.state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  ctx.state.explored[ctx.geo.cellIndex(150, 100)] = 1; // explorada, longe de tudo
  ctx.fog.refreshFog();
  const data = fogSourceData(ctx);
  assert.equal(isCellFogged(data, ctx.geo, 150, 100), false); // explorada: visível
  assert.equal(isCellFogged(data, ctx.geo, 200, 100), true); // inexplorada: névoa
  assert.equal(explorationFogOpacity(ctx.state), 0.48); // opacidade do mestre
  // O token vai embora: na vista do mestre a célula explorada CONTINUA visível.
  ctx.tokens.moveTokenToCell(ctx.state.tokens[0], 10, 10, { quiet: true });
  ctx.fog.refreshFog();
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 150, 100), false);
  // O dado da vista do mestre é o `fogGeoJSON` original, sem predicado.
  const raw = fogGeoJSON({ state: ctx.state, geo: ctx.geo, poleLit: ctx.runtime.poleLit });
  assert.deepEqual(fogSourceData(ctx).features, raw.features);
});

// ---------------------------------------------------------------------------
// Saves antigos
// ---------------------------------------------------------------------------

test("RASTRO: save antigo (névoa de visão desligada, rastro em explored) carrega e já nasce sem rastro", () => {
  const ctx = makeCtx();
  const migrated = ctx.store.applyPayload({
    version: 3,
    grid: { cols: 285, rows: 335, cellMeters: 15 },
    tokens: [{ id: "tok-1", name: "Ana", type: "player", vision: 3, col: 100, row: 100 }],
    pins: [],
    drawings: [],
    // Um rastro antigo: as 30 mil primeiras células exploradas (inclui A).
    exploredRLE: [[0, 30000]],
    // Save de antes do PR 19: sem `dynamicFov`, com a névoa desligada.
    settings: { viewMode: "player", lightPreset: "day", visionFog: { on: false, radius: 100 } },
  });
  assert.equal(migrated, false);
  assert.equal(ctx.state.viewMode, "player");
  assert.deepEqual(ctx.state.visionFog, { on: false, radius: 100, dynamicFov: true });
  assert.equal(ctx.state.explored[ctx.geo.cellIndex(100, 100)], 1); // o rastro veio no save
  assert.equal(ctx.state.tokens.length, 1);
  // A jogadora anda 30 quadrados para frente: o ponto de partida, que
  // veio explorado no save, fecha — sem precisar ligar nada.
  ctx.tokens.moveTokenToCell(ctx.state.tokens[0], 130, 100, { quiet: true });
  ctx.fog.refreshFog();
  const data = fogSourceData(ctx);
  assert.equal(isCellFogged(data, ctx.geo, 100, 100), true); // A (no save) fechou
  assert.equal(isCellFogged(data, ctx.geo, 130, 100), false); // B aberto
  // E o save continua válido: o `explored` não foi apagado (o mestre
  // e o selo de % continuam lendo ele).
  assert.equal(ctx.state.explored[ctx.geo.cellIndex(100, 100)], 1);
  assert.ok(ctx.fog.exploredPercent() > 0);
});

// ---------------------------------------------------------------------------
// Pins: fecham junto com o FOV
// ---------------------------------------------------------------------------

test("RASTRO: pin fecha quando o jogador vai embora e reabre quando ele volta", () => {
  const ctx = playerCtx("day");
  const pinCoords = ctx.geo.cellToCenter(100, 100);
  ctx.state.pins.push({
    id: "pin-a", name: "QG antigo", desc: "", icon: "pin",
    color: "#d9ab3a", coords: pinCoords, gmOnly: false,
  });
  ctx.state.pins.push({
    id: "pin-gm", name: "Só mestre", desc: "", icon: "pin",
    color: "#d9ab3a", coords: pinCoords, gmOnly: true,
  });
  ctx.state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  ctx.fog.revealAroundPlayers(); // o pin nasce numa célula já explorada
  ctx.pins.buildPinMarkers();
  const disp = (id) => ctx.runtime.pinMarkers.get(id).el.style.display;
  ctx.pins.updatePinVisibility();
  assert.equal(disp("pin-a"), "flex"); // jogador em cima: vê
  assert.equal(disp("pin-gm"), "none"); // gmOnly: nunca
  ctx.tokens.moveTokenToCell(ctx.state.tokens[0], 130, 100, { quiet: true });
  ctx.pins.updatePinVisibility();
  assert.equal(disp("pin-a"), "none"); // 30 cél. fora: fecha, mesmo explorado
  assert.equal(ctx.state.explored[ctx.geo.cellIndex(100, 100)], 1); // o dado não muda
  ctx.tokens.moveTokenToCell(ctx.state.tokens[0], 100, 100, { quiet: true });
  ctx.pins.updatePinVisibility();
  assert.equal(disp("pin-a"), "flex"); // voltou: reabre
});

// ---------------------------------------------------------------------------
// Guardas: comportamento preservado de propósito
// ---------------------------------------------------------------------------

test("dynamicFov false: o opt-out mantém a regra antiga na visão do jogador", () => {
  const ctx = playerCtx("day");
  ctx.state.visionFog.dynamicFov = false;
  ctx.state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  ctx.state.explored[ctx.geo.cellIndex(150, 100)] = 1; // explorada, fora do FOV
  ctx.fog.refreshFog();
  const data = fogSourceData(ctx);
  assert.equal(isCellFogged(data, ctx.geo, 150, 100), false); // explorada: visível (regra antiga)
  assert.equal(isCellFogged(data, ctx.geo, 200, 100), true); // inexplorada: névoa
});

test("poste aceso fura a névoa fora do FOV na visão do jogador", () => {
  const ctx = playerCtx("day");
  // Sem nenhum token: só o poste ilumina.
  ctx.runtime.poleLit[ctx.geo.cellIndex(200, 200)] = 1;
  ctx.fog.refreshFog();
  const data = fogSourceData(ctx);
  assert.equal(isCellFogged(data, ctx.geo, 200, 200), false); // iluminada: visível
  assert.equal(isCellFogged(data, ctx.geo, 201, 200), true); // vizinha: névoa
  assert.equal(isCellFogged(data, ctx.geo, 100, 100), true); // sem jogador: tudo névoa
});

test("createFog/refreshFog: sem tokens, a visão do jogador é toda névoa (sem rastro herdado)", () => {
  const ctx = playerCtx("day");
  ctx.state.explored.fill(1); // "revelar tudo" no passado
  ctx.fog.refreshFog();
  const data = fogSourceData(ctx);
  assert.equal(isCellFogged(data, ctx.geo, 100, 100), true); // sem jogador, nada visível
  assert.equal(ctx.fog.exploredPercent(), 100); // ...mas o selo continua 100%
});

// ---------------------------------------------------------------------------
// Integração: troca de vista e initMap
// ---------------------------------------------------------------------------

test("RASTRO: trocar de vista (mestre → jogador) recalcula o dado da névoa", () => {
  const ctx = makeCtx(); // começa mestre
  ctx.state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  ctx.state.explored[ctx.geo.cellIndex(150, 100)] = 1; // explorada, 50 cél. do token
  ctx.chrome.applyViewModeUI(); // mestre
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 150, 100), false);
  ctx.state.viewMode = "player";
  ctx.chrome.applyViewModeUI(); // jogador: o dado muda junto com a vista
  const data = fogSourceData(ctx);
  assert.equal(isCellFogged(data, ctx.geo, 150, 100), true); // 50 cél. > FOV 20: fecha
  assert.equal(isCellFogged(data, ctx.geo, 105, 100), false); // dentro do FOV: abre
  ctx.state.viewMode = "gm";
  ctx.chrome.applyViewModeUI(); // de volta ao mestre: o dado volta a ser `explored`
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 150, 100), false);
});

test("RASTRO: initMap nasce com o dado da vista do jogador (aba ?view=players)", () => {
  const ctx = playerCtx("day");
  ctx.state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  ctx.state.explored[ctx.geo.cellIndex(150, 100)] = 1; // explorada, mas longe
  const mapApp = createMapApp({
    state: ctx.state, geo: ctx.geo, region: ctx.region, runtime: ctx.runtime,
    env: { playersMode: true },
    hooks: {
      document: ctx.doc,
      getEl: ctx.getEl,
      mapLib: FakeMapLibre,
      addVisionFogLayers: () => {},
      drawVisionFogSoon: () => {},
    },
    deps: { fog: ctx.fog },
  });
  const map = mapApp.initMap();
  map.fire("load");
  const data = map.getSource("fog-source").data;
  assert.equal(isCellFogged(data, ctx.geo, 150, 100), true); // longe do FOV, mesmo explorada
  assert.equal(isCellFogged(data, ctx.geo, 105, 100), false); // dentro do FOV
});

// ---------------------------------------------------------------------------
// A névoa de visão continua no comando quando ligada
// ---------------------------------------------------------------------------

test("com a névoa de visão ligada, a exploração some (opacidade 0) e o FOV manda sozinho", () => {
  const ctx = playerCtx("day");
  ctx.state.visionFog.on = true;
  assert.equal(explorationFogOpacity(ctx.state), 0);
  ctx.state.tokens.push(token("t1", { type: "player", col: 100, row: 100, vision: 3 }));
  ctx.fog.refreshFog();
  // O dado da fog-layer continua FOV (não atrapalha: a camada está a 0).
  assert.equal(isCellFogged(fogSourceData(ctx), ctx.geo, 150, 100), true);
});
